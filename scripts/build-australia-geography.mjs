#!/usr/bin/env node
/**
 * Australie — fabrique les paquets géographiques des quatre couches (États,
 * villes, mines, ports) à partir de sources déjà validées.
 *
 *   node scripts/build-australia-geography.mjs
 *
 * Ce que le script fait, et rien d'autre :
 *   - `states.json` : découpe le pack Natural Earth admin-1 déjà validé
 *     (`src/data/local_data/natural_earth/states_provinces.json`) sur
 *     `iso2 = AU`, garde les neuf unités du continent et de Tasmanie, calcule
 *     leur superficie sur la sphère et écrit leurs anneaux.
 *   - `cities.json` : lit le GeoJSON Natural Earth `populated_places_simple`
 *     à la révision épinglée (sha256 vérifié), filtre `adm0_a3 = AUS` et
 *     `pop_max >= 100 000`, et écrit les points réels avec leur population.
 *   - `mines.json` : lit le CSV USGS MRDS (137 Mo), filtre `country =
 *     Australia`, garde les sites qui publient latitude et longitude, et écrit
 *     le minerai (`commod1`), le type de gisement et l'État.
 *
 * Les ports ne sont pas dans un paquet : leur couche est une sélection lue à
 * la demande de la couche « Ports mondiaux » (`world-ports`), même jeu de
 * données, même lecteur.
 *
 * Aucune coordonnée n'est saisie à la main. Le script ne télécharge rien : les
 * fichiers bruts sont lus dans `.au-raw/` (non suivi par git).
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RAW = join(ROOT, '.au-raw');
const OUT = join(ROOT, 'src/data/local_data/australia');

/** Révision Natural Earth déjà validée par le dépôt. */
const NE_COMMIT = 'ca96624a56bd078437bca8184e78163e5039ad19';
const NE_BASE = `https://raw.githubusercontent.com/nvkelso/natural-earth-vector/${NE_COMMIT}/geojson`;
const PLACES_URL = `${NE_BASE}/ne_10m_populated_places_simple.geojson`;
/** sha256 du fichier publié à cette révision ; refus si le fichier diffère. */
const PLACES_SHA256 =
  'fd3fa867a320cbd5c5b6bb5bc550afeec2939fb2cef688e508007282a55ac42f';
const MRDS_URL = 'https://mrdata.usgs.gov/mrds/mrds.csv';

/** Seuil de population des villes, écrit dans la fiche. */
export const CITY_POPULATION_THRESHOLD = 100_000;

/**
 * Les neuf unités retenues, par leur nom Natural Earth, dans l'ordre de la
 * fiche : six États, le Territoire du Nord, le Territoire de la capitale et le
 * Territoire de la baie de Jervis. Les trois îles éloignées que le pack porte
 * aussi (Ashmore and Cartier, Lord Howe — pourtant codée AU-NSW — et
 * Macquarie) sont écartées : la fiche le dit.
 */
export const STATE_UNITS = Object.freeze([
  ['New South Wales', 'AU-NSW'],
  ['Victoria', 'AU-VIC'],
  ['Queensland', 'AU-QLD'],
  ['Western Australia', 'AU-WA'],
  ['South Australia', 'AU-SA'],
  ['Tasmania', 'AU-TAS'],
  ['Northern Territory', 'AU-NT'],
  ['Australian Capital Territory', 'AU-ACT'],
  ['Jervis Bay Territory', 'AU-JBT'],
]);
export const STATE_CODES = Object.freeze(STATE_UNITS.map(([, code]) => code));

const sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex');
const round = (value, decimals = 3) => Number(value.toFixed(decimals));

function readRaw(name, url) {
  const file = join(RAW, name);
  let buffer;
  try {
    buffer = readFileSync(file);
  } catch {
    throw new Error(
      `${name} absent de .au-raw/ : téléchargez ${url} dans .au-raw/${name}`,
    );
  }
  return buffer;
}

/** Aire sphérique d'un anneau [lon, lat] ouvert, en km². */
function ringAreaKm2(ring) {
  const R = 6371;
  let sum = 0;
  for (let i = 0; i < ring.length; i += 1) {
    const [lon1, lat1] = ring[i];
    const [lon2, lat2] = ring[(i + 1) % ring.length];
    sum +=
      ((lon2 - lon1) * Math.PI) /
      180 *
      (2 + Math.sin((lat1 * Math.PI) / 180) + Math.sin((lat2 * Math.PI) / 180));
  }
  return Math.abs((sum * R * R) / 2);
}

