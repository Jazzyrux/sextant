import fs from 'node:fs';
import path from 'node:path';
import { discoverFromCatalog } from './administrativeDivisions.js';
import { loadCommuneIndex, pointsFromOfficialPlaces } from './communeIndex.js';
import { layerMetrics, normalizeLayerPoint } from './layerItems.js';
import { mcpDatasetRecords } from './mcpDataRead.js';
import { withFileLock } from './stateLock.js';
import { finite } from '../../shared/numbers.js';

/**
 * Country macro integration — the "constructeur-connecteur" role, for real.
 *
 * A country integration team hands this module a candidate it discovered on its
 * own (CKAN resource, GeoJSON endpoint, CSV export, data portal). The connector
 * is generic on purpose: it sniffs the format, finds the coordinate columns and
 * the statistical column in the file's own header, and writes points for the
 * country. Nothing is hard-coded per country and no value is invented:
 *
 *  - a row without coordinates is dropped;
 *  - a row without a detected statistical column keeps its label and position
 *    but no figure, so the map never shows a fabricated population;
 *  - every point carries the dataset URL, its licence and the field names that
 *    were detected, so a reader can check what the agent read.
 *
 * Snapshots live under `.gev/macro/countries/<CC>.json`, one file per country,
 * and are served by `/api/macro/countries/points` to the Macro layer.
 */

export const COUNTRY_MACRO_VERSION = 1;
export const COUNTRY_MACRO_MAX_POINTS = 4000;
// A country file feeds the map on every layer load, so it has a budget: the
// crawl may read 75 000 datasets, but the layer must stay a readable file.
// The overflow is recorded as a truncation, never silently dropped.
export const COUNTRY_MACRO_MAX_TOTAL_POINTS = 60_000;
const MAX_DOWNLOAD_BYTES = 16 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 45_000;
const USER_AGENT = 'Sextant country integration army';

const POPULATION_KEYS = [
  'population',
  'pop',
  'pops',
  'total_population',
  'population_totale',
  'pop_totale',
  'ptot',
  'p_tot',
  'tot_pop',
  'totalpop',
  'habitans',
  'habitants',
  'inhabitants',
  'bevoelkerung',
  'bevölkerung',
  'einwohner',
  'poblacion',
  'población',
  'populacao',
  'população',
  'popolazione',
  'popolazioni',
  'bevolking',
  'befolkning',
  'folkmangd',
  'väkiluku',
  'asukkaat',
  'populatie',
  'populacja',
  'obyvatel',
  'nepesseg',
  'nüfus',
  'nufus',
  'nufūs',
  'sokhndân',
  'sokhndan',
];

const POPULATION_SUFFIXES = ['_population', '_pop', '_tot', '_total', '_2020', '_2021', '_2022', '_2023', '_2024'];
const NAME_KEYS = [
  'name',
  'nom',
  'nombre',
  'nome',
  'label',
  'title',
  'libelle',
  'libellé',
  'denominazione',
  'gemeinde',
  'commune',
  'municipality',
  'municipio',
  'municipality_name',
  'city',
  'ville',
  'county',
  'district',
  'province',
  'region',
  'localite',
  'localité',
  'ort',
  'plaats',
  'plaatsnaam',
  'bezeichnung',
  'nom_commune',
  'nom_com',
  'geonames',
  'naam',
];
const LAT_KEYS = [
  'lat',
  'latitude',
  'latitud',
  'lat_deg',
  'latitude_deg',
  'breite',
  'breitengrad',
  'y',
  'ycoord',
  'y_coord',
  'coord_y',
  'gps_lat',
  'geo_lat',
];
const LON_KEYS = [
  'lon',
  'lng',
  'long',
  'longitude',
  'longitud',
  'lon_deg',
  'longitude_deg',
  'laenge',
  'länge',
  'x',
  'xcoord',
  'x_coord',
  'coord_x',
  'gps_lon',
  'gps_lng',
  'geo_lon',
];

function countryMacroDir() {
  const configured = process.env.GEV_MACRO_COUNTRIES_DIR;
  if (configured && configured.trim())
    return path.resolve(process.cwd(), configured.trim());
  const base = process.env.GEV_MACRO_DIR
    ? path.resolve(process.cwd(), process.env.GEV_MACRO_DIR.trim())
    : path.resolve(process.cwd(), '.gev', 'macro');
  return path.join(base, 'countries');
}

function countryFile(code) {
  return path.join(countryMacroDir(), `${String(code).toUpperCase()}.json`);
}

function normalize(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}

function clean(value) {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

function pickKey(columns, synonyms, suffixes = []) {
  const normalized = columns.map((column) => [column, normalize(column)]);
  for (const synonym of synonyms) {
    const hit = normalized.find(([, key]) => key === synonym);
    if (hit) return hit[0];
  }
  for (const [column, key] of normalized) {
    if (suffixes.some((suffix) => key.endsWith(suffix))) return column;
  }
  return null;
}

function privateHost(hostname) {
  const host = String(hostname || '').toLowerCase();
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.local')) return true;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    const [a, b] = host.split('.').map(Number);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
  }
  if (host === '::1' || host.startsWith('[')) return true;
  return false;
}

