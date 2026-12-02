import fs from 'node:fs';
import path from 'node:path';

/**
 * Macro régionale européenne — Eurostat NUTS 3 × centroïdes GISCO.
 *
 * Deux fichiers publics, un échelon explicite :
 *  - Eurostat `demo_r_pjanaggr3` : population au 1er janvier par région NUTS 3 ;
 *  - GISCO `NUTS_LB_2021` : le point de libellé officiel de chaque région.
 *
 * Aucune valeur n'est interpolée : une région absente d'une des deux sources
 * n'apparaît pas. Chaque point porte sa base de population et sa base de
 * position, pour que la carte ne présente jamais un centroïde calculé comme
 * un point officiel.
 *
 * Les deux téléchargements sont mis en cache sept jours sous `GEV_MACRO_DIR`
 * (défaut `.gev/macro`), comme la couche France / Chine. Un échec réseau renvoie
 * le snapshot périmé avec `stale: true` plutôt qu'une couche vide.
 */

export const MACRO_REGIONS_VERSION = 1;
export const MACRO_REGIONS_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const MACRO_REGIONS_SOURCE_LIMIT = 4000;

const EUROSTAT_URL =
  'https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/demo_r_pjanaggr3?format=JSON&lang=EN&sex=T&age=TOTAL&unit=NR&time=2024';
const GISCO_URL =
  'https://gisco-services.ec.europa.eu/distribution/v2/nuts/geojson/NUTS_LB_2021_4326_LEVL_3.geojson';
const USER_AGENT = 'Sextant macro-regions agent';
const FETCH_TIMEOUT_MS = 60_000;
const MAX_DOWNLOAD_BYTES = 32 * 1024 * 1024;

const SOURCES = Object.freeze([
  {
    id: 'eu-eurostat-nuts3-population',
    label: 'Eurostat — population au 1er janvier par région NUTS 3',
    operator: 'Eurostat',
    granularity: 'nuts3',
    indicators: ['population'],
    access: 'open-api',
    licence: 'Eurostat reuse policy (CC BY 4.0 compatible)',
    endpoint: EUROSTAT_URL,
  },
  {
    id: 'eu-gisco-nuts-label-points',
    label: 'GISCO — points de libellé NUTS 3 (2021)',
    operator: 'Eurostat / GISCO',
    granularity: 'nuts3',
    indicators: ['centre de libellé', 'nom officiel', 'pays'],
    access: 'open',
    licence: 'Eurostat / GISCO reuse policy',
    endpoint: GISCO_URL,
  },
]);

function macroCacheDir() {
  const configured = process.env.GEV_MACRO_DIR;
  if (configured && configured.trim())
    return path.resolve(process.cwd(), configured.trim());
  return path.resolve(process.cwd(), '.gev', 'macro');
}

export function macroRegionsPath() {
  return path.join(macroCacheDir(), 'regions.json');
}

