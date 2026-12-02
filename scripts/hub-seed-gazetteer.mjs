#!/usr/bin/env node
/**
 * Exporte un gazetteer mondial (nom de commune → point, avec son pays) vers le
 * dossier de données du hub.
 *
 * Une entreprise dont le registre porte une commune mais aucune coordonnée se
 * place au centre de cette commune. Le pack Natural Earth `populated_places`
 * du dépôt donne déjà 7 342 points, mais sans pays : on le recoupe ici avec les
 * polygones `countries` du même pack, par point-dans-polygone, pour qu'une
 * commune ne soit jamais confondue avec un homonyme d'un autre pays.
 *
 * Aucun nom n'est écrit à la main : tout sort des deux packs versionnés.
 * Les homonymes réellement ambigus (même pays, même nom, points distants) sont
 * écartés — mieux vaut aucun point qu'un point dans la mauvaise ville.
 *
 *   node scripts/hub-seed-gazetteer.mjs
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { geometryOf } from '../src/data/adminBoundaries.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = resolve(
  process.env.HUB_DATA_DIR || process.env.SEXTANT_HUB_DIR || 'D:/sextant-hub',
);
const PLACES_PACK = join(ROOT, 'src/data/local_data/natural_earth/populated_places.json');
const COUNTRIES_PACK = join(ROOT, 'src/data/local_data/natural_earth/countries.json');
const AMBIGUOUS_DEGREES = 0.2;

const fold = (value) =>
  String(value ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/(\p{Script=Latin})\p{M}+/gu, '$1')
    .normalize('NFKC')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim();

/** Ray casting on an open ring, outer rings only. */
function insideRing(lon, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi)
      inside = !inside;
  }
  return inside;
}

function contains(country, lon, lat) {
  const [west, south, east, north] = country.bbox;
  if (lat < south || lat > north) return false;
  const shifted = lon + 360 * Math.round((west + east) / 2 / 360);
  if (shifted < west || shifted > east) return false;
  return country.polygons.some(([outer]) =>
    insideRing(lon, lat, outer) || insideRing(lon + 360, lat, outer) || insideRing(lon - 360, lat, outer),
  );
}

const countryPack = JSON.parse(readFileSync(COUNTRIES_PACK, 'utf8'));
const countries = [];
for (const feature of countryPack.features || []) {
  if (!feature.iso2) continue;
  const geometry = geometryOf({ feature, decimals: countryPack.meta.decimals });
  if (!geometry?.polygons?.length) continue;
  countries.push({
    iso2: String(feature.iso2).toUpperCase(),
    name: feature.name,
    polygons: geometry.polygons,
    bbox: geometry.bbox,
    areaKm2: Number(geometry.areaKm2) || 0,
  });
}

const placesPack = JSON.parse(readFileSync(PLACES_PACK, 'utf8'));
const byKey = new Map();
let unresolved = 0;
for (const entry of placesPack.places || []) {
  const [name, lat, lon, , rank] = entry;
  if (!name || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
  const candidates = countries.filter((country) => contains(country, lon, lat));
  if (!candidates.length) {
    unresolved += 1;
    continue;
  }
  // Le plus grand pays qui contient le point est le souverain : une enclave
  // minuscule dans un polygone simplifié ne doit pas capturer Paris.
  const country = candidates.sort((a, b) => b.areaKm2 - a.areaKm2)[0];
  const key = `${country.iso2}|${fold(name)}`;
  const place = { country: country.iso2, name: String(name), lat, lon, rank: Number(rank) || 0 };
  const previous = byKey.get(key);
  if (!previous) {
    byKey.set(key, { place, candidates: [place] });
    continue;
  }
  previous.candidates.push(place);
  if (place.rank > previous.place.rank) previous.place = place;
}

const places = [];
let ambiguous = 0;
for (const { place, candidates } of byKey.values()) {
  const apart = candidates.some(
    (other) =>
      Math.abs(other.lat - place.lat) > AMBIGUOUS_DEGREES ||
      Math.abs(other.lon - place.lon) > AMBIGUOUS_DEGREES,
  );
  if (apart) {
    ambiguous += 1;
    continue;
  }
  places.push(place);
}
places.sort((a, b) => b.rank - a.rank || a.name.localeCompare(b.name));

const file = join(DATA_DIR, 'places', 'gazetteer.json');
mkdirSync(dirname(file), { recursive: true });
writeFileSync(
  file,
  `${JSON.stringify(
    {
      schemaVersion: 1,
      builtAt: new Date().toISOString(),
      source: placesPack.meta?.source || 'ne_10m_populated_places_simple',
      countriesSource: countryPack.meta?.source || 'ne_10m_admin_0_countries',
      url: placesPack.meta?.url || null,
      licence: placesPack.meta?.license || null,
      script: 'scripts/hub-seed-gazetteer.mjs',
      places,
    },
    null,
    1,
  )}\n`,
);
console.log(
  `${places.length} communes dans ${new Set(places.map((p) => p.country)).size} pays → ${file} ` +
    `(${ambiguous} homonymes ambigus écartés, ${unresolved} points hors polygone)`,
);