async function fetchText(url, fetchImpl) {
  if (typeof fetchImpl !== 'function')
    throw new TypeError('A fetch implementation is required');
  let target;
  try {
    target = new URL(String(url));
  } catch {
    throw new Error('Endpoint illisible');
  }
  if (!/^https?:$/.test(target.protocol))
    throw new Error('Seuls http(s) sont acceptés');
  if (privateHost(target.hostname))
    throw new Error('Adresse non publique refusée');
  const response = await fetchImpl(target.href, {
    headers: { Accept: '*/*', 'User-Agent': USER_AGENT },
    redirect: 'follow',
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const declared = Number(response.headers?.get?.('content-length'));
  if (Number.isFinite(declared) && declared > MAX_DOWNLOAD_BYTES)
    throw new Error('Fichier trop volumineux');
  const body = await response.text();
  if (body.length > MAX_DOWNLOAD_BYTES)
    throw new Error('Fichier au-delà du plafond');
  return body;
}

/**
 * A CKAN dataset page is not a file. Derive the package id and ask the portal's
 * own API for its resources, so the team reads a CSV or GeoJSON the publisher
 * linked instead of failing on an HTML page.
 */
function ckanPackageUrl(endpoint) {
  try {
    const url = new URL(String(endpoint));
    const match = url.pathname.match(/\/dataset\/([^/]+)/);
    if (!match) return null;
    return `${url.origin}/api/3/action/package_show?id=${encodeURIComponent(
      decodeURIComponent(match[1]),
    )}`;
  } catch {
    return null;
  }
}

/** A CKAN datastore resource is not a file: its rows come from the portal API. */
function datastoreUrlFor(resourceUrl, origin) {
  try {
    const url = new URL(String(resourceUrl));
    const match = url.pathname.match(/\/resource\/([0-9a-f-]{8,})/i);
    if (!match) return null;
    return `${url.origin || origin}/api/3/action/datastore_search?resource_id=${
      match[1]
    }&limit=1000`;
  } catch {
    return null;
  }
}

/** data.gouv.fr publishes its resources through its own API. */
function dataGouvApiUrl(endpoint) {
  try {
    const url = new URL(String(endpoint));
    if (!/data\.gouv\.fr$/i.test(url.hostname)) return null;
    const match = url.pathname.match(/\/datasets\/([^/]+)/);
    return match
      ? `https://www.data.gouv.fr/api/1/datasets/${match[1]}/`
      : null;
  } catch {
    return null;
  }
}

async function resolveDatasetUrls(endpoint, fetchImpl) {
  const urls = [];
  const api = ckanPackageUrl(endpoint);
  if (api) {
    try {
      const payload = JSON.parse(await fetchText(api, fetchImpl));
      const origin = new URL(api).origin;
      for (const resource of payload?.result?.resources || []) {
        const format = String(resource.format || '').toUpperCase();
        const url = String(resource.url || '');
        if (/^(CSV|TSV|JSON|GEOJSON|JSON-STAT)$/.test(format) && /^https?:/i.test(url))
          urls.push(url);
        // Rows served by the datastore even when no file is published.
        if (resource.datastore_active && resource.id)
          urls.push(
            `${origin}/api/3/action/datastore_search?resource_id=${
              resource.id
            }&limit=1000`,
          );
      }
    } catch {
      // A portal that refuses package_show is still worth a direct read.
    }
  }
  const dataGouv = dataGouvApiUrl(endpoint);
  if (dataGouv) {
    try {
      const payload = JSON.parse(await fetchText(dataGouv, fetchImpl));
      for (const resource of (payload?.resources || []).slice(0, 6)) {
        const format = String(resource.format || '').toUpperCase();
        if (!/^(CSV|JSON|GEOJSON)$/.test(format)) continue;
        if (resource.url) urls.push(resource.url);
        else if (resource.id)
          urls.push(`https://www.data.gouv.fr/api/1/datasets/r/${resource.id}`);
      }
    } catch {
      // Same: fall back to the page itself.
    }
  }
  const datastore = datastoreUrlFor(endpoint);
  if (datastore) urls.push(datastore);
  // PxStat publishes the same cube as CSV or JSON-stat; the latter needs no
  // delimiter guess and carries the dimension labels the join relies on.
  try {
    const url = new URL(String(endpoint));
    if (/\/CSV\//i.test(url.pathname))
      urls.push(url.href.replace(/\/CSV\//i, '/JSON-stat/'));
  } catch {
    // A malformed endpoint is reported by the read itself.
  }
  urls.push(endpoint);
  return [...new Set(urls)].slice(0, 6);
}

/** RFC 4180-ish CSV rows; handles quoted fields and embedded newlines. */
export function parseCsv(text, delimiter) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 1;
        } else quoted = false;
      } else field += char;
      continue;
    }
    if (char === '"') {
      quoted = true;
      continue;
    }
    if (char === delimiter) {
      row.push(field);
      field = '';
      continue;
    }
    if (char === '\n' || char === '\r') {
      if (char === '\r' && text[index + 1] === '\n') index += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      continue;
    }
    field += char;
  }
  if (field.length || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((entry) => entry.some((value) => value.trim() !== ''));
}

export function sniffDelimiter(text) {
  const header = text.slice(0, 4000).split(/\r?\n/)[0] || '';
  const counts = [
    [',', (header.match(/,/g) || []).length],
    [';', (header.match(/;/g) || []).length],
    ['\t', (header.match(/\t/g) || []).length],
    ['|', (header.match(/\|/g) || []).length],
  ].sort((left, right) => right[1] - left[1]);
  return counts[0][1] > 0 ? counts[0][0] : ',';
}

const GEO_OBJECT_KEYS = [
  'location',
  'point',
  'the_geom',
  'geom',
  'geometry',
  'geocoded_column',
  'geolocation',
  'coordinates',
  'position',
  // OpenDataSoft exposes a lat/lon pair under this field name.
  'geo_point_2d',
  'geo_shape',
  'geom_point',
];

/** Socrata, Elasticsearch and WKT geometries in one value. */
export function coordinateFromValue(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') {
    const text = value.trim();
    const wkt = /POINT\s*\(\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s*\)/i.exec(
      text,
    );
    if (wkt) return { lon: Number(wkt[1]), lat: Number(wkt[2]) };
    const pair = /^(-?\d+(?:\.\d+)?)\s*[,;]\s*(-?\d+(?:\.\d+)?)$/.exec(
      text,
    );
    if (pair) {
      const first = Number(pair[1]);
      const second = Number(pair[2]);
      if (Math.abs(first) <= 90 && Math.abs(second) <= 180)
        return { lat: first, lon: second };
      return { lat: second, lon: first };
    }
    return null;
  }
  if (typeof value !== 'object') return null;
  const latitude = finite(value.latitude ?? value.lat ?? value.y);
  const longitude = finite(value.longitude ?? value.lon ?? value.lng ?? value.x);
  if (latitude !== null && longitude !== null)
    return { lat: latitude, lon: longitude };
  if (Array.isArray(value.coordinates) && value.coordinates.length >= 2) {
    const lon = finite(value.coordinates[0]);
    const lat = finite(value.coordinates[1]);
    if (lat !== null && lon !== null) return { lat, lon };
  }
  if (value.geometry) return coordinateFromValue(value.geometry);
  return null;
}

function nestedCoordinate(row) {
  for (const key of GEO_OBJECT_KEYS) {
    if (!(key in row)) continue;
    const coordinate = coordinateFromValue(row[key]);
    if (coordinate) return coordinate;
  }
  return null;
}