/** Décode un anneau du pack Natural Earth (entiers ×1000, deltas). */
function decodeRing(encoded, decimals = 3) {
  const factor = 10 ** decimals;
  const ring = [];
  let lon = 0;
  let lat = 0;
  for (let i = 0; i + 1 < encoded.length; i += 2) {
    lon += encoded[i];
    lat += encoded[i + 1];
    ring.push([round(lon / factor), round(lat / factor)]);
  }
  return ring;
}

function buildStates() {
  const pack = JSON.parse(
    readFileSync(
      join(ROOT, 'src/data/local_data/natural_earth/states_provinces.json'),
      'utf8',
    ),
  );
  // Jervis Bay n'a pas de code ISO : le filtre porte sur le pays, pas sur le
  // code de l'unité.
  const au = (pack.features || []).filter((feature) => feature.iso2 === 'AU');
  const kept = [];
  const dropped = [];
  const byName = new Map(STATE_UNITS);
  for (const feature of au) {
    const code = byName.get(feature.name);
    if (!code) {
      dropped.push({ name: feature.name, code: feature.iso, type: feature.type });
      continue;
    }
    // Tous les anneaux du pack sont fermés par un doublon : on les ouvre.
    const polygons = feature.polygons.map((poly) =>
      poly.map((rawRing) => {
        const ring = Array.isArray(rawRing[0])
          ? // Un anneau peut déjà être décodé ([lon, lat]) dans ce pack.
            rawRing
          : decodeRing(rawRing);
        const first = ring[0];
        const last = ring[ring.length - 1];
        return first[0] === last[0] && first[1] === last[1]
          ? ring.slice(0, -1)
          : ring;
      }),
    );
    let areaKm2 = 0;
    for (const [outer, ...holes] of polygons) {
      areaKm2 += ringAreaKm2(outer);
      for (const hole of holes) areaKm2 -= ringAreaKm2(hole);
    }
    // Le libellé Natural Earth du pack, quand il existe.
    const label =
      Array.isArray(feature.label) && feature.label.length === 2
        ? [round(feature.label[0]), round(feature.label[1])]
        : polygons[0][0][0];
    kept.push({
      name: feature.name,
      code,
      type: feature.type || null,
      areaKm2: Math.round(areaKm2),
      label: { lon: label[0], lat: label[1] },
      polygons,
    });
  }
  kept.sort((a, b) => STATE_CODES.indexOf(a.code) - STATE_CODES.indexOf(b.code));
  const totalKm2 = kept.reduce((sum, unit) => sum + unit.areaKm2, 0);
  const rings = kept.reduce(
    (sum, unit) => sum + unit.polygons.reduce((n, poly) => n + poly.length, 0),
    0,
  );
  const vertices = kept.reduce(
    (sum, unit) =>
      sum +
      unit.polygons.reduce(
        (n, poly) => n + poly.reduce((m, ring) => m + ring.length, 0),
        0,
      ),
    0,
  );
  writeFileSync(
    join(OUT, 'states.json'),
    `${JSON.stringify(
      {
        meta: {
          title: 'Australie — États et territoires, géométrie découpée',
          source: pack.meta?.source,
          url:
            pack.meta?.url ||
            `${NE_BASE}/ne_10m_admin_1_states_provinces.geojson`,
          commit: NE_COMMIT,
          license: pack.meta?.license,
          licence: 'Domaine public (Natural Earth)',
          buildScript: 'scripts/build-australia-geography.mjs',
          builtAt: new Date().toISOString(),
          filter: {
            rule: 'iso2 = AU, puis les neuf codes retenus',
            kept: kept.map((unit) => unit.code),
            dropped,
          },
          areaRule:
            'superficie calculée sur la sphère (R = 6371 km), anneaux extérieurs moins les trous, à partir des anneaux du pack',
          counts: { units: kept.length, rings, vertices, totalKm2 },
        },
        units: kept,
      },
      null,
      0,
    )}\n`,
  );
  return { units: kept.length, rings, vertices, totalKm2, dropped };
}

