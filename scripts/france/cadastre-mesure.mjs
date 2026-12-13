#!/usr/bin/env node
/**
 * Mesure exacte du parcellaire cadastral, département par département.
 *
 * Pour chaque département : la taille publiée de l'archive GeoJSON (HEAD) et le
 * nombre exact de parcelles annoncé par le WFS (`resulttype=hits`, filtre
 * `code_dep`). Aucun objet n'est téléchargé : c'est une mesure de volume, pas
 * une lecture de géométrie.
 *
 * Chaque requête a un délai de 45 s et trois essais : une requête qui pend ne
 * bloque plus les autres départements. Huit départements à la fois.
 *
 * Usage : node scripts/france/cadastre-mesure.mjs [--only 01,2A]
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';

const RACINE = path.resolve(import.meta.dirname, '..', '..');
const INDEX = path.join(RACINE, 'public', 'data', 'layers', 'france', 'cadastre', 'index.json');
const WFS = 'https://data.geopf.fr/wfs/ows';
const TYPENAME = 'CADASTRALPARCELS.PARCELLAIRE_EXPRESS:parcelle';
const ARCHIVE = (dept) =>
  `https://cadastre.data.gouv.fr/data/etalab-cadastre/latest/geojson/departements/${dept}/cadastre-${dept}-parcelles.json.gz`;

export const DEPARTEMENTS = [
  ...Array.from({ length: 19 }, (_, i) => String(i + 1).padStart(2, '0')),
  '2A', '2B',
  ...Array.from({ length: 75 }, (_, i) => String(i + 21).padStart(2, '0')),
  '971', '972', '973', '974', '975', '976',
];

const args = process.argv.slice(2);
const onlyAt = args.indexOf('--only');
const only = onlyAt >= 0 && args[onlyAt + 1]
  ? new Set(args[onlyAt + 1].split(',').map((v) => v.trim().toUpperCase()))
  : null;
const codes = DEPARTEMENTS.filter((code) => !only || only.has(code));
const PARALLELE = 8;
const DELAI = 45_000;

const attendre = (ms) => new Promise((fini) => setTimeout(fini, ms));

async function avecEssais(faire) {
  let dernier = null;
  for (let essai = 0; essai < 3; essai += 1) {
    try {
      return await faire();
    } catch (error) {
      dernier = error;
      await attendre(800 * (essai + 1));
    }
  }
  throw dernier;
}

async function archives(dept) {
  return avecEssais(async () => {
    const reponse = await fetch(ARCHIVE(dept), {
      method: 'HEAD',
      redirect: 'follow',
      signal: AbortSignal.timeout(DELAI),
    });
    return {
      http: reponse.status,
      archiveBytes: Number(reponse.headers.get('content-length') || 0) || null,
      finalUrl: reponse.url || null,
    };
  });
}

async function parcelles(dept) {
  return avecEssais(async () => {
    const filtre = `<Filter><PropertyIsEqualTo><PropertyName>code_dep</PropertyName><Literal>${dept}</Literal></PropertyIsEqualTo></Filter>`;
    const url =
      `${WFS}?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAME=${encodeURIComponent(TYPENAME)}` +
      `&COUNT=0&RESULTTYPE=hits&FILTER=${encodeURIComponent(filtre)}`;
    const reponse = await fetch(url, { signal: AbortSignal.timeout(DELAI) });
    const texte = await reponse.text();
    if (!reponse.ok) throw new Error(`WFS HTTP ${reponse.status}`);
    const trouve = texte.match(/numberMatched="(\d+)"/);
    if (!trouve) throw new Error('WFS sans numberMatched');
    return { wfsHttp: reponse.status, matched: Number(trouve[1]) };
  });
}

const existant = existsSync(INDEX) ? JSON.parse(readFileSync(INDEX, 'utf8')) : {};
const fait = new Map((existant.perDepartment || []).map((e) => [e.code, e]));
const resultats = [...fait.values()];
let curseur = 0;

async function ouvrier() {
  while (curseur < codes.length) {
    const code = codes[curseur];
    curseur += 1;
    if (fait.has(code) && !only) continue;
    const entree = { code };
    try {
      Object.assign(entree, await archives(code));
    } catch (error) {
      entree.archiveError = String(error?.message || error).slice(0, 200);
    }
    try {
      Object.assign(entree, await parcelles(code));
    } catch (error) {
      entree.wfsError = String(error?.message || error).slice(0, 200);
    }
    entree.at = new Date().toISOString();
    const position = resultats.findIndex((e) => e.code === code);
    if (position >= 0) resultats[position] = entree;
    else resultats.push(entree);
    console.log(
      `${code} archive ${entree.archiveBytes ?? '?'} o · WFS ${entree.matched ?? '—'}` +
        `${entree.archiveError || entree.wfsError ? ' (échec partiel)' : ''}`,
    );
  }
}

await Promise.all(Array.from({ length: PARALLELE }, () => ouvrier()));

resultats.sort((a, b) => a.code.localeCompare(b.code));
const total = resultats.reduce((somme, e) => somme + (e.matched || 0), 0);
const octets = resultats.reduce((somme, e) => somme + (e.archiveBytes || 0), 0);
const echecs = resultats.filter((e) => e.archiveError || e.wfsError);

mkdirSync(path.dirname(INDEX), { recursive: true });
writeFileSync(
  INDEX,
  `${JSON.stringify(
    {
      ...existant,
      measuredAt: new Date().toISOString(),
      source:
        'Etalab/IGN — Plan cadastral informatisé (PCI), archives GeoJSON départementales',
      sourceUrl:
        'https://cadastre.data.gouv.fr/data/etalab-cadastre/latest/geojson/departements/',
      wfs: WFS,
      licence: 'Licence Ouverte 2.0',
      departments: resultats.length,
      announced: total,
      archiveBytes: octets,
      failed: echecs.map((e) => ({
        code: e.code,
        archiveError: e.archiveError ?? null,
        wfsError: e.wfsError ?? null,
      })),
      perDepartment: resultats,
    },
    null,
    1,
  )}\n`,
);

console.log(
  JSON.stringify(
    {
      departments: resultats.length,
      parcelles: total,
      archiveBytes: octets,
      archiveGo: Math.round((octets / 1e9) * 100) / 100,
      failed: echecs.length,
    },
    null,
    1,
  ),
);