export function pointsFromRecords(rows, meta, gazetteer = null) {
  if (!rows.length) return { points: [], fields: {} };
  const columns = Object.keys(rows[0]);
  const latKey = pickKey(columns, LAT_KEYS);
  const lonKey = pickKey(columns, LON_KEYS);
  const populationKey = pickKey(columns, POPULATION_KEYS, POPULATION_SUFFIXES);
  const nameKey = pickKey(columns, NAME_KEYS);
  const nested = nestedCoordinate(rows[0]);
  const joinByGazetteer = (!latKey || !lonKey) && !nested;
  if (joinByGazetteer && !(gazetteer && nameKey))
    return {
      points: [],
      fields: {},
      reason: 'Aucune colonne de coordonnées détectée',
    };
  const points = [];
  const seen = new Set();
  let joined = 0;
  for (const row of rows) {
    if (points.length >= COUNTRY_MACRO_MAX_POINTS) break;
    const geo = joinByGazetteer ? null : nestedCoordinate(row);
    let lat = geo ? geo.lat : joinByGazetteer ? null : finite(row[latKey]);
    let lon = geo ? geo.lon : joinByGazetteer ? null : finite(row[lonKey]);
    let positionBasis = geo
      ? 'geojson-or-geo-column'
      : `dataset-columns:${latKey},${lonKey}`;
    const name =
      (nameKey ? clean(row[nameKey]) : '') ||
      (lat !== null && lon !== null
        ? `${lat.toFixed(3)}, ${lon.toFixed(3)}`
        : '');
    if (joinByGazetteer) {
      const match = gazetteerMatch(gazetteer, name);
      if (!match) continue;
      lat = match.lat;
      lon = match.lon;
      positionBasis = `gazetteer:${match.source}`;
      joined += 1;
    }
    if (lat === null || lon === null) continue;
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) continue;
    // One point per place: a table repeating a province on every row must not
    // flood the globe with copies of the same coordinate.
    const pointKey = name
      ? `${normalize(name)}:${lat.toFixed(3)},${lon.toFixed(3)}`
      : `${lat.toFixed(3)},${lon.toFixed(3)}`;
    if (seen.has(pointKey)) continue;
    seen.add(pointKey);
    const population = populationKey ? finite(row[populationKey]) : null;
    points.push({
      id: `${meta.id}:${points.length}`,
      country: meta.country,
      name: name.slice(0, 160),
      lat,
      lon,
      population:
        population !== null && population >= 0 ? population : null,
      granularity: meta.granularity,
      populationBasis: population !== null ? `dataset:${meta.id}` : 'none',
      positionBasis,
      source: meta.source,
      licence: meta.licence || null,
      dataset: meta.title || meta.id,
    });
  }
  return {
    points,
    joined,
    fields: {
      lat: joinByGazetteer ? 'gazetteer' : nested ? 'géo' : latKey,
      lon: joinByGazetteer ? 'gazetteer' : nested ? 'géo' : lonKey,
      population: populationKey,
      name: nameKey,
    },
  };
}

/**
 * A company register is not a map layer: it carries companies, not points.
 *
 * `pointsFromRecords` is right to refuse a table without coordinates — a map
 * point with an invented position is worse than no point. But that same
 * verdict was parking every national register as `needs-connector`, because a
 * register never has coordinates to give. A row that names a company and
 * carries its official identifier is integrable as it stands, so it is
 * accepted as a registry line instead of being dropped.
 */
// A company has its own names; a municipality's "nom" is not one of them.
const REGISTRY_NAME_KEYS = [
  'nom_complet',
  'raison_sociale',
  'denomination',
  'denominación',
  'denomination_sociale',
  'company_name',
  'legal_name',
  'business_name',
  'trading_name',
  'nome_empresarial',
  'razon_social',
  ...NAME_KEYS,
];

const REGISTRY_ID_KEYS = [
  'siren',
  'siret',
  'siren_siret',
  'company_id',
  'company_number',
  'companynumber',
  'company_registration_number',
  'registration_number',
  'numero',
  'numéro',
  'crn',
  'kvk',
  'nif',
  'cui',
  'cif',
  'abn',
  'acn',
  'orgnr',
  'org_number',
  'vat',
  'vat_number',
  'lei',
  'id',
];

/** Rows a register gives, or null when the table is not one. */
export function registryFromRecords(rows) {
  const list = Array.isArray(rows) ? rows : [];
  if (!list.length) return null;
  const columns = Object.keys(list[0] || {});
  const nameKey = pickKey(columns, REGISTRY_NAME_KEYS);
  const idKey = pickKey(columns, REGISTRY_ID_KEYS);
  if (!nameKey || !idKey) return null;
  const seen = new Set();
  let kept = 0;
  for (const row of list) {
    const name = clean(row[nameKey]);
    const id = clean(row[idKey]);
    if (!name || !id) continue;
    // One line per company: a register repeating an identifier is one company.
    const key = normalize(id);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    kept += 1;
  }
  if (!kept) return null;
  return { rows: kept, read: list.length, fields: { id: idKey, name: nameKey } };
}

/** Where a register line says it is, in the vocabulary portal APIs share. */
const PLACE_CODE_KEYS = [
  'commune',
  'code_commune',
  'code_insee',
  'insee',
  'insee_com',
  'city_code',
  'municipality_code',
  'municipio_code',
  'lau',
  'lau2',
  'code_postal',
  'postal_code',
  'postcode',
  'zip',
  'zipcode',
];

const PLACE_NAME_KEYS = [
  'libelle_commune',
  'commune_name',
  'nom_commune',
  'city',
  'ville',
  'town',
  'municipality',
  'municipio',
  'gemeente',
  'gemeinde',
  'localite',
  'locality',
  'lieu',
  'place',
  'plaats',
  ...NAME_KEYS,
];

/** Registers nest their address under one of these keys (a company's seat). */
const GEO_CONTAINER_KEYS = [
  'siege',
  'seat',
  'headquarters',
  'etablissement',
  'etablissements',
  'matching_etablissements',
  'address',
  'adresse',
  'location',
  'geo',
  'geolocation',
  'coordonnees',
  'coordinates',
  'position',
  'geometry',
  'point',
  'centroid',
  'centre',
  'center',
];

/**
 * A company row carries `latitude`/`longitude`, a `coordonnees` pair or a
 * nested seat object; the shape differs per portal, the meaning does not.
 * Only real coordinates are read — nothing is derived from a postal code.
 */
function coordinateInRecord(record, depth = 0) {
  if (!record || typeof record !== 'object' || depth > 3) return null;
  if (Array.isArray(record)) {
    for (const entry of record.slice(0, 5)) {
      const found = coordinateInRecord(entry, depth + 1);
      if (found) return found;
    }
    return null;
  }
  const direct = coordinateFromValue(record);
  if (direct) return direct;
  for (const key of GEO_CONTAINER_KEYS) {
    if (!(key in record)) continue;
    const value = record[key];
    // `coordonnees: "48.83,2.26"` is one value, not one object.
    if (typeof value === 'string') {
      const found = coordinateFromValue(value);
      if (found) return found;
      continue;
    }
    const found = coordinateInRecord(value, depth + 1);
    if (found) return found;
  }
  return null;
}

/**
 * The place a register line names. `commune` is an INSEE code in France and a
 * place name elsewhere, so the value decides: digits identify, words name.
 */
function placeOf(record) {
  const containers = [
    record,
    record?.siege,
    record?.seat,
    record?.adresse,
    record?.address,
    record?.etablissement,
    record?.location,
  ].filter(
    (entry) => entry && typeof entry === 'object' && !Array.isArray(entry),
  );
  for (const container of containers) {
    const columns = Object.keys(container);
    const codeKey = pickKey(columns, PLACE_CODE_KEYS);
    const nameKey = pickKey(columns, PLACE_NAME_KEYS);
    const codeValue = codeKey ? clean(container[codeKey]) : '';
    const nameValue = nameKey ? clean(container[nameKey]) : '';
    // A code starts with a digit (92040, 92130, 75056); a name never does.
    const code = /^\d[\dA-Za-z]{1,9}$/.test(codeValue) ? codeValue : '';
    const name = nameValue || (code ? '' : codeValue);
    if (!code && !name) continue;
    return {
      key: code ? `code:${code.toUpperCase()}` : `name:${normalize(name)}`,
      name: name || code,
      code: code || null,
    };
  }
  return null;
}

