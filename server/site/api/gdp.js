// Le PIB consolidé, servi par le Worker publié.
//
// Même contrat que `services/pipeline/indicators.mjs` : une observation est une
// mesure nommée avec son niveau géographique, son année, son unité et sa
// source — la Banque mondiale (WDI, pays, USD courants) et Statistique Canada
// (table 36-10-0468, provinces et RMR, millions de CAD). Une géographie sans
// coordonnée publiée ne produit aucun point : elle est comptée dans
// `status.withoutCoordinates`, jamais déplacée ni inventée.
//
// Ce que cette édition ne peut pas reprendre du pipeline local :
//  - le snapshot `.gev/macro/world-snapshot.json` (absent d'un build statique) :
//    les valeurs pays sont donc relues à la source, en direct, et mises en cache ;
//  - `node:zlib` : l'archive StatCan est décompressée par `DecompressionStream`,
//    disponible sous Workerd comme sous Node.
import labels from './geo-labels.json' with { type: 'json' };

const PREFIX = '/api/pipeline/gdp';
const WB_BASE = 'https://api.worldbank.org/v2';
const GDP_INDICATOR = 'NY.GDP.MKTP.CD';
const RATE_INDICATOR = 'PA.NUS.FCRF';
const STATCAN_ZIP = 'https://www150.statcan.gc.ca/n1/tbl/csv/36100468-eng.zip';
const GDP_YEAR = 2023;
const WORLD_TTL_MS = 6 * 60 * 60 * 1000;
const STATCAN_TTL_MS = 24 * 60 * 60 * 1000;
const TIMEOUT_MS = 20_000;
const DEFAULT_LIMIT = 5000;
const MAX_LIMIT = 20_000;

export const routes = Object.freeze([
  { path: `${PREFIX}/points`, methods: ['GET'] },
  { path: `${PREFIX}/status`, methods: ['GET'] },
]);

export const SOURCES = Object.freeze([
  {
    id: 'world-bank-wdi',
    label: 'Banque mondiale — WDI',
    measure: 'gdp_market',
    levels: ['country'],
    url: 'https://data.worldbank.org/indicator/NY.GDP.MKTP.CD',
    licence: 'CC BY 4.0',
  },
  {
    id: 'statcan-36100468',
    label: 'Statistique Canada — table 36-10-0468',
    measure: 'gdp_basic_prices',
    levels: ['province'],
    url: 'https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=3610046801',
    licence: 'Licence du gouvernement ouvert – Canada',
  },
]);

const cache = new Map();

/** Vide le cache mémoire (tests et rafraîchissement forcé). */
export function resetCacheForTests() {
  cache.clear();
}

function cached(key, ttlMs, load) {
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && now - hit.at < ttlMs) return hit.value;
  const value = Promise.resolve()
    .then(load)
    .then((result) => {
      // Un échec ne doit pas rester collé six heures : rien n'est mis en cache.
      if (result?.error) cache.delete(key);
      return result;
    })
    .catch((error) => {
      cache.delete(key);
      throw error;
    });
  cache.set(key, { at: now, value });
  return value;
}

/** Une source qui tombe ne doit pas emporter l'autre : on rend son motif. */
async function settled(load) {
  try {
    return await load();
  } catch (error) {
    return { error: String(error?.message || error).slice(0, 200) };
  }
}

function json(status, body, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...headers,
    },
  });
}

