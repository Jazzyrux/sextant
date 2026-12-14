#!/usr/bin/env node
/**
 * Lit le parcellaire cadastral département par département et met à jour
 * l'index publié.
 *
 *   node scripts/france/cadastre-lots.mjs --lot 2 --taille 10
 *   node scripts/france/cadastre-lots.mjs --departements 05,06
 *
 * La lecture et l'écriture des morceaux vivent dans `cadastre-departement.mjs` ;
 * l'index, l'état et la couche dans `cadastre-index.mjs`. Ici, seule la boucle
 * des départements. Un département déjà fait n'est pas refait.
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  DEPARTEMENTS_PAR_DEFAUT,
  traiterDepartement,
} from './cadastre-departement.mjs';
import { chemins, ecrireCouche, ecrireEtat } from './cadastre-index.mjs';

const RACINE = path.resolve(import.meta.dirname, '..', '..');
const STORE = path.join(RACINE, '.gev', 'france', 'cadastre');
const FICHIERS = chemins(RACINE);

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

const ecrireJson = (f, valeur) => writeFile(f, `${JSON.stringify(valeur, null, 1)}\n`);

let index = existsSync(FICHIERS.index)
  ? JSON.parse(await readFile(FICHIERS.index, 'utf8'))
  : { ok: false, id: 'france-cadastre', count: 0, departments: [], mailles: {} };
index.mailles ||= {};
index.departments ||= [];
const faits = new Set(index.departments.map((d) => d.code));

const codesDeLaPasse = () => {
  if (liste) return liste.split(',').map((c) => c.trim().toUpperCase()).filter(Boolean);
  const restants = DEPARTEMENTS.filter((code) => !faits.has(code));
  return restants.slice((lot - 1) * taille, lot * taille);
};

async function principal() {
  await mkdir(FICHIERS.out, { recursive: true });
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
        outDir: FICHIERS.out,
        storeDir: STORE,
        garder,
        onProgress: (n) => console.log(`${dept} ${n} parcelles lues…`),
      });
      const { maillesDetail, ...publie } = entree;
      index.mailles[dept] = maillesDetail;
      index.departments.push(publie);
      index.departments.sort((a, b) => a.code.localeCompare(b.code));
      faits.add(dept);
      index.restants = DEPARTEMENTS.filter((c) => !faits.has(c));
      index.updatedAt = new Date().toISOString();
      index.count = index.departments.reduce((somme, d) => somme + d.parcelles, 0);
      await ecrireJson(FICHIERS.index, index);
      await ecrireEtat(index, { etat: FICHIERS.etat, total: DEPARTEMENTS.length });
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
  index.restants = DEPARTEMENTS.filter((c) => !faits.has(c));
  await ecrireCouche(index, {
    layer: FICHIERS.layer,
    catalogue: FICHIERS.catalogue,
    total: DEPARTEMENTS.length,
  });
  await ecrireJson(FICHIERS.index, index);
  await ecrireEtat(index, { etat: FICHIERS.etat, total: DEPARTEMENTS.length });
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