/**
 * A register becomes a layer.
 *
 * The rows name companies and publish, per row, either coordinates or a
 * commune. Companies of the same commune are **one** point carrying their
 * count, exactly like a census table becomes one population point per commune:
 * same shape, same layer, different metric. A row that can be located neither
 * by its own coordinates nor by its place name is counted as `unplaced` and is
 * not drawn — an invented position is worse than a missing one.
 */
export function pointsFromRegister(
  rows,
  meta = {},
  { gazetteer = null, maxPoints = COUNTRY_MACRO_MAX_POINTS } = {},
) {
  const list = Array.isArray(rows) ? rows : [];
  const metric = String(meta.metric || 'companies');
  const empty = {
    points: [],
    placed: 0,
    unplaced: 0,
    groups: 0,
    metric,
    fields: {},
  };
  if (!list.length) return empty;
  const columns = Object.keys(list[0] || {});
  const nameKey = pickKey(columns, REGISTRY_NAME_KEYS);
  const idKey = pickKey(columns, REGISTRY_ID_KEYS);
  const entries = list.map((row, index) => {
    const coordinate = coordinateInRecord(row);
    const place = placeOf(row);
    const company = nameKey ? clean(row[nameKey]) : '';
    const name = place?.name || company;
    return {
      key:
        place?.key ||
        (coordinate
          ? `geo:${coordinate.lat.toFixed(3)},${coordinate.lon.toFixed(3)}`
          : `row:${index}`),
      name,
      company,
      lat: coordinate?.lat ?? null,
      lon: coordinate?.lon ?? null,
      basis: coordinate ? 'dataset:coordinates' : null,
    };
  });
  // Only the rows that named a place need the catalogue, and only when their
  // own coordinates were missing.
  const needsCatalogue = entries.some(
    (entry) => entry.lat === null && !entry.key.startsWith('row:'),
  );
  if (needsCatalogue && gazetteer && typeof gazetteer.get === 'function') {
    for (const entry of entries) {
      if (entry.lat !== null && entry.lon !== null) continue;
      const match = gazetteerMatch(gazetteer, entry.name);
      if (!match) continue;
      entry.lat = match.lat;
      entry.lon = match.lon;
      entry.basis = `gazetteer:${match.source}`;
    }
  }
  const groups = new Map();
  for (const entry of entries) {
    const group =
      groups.get(entry.key) ||
      (groups.set(entry.key, {
        name: entry.name,
        lat: 0,
        lon: 0,
        count: 0,
        positioned: 0,
        basis: null,
        samples: [],
      }),
      groups.get(entry.key));
    group.count += 1;
    if (!group.name && entry.name) group.name = entry.name;
    if (entry.lat !== null && entry.lon !== null) {
      group.lat += entry.lat;
      group.lon += entry.lon;
      group.positioned += 1;
      group.basis = group.basis || entry.basis;
    }
    if (group.samples.length < 3 && entry.company) group.samples.push(entry.company);
  }
  const points = [];
  let placed = 0;
  let unplaced = 0;
  for (const group of groups.values()) {
    if (!group.positioned || points.length >= maxPoints) {
      unplaced += group.count;
      continue;
    }
    placed += group.count;
    points.push({
      id: `${meta.id || 'register'}:place:${points.length}`,
      country: meta.country,
      name: String(group.name || 'Sans nom').slice(0, 160),
      lat: Number((group.lat / group.positioned).toFixed(6)),
      lon: Number((group.lon / group.positioned).toFixed(6)),
      metric,
      value: group.count,
      population: null,
      granularity:
        group.count === 1 && group.positioned === 1 ? 'establishment' : 'place',
      positionBasis:
        group.basis ||
        (group.positioned > 1 ? 'rows-mean' : 'dataset:coordinates'),
      source: meta.source || 'register',
      licence: meta.licence || null,
      dataset: meta.title || meta.id || 'register',
      kind: 'register',
      samples: group.samples,
    });
  }
  return {
    points: points.map(normalizeLayerPoint),
    placed,
    unplaced,
    groups: points.length,
    metric,
    fields: { id: idKey, name: nameKey },
  };
}

/** Read a register's rows, then its places, without guessing a position. */
async function locateRegister(records, meta, fetchImpl) {
  let located = pointsFromRegister(records, meta);
  if (!located.unplaced || located.placed) return located;
  try {
    const gazetteer = await loadGazetteer(meta.country, fetchImpl);
    if (gazetteer.size) located = pointsFromRegister(records, meta, { gazetteer });
  } catch {
    // A catalogue that cannot be read leaves the register unplaced, not moved.
  }
  return located;
}

/**
 * Name to coordinates for one country, from the repositories' own open
 * catalogues (Natural Earth populated places). A table published without
 * coordinates is joined by its own place names; an unmatched name is dropped,
 * never placed at an invented position.
 */
const GAZETTEER_CACHE = new Map();

async function loadGazetteer(country, fetchImpl) {
  // One parse per country per process: the catalogues are multi-megabyte and
  // several candidates of the same country are integrated in one cycle.
  if (GAZETTEER_CACHE.has(country)) return GAZETTEER_CACHE.get(country);
  const index = new Map();
  for (const level of ['state', 'department', 'city']) {
    try {
      const areas = await discoverFromCatalog(country, {
        level,
        limit: 200,
        fetchImpl,
      });
      for (const area of areas) {
        if (!Number.isFinite(area.lat) || !Number.isFinite(area.lon)) continue;
        const key = normalize(area.name);
        if (!key || index.has(key)) continue;
        index.set(key, {
          lat: area.lat,
          lon: area.lon,
          level,
          source: area.source || 'natural-earth',
        });
      }
    } catch {
      // A missing catalogue level must not abort the others.
    }
  }
  GAZETTEER_CACHE.set(country, index);
  return index;
}

/** "Allegheny County" also matches the gazetteer's "Allegheny". */
function gazetteerMatch(gazetteer, name) {
  if (!gazetteer || typeof gazetteer.get !== 'function') return null;
  const key = normalize(name);
  if (!key) return null;
  const direct = gazetteer.get(key);
  if (direct) return direct;
  const stripped = key.replace(
    /_(county|district|province|municipality|commune|city|parish|prefecture|department|region)$/,
    '',
  );
  if (stripped !== key && gazetteer.get(stripped)) return gazetteer.get(stripped);
  // Statistical cubes often write "Dunsilly A1" or "Co. Antrim": the first
  // token is what the gazetteer knows, only when it is unambiguous.
  const head = stripped.split('_')[0];
  if (head && head.length >= 4 && gazetteer.get(head)) return gazetteer.get(head);
  return null;
}

/** Lowest ring of any geometry, so polygons get their bounding-box centre. */
function geometryRing(geometry) {
  let coordinates = geometry?.coordinates;
  if (geometry?.type === 'Point') return [coordinates];
  while (
    Array.isArray(coordinates) &&
    Array.isArray(coordinates[0]) &&
    !Array.isArray(coordinates[0][0])
  )
    coordinates = coordinates[0];
  return Array.isArray(coordinates) ? coordinates : [];
}

