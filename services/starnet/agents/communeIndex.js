/**
 * The official commune index: a row that names a code, not a coordinate.
 *
 * Most of the datasets that could not be placed were not placeless at all: a
 * table of votes, of works, of public contracts carries a commune code, a
 * commune name or a department, and no latitude. Refusing them meant reading a
 * file and drawing nothing. This module joins those rows to the **official**
 * index published by the state (`geo.api.gouv.fr`) and gives them the centre
 * of the territory their own publisher named.
 *
 * Three rules, because a wrong position is worse than a missing one:
 *
 *  - only a column whose *name* says it holds a code (`code_commune`,
 *    `insee_com`, `codgeo`, `depcom`…) is read as a code. A postal code is not
 *    a commune code and is explicitly refused;
 *  - a value is accepted only when the official index contains it. An unknown
 *    code is counted `unplaced`, never snapped to the nearest known place;
 *  - a commune name shared by several communes is ambiguous and is dropped; it
 *    is not resolved to the biggest one.
 *
 * The index is downloaded once (35 000 communes, ~5 MB) and cached on disk, so
 * a restart reads a local file instead of the network.
 */

import fs from 'node:fs';
import path from 'node:path';
import { normalizeLayerPoint } from './layerItems.js';
import { acquireFileLock, readJsonFile, writeJsonFile } from './stateLock.js';

// Bumped when the stored shape changes: an old cache is rebuilt, not misread.
export const COMMUNE_INDEX_VERSION = 2;
const GEO_API = 'https://geo.api.gouv.fr';
const USER_AGENT = 'Sextant commune index';
const FETCH_TIMEOUT_MS = 180_000;
/** One dataset never writes more points than the country connector allows. */
const MAX_POINTS = 4000;

function geoDir() {
  const configured = process.env.GEV_GEO_DIR;
  if (configured && configured.trim()) return path.resolve(process.cwd(), configured.trim());
  const base = process.env.GEV_MACRO_DIR
    ? path.resolve(process.cwd(), process.env.GEV_MACRO_DIR.trim())
    : path.resolve(process.cwd(), '.gev', 'macro');
  return path.join(base, 'geo');
}

const indexFile = () => path.join(geoDir(), 'communes.json');

/* ------------------------------------------------------------------ *
 * Column detection
 * ------------------------------------------------------------------ */

/** Columns whose name says "commune code". A postal code is not one. */
const COMMUNE_CODE_HINTS =
  /^(code_?insee|insee|insee_?com|code_?com|code_?commune|commune_?code|codeinsee|num_?com|num_?commune|depcom|com_?code|codgeo|cod_?geo|code_?geo|com)$/i;
const COMMUNE_NAME_HINTS =
  /^(nom_?commune|nom_?com|nomcom|commune|lib_?commune|libcom|libelle_?commune|libellé_?commune|commune_?nom|ville|city)$/i;
const DEPARTMENT_HINTS =
  /^(dep|dept|departement|département|code_?dep|code_?dept|code_?departement|num_?dep|num_?dept|dep_?code|departement_?code|code_?dpt|dpt)$/i;
/** Named like a territory but not one: a position from it would be invented. */
const REFUSED_HINTS = /(postal|postcode|zip|_cp$|^cp_|^cp$|cedex|arrondissement|pays|country)/i;
const POPULATION_COLUMN = /(^|_)(pop|population|habitants|habitantes|pops|ptot|einwohner|poblacion)(_|$)/i;

const bare = (name) =>
  String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