function buildCities() {
  const buffer = readRaw('places.geojson', PLACES_URL);
  const got = sha256(buffer);
  if (got !== PLACES_SHA256)
    throw new Error(`places.geojson: sha256 ${got}, attendu ${PLACES_SHA256}`);
  const geojson = JSON.parse(buffer.toString('utf8'));
  const places = [];
  let australian = 0;
  for (const feature of geojson.features || []) {
    const properties = feature.properties || {};
    if (properties.adm0_a3 !== 'AUS') continue;
    australian += 1;
    const population = Number(properties.pop_max);
    const [lon, lat] = feature.geometry?.coordinates || [];
    if (!Number.isFinite(population) || population < CITY_POPULATION_THRESHOLD)
      continue;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    places.push({
      name: String(properties.name || properties.nameascii || '').trim(),
      lat: round(lat),
      lon: round(lon),
      population,
    });
  }
  places.sort((a, b) => b.population - a.population);
  writeFileSync(
    join(OUT, 'cities.json'),
    `${JSON.stringify(
      {
        meta: {
          title: 'Australie — grandes villes, points réels',
          source: 'Natural Earth populated places (ne_10m_populated_places_simple)',
          url: PLACES_URL,
          sha256: PLACES_SHA256,
          commit: NE_COMMIT,
          licence: 'Domaine public (Natural Earth)',
          attribution: 'Natural Earth 1:10m populated places — domaine public',
          buildScript: 'scripts/build-australia-geography.mjs',
          builtAt: new Date().toISOString(),
          filter: {
            rule: `adm0_a3 = AUS et pop_max >= ${CITY_POPULATION_THRESHOLD}`,
            threshold: CITY_POPULATION_THRESHOLD,
            australianPlaces: australian,
            kept: places.length,
          },
          populationNote:
            'pop_max Natural Earth : population de l’agglomération, année d’estimation variable selon la ville ; ce n’est pas la population du conseil municipal',
        },
        places,
      },
      null,
      0,
    )}\n`,
  );
  return { kept: places.length, australian };
}

/** Petit lecteur CSV (guillemets, virgules et retours dans les champs). */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else quoted = false;
      } else field += char;
      continue;
    }
    if (char === '"') {
      quoted = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (char !== '\r') {
      field += char;
    }
  }
  if (field.length || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function buildMines() {
  const buffer = readRaw('mrds.csv', MRDS_URL);
  const rows = parseCsv(buffer.toString('utf8'));
  const header = rows[0];
  const at = (name) => header.indexOf(name);
  const columns = {
    id: at('dep_id'),
    name: at('site_name'),
    lat: at('latitude'),
    lon: at('longitude'),
    country: at('country'),
    state: at('state'),
    commodity: at('commod1'),
    deposit: at('dep_type'),
    url: at('url'),
  };
  for (const [key, index] of Object.entries(columns))
    if (index < 0) throw new Error(`MRDS: colonne ${key} absente`);
  const sites = [];
  let australian = 0;
  let noCoordinate = 0;
  const seen = new Set();
  for (const row of rows.slice(1)) {
    if (String(row[columns.country] || '').trim() !== 'Australia') continue;
    australian += 1;
    const lat = Number(row[columns.lat]);
    const lon = Number(row[columns.lon]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      noCoordinate += 1;
      continue;
    }
    const id = String(row[columns.id] || '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    sites.push({
      id,
      name: String(row[columns.name] || '').trim() || id,
      lat: round(lat),
      lon: round(lon),
      commodity: String(row[columns.commodity] || '').trim() || null,
      depositType: String(row[columns.deposit] || '').trim() || null,
      state: String(row[columns.state] || '').trim() || null,
    });
  }
  sites.sort((a, b) => a.name.localeCompare(b.name));
  writeFileSync(
    join(OUT, 'mines.json'),
    `${JSON.stringify(
      {
        meta: {
          title: 'Australie — mines et gisements, points réels (USGS MRDS)',
          source: 'USGS Mineral Resources Data System (MRDS)',
          url: MRDS_URL,
          sha256: sha256(buffer),
          bytes: buffer.length,
          licence: 'Domaine public américain (USGS)',
          attribution: 'USGS MRDS — domaine public américain',
          buildScript: 'scripts/build-australia-geography.mjs',
          builtAt: new Date().toISOString(),
          filter: {
            rule: 'country = Australia, latitude et longitude publiées',
            australianRows: australian,
            kept: sites.length,
            droppedWithoutCoordinate: noCoordinate,
          },
          coordinateNote:
            'latitude et longitude sont celles que MRDS publie : aucun point n’est dérivé',
        },
        sites,
      },
      null,
      0,
    )}\n`,
  );
  return { kept: sites.length, australian, noCoordinate };
}

mkdirSync(OUT, { recursive: true });
const states = buildStates();
const cities = buildCities();
const mines = buildMines();
console.log(
  JSON.stringify(
    {
      states: {
        units: states.units,
        rings: states.rings,
        vertices: states.vertices,
        totalKm2: states.totalKm2,
        dropped: states.dropped.map((unit) => unit.name),
      },
      cities,
      mines,
    },
    null,
    2,
  ),
);