function geometryCentroid(geometry) {
  const ring = geometryRing(geometry);
  let minLat = 90;
  let maxLat = -90;
  let minLon = 180;
  let maxLon = -180;
  let count = 0;
  for (const position of ring) {
    const lon = finite(position?.[0]);
    const lat = finite(position?.[1]);
    if (lat === null || lon === null) continue;
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) continue;
    minLat = Math.min(minLat, lat);
    maxLat = Math.max(maxLat, lat);
    minLon = Math.min(minLon, lon);
    maxLon = Math.max(maxLon, lon);
    count += 1;
  }
  if (!count) return null;
  return { lat: (minLat + maxLat) / 2, lon: (minLon + maxLon) / 2 };
}

function pointsFromGeoJson(payload, meta) {
  const features = Array.isArray(payload?.features) ? payload.features : [];
  const parsed = features
    .map((feature) => {
      const properties = feature?.properties || {};
      const geometry = feature?.geometry || {};
      const centroid = geometryCentroid(geometry);
      const coordinates =
        geometry.type === 'Point'
          ? geometry.coordinates
          : centroid
            ? [centroid.lon, centroid.lat]
            : null;
      return { properties, coordinates };
    })
    .filter((entry) => entry.coordinates && entry.coordinates.length >= 2)
    .map((entry) => {
      const record = { ...entry.properties };
      record.__lat = entry.coordinates[1];
      record.__lon = entry.coordinates[0];
      return record;
    });
  const result = pointsFromRecords(
    parsed.map((record) => ({ ...record })),
    { ...meta, source: meta.source || 'GeoJSON' },
  );
  // GeoJSON geometry wins over numeric columns when both exist.
  if (!result.points.length && parsed.length) {
    const points = [];
    for (const record of parsed) {
      if (points.length >= COUNTRY_MACRO_MAX_POINTS) break;
      const lat = finite(record.__lat);
      const lon = finite(record.__lon);
      if (lat === null || lon === null) continue;
      const nameKey = pickKey(Object.keys(record), NAME_KEYS);
      const populationKey = pickKey(
        Object.keys(record),
        POPULATION_KEYS,
        POPULATION_SUFFIXES,
      );
      points.push({
        id: `${meta.id}:${points.length}`,
        country: meta.country,
        name: (nameKey ? clean(record[nameKey]) : '') || `${lat}, ${lon}`,
        lat,
        lon,
        population: populationKey ? finite(record[populationKey]) : null,
        granularity: meta.granularity,
        populationBasis: populationKey ? `dataset:${meta.id}` : 'none',
        positionBasis: 'geojson-geometry',
        source: meta.source,
        licence: meta.licence || null,
        dataset: meta.title || meta.id,
      });
    }
    return { points, fields: { geometry: 'GeoJSON' } };
  }
  return result;
}

/**
 * A data MCP server is not a dead candidate: it is a connector we can call.
 * `search_datasets`-style tools answer with datasets that carry an official
 * identifier, which is exactly what a register line needs. No coordinate is
 * invented and no figure is read from a description — the rows are the datasets.
 */
export async function integrateCountryFromMcp({
  candidate,
  country,
  fetchImpl = globalThis.fetch,
  now = Date.now(),
} = {}) {
  // A missing country would write to `UNDEFINED.json`: it happened once.
  const code = String(country || candidate?.country || '').toUpperCase();
  if (!/^[A-Z]{2}$/.test(code))
    return { ok: false, reason: 'Pays inconnu pour ce candidat MCP' };
  const query = String(
    candidate?.query || candidate?.search || candidate?.title || 'entreprises',
  ).slice(0, 120);
  const read = await mcpDatasetRecords({
    endpoint: candidate?.endpoint,
    query,
    pageSize: Number(candidate?.pageSize) || 100,
    fetchImpl,
    timeoutMs: Number(candidate?.timeoutMs) || 45_000,
  });
  if (!read.ok) return { ok: false, reason: `MCP : ${read.reason}` };
  const registry = registryFromRecords(read.records);
  if (!registry)
    return {
      ok: false,
      reason: `MCP ${read.tool} : lignes sans nom ou sans identifiant officiel`,
    };
  // A row that publishes its own coordinates is a layer point, MCP or not. A
  // catalogue entry has no position: it stays a register line, and no place is
  // guessed from its title. Same rule as every other protocol.
  const located = pointsFromRegister(read.records, {
    id: String(candidate?.id || candidate?.endpoint),
    country: code,
    title: candidate?.title || `${read.server || 'MCP'} — ${read.tool}`,
    source: 'mcp',
    licence: candidate?.licence || null,
    metric: 'companies',
  });
  const written = writeCountrySource(code, {
    id: String(candidate?.id || candidate?.endpoint),
    country: code,
    title: candidate?.title || `${read.server || 'MCP'} — ${read.tool}`,
    source: 'mcp',
    kind: 'registry',
    tool: read.tool,
    query,
    url: candidate?.endpoint || null,
    fields: registry.fields,
    rows: registry.rows,
    read: registry.read,
    metric: located.points.length ? located.metric : null,
    placed: located.placed,
    // A search answer is a page of the catalogue, never its whole content.
    paged: true,
    points: located.points,
    importedAt: new Date(now).toISOString(),
  });
  return {
    ok: true,
    registry: true,
    mcp: true,
    tool: read.tool,
    query,
    templated: false,
    points: located.points.length,
    located: located.placed,
    rows: registry.rows,
    read: registry.read,
    fields: [registry.fields.id, registry.fields.name].filter(Boolean),
    dataset: written,
    country: code,
  };
}

/**
 * Read one candidate's resource and turn it into country points.
 * @param {{candidate: object, fetchImpl?: Function}} options
 */