/** A commune code as the state writes it: 5 characters, 2A/2B or overseas. */
function communeCode(value) {
  const raw = String(value ?? '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
  if (!raw) return null;
  if (/^\d{4}$/.test(raw)) return `0${raw}`;
  if (/^(\d{5}|2[AB]\d{3})$/.test(raw)) return raw;
  return null;
}

function departmentCode(value) {
  const raw = String(value ?? '')
    .trim()
    .toUpperCase();
  if (!raw) return null;
  if (/^\d$/.test(raw)) return `0${raw}`;
  return /^(\d{2,3}|2[AB])$/.test(raw) ? raw : null;
}

function finite(value) {
  if (value === null || value === undefined || value === '') return null;
  const numeric = Number(String(value).replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(numeric) ? numeric : null;
}

/** Accents, case, articles and punctuation folded away, for a name match. */
function normalizeName(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/^(le|la|les|l_|l')\s*/i, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/* ------------------------------------------------------------------ *
 * The index, read once
 * ------------------------------------------------------------------ */

let memory = null;

function compactCommunes(payload) {
  const communes = [];
  const names = {};
  const departments = {};
  for (const entry of Array.isArray(payload) ? payload : []) {
    const code = communeCode(entry?.code);
    const centre = entry?.centre?.coordinates;
    if (!code || !Array.isArray(centre) || centre.length < 2) continue;
    const lon = Number(centre[0]);
    const lat = Number(centre[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const name = String(entry.nom || code).slice(0, 160);
    communes.push([
      code,
      name,
      lon,
      lat,
      entry.codeDepartement || null,
      entry.codeRegion || null,
    ]);
    // A name shared by several communes is stored as `null`: ambiguous names
    // are refused at join time rather than resolved by population.
    const key = normalizeName(name);
    if (!key) continue;
    names[key] = Object.hasOwn(names, key) ? null : code;
  }
  return { communes, names, departments };
}

/** Names of the departments and regions, which the API publishes without a centre. */
function zoneNames(payload, key) {
  const names = {};
  for (const entry of Array.isArray(payload) ? payload : []) {
    const code = key(entry?.code);
    if (code) names[code] = String(entry.nom || code).slice(0, 160);
  }
  return names;
}

/**
 * The centre of a department or a region, computed from the official centres of
 * its own communes.
 *
 * The geo API publishes no centre for these levels (`?fields=centre` comes back
 * without it, checked on 2026-11-24). A mean of the communes' official centres
 * is therefore *derived*, and the point says so: `departement-mean`, never
 * `departement-code`. The alternative — placing a department at a guessed
 * prefecture — would be an invented position.
 */
function derivedZones(communes, position, names = {}) {
  const sums = {};
  for (const commune of communes) {
    const code = commune[position];
    if (!code) continue;
    const lon = commune[2];
    const lat = commune[3];
    const entry = sums[code] || (sums[code] = { lon: 0, lat: 0, count: 0 });
    entry.lon += lon;
    entry.lat += lat;
    entry.count += 1;
  }
  const zones = {};
  for (const [code, entry] of Object.entries(sums)) {
    if (!entry.count) continue;
    zones[code] = [
      names[code] || code,
      entry.lon / entry.count,
      entry.lat / entry.count,
      'mean',
    ];
  }
  return zones;
}

async function fetchJson(url, fetchImpl) {
  const response = await fetchImpl(url, {
    headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} sur ${url}`);
  return response.json();
}

/**
 * Download the official index and cache it. Two processes building at once is
 * one network call and one loser: the second reads the file the first wrote.
 */
async function buildIndex(fetchImpl) {
  const lease = acquireFileLock(`${indexFile()}.build`, { staleMs: 600_000 });
  if (!lease) return null;
  try {
    const [communePayload, departmentPayload, regionPayload] = await Promise.all([
      fetchJson(
        `${GEO_API}/communes?fields=nom,code,centre,codeDepartement,codeRegion&format=json`,
        fetchImpl,
      ),
      fetchJson(`${GEO_API}/departements?fields=nom,code&format=json`, fetchImpl),
      fetchJson(`${GEO_API}/regions?fields=nom,code&format=json`, fetchImpl),
    ]);
    const compact = compactCommunes(communePayload);
    const index = {
      version: COMMUNE_INDEX_VERSION,
      source: `${GEO_API}/communes`,
      builtAt: new Date().toISOString(),
      communes: compact.communes,
      names: compact.names,
      departments: derivedZones(
        compact.communes,
        4,
        zoneNames(departmentPayload, departmentCode),
      ),
      regions: derivedZones(
        compact.communes,
        5,
        zoneNames(regionPayload, (code) => (code ? String(code).trim() : null)),
      ),
    };
    if (!index.communes.length) throw new Error('Index officiel vide');
    writeJsonFile(indexFile(), index);
    return index;
  } finally {
    lease.release();
  }
}

function hydrate(index) {
  const communes = new Map();
  for (const [code, name, lon, lat, department, region] of index.communes || []) {
    communes.set(code, { code, name, lon, lat, department, region });
  }
  const names = new Map(Object.entries(index.names || {}));
  const zones = (entries) =>
    new Map(
      Object.entries(entries || {}).map(([code, [name, lon, lat, basis]]) => [
        code,
        { code, name, lon, lat, derived: basis === 'mean' },
      ]),
    );
  const departments = zones(index.departments);
  const regions = zones(index.regions);
  return { communes, names, departments, regions, builtAt: index.builtAt || null };
}

/**
 * The official index, from the local cache when it exists. `null` means the
 * index could not be obtained: callers then place nothing, and say so.
 */
export async function loadCommuneIndex({ fetchImpl = globalThis.fetch, refresh = false } = {}) {
  if (memory && !refresh) return memory;
  let index = refresh ? null : readJsonFile(indexFile());
  if (!index || index.version !== COMMUNE_INDEX_VERSION) index = null;
  if (!index) {
    try {
      index = await buildIndex(fetchImpl);
    } catch {
      // No index, no join: the rows stay unplaced and counted as such.
      return null;
    }
    if (!index) index = readJsonFile(indexFile());
  }
  if (!index || !Array.isArray(index.communes) || !index.communes.length) return null;
  memory = hydrate(index);
  return memory;
}

/** What the index knows, without downloading again. */
export function communeIndexStatus() {
  const index = readJsonFile(indexFile());
  if (!index || index.version !== COMMUNE_INDEX_VERSION)
    return { available: false, communes: 0, builtAt: null, source: null };
  return {
    available: true,
    communes: Array.isArray(index.communes) ? index.communes.length : 0,
    departments: Object.keys(index.departments || {}).length,
    names: Object.keys(index.names || {}).length,
    ambiguousNames: Object.values(index.names || {}).filter((value) => value === null).length,
    builtAt: index.builtAt || null,
    source: index.source || null,
  };
}

/* ------------------------------------------------------------------ *
 * Joining a table to the index
 * ------------------------------------------------------------------ */

function populationColumn(columns, rows) {
  const candidates = columns.filter((column) => POPULATION_COLUMN.test(bare(column)));
  for (const column of candidates) {
    const sample = rows.slice(0, 20).map((row) => finite(row[column]));
    if (sample.some((value) => value !== null && value >= 0)) return column;
  }
  return null;
}

/**
 * The best column of a table for one kind of territory: the name must say it
 * holds one, and at least half of the values actually read must be in the
 * index. A column that only looks like a code is refused, and a column that
 * mostly names unknown places is not a territory column at all.
 */
function detectColumn(columns, rows, hints, resolve) {
  let best = null;
  for (const column of columns) {
    const name = bare(column);
    if (!hints.test(name) || REFUSED_HINTS.test(name)) continue;
    const values = rows
      .slice(0, 40)
      .map((row) => row[column])
      .filter((value) => value !== null && value !== undefined && String(value).trim() !== '');
    if (!values.length) continue;
    const hits = values.map(resolve).filter(Boolean).length;
    if (!hits) continue;
    const score = hits / values.length;
    if (score < 0.5) continue;
    if (!best || score > best.score || (score === best.score && hits > best.hits))
      best = { column, score, hits };
  }
  return best?.column || null;
}

/**
 * One point per territory named by the rows.
 *
 * The value is the population column when the table publishes one, otherwise
 * the number of rows read for that territory — a count, never a guess. A row
 * that names nothing readable is counted `unplaced`.
 */
export function pointsFromOfficialPlaces(records, meta = {}, { index = null, maxPoints = MAX_POINTS } = {}) {
  const rows = Array.isArray(records) ? records.filter((row) => row && typeof row === 'object') : [];
  const empty = { points: [], joined: 0, unplaced: 0, rows: 0, fields: {}, reason: null };
  if (!rows.length) return { ...empty, reason: 'Aucune ligne à joindre' };
  if (!index?.communes?.size) return { ...empty, reason: 'Index officiel indisponible' };
  const country = String(meta.country || '').toUpperCase();
  if (country !== 'FR')
    return { ...empty, reason: 'Index officiel : France seulement' };
  const columns = Object.keys(rows[0] || {});
  const codeColumn = detectColumn(columns, rows, COMMUNE_CODE_HINTS, (value) => {
    const code = communeCode(value);
    return code && index.communes.has(code) ? code : null;
  });
  const nameColumn = detectColumn(columns, rows, COMMUNE_NAME_HINTS, (value) => {
    const key = normalizeName(value);
    const code = key ? index.names.get(key) : null;
    return code || null;
  });
  const departmentColumn = detectColumn(columns, rows, DEPARTMENT_HINTS, (value) => {
    const code = departmentCode(value);
    return code && index.departments.has(code) ? code : null;
  });
  if (!codeColumn && !nameColumn && !departmentColumn)
    return {
      ...empty,
      rows: rows.length,
      reason: 'Aucune colonne de code commune, de nom de commune ou de département',
    };
  const populationKey = populationColumn(columns, rows);
  const groups = new Map();
  let unplaced = 0;
  for (const row of rows) {
    let place = null;
    let basis = null;
    if (codeColumn) {
      const code = communeCode(row[codeColumn]);
      if (code && index.communes.has(code)) {
        place = index.communes.get(code);
        basis = `geo.api.gouv.fr:commune-code:${codeColumn}`;
      }
    }
    if (!place && nameColumn) {
      const key = normalizeName(row[nameColumn]);
      const code = key ? index.names.get(key) : null;
      if (code && index.communes.has(code)) {
        place = index.communes.get(code);
        basis = `geo.api.gouv.fr:commune-name:${nameColumn}`;
      }
    }
    if (!place && departmentColumn) {
      const code = departmentCode(row[departmentColumn]);
      if (code && index.departments.has(code)) {
        const department = index.departments.get(code);
        place = { code, name: department.name, lon: department.lon, lat: department.lat, kind: 'departement' };
        // A department has no official centre in the API: the point says the
        // position is the mean of its communes rather than passing it off as
        // the department's own centre.
        basis = department.derived
          ? `geo.api.gouv.fr:departement-mean:${departmentColumn}`
          : `geo.api.gouv.fr:departement-code:${departmentColumn}`;
      }
    }
    if (!place) {
      unplaced += 1;
      continue;
    }
    const key = `${place.kind || 'commune'}:${place.code}`;
    const group =
      groups.get(key) ||
      groups.set(key, {
        place,
        kind: place.kind || 'commune',
        basis,
        count: 0,
        population: null,
      }).get(key);
    group.count += 1;
    if (group.population === null && populationKey) {
      const value = finite(row[populationKey]);
      if (value !== null && value >= 0) group.population = value;
    }
  }
  const points = [];
  for (const group of groups.values()) {
    if (points.length >= maxPoints) break;
    const measured = group.population !== null;
    points.push(
      normalizeLayerPoint({
        id: `${meta.id || 'table'}:place:${points.length}`,
        country,
        name: group.place.name,
        lat: group.place.lat,
        lon: group.place.lon,
        metric: measured ? 'population' : 'records',
        value: measured ? group.population : group.count,
        population: measured ? group.population : null,
        granularity: group.kind,
        positionBasis: group.basis,
        source: meta.source || 'dataset',
        licence: meta.licence || null,
        dataset: meta.title || meta.id || 'dataset',
        kind: 'place',
        rows: group.count,
      }),
    );
  }
  return {
    points,
    joined: points.length,
    unplaced,
    rows: rows.length,
    fields: {
      commune: codeColumn || nameColumn,
      departement: departmentColumn,
      population: populationKey,
    },
    reason: points.length ? null : 'Codes officiels lus mais aucun territoire joignable',
  };
}

/** Reset the in-process index (a test changes the cache file). */
export function resetCommuneIndexCache() {
  memory = null;
}
