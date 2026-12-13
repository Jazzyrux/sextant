#!/usr/bin/env node
/**
 * Lit le parcellaire cadastral département par département et met à jour
 * l'index publié.
 *
 *   node scripts/france/cadastre-lots.mjs --lot 2 --taille 10
 *   node scripts/france/cadastre-lots.mjs --departements 05,06
 *
 * La lecture et l'écriture des morceaux vivent dans `cadastre-departement.mjs`,
 * partagées avec la publication en Release (`cadastre-release.mjs`). Ici :
 * l'archive est lue en flux, les morceaux écrits sous 20 Mio, puis `index.json`
 * et `etat.json` reçoivent le département. Un département déjà fait n'est pas
 * refait.
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  DEPARTEMENTS_PAR_DEFAUT,
  PAS_MAILLE,
  traiterDepartement,
} from './cadastre-departement.mjs';

const RACINE = path.resolve(import.meta.dirname, '..', '..');
const OUT = path.join(RACINE, 'public', 'data', 'layers', 'france-cadastre');
const STORE = path.join(RACINE, '.gev', 'france', 'cadastre');
const LAYER = path.join(RACINE, 'public', 'data', 'layers', 'fr-cadastre-parcels.json');
const INDEX = path.join(OUT, 'index.json');
const ETAT = path.join(OUT, 'etat.json');

export const DEPARTEMENTS = DEPARTEMENTS_PAR_DEFAUT;

const args = process.argv.slice(2);
const option = (nom) => {
  const i = args.indexOf(nom);
  return i >= 0 ? args[i + 1] : null;
};
const taille = Number(option('--taille') || 10);
const lot = Number(option('--lot') || 1);
const liste = option('--departements');
const garder = args.includes('--garder');

const lireJson = async (f) => JSON.parse(await readFile(f, 'utf8'));
const ecrireJson = async (f, valeur) => writeFile(f, `${JSON.stringify(valeur, null, 1)}\n`);

let index = existsSync(INDEX)
  ? await lireJson(INDEX)
  : { ok: false, id: 'france-cadastre', count: 0, departments: [], mailles: {} };
index.mailles ||= {};
index.departments ||= [];
const faits = new Set(index.departments.map((d) => d.code));

const codesDeLaPasse = () => {
  if (liste) return liste.split(',').map((c) => c.trim().toUpperCase()).filter(Boolean);
  const restants = DEPARTEMENTS.filter((code) => !faits.has(code));
  return restants.slice((lot - 1) * taille, lot * taille);
};

async function ecrireCouche() {
  const mailles = new Map();
  for (const listeMailles of Object.values(index.mailles)) {
    for (const [lon, lat, compte] of listeMailles) {
      const cle = `${lon}:${lat}`;
      mailles.set(cle, (mailles.get(cle) || 0) + compte);
    }
  }
  const points = [...mailles.entries()]
    .map(([cle, compte]) => {
      const [lon, lat] = cle.split(':').map(Number);
      return {
        lon,
        lat,
        count: compte,
        title: `${compte} parcelle${compte > 1 ? 's' : ''}`,
        meta: `Maille ${Math.round(PAS_MAILLE * 111000)} m · centres de parcelles réelles`,
      };
    })
    .sort((a, b) => b.count - a.count);

  index.count = index.departments.reduce((somme, d) => somme + d.parcelles, 0);
  index.ok = index.departments.length === DEPARTEMENTS.length;
  index.updatedAt = new Date().toISOString();

  await ecrireJson(LAYER, {
    ok: points.length > 0,
    id: 'fr-cadastre-parcels',
    label: 'Parcelles cadastrales (Plan cadastral informatisé)',
    unit: 'points',
    count: index.count,
    posed: index.count,
    sourceUrl: 'https://cadastre.data.gouv.fr/data/etalab-cadastre/latest/geojson/departements/',
    license: 'Licence Ouverte 2.0',
    attribution:
      'Plan cadastral informatisé — Etalab/IGN (PCI) — https://cadastre.data.gouv.fr · ' +
      `${index.departments.length} départements lus en entier sur ${DEPARTEMENTS.length}, ` +
      `${index.count} parcelles · géométrie servie à la demande par département ` +
      '(france-cadastre/index.json, morceaux en Release GitHub) · la maille de 0,02° ' +
      'compte les centres réels des parcelles',
    readAt: Date.parse(index.updatedAt),
    grid: { pas: PAS_MAILLE, cellules: points.length },
    maille: { pas: PAS_MAILLE, cellules: points.length },
    coverage: { departments: index.departments.length, total: DEPARTEMENTS.length },
    index: {
      file: 'data/layers/france-cadastre/index.json',
      departments: index.departments.length,
      total: DEPARTEMENTS.length,
      bytes: index.departments.reduce((somme, d) => somme + d.bytes, 0),
    },
    points,
  });

  const catalogue = path.join(RACINE, 'public', 'data', 'layers', 'index.json');
  const lignes = JSON.parse(await readFile(catalogue, 'utf8'));
  const ligne = (lignes.layers || []).find((l) => l.id === 'fr-cadastre-parcels');
  if (ligne) {
    ligne.count = index.count;
    ligne.bytes = (await stat(LAYER)).size;
    ligne.updatedAt = index.updatedAt;
    await writeFile(catalogue, `${JSON.stringify(lignes, null, 1)}\n`);
  }
}

async function principal() {
  await mkdir(OUT, { recursive: true });
  const codes = codesDeLaPasse();
  if (!codes.length) {
    console.log(JSON.stringify({ ok: true, message: 'aucun département à faire' }));
    return;
  }
  for (const dept of codes) {
    if (faits.has(dept)) {
      console.log(`${dept} déjà fait`);
      continue;
    }
    try {
      const entree = await traiterDepartement(dept, {
        outDir: OUT,
        storeDir: STORE,
        garder,
        onProgress: (n) => console.log(`${dept} ${n} parcelles lues…`),
      });
      const { maillesDetail, ...publie } = entree;
      index.mailles[dept] = maillesDetail;
      index.departments.push(publie);
      index.departments.sort((a, b) => a.code.localeCompare(b.code));
      faits.add(dept);
      index.updatedAt = new Date().toISOString();
      index.count = index.departments.reduce((somme, d) => somme + d.parcelles, 0);
      await ecrireJson(INDEX, index);
      await ecrireJson(ETAT, {
        id: 'france-cadastre',
        total: DEPARTEMENTS.length,
        faits: [...faits].sort(),
        restants: DEPARTEMENTS.filter((c) => !faits.has(c)),
        parcelles: index.count,
        octets: index.departments.reduce((somme, d) => somme + d.bytes, 0),
        updatedAt: new Date().toISOString(),
      });
      console.log(
        `${dept} ${publie.parcelles} parcelles, ${publie.parts.length} morceaux, ` +
          `${publie.bytes} o, ${publie.seconds}s` +
          (publie.annonceWfs === null
            ? ' (WFS muet, compte de l’archive)'
            : publie.ecartWfs === 0
              ? ' (WFS confirmé)'
              : ` (écart WFS ${publie.ecartWfs})`),
      );
    } catch (error) {
      console.log(`${dept} ÉCHEC : ${String(error?.message || error).slice(0, 240)}`);
    }
  }
  await ecrireCouche();
  console.log(
    JSON.stringify(
      {
        ok: index.ok,
        departements: index.departments.length,
        parcelles: index.count,
        octets: index.departments.reduce((somme, d) => somme + d.bytes, 0),
        restants: DEPARTEMENTS.length - index.departments.length,
      },
      null,
      1,
    ),
  );
}

await principal();