export async function integrateCountryDataset({
  candidate,
  fetchImpl = globalThis.fetch,
  now = Date.now(),
} = {}) {
  const country = String(candidate?.country || '').toUpperCase();
  if (!/^[A-Z]{2}$/.test(country))
    return { ok: false, reason: 'Pays inconnu pour ce candidat' };
  if (!candidate?.endpoint)
    return { ok: false, reason: 'Aucun endpoint téléchargeable' };
  if (candidate.kind === 'mcp')
    return integrateCountryFromMcp({ candidate, country, fetchImpl, now });
  const endpoints = await resolveDatasetUrls(candidate.endpoint, fetchImpl);
  const meta = {
    id: String(candidate.id || candidate.endpoint),
    country,
    title: candidate.title || null,
    source: candidate.source || 'dataset',
    licence: candidate.licence || null,
    granularity: candidate.granularity || 'subnational',
  };
  let parsed = null;
  let registry = null;
  let failure = null;
  for (const endpoint of endpoints) {
    let text = null;
    try {
      text = await fetchText(endpoint, fetchImpl);
    } catch (error) {
      failure = String(error?.message || 'Endpoint illisible').slice(0, 200);
      continue;
    }
    if (!text) continue;
    const attempt = await parseCountryText(text, meta, fetchImpl);
    if (attempt?.points?.length) {
      parsed = attempt;
      break;
    }
    // Kept as a fallback: another endpoint of the same dataset may still give
    // points, and points win when they exist.
    if (attempt?.registry?.rows && !registry)
      registry = { ...attempt.registry, endpoint };
    failure = attempt?.reason || failure;
  }
  if (!parsed?.points?.length && registry) {
    // A search endpoint (`?q={name}`) answers with an example page, not the
    // register: the rows are real, the coverage is not. Saying so here keeps a
    // 10-row sample from being read as the whole national file.
    const templated = /\{[^}]+\}/.test(String(registry.endpoint));
    // The register gives companies; the layer needs places. Each company is
    // located by the coordinates its own row publishes, or by its commune —
    // so the same register enters the map as one point per commune.
    const located = await locateRegister(
      registry.records || [],
      { ...meta, metric: 'companies' },
      fetchImpl,
    );
    const written = writeCountrySource(country, {
      ...meta,
      kind: 'registry',
      templated,
      url: registry.endpoint,
      fields: registry.fields,
      rows: registry.rows,
      read: registry.read,
      metric: located.metric,
      placed: located.placed,
      unplaced: located.unplaced,
      points: located.points,
      importedAt: new Date(now).toISOString(),
    });
    return {
      ok: true,
      registry: true,
      templated,
      points: located.points.length,
      located: located.placed,
      unplaced: located.unplaced,
      metric: located.metric,
      rows: registry.rows,
      read: registry.read,
      fields: [registry.fields.id, registry.fields.name].filter(Boolean),
      dataset: written,
      country,
    };
  }
  if (!parsed?.points?.length)
    return {
      ok: false,
      reason: failure || 'Aucune ligne géolocalisée détectée',
    };
  const written = writeCountrySource(country, {
    ...meta,
    url: candidate.endpoint,
    fields: parsed.fields,
    points: parsed.points,
    importedAt: new Date(now).toISOString(),
  });
  return {
    ok: true,
    points: parsed.points.length,
    // Rows read and rows the join could not place: a diagnostic that says
    // "read" and "placed" apart, so an absent point stays visible.
    rows: Number(parsed.rows) || pointsRead(parsed),
    unplaced: Number(parsed.unplaced) || 0,
    // Where each point got its position: the ledger can then say how many
    // points exist *because* of the official index, instead of assuming it.
    basis: positionBases(parsed.points),
    fields: Object.values(parsed.fields || {}).filter(Boolean),
    dataset: written,
    country,
  };
}

const GEO_DIMENSION_ID =
  /^(geo|geography|region|area|county|district|municip|zone|oblast|province|state|commune|departement|department|local_?authority|nuts|council|utla|ltla|dz|data_?zone)/i;
const TIME_DIMENSION_ID = /^(time|tl|year|annee|periode|date|trimestre)/i;

function orderedCodes(index) {
  if (Array.isArray(index)) return index.map(String);
  if (!index || typeof index !== 'object') return [];
  return Object.entries(index)
    .filter(([, position]) => Number.isFinite(Number(position)))
    .sort((left, right) => Number(left[1]) - Number(right[1]))
    .map(([code]) => String(code));
}

/**
 * JSON-stat 2.0 / PxStat cubes: the standard keeps id and size beside the
 * dimensions, PxStat publishes them as dimensions of their own. Both are read.
 */
function jsonStatShape(dataset) {
  const dimensions = dataset?.dimension;
  if (!dimensions || typeof dimensions !== 'object') return null;
  let ids = Array.isArray(dataset.id) ? dataset.id.map(String) : null;
  let sizes = Array.isArray(dataset.size) ? dataset.size.map(Number) : null;
  if (!ids) {
    const index = dimensions.id?.category?.index;
    if (index && typeof index === 'object' && !Array.isArray(index))
      ids = orderedCodes(index);
  }
  if (!sizes) {
    const category = dimensions.size?.category;
    if (category?.index && typeof category.index === 'object') {
      sizes = orderedCodes(category.index).map((code) =>
        Number(category.label?.[code] ?? code),
      );
    }
  }
  if (
    !Array.isArray(ids) ||
    !Array.isArray(sizes) ||
    !ids.length ||
    ids.length !== sizes.length ||
    !ids.every((id) => dimensions[id])
  )
    return null;
  return { ids, sizes };
}

function isJsonStat(payload) {
  return Boolean(jsonStatShape(payload?.dataset || payload));
}

/**
 * One point per geographic category of a statistical cube, joined to the
 * gazetteer by the category label the cube itself publishes.
 */