function finite(value) {
  if (value === null || value === undefined || value === '') return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

export async function fetchJson(url, fetchImpl, timeoutMs = TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, {
      headers: { accept: 'application/json' },
      signal: controller.signal,
    });
    if (!response.ok) {
      const error = new Error(`HTTP ${response.status} sur ${url}`);
      error.code = 'UPSTREAM_HTTP';
      throw error;
    }
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

/** CSV RFC 4180 : guillemets doublés, virgules et retours dans les cellules. */
export function parseCsv(text, delimiter = ',') {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  const source = String(text || '').replace(/^\uFEFF/, '');
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (quoted) {
      if (character === '"') {
        if (source[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        field += character;
      }
      continue;
    }
    if (character === '"') {
      quoted = true;
    } else if (character === delimiter) {
      row.push(field);
      field = '';
    } else if (character === '\n' || character === '\r') {
      if (character === '\r' && source[index + 1] === '\n') index += 1;
      row.push(field);
      if (row.some((cell) => String(cell).trim() !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += character;
    }
  }
  row.push(field);
  if (row.some((cell) => String(cell).trim() !== '')) rows.push(row);
  return rows;
}

export function recordsFromCsv(text) {
  const table = parseCsv(text);
  if (table.length < 2) return [];
  const header = table[0].map((cell) => String(cell || '').trim());
  return table.slice(1).map((row) => {
    const record = {};
    for (let index = 0; index < header.length; index += 1)
      record[header[index] || `column_${index + 1}`] = row[index] ?? '';
    return record;
  });
}

/**
 * Décompresse une archive ZIP en mémoire et rend le premier fichier dont le nom
 * correspond. Aucune dépendance native : `DecompressionStream('deflate-raw')`
 * fait le travail sous Workerd comme sous Node.
 */
export async function readZipText(buffer, matcher = /\.csv$/i) {
  const data = new Uint8Array(buffer);
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let end = -1;
  for (let index = data.length - 22; index >= 0; index -= 1) {
    if (
      data[index] === 0x50 &&
      data[index + 1] === 0x4b &&
      data[index + 2] === 0x05 &&
      data[index + 3] === 0x06
    ) {
      end = index;
      break;
    }
  }
  if (end < 0) throw new Error('archive ZIP sans répertoire central');
  const entries = view.getUint16(end + 10, true);
  let offset = view.getUint32(end + 16, true);
  const decoder = new TextDecoder();
  for (let index = 0; index < entries; index += 1) {
    if (view.getUint32(offset, true) !== 0x02014b50)
      throw new Error('en-tête central ZIP illisible');
    const method = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const name = decoder.decode(
      data.subarray(offset + 46, offset + 46 + nameLength),
    );
    if (matcher.test(name)) {
      if (view.getUint32(localOffset, true) !== 0x04034b50)
        throw new Error('en-tête local ZIP illisible');
      const localNameLength = view.getUint16(localOffset + 26, true);
      const localExtraLength = view.getUint16(localOffset + 28, true);
      const start = localOffset + 30 + localNameLength + localExtraLength;
      const compressed = data.subarray(start, start + compressedSize);
      if (method === 0) return decoder.decode(compressed);
      if (method !== 8)
        throw new Error(`compression ZIP non prise en charge : ${method}`);
      const stream = new Response(compressed).body.pipeThrough(
        new DecompressionStream('deflate-raw'),
      );
      return await new Response(stream).text();
    }
    offset += 46 + nameLength + extraLength + commentLength;
  }
  throw new Error('archive ZIP sans CSV');
}

/** « Québec » et « Quebec » sont la même province : on compare sans accents. */
export function normalizeGeoName(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[–—]/g, '-')
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .trim()
    .toLowerCase();
}

const COUNTRY_BY_ISO3 = new Map(labels.countries.map((row) => [row.iso3, row]));

/** Les pays de la Banque mondiale, agrégats exclus. */
export async function loadWorldBankCountries(fetchImpl) {
  const payload = await fetchJson(
    `${WB_BASE}/country?format=json&per_page=400`,
    fetchImpl,
  );
  const rows = Array.isArray(payload?.[1]) ? payload[1] : [];
  return rows
    .filter((row) => row?.region?.id !== 'NA')
    .filter((row) => /^[A-Z]{2}$/.test(String(row?.iso2Code || '')))
    .map((row) => ({
      iso3: String(row.id || '').toUpperCase(),
      iso2: String(row.iso2Code || '').toUpperCase(),
      name: String(row.name || row.id || ''),
      region: row.region?.value || null,
      regionCode: row.region?.id || null,
    }));
}

export async function loadIndicator(indicator, fetchImpl, year = GDP_YEAR) {
  const first = await fetchJson(
    `${WB_BASE}/country/all/indicator/${indicator}?format=json&date=${year}&per_page=400`,
    fetchImpl,
  );
  const meta = first?.[0] || {};
  const pages = Math.max(1, Number(meta.pages) || 1);
  const rows = [...(Array.isArray(first?.[1]) ? first[1] : [])];
  for (let page = 2; page <= pages; page += 1) {
    const next = await fetchJson(
      `${WB_BASE}/country/all/indicator/${indicator}?format=json&date=${year}&per_page=400&page=${page}`,
      fetchImpl,
    );
    if (Array.isArray(next?.[1])) rows.push(...next[1]);
  }
  return rows;
}

/** Points pays : valeur WDI + étiquette Natural Earth, jamais une position inventée. */
export function countryPoints(indicators, countries) {
  const points = [];
  const withoutCoordinates = [];
  const byIso3 = new Map(countries.map((row) => [row.iso3, row]));
  for (const row of indicators) {
    const iso3 = String(row?.countryiso3code || '').toUpperCase();
    const country = byIso3.get(iso3);
    if (!country) continue; // agrégat régional : ce n'est pas un pays
    const value = finite(row?.value);
    const year = finite(row?.date);
    if (value === null || value <= 0) continue;
    const place = COUNTRY_BY_ISO3.get(iso3);
    if (!place) {
      withoutCoordinates.push({
        name: country.name,
        reason: 'sans coordonnée',
      });
      continue;
    }
    points.push({
      id: `wb:${iso3}`,
      name: country.name,
      label: country.name,
      country: country.iso2,
      iso3,
      level: 'country',
      metric: 'gdp',
      measure: 'gdp_market',
      value,
      valueUsd: value,
      unit: 'USD',
      currency: 'USD',
      scale: 'unit',
      priceBasis: 'market prices',
      year,
      lat: place.lat,
      lon: place.lon,
      positionBasis: 'natural-earth-label',
      positionEstimated: false,
      source: 'World Bank WDI',
      sourceId: 'world-bank-wdi',
      sourceUrl: 'https://data.worldbank.org/indicator/NY.GDP.MKTP.CD',
      licence: 'CC BY 4.0',
      region: country.region,
      regionCode: country.regionCode,
    });
  }
  return { points, withoutCoordinates };
}

/**
 * Une géographie StatCan se lit « Province » ou « Ville, Province ». Les
 * agrégats (« Canada », « non-census metropolitan areas », « … part ») ne sont
 * pas des territoires dessinables et sortent ici.
 */
export function canadaGeoParts(geo) {
  const name = String(geo || '').trim();
  if (!name || /^canada$/i.test(name)) return null;
  if (/^non-census/i.test(name)) return null;
  if (/^canadian territorial enclaves/i.test(name)) return null;
  if (/\bpart\b/i.test(name)) return null;
  const comma = name.indexOf(',');
  if (comma === -1) return { key: name, kind: 'province' };
  return {
    key: name.slice(0, comma).trim(),
    kind: 'city',
    province: name.slice(comma + 1).trim(),
  };
}

const CA_PROVINCES = (labels.admin1?.CA || []).map((row) => ({
  ...row,
  key: normalizeGeoName(row.name),
}));

/** La province canadienne correspondant à un nom publié, ou null. */
export function canadaProvincePlace(name) {
  const key = normalizeGeoName(name);
  return CA_PROVINCES.find((row) => row.key === key) || null;
}

/**
 * Points StatCan : dernière année publiée par géographie. Les provinces sont
 * placées sur leur point d'étiquette Natural Earth ; les RMR n'ont aucune
 * coordonnée publiée dans cette édition et sortent comptées, pas déplacées.
 */
export function canadaPoints(csvText, { rate = null } = {}) {
  const points = [];
  const withoutCoordinates = [];
  const latest = new Map();
  for (const row of recordsFromCsv(csvText)) {
    const geo = String(row.GEO || '').trim();
    if (!canadaGeoParts(geo)) continue;
    const year = finite(row.REF_DATE);
    const value = finite(row.VALUE);
    if (year === null || value === null) continue;
    const previous = latest.get(geo);
    if (previous && previous.year >= year) continue;
    latest.set(geo, {
      geo,
      year,
      value,
      dguid: String(row.DGUID || '').trim() || null,
      factor: String(row.SCALAR_FACTOR || '').trim() || null,
    });
  }
  for (const row of latest.values()) {
    const parts = canadaGeoParts(row.geo);
    if (parts.kind !== 'province') {
      withoutCoordinates.push({
        name: row.geo,
        reason: 'coordonnée de RMR non publiée dans cette édition',
      });
      continue;
    }
    const place = canadaProvincePlace(parts.key);
    if (!place) {
      withoutCoordinates.push({ name: row.geo, reason: 'sans coordonnée' });
      continue;
    }
    const multiplier = /million/i.test(row.factor || '') ? 1_000_000 : 1;
    const value = row.value * multiplier;
    const converted =
      Number.isFinite(rate) && rate > 0 ? Math.round(value / rate) : null;
    points.push({
      id: `ca:${row.dguid || row.geo}`,
      name: row.geo,
      label: row.geo,
      country: 'CA',
      level: 'province',
      metric: 'gdp',
      measure: 'gdp_basic_prices',
      value,
      ...(converted === null ? {} : { valueUsd: converted }),
      unit: 'CAD',
      currency: 'CAD',
      scale: 'unit',
      priceBasis: 'basic prices',
      year: row.year,
      lat: place.lat,
      lon: place.lon,
      positionBasis: 'natural-earth-label',
      positionEstimated: false,
      source: 'Statistics Canada, table 36-10-0468',
      sourceId: 'statcan-36100468',
      sourceUrl:
        'https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=3610046801',
      licence: 'Licence du gouvernement ouvert – Canada',
      region: parts.key,
      dguid: row.dguid,
    });
  }
  return { points, withoutCoordinates };
}

async function loadStatcanCsv(fetchImpl) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetchImpl(STATCAN_ZIP, {
      headers: { accept: 'application/zip' },
      signal: controller.signal,
    });
    if (!response.ok)
      throw new Error(`HTTP ${response.status} sur ${STATCAN_ZIP}`);
    return await readZipText(await response.arrayBuffer(), /^36100468\.csv$/i);
  } finally {
    clearTimeout(timer);
  }
}

async function loadExchangeRate(fetchImpl, year) {
  const payload = await fetchJson(
    `${WB_BASE}/country/CA/indicator/${RATE_INDICATOR}?format=json&date=${year}&per_page=10`,
    fetchImpl,
  );
  const rows = Array.isArray(payload?.[1]) ? payload[1] : [];
  for (const row of rows) {
    const value = finite(row?.value);
    if (value !== null && value > 0) return value;
  }
  return null;
}

/** Toutes les observations disponibles, avec ce qui n'a pas pu être placé. */
export async function loadGdp({
  fetchImpl = (...a) => globalThis.fetch(...a),
} = {}) {
  const world = await cached('world', WORLD_TTL_MS, () =>
    settled(async () => {
      const [countries, indicators] = await Promise.all([
        loadWorldBankCountries(fetchImpl),
        loadIndicator(GDP_INDICATOR, fetchImpl),
      ]);
      const built = countryPoints(indicators, countries);
      return {
        points: built.points,
        withoutCoordinates: built.withoutCoordinates,
        countries: countries.length,
        generatedAt: new Date().toISOString(),
      };
    }),
  );
  const canada = await cached('statcan', STATCAN_TTL_MS, () =>
    settled(async () => {
      const csv = await loadStatcanCsv(fetchImpl);
      const rows = recordsFromCsv(csv);
      const years = rows
        .map((row) => finite(row.REF_DATE))
        .filter((year) => year !== null);
      const year = years.length ? Math.max(...years) : null;
      const rate =
        year === null ? null : await loadExchangeRate(fetchImpl, year);
      const built = canadaPoints(csv, { rate });
      return {
        points: built.points,
        withoutCoordinates: built.withoutCoordinates,
        year,
        rate,
        generatedAt: new Date().toISOString(),
      };
    }),
  );
  return {
    points: [...(world.points || []), ...(canada.points || [])],
    world,
    canada,
  };
}

function parseBbox(raw) {
  if (!raw) return null;
  const parts = String(raw)
    .split(',')
    .map((value) => Number(value.trim()));
  if (parts.length !== 4 || !parts.every(Number.isFinite)) return null;
  const [west, south, east, north] = parts;
  if (west >= east || south >= north) return null;
  return { west, south, east, north };
}

export function filterGdpPoints(points, { level, country, bbox, limit } = {}) {
  const wantedLevel = level ? String(level).toLowerCase() : null;
  const wantedCountry = country ? String(country).toUpperCase() : null;
  const kept = [];
  for (const point of points) {
    if (wantedLevel) {
      const own = String(point.level || '').toLowerCase();
      // « region » couvre « province » : c'est la même maille géographique.
      const match =
        own === wantedLevel || (wantedLevel === 'region' && own === 'province');
      if (!match) continue;
    }
    if (
      wantedCountry &&
      String(point.country || '').toUpperCase() !== wantedCountry
    )
      continue;
    if (bbox) {
      if (
        point.lon < bbox.west ||
        point.lon > bbox.east ||
        point.lat < bbox.south ||
        point.lat > bbox.north
      )
        continue;
    }
    kept.push(point);
  }
  kept.sort(
    (left, right) =>
      (right.valueUsd ?? right.value) - (left.valueUsd ?? left.value),
  );
  return kept.slice(0, limit);
}

function statusOf(loaded) {
  const levels = {};
  const sources = {};
  for (const point of loaded.points) {
    levels[point.level] = (levels[point.level] || 0) + 1;
    sources[point.sourceId] = (sources[point.sourceId] || 0) + 1;
  }
  const world = loaded.world || {};
  const canada = loaded.canada || {};
  return {
    layerId: 'gdp',
    label: 'PIB',
    levels,
    sources,
    points: loaded.points.length,
    worldBank: {
      countries: world.countries ?? 0,
      points: (world.points || []).length,
      year: GDP_YEAR,
      withoutCoordinates: (world.withoutCoordinates || []).length,
      error: world.error || null,
    },
    canada: {
      year: canada.year ?? null,
      points: (canada.points || []).length,
      exchangeRate: canada.rate ?? null,
      withoutCoordinates: (canada.withoutCoordinates || []).length,
      error: canada.error || null,
      reasonWithoutCoordinates:
        'les RMR de Statistique Canada n’ont pas de coordonnée publiée dans cette édition : elles sont comptées, jamais placées au hasard',
    },
    generatedAt: new Date().toISOString(),
  };
}

/** Route `/api/pipeline/gdp/points` : le schéma `layer-point/1` du pipeline. */
export async function handle(
  request,
  url,
  { fetchImpl = (...a) => globalThis.fetch(...a) } = {},
) {
  if (!url.pathname.startsWith(`${PREFIX}/`)) return null;
  if (request.method !== 'GET')
    return json(
      405,
      { ok: false, error: 'method_not_allowed' },
      { Allow: 'GET' },
    );

  let loaded;
  try {
    loaded = await loadGdp({ fetchImpl });
  } catch (error) {
    return json(502, {
      ok: false,
      layerId: 'gdp',
      error: 'GDP_UPSTREAM_FAILED',
      reason: String(error?.message || error).slice(0, 200),
    });
  }
  // Sans la Banque mondiale il n'y a pas de couche ; sans StatCan il reste les
  // pays, et la raison est publiée au lieu d'être masquée.
  if (loaded.world?.error)
    return json(502, {
      ok: false,
      layerId: 'gdp',
      error: 'GDP_UPSTREAM_FAILED',
      reason: loaded.world.error,
    });

  if (url.pathname === `${PREFIX}/status`) {
    return json(200, { ok: true, ...statusOf(loaded) });
  }
  if (url.pathname !== `${PREFIX}/points`)
    return json(404, { ok: false, error: 'unknown_gdp_route' });

  const limit = Math.max(
    1,
    Math.min(MAX_LIMIT, Number(url.searchParams.get('limit')) || DEFAULT_LIMIT),
  );
  const points = filterGdpPoints(loaded.points, {
    level: url.searchParams.get('level'),
    country: url.searchParams.get('country'),
    bbox: parseBbox(url.searchParams.get('bbox')),
    limit,
  });
  return json(200, {
    ok: true,
    schema: 'layer-point/1',
    layerId: 'gdp',
    label: 'PIB',
    total: points.length,
    truncated: points.length >= limit,
    points,
    status: statusOf(loaded),
  });
}

export default handle;
