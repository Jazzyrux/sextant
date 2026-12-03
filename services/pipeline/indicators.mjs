/**
 * Indicateurs consolidés — première vague : le PIB.
 *
 * Une couche « PIB » n'est pas un format : c'est une mesure nommée, avec son
 * niveau géographique, son année, son unité et sa source. Ce module assemble
 * trois publications réelles et refuse de compléter les trous :
 *
 *  - Banque mondiale (WDI) : PIB des pays, en dollars courants ;
 *  - Statistique Canada, table 36-10-0468 : PIB aux prix de base des provinces
 *    et des régions métropolitaines de recensement, en millions de CAD ;
 *  - data.gov.au, GRP de Greater Geelong : un PIB régional en millions d'AUD.
 *
 * Une observation sans coordonnée est comptée dans `withoutCoordinates` et
 * n'entre pas dans les points. Un PIB par code postal n'est pas inventé : il
 * n'existe pas dans ces publications et ce module ne le fabrique pas.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const DEFAULT_CACHE = path.join(
  process.env.GEV_PIPELINE_INDICATORS_DIR ||
    path.join(ROOT, '.gev', 'pipeline', 'indicators'),
  'gdp.json',
);
const WORLD_SNAPSHOT = path.join(ROOT, '.gev', 'macro', 'world-snapshot.json');
const DIVISIONS = path.join(ROOT, '.gev', 'divisions');
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const USER_AGENT = 'Sextant pipeline indicators';

const SOURCES = Object.freeze([
  {
    id: 'world-bank-wdi',
    label: 'Banque mondiale — WDI',
    url: 'https://data.worldbank.org/',
    licence: 'CC BY 4.0',
    measure: 'gdp_market',
    levels: ['country'],
  },
  {
    id: 'statcan-36100468',
    label: 'Statistique Canada — table 36-10-0468',
    url: 'https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=3610046801',
    licence: 'Licence du gouvernement ouvert – Canada',
    measure: 'gdp_basic_prices',
    levels: ['province', 'city'],
  },
  {
    id: 'data-gov-au-geelong',
    label: 'data.gov.au — GRP Greater Geelong',
    url: 'https://data.gov.au/data/dataset/gross-regional-product-city-of-greater-geelong',
    licence: 'CC BY 3.0 AU',
    measure: 'grp_expenditure',
    levels: ['city'],
  },
]);

const STATCAN_ZIP =
  'https://www150.statcan.gc.ca/n1/tbl/csv/36100468-eng.zip';
const GEELONG_DATASTORE =
  'https://data.gov.au/data/api/3/action/datastore_search?resource_id=6e31e27b-2d93-40fe-996d-615f82e2253a&limit=100';

/** Un CSV avec guillemets, virgules et retours de ligne dans les cellules. */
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

function recordsFromCsv(text) {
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

/** Lit le premier CSV d'une archive ZIP, sans dépendre d'un paquet tiers. */
export function readZipCsv(buffer, matcher = /\.csv$/i) {
  const data = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  const end = data.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0) throw new Error('archive ZIP sans répertoire central');
  const entries = data.readUInt16LE(end + 10);
  let offset = data.readUInt32LE(end + 16);
  for (let index = 0; index < entries; index += 1) {
    if (data.readUInt32LE(offset) !== 0x02014b50)
      throw new Error('en-tête central ZIP illisible');
    const method = data.readUInt16LE(offset + 10);
    const compressedSize = data.readUInt32LE(offset + 20);
    const nameLength = data.readUInt16LE(offset + 28);
    const extraLength = data.readUInt16LE(offset + 30);
    const commentLength = data.readUInt16LE(offset + 32);
    const localOffset = data.readUInt32LE(offset + 42);
    const name = data
      .subarray(offset + 46, offset + 46 + nameLength)
      .toString('utf8');
    if (matcher.test(name)) {
      if (data.readUInt32LE(localOffset) !== 0x04034b50)
        throw new Error('en-tête local ZIP illisible');
      const localNameLength = data.readUInt16LE(localOffset + 26);
      const localExtraLength = data.readUInt16LE(localOffset + 28);
      const start = localOffset + 30 + localNameLength + localExtraLength;
      const compressed = data.subarray(start, start + compressedSize);
      if (method === 0) return compressed.toString('utf8');
      if (method === 8) return inflateRawSync(compressed).toString('utf8');
      throw new Error(`compression ZIP non prise en charge : ${method}`);
    }
    offset += 46 + nameLength + extraLength + commentLength;
  }
  throw new Error('archive ZIP sans CSV');
}

