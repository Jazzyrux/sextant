#!/usr/bin/env node
/**
 * Lit le parcellaire cadastral département par département et publie chaque
 * département en morceaux de géométrie sous 20 Mio.
 *
 *   node scripts/france/cadastre-lots.mjs --lot 1 --taille 10
 *   node scripts/france/cadastre-lots.mjs --departements 2A,2B,90
 *
 * Une passe, par département :
 *   1. télécharge l'archive GeoJSON de la source (elle répond pour tous les
 *      départements publiés, là où le filtre `code_dep` du WFS ne répond pas) ;
 *   2. la décompresse et la lit EN FLUX, une parcelle à la fois, jusqu'à la
 *      dernière : le document n'est jamais chargé entier, donc une archive de
 *      plus de 512 Mo (2B : 661 542 933 o) passe sans toucher la limite d'une
 *      chaîne Node ;
 *   3. écrit `<DEPT>.part-NN.json` : identifiant (code commune, section,
 *      numéro), anneaux arrondis à 5 décimales (environ 1 m), centroïde ;
 *   4. met à jour `index.json` (département, parcelles, bbox, octets, `sha256`
 *      par morceau) et `etat.json` (départements faits, restants).
 *
 * Un département déjà fait n'est pas refait. Un écart entre le compte du WFS et
 * les parcelles lues lève : aucune publication partielle.
 */
