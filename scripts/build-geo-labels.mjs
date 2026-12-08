// Génère la table compacte des points d'étiquette géographiques.
//
// Le Worker publié dessine des pays et des provinces : il a besoin d'une
// position par unité, pas d'un polygone de 900 Ko. Cette table est dérivée des
// packs Natural Earth déjà embarqués (`src/data/local_data/natural_earth/`),
// qui sont du domaine public et versionnés : aucune coordonnée n'est saisie à
// la main, et une unité sans étiquette publiée prend le centre de la bbox de sa
// plus grande partie — la même convention que `geometryOf` côté client.
//
//   node scripts/build-geo-labels.mjs            # écrit server/site/api/geo-labels.json
//   node scripts/build-geo-labels.mjs --check    # compare sans écrire (CI)
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeRing } from '../src/data/adminBoundaries.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PACKS = join(ROOT, 'src/data/local_data/natural_earth');
const OUTPUT = join(ROOT, 'server/site/api/geo-labels.json');
/** Seuls ces pays ont une maille administrative dans la table livrée. */
const ADMIN1_COUNTRIES = Object.freeze(['CA']);

const readPack = (name) =>
  JSON.parse(readFileSync(join(PACKS, `${name}.json`), 'utf8'));

/** Bbox d'un anneau décodé, en degrés. */
function ringBbox(ring) {
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const [lon, lat] of ring) {
    if (lon < west) west = lon;
    if (lon > east) east = lon;
    if (lat < south) south = lat;
    if (lat > north) north = lat;
  }
  return { west, south, east, north, area: (east - west) * (north - south) };
}

/**
 * Point d'étiquette d'une unité : l'étiquette publiée quand le pack en porte
 * une, sinon le centre de la bbox de la plus grande partie. Prendre la plus
 * grande partie évite qu'un territoire d'outre-mer ne déplace la métropole.
 */
export function anchorOf(feature, decimals) {
  if (Array.isArray(feature?.label) && feature.label.length >= 2) {
    const [lon, lat] = feature.label.map(Number);
    if (Number.isFinite(lon) && Number.isFinite(lat)) return { lon, lat };
  }
  let best = null;
  for (const polygons of feature?.polygons || []) {
    const outer = Array.isArray(polygons?.[0])
      ? decodeRing(polygons[0], decimals)
      : null;
    if (!outer || outer.length < 3) continue;
    const box = ringBbox(outer);
    if (!Number.isFinite(box.area)) continue;
    if (!best || box.area > best.area) best = box;
  }
  if (!best) return null;
  const round = (value) => Math.round(value * 1000) / 1000;
  return {
    lon: round((best.west + best.east) / 2),
    lat: round((best.south + best.north) / 2),
    area: best.area,
  };
}

function buildCountries() {
  const pack = readPack('countries');
  const decimals = Number(pack.meta?.decimals) || 3;
  const rows = [];
  for (const feature of pack.features || []) {
    const iso2 = String(feature?.iso2 || '').toUpperCase();
    const iso3 = String(feature?.iso || '').toUpperCase();
    if (!/^[A-Z]{2}$/.test(iso2) || !/^[A-Z]{3}$/.test(iso3)) continue;
    // Un micro-territoire porte ses propres décimales (`d`), comme le lit
    // `geometryOf` côté client : sans ça son anneau décodé sort du monde.
    const anchor = anchorOf(feature, Number(feature.d) || decimals);
    if (!anchor) continue;
    rows.push({
      iso2,
      iso3,
      name: String(feature.name || feature.country || iso3),
      lat: anchor.lat,
      lon: anchor.lon,
      area: anchor.area,
    });
  }
  // Un code pays apparaît plusieurs fois dans le pack (la métropole et ses
  // dépendances, par exemple la France et Clipperton) : la plus grande unité
  // est le pays, les autres ne doivent pas déplacer son étiquette.
  const unique = new Map();
  for (const row of rows) {
    const current = unique.get(row.iso2);
    if (!current || row.area > current.area) unique.set(row.iso2, row);
  }
  return [...unique.values()]
    .map(({ area, ...row }) => row)
    .sort((a, b) => a.iso2.localeCompare(b.iso2));
}

function buildAdmin1(countries) {
  const pack = readPack('states_provinces');
  const decimals = Number(pack.meta?.decimals) || 3;
  const wanted = new Set(ADMIN1_COUNTRIES);
  const table = {};
  for (const feature of pack.features || []) {
    const iso2 = String(feature?.iso2 || '').toUpperCase();
    if (!wanted.has(iso2)) continue;
    const anchor = anchorOf(feature, Number(feature.d) || decimals);
    if (!anchor) continue;
    table[iso2] ||= [];
    table[iso2].push({
      name: String(feature.name || ''),
      code: String(feature.iso || ''),
      type: String(feature.type || ''),
      lat: anchor.lat,
      lon: anchor.lon,
    });
  }
  for (const iso2 of Object.keys(table))
    table[iso2].sort((a, b) => a.name.localeCompare(b.name));
  return Object.fromEntries(
    Object.entries(table).sort(([left], [right]) => left.localeCompare(right)),
  );
}

export function buildGeoLabels() {
  const countries = buildCountries();
  return {
    generated: 'natural-earth',
    note: 'Points d’étiquette seulement : la table ne porte aucune mesure.',
    source: {
      title: 'Natural Earth admin-0 countries / admin-1 states & provinces',
      license: 'Public domain (naturalearthdata.com)',
      packs: 'src/data/local_data/natural_earth/',
    },
    countries,
    admin1: buildAdmin1(countries),
  };
}

const [, , flag] = process.argv;
if (import.meta.url === `file://${process.argv[1]}`) {
  const built = `${JSON.stringify(buildGeoLabels(), null, 1)}\n`;
  if (flag === '--check') {
    // Comparaison sémantique : le fichier livré peut être reformaté par
    // prettier sans que sa table change.
    const current = JSON.parse(readFileSync(OUTPUT, 'utf8'));
    if (JSON.stringify(current) !== JSON.stringify(buildGeoLabels())) {
      console.error(
        'geo-labels.json ne correspond plus aux packs : relancer node scripts/build-geo-labels.mjs',
      );
      process.exit(1);
    }
    console.log('geo-labels.json est à jour');
  } else {
    writeFileSync(OUTPUT, built);
    console.log(
      `geo-labels.json écrit : ${built.split('\n').length - 1} lignes`,
    );
  }
}