function finite(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const cleaned = String(value)
    .replace(/\u00a0/g, ' ')
    .replace(/[$£€\s]/g, '')
    .replace(/,/g, '');
  const numeric = Number(cleaned);
  return Number.isFinite(numeric) ? numeric : null;
}

function yearOf(value) {
  const match = String(value ?? '').match(/(19|20)\d{2}/);
  return match ? Number(match[0]) : null;
}

function fold(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[’']/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function readJson(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

/**
 * Index des provinces et des villes d'un pays, à partir des catalogues
 * Natural Earth déjà présents dans le dépôt. Une ville absente reste absente.
 */
export function loadGazetteer(country, {
  divisionsDir = DIVISIONS,
} = {}) {
  const code = String(country || '').toUpperCase();
  const states = readJson(path.join(divisionsDir, 'states.json'), []);
  const places = readJson(path.join(divisionsDir, 'places.geojson'), null);
  const provinces = new Map();
  const cities = new Map();
  for (const state of Array.isArray(states) ? states : []) {
    if (String(state.country_code || '').toUpperCase() !== code) continue;
    const name = String(state.name || '').trim();
    const lat = finite(state.latitude);
    const lon = finite(state.longitude);
    if (!name || lat === null || lon === null) continue;
    provinces.set(fold(name), {
      name,
      lat,
      lon,
      level: 'province',
      basis: 'natural-earth:admin-1',
    });
  }
  for (const feature of Array.isArray(places?.features) ? places.features : []) {
    const properties = feature?.properties || {};
    if (String(properties.ISO_A2 || '').toUpperCase() !== code) continue;
    const name = String(properties.NAME || properties.NAMEASCII || '').trim();
    const lat = finite(properties.LATITUDE);
    const lon = finite(properties.LONGITUDE);
    if (!name || lat === null || lon === null) continue;
    const key = fold(name);
    const previous = cities.get(key);
    const population = finite(properties.POP_MAX) || 0;
    if (!previous || population > previous.population) {
      cities.set(key, {
        name,
        lat,
        lon,
        level: 'city',
        basis: 'natural-earth:populated-places',
        population,
      });
    }
  }
  return {
    provinces,
    cities,
    resolve(name, { level = null } = {}) {
      const key = fold(name);
      if (!key) return null;
      if (!level || level === 'province') {
        const province = provinces.get(key);
        if (province) return province;
      }
      if (!level || level === 'city') {
        const city = cities.get(key);
        if (city) return city;
      }
      return null;
    },
  };
}

async function fetchBuffer(url, { fetchImpl = globalThis.fetch, timeoutMs = 45_000 } = {}) {
  const response = await fetchImpl(url, {
    headers: { Accept: '*/*', 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} sur ${url}`);
  return Buffer.from(await response.arrayBuffer());
}

async function fetchJson(url, options = {}) {
  const response = await fetchImplWithTimeout(url, options);
  if (!response.ok) throw new Error(`HTTP ${response.status} sur ${url}`);
  return response.json();
}

async function fetchImplWithTimeout(url, { fetchImpl = globalThis.fetch, timeoutMs = 30_000 } = {}) {
  return fetchImpl(url, {
    headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(timeoutMs),
  });
}

/** Taux de change officiel annuel (LCU pour 1 USD), Banque mondiale. */
async function officialRate(countryCode, year, options = {}) {
  if (!countryCode || !year) return null;
  try {
    const payload = await fetchJson(
      `https://api.worldbank.org/v2/country/${encodeURIComponent(countryCode)}/indicator/PA.NUS.FCRF?format=json&date=${year}&per_page=10`,
      options,
    );
    const rows = Array.isArray(payload?.[1]) ? payload[1] : [];
    const row = rows.find((entry) => Number(entry?.date) === Number(year));
    const rate = finite(row?.value);
    return rate && rate > 0 ? rate : null;
  } catch {
    return null;
  }
}

function countryPoints(world) {
  const points = [];
  const skipped = [];
  for (const country of Array.isArray(world?.countries) ? world.countries : []) {
    const gdp = country?.values?.gdpUsd;
    const value = finite(gdp?.value);
    const lat = finite(country?.lat);
    const lon = finite(country?.lon);
    if (value === null || value <= 0) {
      skipped.push({ name: country?.name || country?.iso3, reason: 'sans PIB' });
      continue;
    }
    if (lat === null || lon === null) {
      skipped.push({
        name: country?.name || country?.iso3,
        reason: 'sans coordonnée',
      });
      continue;
    }
    points.push({
      id: `wb:${country.iso3 || country.name}`,
      name: country.name || country.iso3,
      label: country.name || country.iso3,
      country: country.iso3 || null,
      iso3: country.iso3 || null,
      level: 'country',
      metric: 'gdp',
      measure: 'gdp_market',
      value,
      valueUsd: value,
      unit: 'USD',
      currency: 'USD',
      scale: 'unit',
      priceBasis: 'market prices',
      year: yearOf(gdp?.year),
      lat,
      lon,
      positionBasis: country.positionBasis || 'capital',
      positionEstimated: country.positionEstimated === true,
      source: 'World Bank WDI',
      sourceId: 'world-bank-wdi',
      sourceUrl: 'https://data.worldbank.org/indicator/NY.GDP.MKTP.CD',
      licence: 'CC BY 4.0',
      region: country.region || null,
      regionCode: country.regionCode || null,
      fetchedAt: world.generatedAt || null,
    });
  }
  return { points, skipped };
}

function canadaGeoParts(geo) {
  const name = String(geo || '').trim();
  if (!name || /^canada$/i.test(name)) return null;
  if (/^non-census/i.test(name)) return null;
  if (/^canadian territorial enclaves/i.test(name)) return null;
  if (/\bpart\b/i.test(name)) return null;
  const comma = name.indexOf(',');
  if (comma === -1) return { key: name, kind: 'province' };
  const city = name.slice(0, comma).trim();
  const province = name.slice(comma + 1).trim();
  return { key: city, kind: 'city', province };
}

/**
 * Transforme la table StatCan en observations. Le fichier contient 14 années
 * et 66 géographies ; on garde la dernière année publiée par géographie, et on
 * ignore les agrégats « non-census metropolitan areas ».
 */
export function canadaGdpPoints(csvText, {
  gazetteer = loadGazetteer('CA'),
  sourceYear = null,
} = {}) {
  const rows = recordsFromCsv(csvText);
  const latest = new Map();
  for (const row of rows) {
    const geo = String(row.GEO || '').trim();
    const parts = canadaGeoParts(geo);
    if (!parts) continue;
    const year = yearOf(row.REF_DATE);
    const value = finite(row.VALUE);
    if (year === null || value === null) continue;
    if (sourceYear !== null && year !== sourceYear) continue;
    const previous = latest.get(geo);
    if (previous && previous.year >= year) continue;
    latest.set(geo, {
      geo,
      year,
      value,
      dguid: String(row.DGUID || '').trim() || null,
      uom: String(row.UOM || '').trim() || null,
      factor: String(row.SCALAR_FACTOR || '').trim() || null,
    });
  }
  const points = [];
  const skipped = [];
  for (const row of latest.values()) {
    const parts = canadaGeoParts(row.geo);
    const candidates = [
      parts.key,
      parts.key.replace(/^greater\s+/i, ''),
      parts.key.split(/\s*[–-]\s*/)[0],
    ].filter(Boolean);
    const place =
      parts.kind === 'province'
        ? gazetteer.resolve(parts.key, { level: 'province' })
        : candidates
            .map((candidate) =>
              gazetteer.resolve(candidate, { level: 'city' }),
            )
            .find(Boolean);
    if (!place) {
      skipped.push({ name: row.geo, reason: 'sans position' });
      continue;
    }
    const multiplier = /million/i.test(row.factor || '') ? 1_000_000 : 1;
    const value = row.value * multiplier;
    points.push({
      id: `ca:${row.dguid || row.geo}`,
      name: row.geo,
      label: row.geo,
      country: 'CA',
      level: parts.kind,
      metric: 'gdp',
      measure: 'gdp_basic_prices',
      value,
      unit: 'CAD',
      currency: 'CAD',
      scale: 'unit',
      priceBasis: 'basic prices',
      year: row.year,
      lat: place.lat,
      lon: place.lon,
      positionBasis: place.basis,
      positionEstimated: false,
      source: 'Statistics Canada, table 36-10-0468',
      sourceId: 'statcan-36100468',
      sourceUrl:
        'https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=3610046801',
      licence: 'Licence du gouvernement ouvert – Canada',
      region: parts.province || null,
      dguid: row.dguid,
      fetchedAt: new Date().toISOString(),
    });
  }
  return { points, skipped };
}

/** GRP de Greater Geelong (une seule ville publiée dans ce jeu). */
export function geelongGdpPoints(payload, {
  gazetteer = loadGazetteer('AU'),
} = {}) {
  const records = Array.isArray(payload?.result?.records)
    ? payload.result.records
    : Array.isArray(payload?.records)
      ? payload.records
      : [];
  const row = records.find(
    (entry) =>
      String(entry['GRP Expenditure Method $M'] || '').trim() ===
      'Gross Regional Product',
  );
  if (!row) return { points: [], skipped: [{ name: 'Greater Geelong', reason: 'GRP absent' }] };
  const column = Object.keys(row).find((key) =>
    /^Greater Geelong/i.test(key),
  );
  const valueMillion = finite(column ? row[column] : null);
  const place = gazetteer.resolve('Geelong', { level: 'city' });
  if (valueMillion === null || !place)
    return {
      points: [],
      skipped: [
        {
          name: 'Greater Geelong',
          reason: valueMillion === null ? 'valeur absente' : 'sans position',
        },
      ],
    };
  const year = yearOf(column);
  return {
    points: [
      {
        id: 'au:greater-geelong',
        name: 'Greater Geelong',
        label: 'Greater Geelong',
        country: 'AU',
        level: 'city',
        metric: 'gdp',
        measure: 'grp_expenditure',
        value: valueMillion * 1_000_000,
        unit: 'AUD',
        currency: 'AUD',
        scale: 'unit',
        priceBasis: 'expenditure method',
        year,
        lat: place.lat,
        lon: place.lon,
        positionBasis: place.basis,
        positionEstimated: false,
        source: 'data.gov.au — Gross Regional Product, City of Greater Geelong',
        sourceId: 'data-gov-au-geelong',
        sourceUrl:
          'https://data.gov.au/data/dataset/gross-regional-product-city-of-greater-geelong',
        licence: 'CC BY 3.0 AU',
        region: 'Victoria',
        fetchedAt: new Date().toISOString(),
      },
    ],
    skipped: [],
  };
}

async function addExchangeRates(points, { fetchImpl = globalThis.fetch } = {}) {
  const rates = new Map();
  for (const point of points) {
    if (point.currency === 'USD' || !point.currency || !point.year) continue;
    const key = `${point.country}:${point.year}`;
    if (!rates.has(key)) {
      rates.set(
        key,
        await officialRate(point.country, point.year, { fetchImpl }),
      );
    }
    const rate = rates.get(key);
    if (!rate) continue;
    point.fxRate = rate;
    point.fxSource = 'World Bank PA.NUS.FCRF';
    point.valueUsd = point.value / rate;
  }
  return points;
}

function summarize(points, skipped, generatedAt) {
  const byLevel = {};
  const bySource = {};
  const byMeasure = {};
  for (const point of points) {
    byLevel[point.level] = (byLevel[point.level] || 0) + 1;
    bySource[point.sourceId] = (bySource[point.sourceId] || 0) + 1;
    byMeasure[point.measure] = (byMeasure[point.measure] || 0) + 1;
  }
  return {
    version: 1,
    generatedAt,
    theme: 'economy',
    layerId: 'gdp',
    label: 'PIB',
    schema: 'layer-point/1',
    count: points.length,
    levels: byLevel,
    sources: bySource,
    measures: byMeasure,
    skipped,
    withoutCoordinates: skipped.filter((row) =>
      /position|coordonnée/i.test(row.reason),
    ).length,
    sourceCatalog: SOURCES,
  };
}

/**
 * Construit le snapshot consolidé. Les erreurs d'une source n'effacent pas les
 * autres : elles sont consignées dans `errors` et la couche continue avec les
 * observations réellement obtenues.
 */
export async function buildGdpSnapshot({
  fetchImpl = globalThis.fetch,
  cacheFile = DEFAULT_CACHE,
  now = new Date(),
  worldFile = WORLD_SNAPSHOT,
  divisionsDir = DIVISIONS,
} = {}) {
  const world = readJson(worldFile, null);
  if (!world) throw new Error(`snapshot macro introuvable : ${worldFile}`);
  const countries = countryPoints(world);
  const points = [...countries.points];
  const skipped = [...countries.skipped];
  const errors = [];
  const gazetteers = {
    CA: loadGazetteer('CA', { divisionsDir }),
    AU: loadGazetteer('AU', { divisionsDir }),
  };

  try {
    const archive = await fetchBuffer(STATCAN_ZIP, { fetchImpl });
    const canada = canadaGdpPoints(readZipCsv(archive), {
      gazetteer: gazetteers.CA,
    });
    points.push(...canada.points);
    skipped.push(...canada.skipped);
  } catch (error) {
    errors.push({
      source: 'statcan-36100468',
      error: String(error?.message || error).slice(0, 240),
    });
  }

  try {
    const payload = await fetchJson(GEELONG_DATASTORE, { fetchImpl });
    const geelong = geelongGdpPoints(payload, {
      gazetteer: gazetteers.AU,
    });
    points.push(...geelong.points);
    skipped.push(...geelong.skipped);
  } catch (error) {
    errors.push({
      source: 'data-gov-au-geelong',
      error: String(error?.message || error).slice(0, 240),
    });
  }

  await addExchangeRates(points, { fetchImpl });
  const generatedAt = now.toISOString();
  const snapshot = summarize(points, skipped, generatedAt);
  snapshot.errors = errors;
  snapshot.points = points.sort((left, right) => {
    if (left.level !== right.level) return left.level === 'country' ? -1 : 1;
    return (right.valueUsd ?? 0) - (left.valueUsd ?? 0);
  });
  snapshot.cached = false;
  if (cacheFile) {
    fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
    const temporary = `${cacheFile}.${process.pid}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify(snapshot));
    fs.renameSync(temporary, cacheFile);
  }
  return snapshot;
}

function readCached(cacheFile) {
  const cached = readJson(cacheFile, null);
  if (!cached || !Array.isArray(cached.points)) return null;
  return cached;
}

/** Lit le cache frais, sinon reconstruit ; une erreur laisse un cache daté. */
export async function loadGdpSnapshot({
  force = false,
  fetchImpl = globalThis.fetch,
  cacheFile = DEFAULT_CACHE,
  now = new Date(),
  worldFile = WORLD_SNAPSHOT,
  divisionsDir = DIVISIONS,
} = {}) {
  const cached = readCached(cacheFile);
  const age = cached?.generatedAt
    ? now.getTime() - Date.parse(cached.generatedAt)
    : Infinity;
  if (!force && cached && Number.isFinite(age) && age >= 0 && age < CACHE_TTL_MS)
    return { ...cached, cached: true };
  try {
    return await buildGdpSnapshot({
      fetchImpl,
      cacheFile,
      now,
      worldFile,
      divisionsDir,
    });
  } catch (error) {
    if (cached)
      return {
        ...cached,
        cached: true,
        stale: true,
        error: String(error?.message || error).slice(0, 300),
      };
    throw error;
  }
}

export function filterGdpPoints(
  snapshot,
  { level = null, country = null, bbox = null, limit = 5000 } = {},
) {
  const levels = level
    ? String(level)
        .split(',')
        .map((value) => value.trim())
        .filter(Boolean)
    : null;
  const countries = country
    ? String(country)
        .split(',')
        .map((value) => value.trim().toUpperCase())
        .filter(Boolean)
    : null;
  const box = Array.isArray(bbox) && bbox.length === 4 ? bbox.map(Number) : null;
  return (snapshot?.points || [])
    .filter((point) => !levels || levels.includes(point.level))
    .filter((point) => !countries || countries.includes(String(point.country)))
    .filter((point) => {
      if (!box || box.some((value) => !Number.isFinite(value))) return true;
      const [west, south, east, north] = box;
      return (
        point.lat >= south &&
        point.lat <= north &&
        (west <= east
          ? point.lon >= west && point.lon <= east
          : point.lon >= west || point.lon <= east)
      );
    })
    .slice(0, Math.max(1, Math.min(Number(limit) || 5000, 20_000)));
}

export function gdpStatus(snapshot) {
  return {
    ok: true,
    layerId: 'gdp',
    label: 'PIB',
    generatedAt: snapshot.generatedAt || null,
    cached: snapshot.cached === true,
    stale: snapshot.stale === true,
    count: snapshot.count || 0,
    levels: snapshot.levels || {},
    sources: snapshot.sources || {},
    measures: snapshot.measures || {},
    skipped: snapshot.skipped || [],
    errors: snapshot.errors || [],
    sourceCatalog: snapshot.sourceCatalog || SOURCES,
  };
}

export { DEFAULT_CACHE as GDP_CACHE_FILE, SOURCES as GDP_SOURCES };