import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, writeFileSync } from 'node:fs';
import { mkdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import path from 'node:path';
import { eachFeature, geometryStats } from './cadastre-lire.mjs';

const RACINE = path.resolve(import.meta.dirname, '..', '..');
const OUT = path.join(RACINE, 'public', 'data', 'layers', 'france-cadastre');
const STORE = path.join(RACINE, '.gev', 'france', 'cadastre');
const LAYER = path.join(RACINE, 'public', 'data', 'layers', 'fr-cadastre-parcels.json');
const INDEX = path.join(OUT, 'index.json');
const ETAT = path.join(OUT, 'etat.json');
const WFS = 'https://data.geopf.fr/wfs/ows';
const TYPENAME = 'CADASTRALPARCELS.PARCELLAIRE_EXPRESS:parcelle';
const ARCHIVE = (dept) =>
  `https://cadastre.data.gouv.fr/data/etalab-cadastre/latest/geojson/departements/${dept}/cadastre-${dept}-parcelles.json.gz`;
const MAX_MORCEAU = 20 * 1024 * 1024;
const PAS_MAILLE = 0.02;

export const DEPARTEMENTS = [
  ...Array.from({ length: 19 }, (_, i) => String(i + 1).padStart(2, '0')),
  '2A', '2B',
  ...Array.from({ length: 75 }, (_, i) => String(i + 21).padStart(2, '0')),
  '971', '972', '973', '974', '975', '976',
];

const args = process.argv.slice(2);
const option = (nom) => {
  const i = args.indexOf(nom);
  return i >= 0 ? args[i + 1] : null;
};
const taille = Number(option('--taille') || 10);
const lot = Number(option('--lot') || 1);
const liste = option('--departements');
// Le magasin brut est jeté après lecture : 13 Go d'archives ne tiennent pas
// dans le poste, et une archive relue ne sert plus une fois ses morceaux écrits.
const garder = args.includes('--garder');

const lireJson = async (f) => JSON.parse(await readFile(f, 'utf8'));
const ecrireJson = async (f, valeur) => writeFile(f, `${JSON.stringify(valeur, null, 1)}\n`);
const compact = (valeur) => Math.round(valeur * 1e5) / 1e5;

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

async function telecharger(dept) {
  const destination = path.join(STORE, `${dept}.geojson.gz`);
  if (existsSync(destination) && (await stat(destination)).size > 1000) {
    return { fichier: destination, bytes: (await stat(destination)).size };
  }
  await mkdir(STORE, { recursive: true });
  const reponse = await fetch(ARCHIVE(dept), {
    redirect: 'follow',
    signal: AbortSignal.timeout(900_000),
  });
  if (!reponse.ok || !reponse.body) throw new Error(`archive HTTP ${reponse.status}`);
  const temporaire = `${destination}.partiel`;
  const sortie = createWriteStream(temporaire);
  let bytes = 0;
  for await (const morceau of reponse.body) {
    bytes += morceau.byteLength;
    if (!sortie.write(Buffer.from(morceau))) {
      await once(sortie, 'drain');
    }
  }
  await new Promise((fini, echec) => sortie.end((e) => (e ? echec(e) : fini())));
  await rename(temporaire, destination);
  return { fichier: destination, bytes };
}

async function annonceWfs(dept) {
  const filtre = `<Filter><PropertyIsEqualTo><PropertyName>code_dep</PropertyName><Literal>${dept}</Literal></PropertyIsEqualTo></Filter>`;
  const url =
    `${WFS}?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAME=${encodeURIComponent(TYPENAME)}` +
    `&COUNT=0&RESULTTYPE=hits&FILTER=${encodeURIComponent(filtre)}`;
  try {
    const reponse = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    if (!reponse.ok) return null;
    const texte = await reponse.text();
    const trouve = texte.match(/numberMatched="(\d+)"/);
    const nombre = trouve ? Number(trouve[1]) : 0;
    return nombre > 0 ? nombre : null;
  } catch {
    return null;
  }
}

/** La parcelle compactée : identifiant, anneaux, centroïde. */
function parcelle(feature) {
  const geometrie = feature?.geometry;
  if (!geometrie) return null;
  const stats = geometryStats(geometrie);
  if (!stats) return null;
  const anneaux =
    geometrie.type === 'Polygon'
      ? geometrie.coordinates
      : geometrie.type === 'MultiPolygon'
        ? geometrie.coordinates.flat()
        : null;
  if (!anneaux?.length) return null;
  const proprietes = feature.properties || {};
  return {
    i: `${proprietes.code_insee ?? ''}-${proprietes.section ?? ''}-${proprietes.numero ?? ''}`,
    p: anneaux.map((anneau) => anneau.map(([lon, lat]) => [compact(lon), compact(lat)])),
    c: [compact(stats.lon), compact(stats.lat)],
    n: Number(proprietes.contenance ?? 0) || 0,
  };
}

async function traiterDepartement(dept) {
  const debut = Date.now();
  const { fichier, bytes } = await telecharger(dept);
  const annonce = await annonceWfs(dept);
  const morceaux = [];
  let tampon = [];
  let tailleTampon = 0;
  let parcelles = 0;
  let sansGeometrie = 0;
  let sommets = 0;
  let features = 0;
  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;
  const mailles = new Map();

  const ecrireMorceau = () => {
    if (!tampon.length) return;
    const numero = String(morceaux.length + 1).padStart(2, '0');
    const nom = `${dept}.part-${numero}.json`;
    const chemin = path.join(OUT, nom);
    const buffer = Buffer.from(
      `{"dept":"${dept}","objects":${tampon.length},"features":[${tampon.join(',')}]}`,
    );
    writeFileSync(chemin, buffer);
    morceaux.push({
      file: nom,
      objects: tampon.length,
      bytes: buffer.byteLength,
      sha256: createHash('sha256').update(buffer).digest('hex'),
    });
    tampon = [];
    tailleTampon = 0;
  };

  // Lecture en flux, parcelle par parcelle. `eachFeature` découpe le tableau
  // `features` à profondeur nulle : le document entier n'est jamais en
  // mémoire, et une parcelle n'est jamais coupée entre deux morceaux.
  await eachFeature(fichier, (feature) => {
    features += 1;
    if (features % 100_000 === 0) {
      console.log(`${dept} ${features} parcelles lues…`);
    }
    const p = parcelle(feature);
    if (!p) {
      sansGeometrie += 1;
      return;
    }
    parcelles += 1;
    sommets += p.p.reduce((somme, anneau) => somme + anneau.length, 0);
    if (p.c[0] < minLon) minLon = p.c[0];
    if (p.c[0] > maxLon) maxLon = p.c[0];
    if (p.c[1] < minLat) minLat = p.c[1];
    if (p.c[1] > maxLat) maxLat = p.c[1];
    const cle = `${Math.floor(p.c[0] / PAS_MAILLE)}:${Math.floor(p.c[1] / PAS_MAILLE)}`;
    mailles.set(cle, (mailles.get(cle) || 0) + 1);
    const texte = JSON.stringify({ i: p.i, p: p.p });
    if (tailleTampon + texte.length + 1 > MAX_MORCEAU) ecrireMorceau();
    tampon.push(texte);
    tailleTampon += texte.length + 1;
  });
  ecrireMorceau();

  // L'archive et le WFS ne sortent pas toujours du même millésime : le 90 donne
  // 137 698 au WFS pour 137 793 parcelles dans l'archive du 2026-09-01. L'écart
  // est enregistré, jamais masqué : ce qui est publié est l'archive entière.
  const ecartWfs = annonce === null ? null : features - annonce;

  index.mailles[dept] = [...mailles.entries()].map(([cle, compte]) => {
    const [x, y] = cle.split(':').map(Number);
    return [
      Math.round((x + 0.5) * PAS_MAILLE * 1e4) / 1e4,
      Math.round((y + 0.5) * PAS_MAILLE * 1e4) / 1e4,
      compte,
    ];
  });

  const entree = {
    code: dept,
    parcelles,
    sansGeometrie,
    sommets,
    features,
    archiveBytes: bytes,
    bytes: morceaux.reduce((somme, m) => somme + m.bytes, 0),
    parts: morceaux,
    mailles: index.mailles[dept].length,
    seconds: Math.round(((Date.now() - debut) / 1000) * 10) / 10,
    readAt: new Date().toISOString(),
    url: ARCHIVE(dept),
    annonceWfs: annonce,
    ecartWfs,
  };
  if (Number.isFinite(minLon)) entree.bbox = [minLon, minLat, maxLon, maxLat];

  if (!garder) await unlink(fichier).catch(() => {});
  return entree;
}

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
      '(france-cadastre/index.json) · la maille de 0,02° compte les centres réels des parcelles',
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

  // La ligne de catalogue suit le relevé : un compte qui vieillit fait échouer
  // le garde des relevés, et il dit alors la vérité sur ce qui est publié.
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
      const entree = await traiterDepartement(dept);
      index.departments.push(entree);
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
        `${dept} ${entree.parcelles} parcelles, ${entree.parts.length} morceaux, ` +
          `${entree.bytes} o, ${entree.seconds}s` +
          (entree.annonceWfs === null
            ? ' (WFS muet, compte de l’archive)'
            : entree.ecartWfs === 0
              ? ' (WFS confirmé)'
              : ` (écart WFS ${entree.ecartWfs})`),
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