export function jsonStatPoints(payload, meta, gazetteer = null) {
  const dataset = payload?.dataset || payload;
  const shape = jsonStatShape(dataset);
  if (!shape) return null;
  const { ids, sizes } = shape;
  let geoIndex = ids.findIndex((id) => GEO_DIMENSION_ID.test(String(id)));
  if (geoIndex < 0) {
    // PxStat names its dimensions opaquely (DZ2021, C_1…): the geographic one is
    // the widest dimension that is neither a period nor a measure.
    const skip = /^(statistic|measure|unit|sex|age|indicator|time|tl|year)/i;
    let best = -1;
    for (let index = 0; index < ids.length; index += 1) {
      const id = String(ids[index]);
      if (skip.test(id)) continue;
      const category = dataset.dimension[id]?.category || {};
      const codes = orderedCodes(category.index);
      if (codes.length < 2) continue;
      const labels = codes.slice(0, 20).map((code) => category.label?.[code] || code);
      if (labels.every((label) => /^-?\d+(\.\d+)?$/.test(String(label))))
        continue;
      if (best < 0 || codes.length > orderedCodes(dataset.dimension[ids[best]]?.category?.index).length)
        best = index;
    }
    geoIndex = best;
  }
  if (geoIndex < 0)
    return { points: [], fields: {}, reason: 'JSON-stat : aucune dimension géographique' };
  const geoDimension = dataset.dimension[ids[geoIndex]];
  const codes = orderedCodes(geoDimension?.category?.index);
  const labels = geoDimension?.category?.label || {};
  if (!codes.length)
    return { points: [], fields: {}, reason: 'JSON-stat : aucune région listée' };
  const timeIndex = ids.findIndex((id) => TIME_DIMENSION_ID.test(String(id)));
  const timeCodes =
    timeIndex >= 0
      ? orderedCodes(dataset.dimension[ids[timeIndex]]?.category?.index)
      : [];
  const wantedTime = timeCodes.length ? timeCodes.length - 1 : 0;
  // Age or sex dimensions are summed on their "total" line, not on "females".
  const otherPositions = ids.map((id, index) => {
    if (index === geoIndex || index === timeIndex) return 0;
    const category = dataset.dimension[id]?.category || {};
    const dimensionCodes = orderedCodes(category.index);
    const total = dimensionCodes.findIndex((code) =>
      /^(all|total|both|ensemble|tous|toutes|persons|all persons|total persons|gesamt)/i.test(
        String(category.label?.[code] || code),
      ),
    );
    return total >= 0 ? total : 0;
  });
  const totals = new Map();
  for (const [key, raw] of Object.entries(dataset.value || {})) {
    const flat = Number(key);
    const value = finite(raw);
    if (!Number.isFinite(flat) || value === null) continue;
    const positions = new Array(ids.length).fill(0);
    let remainder = flat;
    for (let index = ids.length - 1; index >= 0; index -= 1) {
      const size = Math.max(1, Math.trunc(sizes[index] || 1));
      positions[index] = remainder % size;
      remainder = Math.floor(remainder / size);
    }
    if (timeIndex >= 0 && positions[timeIndex] !== wantedTime) continue;
    let otherCategory = false;
    for (let index = 0; index < ids.length; index += 1) {
      if (index === geoIndex || index === timeIndex) continue;
      if (positions[index] !== otherPositions[index]) {
        otherCategory = true;
        break;
      }
    }
    if (otherCategory) continue;
    const code = codes[positions[geoIndex]];
    if (code === undefined) continue;
    const previous = totals.get(code);
    totals.set(code, previous === undefined ? value : previous + value);
  }
  if (!totals.size)
    return {
      points: [],
      fields: {},
      reason: 'JSON-stat : aucune valeur pour la période retenue',
    };
  const MEASURE = /popul|habit|bevölk|poblac|popolaz|inwoner|befolk|asukkaat/i;
  const measureLabels = [];
  for (const dimension of Object.values(dataset.dimension || {})) {
    if (typeof dimension?.label === 'string') measureLabels.push(dimension.label);
    for (const label of Object.values(dimension?.category?.label || {}))
      if (typeof label === 'string') measureLabels.push(label);
  }
  const measureLabel =
    measureLabels.find((label) => MEASURE.test(label)) || null;
  const points = [];
  for (const [code, value] of totals) {
    if (points.length >= COUNTRY_MACRO_MAX_POINTS) break;
    const label = clean(labels[code] || code);
    const match = gazetteerMatch(gazetteer, label);
    if (!match) continue;
    points.push({
      id: `${meta.id}:${points.length}`,
      country: meta.country,
      name: label.slice(0, 160),
      lat: match.lat,
      lon: match.lon,
      population: measureLabel ? value : null,
      granularity: meta.granularity,
      populationBasis: measureLabel ? `jsonstat:${meta.id}` : 'none',
      metric: measureLabel || null,
      positionBasis: `gazetteer:${match.source}`,
      source: meta.source,
      licence: meta.licence || null,
      dataset: meta.title || meta.id,
    });
  }
  if (!points.length)
    return {
      points: [],
      fields: {},
      reason: gazetteer?.size
        ? 'JSON-stat : aucun nom de région joignable'
        : 'JSON-stat : gazetteer indisponible',
    };
  return {
    points,
    joined: points.length,
    fields: {
      lat: 'gazetteer',
      lon: 'gazetteer',
      population: measureLabel,
      name: `jsonstat:${ids[geoIndex]}`,
    },
  };
}

/**
 * Les lignes d'une charge utile. Cette copie reste locale : `shared/records.js`
 * lit aussi `rows`, et l'ajouter ici changerait les lectures de ce module.
 */
function extractRecords(payload) {
  if (Array.isArray(payload)) return payload;
  for (const candidate of [
    payload?.data,
    payload?.results,
    payload?.records,
    payload?.result?.records,
    payload?.result?.results,
    payload?.result?.data,
    payload?.features,
  ]) {
    if (Array.isArray(candidate)) return candidate;
  }
  return [];
}

/**
 * The official commune index, read once per process and cached on disk.
 * `null` for a country the index does not cover: the rows keep their reason.
 */
async function officialPlaces(records, meta, fetchImpl) {
  if (String(meta?.country || '').toUpperCase() !== 'FR') return null;
  // Only a table that names a territory can be placed by the index. Asking for
  // it otherwise costs a download and, when the index is missing, replaces the
  // table's own reason (no coordinates, no place, no register) with an index
  // failure: the reader is told the wrong thing about its data.
  const namesPlace = (Array.isArray(records) ? records : []).some(
    (row) => row && typeof row === 'object' && placeOf(row),
  );
  if (!namesPlace) return null;
  const index = await loadCommuneIndex({ fetchImpl });
  if (!index)
    return {
      points: [],
      rows: records.length,
      fields: {},
      reason: 'Index officiel des communes indisponible',
    };
  return pointsFromOfficialPlaces(records, meta, { index });
}

/** Format sniffing for one downloaded body: cube, GeoJSON, rows or CSV. */
async function parseCountryText(text, meta, fetchImpl) {
  const trimmed = text.trim();
  if (!trimmed) return { points: [], fields: {}, reason: 'Réponse vide' };
  if (trimmed.startsWith('<'))
    return { points: [], fields: {}, reason: 'Page HTML, pas un fichier de données' };
  let parsed = null;
  let records = null;
  let payload = null;
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      payload = JSON.parse(trimmed);
    } catch {
      return { points: [], fields: {}, reason: 'JSON illisible' };
    }
    if (payload?.type === 'FeatureCollection')
      parsed = pointsFromGeoJson(payload, meta);
    else if (isJsonStat(payload)) parsed = jsonStatPoints(payload, meta);
    else records = extractRecords(payload);
  } else {
    const delimiter = sniffDelimiter(text);
    const rows = parseCsv(text, delimiter);
    if (rows.length < 2)
      return { points: [], fields: {}, reason: 'Fichier tabulaire vide' };
    const [header, ...body] = rows;
    records = body.map((line) => {
      const record = {};
      header.forEach((column, index) => {
        record[clean(column) || `col_${index}`] = line[index];
      });
      return record;
    });
  }
  if (records) parsed = pointsFromRecords(records, meta);
  // A table that publishes a commune code, a commune name or a department
  // names a territory without giving a coordinate: the official index says
  // where that territory is. Read before the gazetteer, because it is the
  // exact place the publisher named, not the big city of a similar name.
  if (records && !parsed?.points?.length) {
    const official = await officialPlaces(records, meta, fetchImpl);
    if (official?.points?.length) parsed = official;
    else if (official?.rows)
      parsed = { points: [], fields: official.fields, reason: official.reason };
  }
  if (records && !parsed?.points?.length) {
    const gazetteer = await loadGazetteer(meta.country, fetchImpl);
    if (gazetteer.size) parsed = pointsFromRecords(records, meta, gazetteer);
  }
  // A register has no point to draw and is still integrable: the rows are the
  // integration. Only reached when no position could be established at all.
  if (records && !parsed?.points?.length) {
    const registry = registryFromRecords(records);
    if (registry)
      return {
        points: [],
        fields: { id: registry.fields.id, name: registry.fields.name },
        // The rows themselves are what the layer places; only a bounded page
        // is kept in memory, and nothing is written from here.
        registry: { ...registry, records: records.slice(0, 2000) },
      };
  }
  // A cube whose regions are only names becomes points through the gazetteer.
  if (payload && isJsonStat(payload) && !parsed?.points?.length) {
    const gazetteer = await loadGazetteer(meta.country, fetchImpl);
    if (gazetteer.size) parsed = jsonStatPoints(payload, meta, gazetteer);
  }
  return (
    parsed || {
      points: [],
      fields: {},
      reason: 'Aucune ligne géolocalisée détectée',
    }
  );
}