function finite(value) {
  if (value === null || value === undefined || value === '') return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

async function fetchJson(url, fetchImpl) {
  if (typeof fetchImpl !== 'function')
    throw new TypeError('A fetch implementation is required');
  const response = await fetchImpl(url, {
    headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
    redirect: 'follow',
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} sur ${url}`);
  const declared = Number(response.headers?.get?.('content-length'));
  if (Number.isFinite(declared) && declared > MAX_DOWNLOAD_BYTES)
    throw new Error(`Téléchargement refusé (${declared} octets)`);
  const body = await response.text();
  if (body.length > MAX_DOWNLOAD_BYTES)
    throw new Error('Téléchargement au-delà du plafond');
  return JSON.parse(body);
}

/**
 * Decode a Eurostat JSON-stat dataset into `{code, population, year}` rows,
 * keeping the most recent year per NUTS 3 code.
 * @param {object} json JSON-stat 2.0 payload
 * @returns {Map<string, {population: number, year: number|null}>}
 */
export function eurostatRegions(json) {
  const rows = new Map();
  const dimensions = Array.isArray(json?.id) ? json.id : [];
  const sizes = Array.isArray(json?.size) ? json.size : [];
  const geoIndex = json?.dimension?.geo?.category?.index || {};
  const timeIndex = json?.dimension?.time?.category?.index || {};
  const values = json?.value;
  if (!dimensions.length || !sizes.length || !values) return rows;
  const geoAt = dimensions.indexOf('geo');
  const timeAt = dimensions.indexOf('time');
  if (geoAt < 0) return rows;
  const codeByPosition = new Map(
    Object.entries(geoIndex).map(([code, position]) => [Number(position), code]),
  );
  const yearByPosition = new Map(
    Object.entries(timeIndex).map(([year, position]) => [
      Number(position),
      Number(year),
    ]),
  );
  const entries = Array.isArray(values)
    ? values.map((value, index) => [index, value])
    : Object.entries(values).map(([key, value]) => [Number(key), value]);
  for (const [flat, value] of entries) {
    const population = finite(value);
    if (population === null || population <= 0) continue;
    const position = new Array(dimensions.length).fill(0);
    let rest = Number(flat);
    for (let i = dimensions.length - 1; i >= 0; i -= 1) {
      const size = Number(sizes[i]) || 1;
      position[i] = rest % size;
      rest = Math.floor(rest / size);
    }
    const code = codeByPosition.get(position[geoAt]);
    if (!code || code.length !== 5) continue;
    const year =
      timeAt >= 0 ? yearByPosition.get(position[timeAt]) ?? null : null;
    const current = rows.get(code);
    if (current && (current.year ?? 0) >= (year ?? 0)) continue;
    rows.set(code, { population, year });
  }
  return rows;
}

/**
 * Join the population rows onto the GISCO label points. A region needs both a
 * population and an official label point to become a map point.
 * @param {Map<string, {population: number, year: number|null}>} populations
 * @param {object} geojson GISCO NUTS label-point FeatureCollection
 */
export function joinRegions(populations, geojson) {
  const points = [];
  for (const feature of geojson?.features || []) {
    const properties = feature?.properties || {};
    const code = String(properties.NUTS_ID || '').trim();
    if (!code || code.length !== 5) continue;
    const population = populations.get(code);
    if (!population) continue;
    const coordinates = feature?.geometry?.coordinates || [];
    const lon = finite(properties.LON) ?? finite(coordinates[0]);
    const lat = finite(properties.LAT) ?? finite(coordinates[1]);
    if (lat === null || lon === null) continue;
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) continue;
    const country = String(properties.CNTR_CODE || code.slice(0, 2))
      .trim()
      .toUpperCase()
      .slice(0, 2);
    points.push({
      id: `nuts3:${code}`,
      nutsId: code,
      country,
      iso3: properties.ISO3_CODE || null,
      name: properties.NAME_LATN || properties.NUTS_NAME || code,
      lat,
      lon,
      population: population.population,
      populationYear: population.year,
      granularity: 'nuts3',
      populationBasis: 'eurostat-nuts3-population',
      positionBasis: 'gisco-nuts-label-point',
      regionCode: null,
      source: 'Eurostat / GISCO',
      licence: 'Eurostat / GISCO reuse policy',
    });
  }
  points.sort((left, right) => right.population - left.population);
  return points;
}

function readSnapshotFile() {
  const file = macroRegionsPath();
  if (!fs.existsSync(file)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return parsed?.version === MACRO_REGIONS_VERSION ? parsed : null;
  } catch {
    return null;
  }
}

function writeSnapshotFile(snapshot) {
  const file = macroRegionsPath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(snapshot));
  fs.renameSync(temporary, file);
}

export function readMacroRegionsSnapshot() {
  return readSnapshotFile();
}

/**
 * Return the regional snapshot, building it from the two public sources when it
 * is missing or older than seven days.
 * @param {{force?: boolean, fetchImpl?: Function}} [options]
 */
export async function ensureMacroRegionsSnapshot({
  force = false,
  fetchImpl = globalThis.fetch,
} = {}) {
  const cached = readSnapshotFile();
  const generatedAt = cached ? Date.parse(cached.generatedAt) : NaN;
  if (
    !force &&
    cached &&
    Number.isFinite(generatedAt) &&
    Date.now() - generatedAt < MACRO_REGIONS_TTL_MS
  )
    return cached;
  try {
    const [eurostat, gisco] = await Promise.all([
      fetchJson(EUROSTAT_URL, fetchImpl),
      fetchJson(GISCO_URL, fetchImpl),
    ]);
    const points = joinRegions(eurostatRegions(eurostat), gisco);
    if (!points.length)
      throw new Error('Aucune région NUTS 3 jointe entre Eurostat et GISCO');
    const snapshot = {
      version: MACRO_REGIONS_VERSION,
      generatedAt: new Date().toISOString(),
      stale: false,
      points,
      sources: SOURCES,
      warnings: [
        'Europe : la population est celle de la région NUTS 3 publiée par Eurostat, jamais une répartition inventée entre ses communes.',
        'Europe : la position est le point de libellé officiel GISCO, pas un centroïde calculé.',
      ],
    };
    writeSnapshotFile(snapshot);
    return snapshot;
  } catch (error) {
    if (cached) return { ...cached, stale: true, error: String(error.message) };
    throw error;
  }
}

export function queryRegionPoints(
  snapshot,
  { country = null, limit = MACRO_REGIONS_SOURCE_LIMIT } = {},
) {
  const all = Array.isArray(snapshot?.points) ? snapshot.points : [];
  const wanted = String(country || '')
    .trim()
    .toUpperCase();
  const filtered = wanted
    ? all.filter((point) => point.country === wanted)
    : all;
  const cap = Math.max(1, Math.min(Number(limit) || MACRO_REGIONS_SOURCE_LIMIT, 20_000));
  const countries = new Set(all.map((point) => point.country));
  return {
    points: filtered.slice(0, cap),
    total: filtered.length,
    countries: countries.size,
  };
}

export function macroRegionsStatus(snapshot = readSnapshotFile()) {
  const points = Array.isArray(snapshot?.points) ? snapshot.points : [];
  const countries = new Set(points.map((point) => point.country));
  const generatedAt = snapshot?.generatedAt || null;
  const age = generatedAt ? Date.now() - Date.parse(generatedAt) : null;
  return {
    available: Boolean(snapshot) && points.length > 0,
    status: points.length ? (snapshot.stale ? 'stale' : 'ready') : 'empty',
    generatedAt,
    stale: Boolean(snapshot?.stale) || (age !== null && age > MACRO_REGIONS_TTL_MS),
    points: points.length,
    countries: countries.size,
    withPopulation: points.filter((point) => Number.isFinite(point.population))
      .length,
    byCountry: points.reduce((counts, point) => {
      counts[point.country] = (counts[point.country] || 0) + 1;
      return counts;
    }, {}),
    sources: SOURCES,
    error: snapshot?.error || null,
  };
}
