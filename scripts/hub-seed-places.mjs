#!/usr/bin/env node
/**
 * Exporte les points de libellé des pays vers le dossier de données du hub.
 *
 * Une entreprise dont on connaît le pays mais aucune coordonnée doit pouvoir
 * être posée sur le globe : son pays a un point de libellé dans le pack Natural
 * Earth déjà versionné pour le globe (domaine public). Ce script est un pont,
 * pas une dépendance : il écrit `places/countries.json` une fois, et le hub ne
 * relit ensuite que ce fichier de données.
 *
 * Aucun pays n'est écrit à la main ici : la liste sort du pack, avec son ISO2.
 *
 *   node scripts/hub-seed-places.mjs
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { geometryOf } from '../src/data/adminBoundaries.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = resolve(
  process.env.HUB_DATA_DIR || process.env.SEXTANT_HUB_DIR || 'D:/sextant-hub',
);
const PACK = join(ROOT, 'src/data/local_data/natural_earth/countries.json');

const pack = JSON.parse(readFileSync(PACK, 'utf8'));
/* Un même ISO2 peut couvrir plusieurs entités du pack (la France et
 * Clipperton, l'Australie et les îles Ashmore) : on garde la plus grande, sinon
 * la métropole perdrait contre un îlot du Pacifique. */
const best = new Map();
for (const feature of pack.features || []) {
  if (!feature.iso2) continue;
  const geometry = geometryOf({ feature, decimals: pack.meta.decimals });
  const label = geometry?.label;
  if (!label || !Number.isFinite(label.lat) || !Number.isFinite(label.lon)) continue;
  if (Math.abs(label.lat) > 90 || Math.abs(label.lon) > 180) continue;
  const iso2 = String(feature.iso2).toUpperCase();
  const areaKm2 = Number(geometry.areaKm2) || 0;
  const previous = best.get(iso2);
  if (previous && previous.areaKm2 >= areaKm2) continue;
  best.set(iso2, {
    iso2,
    name: feature.name,
    lat: label.lat,
    lon: label.lon,
    areaKm2: Math.round(areaKm2),
  });
}
const countries = [...best.values()].sort((a, b) => a.iso2.localeCompare(b.iso2));

const file = join(DATA_DIR, 'places', 'countries.json');
mkdirSync(dirname(file), { recursive: true });
writeFileSync(
  file,
  `${JSON.stringify(
    {
      schemaVersion: 1,
      builtAt: new Date().toISOString(),
      source: pack.meta.source,
      url: pack.meta.url,
      licence: pack.meta.license,
      script: 'scripts/hub-seed-places.mjs',
      countries,
    },
    null,
    1,
  )}\n`,
);
console.log(`${countries.length} pays → ${file}`);