function readCountryFile(code) {
  const file = countryFile(code);
  if (!fs.existsSync(file)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return parsed?.version === COUNTRY_MACRO_VERSION ? parsed : null;
  } catch {
    return null;
  }
}

export function writeCountrySource(country, source) {
  const file = countryFile(country);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // The army, the MCP pass and a manual run all add sources to the same file:
  // a read-modify-write without a lock drops whichever finished first. This is
  // the lost write that already emptied five MCP sources once.
  withFileLock(file, (current) => {
    const existing =
      (current?.version === COUNTRY_MACRO_VERSION ? current : null) || {
        version: COUNTRY_MACRO_VERSION,
        country,
        updatedAt: null,
        sources: {},
      };
    existing.sources = existing.sources || {};
    // Replacing a source does not have to pay for its previous points twice.
    const previous = existing.sources[source.id]?.points?.length || 0;
    const used = Object.values(existing.sources).reduce(
      (total, entry) => total + (entry.points?.length || 0),
      0,
    ) - previous;
    const incoming = Array.isArray(source.points) ? source.points : [];
    const room = Math.max(0, COUNTRY_MACRO_MAX_TOTAL_POINTS - used);
    const kept = incoming.slice(0, room);
    existing.sources[source.id] = {
      ...source,
      points: kept,
      truncated: incoming.length - kept.length,
    };
    existing.updatedAt = source.importedAt;
    return existing;
  });
  return {
    id: source.id,
    title: source.title,
    url: source.url,
    points: source.points.length,
    truncated: source.truncated || 0,
  };
}

function countryPoints(snapshot) {
  const points = [];
  for (const source of Object.values(snapshot?.sources || {})) {
    for (const point of source.points || []) {
      // Every source leaves through the same shape, so the layer never has to
      // know which protocol produced a point.
      const normalized = normalizeLayerPoint(point);
      if (normalized) points.push(normalized);
    }
  }
  return points;
}

/** Every integrated country, for the dashboard. */
export function countryMacroStatus() {
  const directory = countryMacroDir();
  const files = fs.existsSync(directory)
    ? fs
        .readdirSync(directory)
        .filter((name) => /^[A-Z]{2}\.json$/.test(name))
    : [];
  const byCountry = {};
  let points = 0;
  let sources = 0;
  let lastImportAt = null;
  const recent = [];
  const layerPoints = [];
  for (const name of files) {
    const code = name.slice(0, 2);
    const snapshot = readCountryFile(code);
    if (!snapshot) continue;
    const countryTotal = countryPoints(snapshot);
    points += countryTotal.length;
    layerPoints.push(...countryTotal);
    sources += Object.keys(snapshot.sources || {}).length;
    byCountry[code] = {
      points: countryTotal.length,
      sources: Object.keys(snapshot.sources || {}).length,
      updatedAt: snapshot.updatedAt || null,
    };
    for (const source of Object.values(snapshot.sources || {})) {
      recent.push({
        country: code,
        dataset: source.title || source.id,
        url: source.url || null,
        points: source.points?.length || 0,
        rows: source.rows || 0,
        placed: source.placed || 0,
        metric: source.metric || null,
        importedAt: source.importedAt || null,
        fields: source.fields || {},
      });
      if (
        source.importedAt &&
        (!lastImportAt || source.importedAt > lastImportAt)
      )
        lastImportAt = source.importedAt;
    }
  }
  recent.sort((left, right) =>
    String(right.importedAt || '').localeCompare(String(left.importedAt || '')),
  );
  return {
    available: true,
    status: points ? 'ready' : 'empty',
    countries: Object.keys(byCountry).length,
    sources,
    points,
    // One line per measurement present in the layer, whatever the protocol:
    // population from a census, companies from a register, rows from a table.
    metrics: layerMetrics(layerPoints).metrics,
    byCountry,
    lastImportAt,
    recent: recent.slice(0, 12),
  };
}

/**
 * One country's points, kept between requests.
 *
 * The layer asks for 20 000 points on every load; re-reading and re-normalising
 * every country file each time is what made the server stop answering. A file
 * that did not change gives the same array back, so the request is a merge, not
 * a parse.
 */
const COUNTRY_POINTS_CACHE = new Map();

function cachedCountryPoints(code) {
  const file = countryFile(code);
  let stat = null;
  try {
    stat = fs.statSync(file);
  } catch {
    COUNTRY_POINTS_CACHE.delete(code);
    return null;
  }
  const stamp = `${stat.size}:${stat.mtimeMs}`;
  const cached = COUNTRY_POINTS_CACHE.get(code);
  if (cached && cached.stamp === stamp) return cached.points;
  const snapshot = readCountryFile(code);
  if (!snapshot) return null;
  const points = countryPoints(snapshot);
  COUNTRY_POINTS_CACHE.set(code, { stamp, points });
  return points;
}

/** How many rows a parsed table carried, when the format did not say. */
function pointsRead(parsed) {
  return Array.isArray(parsed?.points) ? parsed.points.length : 0;
}

/**
 * One count per position basis, keyed by its family: `geo.api.gouv.fr`,
 * `dataset-columns`, `gazetteer`… A basis is a provenance, so it is counted,
 * not assumed.
 */
export function positionBases(points) {
  const bases = {};
  for (const point of Array.isArray(points) ? points : []) {
    const raw = String(point?.positionBasis || 'inconnue');
    const family = raw.includes(':') ? raw.split(':').slice(0, 2).join(':') : raw;
    bases[family] = (bases[family] || 0) + 1;
  }
  return bases;
}

export function queryCountryMacroPoints({
  country = null,
  limit = 3000,
  excludeMetric = null,
} = {}) {
  const wanted = String(country || '')
    .trim()
    .toUpperCase();
  const excluded = String(excludeMetric || '')
    .trim()
    .toLowerCase();
  const directory = countryMacroDir();
  if (!fs.existsSync(directory))
    return { points: [], total: 0, countries: 0 };
  const files = fs
    .readdirSync(directory)
    .filter((name) => /^[A-Z]{2}\.json$/.test(name))
    .filter((name) => !wanted || name.startsWith(wanted));
  const cap = Math.max(1, Math.min(Number(limit) || 3000, 20_000));
  const points = [];
  const countries = new Set();
  for (const name of files) {
    const code = name.slice(0, 2);
    const countryPointsList = cachedCountryPoints(code);
    if (!countryPointsList) continue;
    countries.add(code);
    for (const point of countryPointsList)
      if (!excluded || String(point?.metric || '').toLowerCase() !== excluded)
        points.push(point);
  }
  return {
    points: points.slice(0, cap),
    total: points.length,
    countries: countries.size,
  };
}
