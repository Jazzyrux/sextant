import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';

/**
 * The worldwide macro agent.
 *
 * Two different jobs, deliberately kept apart:
 *
 *  1. National data for *every* country and economy the World Bank publishes:
 *     population, GDP, life expectancy, urbanisation, age structure and more.
 *     Values are reported as published, with their year; a missing value stays
 *     missing.
 *
 *  2. Discovery of subnational macro sources on public CKAN portals. This is a
 *     metadata search, not a download: the agent records a candidate with its
 *     licence and inferred granularity, and never calls a postal code a
 *     statistical level unless the dataset itself says so.
 *
 * There is no scraping of search engines, no account, no key and no paywall.
 * The agent can run around the clock because every pass is bounded and state is
 * written after each one.
 */

export const MACRO_WORLD_VERSION = 1;
export const MACRO_WORLD_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
export const MACRO_WORLD_PORTALS_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const MACRO_WORLD_INTERVAL_MS = 6 * 60 * 60 * 1000;
export const MACRO_WORLD_SOURCE_LIMIT = 800;

const WORLDBANK_BASE = 'https://api.worldbank.org/v2';
const WORLDBANK_COUNTRIES = `${WORLDBANK_BASE}/country?format=json&per_page=400`;
const WORLDBANK_UA = 'Sextant macro-world agent';
const DATAPORTALS_JSON = 'https://dataportals.org/api/data.json';

export const WORLD_INDICATORS = Object.freeze([
  {
    id: 'SP.POP.TOTL',
    key: 'population',
    label: 'Population',
    unit: 'people',
    kind: 'reported',
  },
  {
    id: 'NY.GDP.MKTP.CD',
    key: 'gdpUsd',
    label: 'GDP',
    unit: 'current US$',
    kind: 'reported',
  },
  {
    id: 'NY.GDP.PCAP.CD',
    key: 'gdpPerCapitaUsd',
    label: 'GDP per capita',
    unit: 'current US$',
    kind: 'reported',
  },
  {
    id: 'SP.DYN.LE00.IN',
    key: 'lifeExpectancy',
    label: 'Life expectancy',
    unit: 'years',
    kind: 'reported',
  },
  {
    id: 'SP.URB.TOTL.IN.ZS',
    key: 'urbanPopulationPct',
    label: 'Urban population',
    unit: '% of total',
    kind: 'reported',
  },
  {
    id: 'SP.POP.0014.TO.ZS',
    key: 'age0to14Pct',
    label: 'Population aged 0–14',
    unit: '% of total',
    kind: 'reported',
  },
  {
    id: 'SP.POP.65UP.TO.ZS',
    key: 'age65plusPct',
    label: 'Population aged 65+',
    unit: '% of total',
    kind: 'reported',
  },
  {
    id: 'IT.NET.USER.ZS',
    key: 'internetUsersPct',
    label: 'Internet users',
    unit: '% of population',
    kind: 'reported',
  },
]);

export const MACRO_DISCOVERY_TERMS = Object.freeze([
  'population',
  'census',
  'household income',
  'gross domestic product',
  'municipal population',
  'postal code',
  'county statistics',
  'iris',
]);

const GRANULARITY_RULES = Object.freeze([
  { value: 'postal', pattern: /\b(postal|postcode|post code|zip)\w*\b/i },
  { value: 'iris', pattern: /\b(iris)\w*\b/i },
  {
    value: 'tract',
    pattern: /\b(census tract|tract|block group|enumeration area)\w*\b/i,
  },
  { value: 'county', pattern: /\b(county|comté|comte|kreis)\w*\b/i },
  {
    value: 'municipal',
    pattern:
      /\b(municipal|municipality|commune|communes|district|subdistrict|ward|township)\w*\b/i,
  },
  { value: 'province', pattern: /\b(province|prefecture|state|region)\w*\b/i },
  { value: 'grid', pattern: /\b(grid|raster|geotiff|carroyage)\w*\b/i },
]);

const COUNTRY_ALIASES = Object.freeze({
  'bolivia (plurinational state of)': 'BOL',
  'brunei darussalam': 'BRN',
  'cabo verde': 'CPV',
  'congo, dem. rep.': 'COD',
  'congo, rep.': 'COG',
  'czech republic': 'CZE',
  'egypt, arab rep.': 'EGY',
  'hong kong sar, china': 'HKG',
  'iran, islamic rep.': 'IRN',
  'korea, dem. people’s rep.': 'PRK',
  "korea, dem. people's rep.": 'PRK',
  'korea, rep.': 'KOR',
  'kyrgyz republic': 'KGZ',
  'lao pdr': 'LAO',
  'macao sar, china': 'MAC',
  'micronesia, fed. sts.': 'FSM',
  'russian federation': 'RUS',
  'sint maarten (dutch part)': 'SXM',
  'slovak republic': 'SVK',
  'st. kitts and nevis': 'KNA',
  'st. lucia': 'LCA',
  'st. vincent and the grenadines': 'VCT',
  'syrian arab republic': 'SYR',
  türkiye: 'TUR',
  turkiye: 'TUR',
  'united kingdom': 'GBR',
  'united states': 'USA',
  'united states of america': 'USA',
  'venezuela, rb': 'VEN',
  'viet nam': 'VNM',
  'west bank and gaza': 'PSE',
  'yemen, rep.': 'YEM',
});

function macroWorldDir() {
  const configured = process.env.GEV_MACRO_DIR;
  if (configured && configured.trim())
    return resolve(process.cwd(), configured.trim());
  return resolve(process.cwd(), '.gev', 'macro');
}

export function macroWorldSnapshotPath() {
  return join(macroWorldDir(), 'world-snapshot.json');
}

export function macroWorldStatePath() {
  const configured = process.env.GEV_MACRO_WORLD_STATE;
  if (configured && configured.trim())
    return resolve(process.cwd(), configured.trim());
  return join(macroWorldDir(), 'world-state.json');
}

export function macroWorldPortalsPath() {
  return join(macroWorldDir(), 'world-portals.json');
}

export function normalizeCountryName(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(the|republic|of|and)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const COUNTRY_CODE_ALIASES = Object.freeze({ UK: 'GB', EL: 'GR' });

export function countryIso2(value) {
  const code = String(value || '')
    .trim()
    .toUpperCase()
    .slice(0, 2);
  return COUNTRY_CODE_ALIASES[code] || code;
}

function finite(value) {
  if (value === null || value === undefined || value === '') return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

function coordinate(value, min, max) {
  const numeric = finite(value);
  if (numeric === null || numeric < min || numeric > max) return null;
  return numeric;
}

function clean(value, max = 300) {
  if (value === null || value === undefined) return null;
  const text = String(value).replace(/\s+/g, ' ').trim();
  return text ? text.slice(0, max) : null;
}

function writeJson(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(value)}\n`);
  renameSync(temporary, path);
}

function readJson(path) {
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

/** Read the last World Bank snapshot without touching the network. */
export function readMacroWorldSnapshot(file = macroWorldSnapshotPath()) {
  const snapshot = readJson(file);
  if (snapshot?.version !== MACRO_WORLD_VERSION) return null;
  return snapshot;
}

/** Read the persisted agent state, including cursor and discovered sources. */
export function readMacroWorldState(file = macroWorldStatePath()) {
  const state = readJson(file);
  if (!state || state.version !== MACRO_WORLD_VERSION)
    return {
      version: MACRO_WORLD_VERSION,
      runs: 0,
      lastRunAt: null,
      portalCursor: 0,
      termCursor: 0,
      sources: [],
      errors: [],
    };
  return state;
}

/**
 * Turn the World Bank country directory into a complete, auditable roster.
 * The API includes regional aggregates; they are not countries and are excluded.
 */
export function parseWorldBankCountries(payload) {
  const rows = Array.isArray(payload) ? payload[1] : payload;
  if (!Array.isArray(rows)) return [];
  return rows
    .filter(
      (row) =>
        row &&
        row.id &&
        row.iso2Code &&
        row.region &&
        row.region.id !== 'NA' &&
        row.region.value !== 'Aggregates',
    )
    .map((row) => {
      const iso3 = String(row.id).toUpperCase();
      return {
        iso3,
        iso2: countryIso2(row.iso2Code),
        name: clean(row.name, 120),
        region: clean(row.region?.value, 120),
        regionCode: clean(row.region?.id, 8),
        incomeLevel: clean(row.incomeLevel?.value, 80),
        lendingType: clean(row.lendingType?.value, 80),
        capital: clean(row.capitalCity, 120),
        lat: coordinate(row.latitude, -90, 90),
        lon: coordinate(row.longitude, -180, 180),
        positionBasis: 'capital',
        positionEstimated: false,
        source: 'World Bank country directory',
        licence: 'CC BY 4.0',
      };
    })
    .filter((row) => row.iso3 && row.iso2);
}

/** Parse one World Bank indicator response; null values are not converted to 0. */
export function parseWorldBankIndicator(payload, indicatorId) {
  const rows = Array.isArray(payload) ? payload[1] : null;
  if (!Array.isArray(rows)) return [];
  return rows
    .map((row) => ({
      iso3: String(row?.countryiso3code || '').toUpperCase(),
      countryName: clean(row?.country?.value, 120),
      year: finite(row?.date),
      value: finite(row?.value),
    }))
    .filter(
      (row) => row.iso3 && row.value !== null && Number.isFinite(row.year),
    )
    .map((row) => ({ ...row, indicatorId }));
}

/**
 * Merge indicator rows into the country roster. The snapshot keeps the year of
 * every value, because a 2023 population is not a 2025 population.
 */
export function mergeWorldBankIndicators(countries, rowsByIndicator) {
  const byIso = new Map(
    countries.map((country) => [country.iso3, { ...country, values: {} }]),
  );
  for (const indicator of WORLD_INDICATORS) {
    for (const row of rowsByIndicator[indicator.key] || []) {
      const country = byIso.get(row.iso3);
      if (!country) continue;
      country.values[indicator.key] = {
        value: row.value,
        year: row.year,
        indicatorId: row.indicatorId,
        kind: indicator.kind,
      };
    }
  }
  return [...byIso.values()];
}

export function worldSnapshotStatus(snapshot) {
  const countries = Array.isArray(snapshot?.countries)
    ? snapshot.countries
    : [];
  const withPopulation = countries.filter((country) =>
    Number.isFinite(country.values?.population?.value),
  ).length;
  const withGdp = countries.filter((country) =>
    Number.isFinite(country.values?.gdpUsd?.value),
  ).length;
  const withAny = countries.filter((country) =>
    Object.values(country.values || {}).some((entry) =>
      Number.isFinite(entry?.value),
    ),
  ).length;
  const withPosition = countries.filter(
    (country) =>
      Number.isFinite(country.lat) && Number.isFinite(country.lon),
  ).length;
  return {
    available: Boolean(countries.length),
    generatedAt: snapshot?.generatedAt || null,
    stale: Boolean(snapshot?.stale),
    countries: countries.length,
    withPopulation,
    withGdp,
    withAny,
    withPosition,
    indicators: WORLD_INDICATORS.map((indicator) => ({
      ...indicator,
      countries: countries.filter((country) =>
        Number.isFinite(country.values?.[indicator.key]?.value),
      ).length,
    })),
    errors: snapshot?.errors || [],
    source: 'World Bank World Development Indicators',
    licence: 'CC BY 4.0',
    note: 'Valeurs nationales publiées par la Banque mondiale ; une valeur absente reste absente.',
  };
}

/** Country points for the globe, with the capital position explicitly named. */
export function queryWorldPoints(
  snapshot,
  { country = null, region = null, limit = 400 } = {},
) {
  const countryFilter = country ? String(country).toUpperCase() : null;
  const regionFilter = region ? String(region).toUpperCase() : null;
  const points = (snapshot?.countries || [])
    .filter((row) => Number.isFinite(row.lat) && Number.isFinite(row.lon))
    .filter(
      (row) =>
        (!countryFilter ||
          row.iso2 === countryFilter ||
          row.iso3 === countryFilter) &&
        (!regionFilter || row.regionCode === regionFilter),
    )
    .map((row) => {
      const values = row.values || {};
      const population = values.population || null;
      const gdp = values.gdpUsd || null;
      const gdpPerCapita = values.gdpPerCapitaUsd || null;
      return {
        id: `world:${row.iso3}`,
        country: row.iso2,
        iso3: row.iso3,
        name: row.name,
        region: row.region,
        regionCode: row.regionCode,
        incomeLevel: row.incomeLevel,
        capital: row.capital,
        lat: row.lat,
        lon: row.lon,
        granularity: 'country',
        positionBasis: 'capital',
        positionEstimated: false,
        population: population?.value ?? null,
        populationYear: population?.year ?? null,
        gdpUsd: gdp?.value ?? null,
        gdpYear: gdp?.year ?? null,
        gdpPerCapitaUsd: gdpPerCapita?.value ?? null,
        gdpPerCapitaYear: gdpPerCapita?.year ?? null,
        values,
        source: 'World Bank WDI',
        licence: 'CC BY 4.0',
        reported: true,
      };
    })
    .sort(
      (left, right) =>
        (right.population || -1) - (left.population || -1) ||
        left.name.localeCompare(right.name),
    );
  return {
    points: points.slice(0, Math.max(1, Math.min(Number(limit) || 400, 400))),
    total: points.length,
  };
}

async function fetchJson(
  url,
  { fetchImpl = globalThis.fetch, timeoutMs = 30_000 } = {},
) {
  if (typeof fetchImpl !== 'function')
    throw new TypeError('A fetch implementation is required');
  const response = await fetchImpl(url, {
    headers: {
      Accept: 'application/json',
      'User-Agent': WORLDBANK_UA,
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} on ${url}`);
  return response.json();
}

/**
 * Build or reuse the national snapshot. Each indicator is one request; a failed
 * indicator does not erase the ones that answered.
 */
export async function buildMacroWorldSnapshot({
  fetchImpl = globalThis.fetch,
  force = false,
  file = macroWorldSnapshotPath(),
  now = Date.now(),
  timeoutMs = 30_000,
} = {}) {
  const cached = readMacroWorldSnapshot(file);
  if (
    cached &&
    !force &&
    cached.generatedAt &&
    now - Date.parse(cached.generatedAt) < MACRO_WORLD_CACHE_TTL_MS
  )
    return cached;

  const errors = [];
  let countryPayload;
  try {
    countryPayload = await fetchJson(WORLDBANK_COUNTRIES, {
      fetchImpl,
      timeoutMs,
    });
  } catch (error) {
    if (cached) {
      return {
        ...cached,
        stale: true,
        errors: [
          ...(cached.errors || []),
          { stage: 'countries', error: String(error?.message || error) },
        ],
      };
    }
    throw error;
  }
  const countries = parseWorldBankCountries(countryPayload);
  const rowsByIndicator = {};
  const indicatorResults = await Promise.allSettled(
    WORLD_INDICATORS.map(async (indicator) => {
      const url = `${WORLDBANK_BASE}/country/all/indicator/${encodeURIComponent(
        indicator.id,
      )}?format=json&per_page=20000&mrnev=1`;
      const payload = await fetchJson(url, { fetchImpl, timeoutMs });
      return {
        indicator,
        rows: parseWorldBankIndicator(payload, indicator.id),
      };
    }),
  );
  for (const result of indicatorResults) {
    if (result.status === 'fulfilled') {
      rowsByIndicator[result.value.indicator.key] = result.value.rows;
    } else {
      errors.push({
        stage: 'indicator',
        error: String(result.reason?.message || result.reason).slice(0, 240),
      });
    }
  }
  const merged = mergeWorldBankIndicators(countries, rowsByIndicator);
  const snapshot = {
    version: MACRO_WORLD_VERSION,
    generatedAt: new Date(now).toISOString(),
    source: 'World Bank World Development Indicators',
    sourceUrl: 'https://data.worldbank.org/',
    licence: 'CC BY 4.0',
    indicators: WORLD_INDICATORS,
    countries: merged,
    errors,
    stale: false,
  };
  writeJson(file, snapshot);
  return snapshot;
}

/**
 * Normalize the public DataPortals registry. Unlike a geocoded catalogue, its
 * rows carry an ISO country code, so a portal is never attributed to the wrong
 * country. Only explicit CKAN API endpoints are queried; other portal types are
 * still recorded as candidates for a later adapter.
 */
export function parsePortalCatalog(payload) {
  const rows = Array.isArray(payload)
    ? payload
    : payload && typeof payload === 'object'
      ? Object.values(payload)
      : [];
  const portals = [];
  const seen = new Set();
  for (const row of rows) {
    const href = clean(row?.url, 500);
    const countryCode = countryIso2(row?.country);
    if (!href || !countryCode) continue;
    let base;
    try {
      const parsed = new URL(href);
      if (parsed.protocol !== 'https:') continue;
      base = `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
    } catch {
      continue;
    }
    const type = clean(row?.api_type, 120);
    const endpoint = clean(row?.api_endpoint, 500);
    const apiCandidates = ckanApiCandidates({ type, endpoint });
    const key = `${countryCode}:${base}`.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    portals.push({
      id: clean(row?.name, 100) || base,
      title: clean(row?.title, 160) || base,
      url: base,
      countryCode,
      countryName: countryCode,
      apiType: type,
      apiEndpoint: endpoint,
      datasets: 0,
      apiCandidates,
      source: 'DataPortals.org',
    });
  }
  return portals.sort(
    (left, right) =>
      right.apiCandidates.length - left.apiCandidates.length ||
      left.title.localeCompare(right.title),
  );
}

/** Build CKAN search URLs from the registry's explicit API endpoints only. */
function ckanApiCandidates({ type, endpoint }) {
  if (!endpoint || !/ckan/i.test(type || '')) return [];
  const base = endpoint.replace(/\/+$/, '');
  const candidates = [];
  if (/package_search$/.test(base)) candidates.push(base);
  else if (/\/api\/3\/action$/.test(base))
    candidates.push(`${base}/package_search`);
  else if (/\/api\/3$/.test(base))
    candidates.push(`${base}/action/package_search`);
  else if (/\/api$/.test(base))
    candidates.push(`${base}/3/action/package_search`);
  else candidates.push(`${base}/action/package_search`);
  return [...new Set(candidates)];
}

export async function loadMacroWorldPortals({
  fetchImpl = globalThis.fetch,
  force = false,
  file = macroWorldPortalsPath(),
  now = Date.now(),
  timeoutMs = 45_000,
} = {}) {
  const cached = readJson(file);
  if (
    cached?.portals &&
    !force &&
    cached.generatedAt &&
    now - Date.parse(cached.generatedAt) < MACRO_WORLD_PORTALS_TTL_MS
  )
    return cached;
  const payload = await fetchJson(DATAPORTALS_JSON, {
    fetchImpl,
    timeoutMs,
  });
  const portals = parsePortalCatalog(payload);
  const state = {
    version: MACRO_WORLD_VERSION,
    generatedAt: new Date(now).toISOString(),
    source: 'DataPortals.org',
    sourceUrl: 'https://dataportals.org/',
    licence: 'metadata public ; aucune donnée téléchargée',
    portals,
  };
  writeJson(file, state);
  return state;
}

/** Resolve a portal's country label to the World Bank roster. */
export function resolveCountryIso(name, countries = []) {
  const normalized = normalizeCountryName(name);
  if (!normalized) return null;
  const alias =
    Object.entries(COUNTRY_ALIASES).find(
      ([label]) => normalizeCountryName(label) === normalized,
    )?.[1] || COUNTRY_ALIASES[name];
  if (alias) return alias;
  for (const country of countries) {
    if (
      normalizeCountryName(country.name) === normalized ||
      country.iso2 === String(name).toUpperCase() ||
      country.iso3 === String(name).toUpperCase()
    )
      return country.iso3;
  }
  return null;
}

function macroRelevance(text) {
  // Geography words (municipal, county, postal, IRIS) describe a level, not a
  // macro indicator: a municipal budget is not a population dataset. They are
  // used only by inferGranularity once the dataset is relevant. A bare "census"
  // is not enough either: a flora or school census is not a human census.
  const value = String(text || '');
  if (
    /\b(contract|procurement|tender|disclosure|hospital|health|budget|salary|recruitment|vacanc|award|flora|fauna|turtle|marine|school|war|military|bird|wildlife|prison|justice|crime|criminal|police|court)\b/i.test(
      value,
    )
  )
    return false;
  if (
    /\b(population|household|menage|income|revenu|gdp|pib|gross domestic|employment|unemployment|chomage|demograph)\w*\b/i.test(
      value,
    )
  )
    return true;
  const census =
    /\b(census|recensement|recensement|censo|volkszahlung)\w*\b/i.test(value);
  const human =
    /\b(population|household|housing|district|tehsil|county|commune|municipal|sex|age|people|demograph|labour|labor|resident)\w*\b/i.test(
      value,
    );
  return census && human;
}

function inferNature(text) {
  if (
    /\b(projection|projected|forecast|estimate|estimated|modelled|modeled)\w*\b/i.test(
      String(text || ''),
    )
  )
    return 'estimated';
  return 'reported';
}

function inferGranularity(text) {
  const value = String(text || '');
  for (const rule of GRANULARITY_RULES) {
    if (rule.pattern.test(value)) return rule.value;
  }
  return 'unknown';
}

/**
 * Normalize CKAN search results into auditable leads. The granularity is only
 * inferred when the dataset text explicitly names a level; otherwise it stays
 * `unknown`.
 */
export function parseMacroResults(payload, portal, countryIso = null) {
  const results = payload?.result?.results;
  if (!Array.isArray(results)) return [];
  return results
    .map((dataset) => {
      const title = clean(dataset?.title || dataset?.name, 240);
      if (!title || !macroRelevance(title)) return null;
      const description = clean(
        dataset?.notes || dataset?.description || '',
        600,
      );
      const tags = (dataset?.tags || [])
        .map((tag) => clean(tag?.name, 80))
        .filter(Boolean);
      const corpus = [title, description, ...tags].join(' ');
      if (!macroRelevance(corpus)) return null;
      const resources = (dataset?.resources || [])
        .filter(
          (resource) =>
            typeof resource?.url === 'string' &&
            resource.url.startsWith('https://'),
        )
        .map((resource) => ({
          name: clean(resource.name || resource.description, 160),
          format: clean(resource.format, 40),
          url: resource.url,
          size: Number(resource.size) || null,
        }));
      if (!resources.length) return null;
      return {
        portalId: portal.id,
        portalTitle: portal.title,
        portalUrl: portal.url,
        countryName: portal.countryName,
        countryIso,
        title,
        name: clean(dataset?.name, 160),
        url:
          clean(dataset?.url, 500) ||
          `${portal.url}/dataset/${encodeURIComponent(dataset?.name || '')}`,
        licence: clean(dataset?.license_title || dataset?.license_id, 160),
        organization: clean(
          dataset?.organization?.title || dataset?.organization?.name,
          160,
        ),
        tags,
        resources,
        granularity: inferGranularity(corpus),
        nature: inferNature(corpus),
        status: 'candidate',
        reported: false,
        discoveredAt: new Date().toISOString(),
      };
    })
    .filter(Boolean);
}

async function searchPortal(portal, term, { fetchImpl, timeoutMs }) {
  let lastError = null;
  for (const url of portal.apiCandidates) {
    try {
      const target = `${url}?q=${encodeURIComponent(term)}&rows=5`;
      const payload = await fetchJson(target, { fetchImpl, timeoutMs });
      return { payload, api: url };
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error('No CKAN endpoint answered');
}

function portalPriority(portal) {
  const haystack = `${portal.title || ''} ${portal.url || ''}`.toLowerCase();
  let score = Math.log10(Math.max(0, portal.datasets || 0) + 1) * 8;
  if (
    /catalog\.data\.gov|data\.gov\.|data\.gouv|govdata|opendata|open data|donnees ouvertes|datos abiertos|dados abertos|open\.canada/.test(
      haystack,
    )
  )
    score += 50;
  if (/national|federal|government|gouvernement|gob\.|gov\./.test(haystack))
    score += 18;
  if (
    /city|county|state|regional|local|municipal|province|department|hamburg/.test(
      haystack,
    )
  )
    score -= 28;
  return score;
}

function selectCountryPortals(portals, limit = 0) {
  const byCountry = new Map();
  for (const portal of portals) {
    const group = byCountry.get(portal.countryIso) || [];
    group.push(portal);
    byCountry.set(portal.countryIso, group);
  }
  const first = [];
  const second = [];
  for (const group of byCountry.values()) {
    group.sort(
      (left, right) =>
        portalPriority(right) - portalPriority(left) ||
        right.datasets - left.datasets ||
        left.title.localeCompare(right.title),
    );
    first.push(group[0]);
    if (group[1]) second.push(group[1]);
  }
  first.sort(
    (left, right) =>
      portalPriority(right) - portalPriority(left) ||
      right.datasets - left.datasets ||
      left.title.localeCompare(right.title),
  );
  second.sort(
    (left, right) =>
      portalPriority(right) - portalPriority(left) ||
      right.datasets - left.datasets ||
      left.title.localeCompare(right.title),
  );
  const wanted = Math.max(
    1,
    Number(limit) > 0
      ? Math.min(Number(limit), first.length + second.length)
      : first.length,
  );
  return [...first, ...second].slice(0, wanted);
}

function sourceKey(source) {
  return `${source.countryIso || source.countryName}:${source.url || source.title}`
    .toLowerCase()
    .replace(/\s+/g, '-');
}

function portalBatch(portals, state, limit) {
  // One national portal per country on the first pass; `limit` can widen the
  // batch to the next portals. This keeps a cycle bounded even when the CKAN
  // registry contains hundreds of city portals for the same country.
  void state;
  return selectCountryPortals(portals, limit);
}

/**
 * One bounded agent pass. It never downloads a dataset: it refreshes the
 * national snapshot when needed, rotates through country portals, and records
 * new macro leads. A cycle can be triggered manually and is also scheduled.
 */
export async function runMacroWorldCycle({
  fetchImpl = globalThis.fetch,
  forceData = false,
  forcePortals = false,
  portalLimit = 0,
  stateFile = macroWorldStatePath(),
  snapshotFile = macroWorldSnapshotPath(),
  portalsFile = macroWorldPortalsPath(),
  now = Date.now(),
  timeoutMs = 30_000,
} = {}) {
  const previous = readMacroWorldState(stateFile);
  const errors = [];
  let snapshot = null;
  try {
    snapshot = await buildMacroWorldSnapshot({
      fetchImpl,
      force: forceData,
      file: snapshotFile,
      now,
      timeoutMs,
    });
  } catch (error) {
    errors.push({
      stage: 'world-bank',
      error: String(error?.message || error).slice(0, 240),
    });
  }
  const countries = snapshot?.countries || [];

  let portals = [];
  try {
    const catalog = await loadMacroWorldPortals({
      fetchImpl,
      force: forcePortals,
      file: portalsFile,
      now,
      timeoutMs: Math.max(timeoutMs, 45_000),
    });
    portals = catalog.portals || [];
  } catch (error) {
    errors.push({
      stage: 'portal-catalog',
      error: String(error?.message || error).slice(0, 240),
    });
  }

  const countryByIso = new Map(
    countries.map((country) => [country.iso3, country]),
  );
  const matchedPortals = portals
    .map((portal) => ({
      ...portal,
      countryIso: resolveCountryIso(portal.countryName, countries),
    }))
    .filter(
      (portal) => portal.countryIso && countryByIso.has(portal.countryIso),
    );
  const searchablePortals = matchedPortals.filter(
    (portal) => portal.apiCandidates.length > 0,
  );
  // All explicit CKAN portals are few (about thirty today); querying each one
  // gives several countries a chance instead of hiding them behind a single
  // "national" portal that may not expose an API. Larger batches stay capped.
  const batch =
    Number(portalLimit) === 0
      ? searchablePortals.slice(0, 40)
      : portalBatch(searchablePortals, previous, portalLimit);
  const term =
    MACRO_DISCOVERY_TERMS[
      (Number(previous.termCursor) || 0) % MACRO_DISCOVERY_TERMS.length
    ];
  const found = [];
  let cursor = 0;
  const worker = async () => {
    while (cursor < batch.length) {
      const portal = batch[cursor];
      cursor += 1;
      try {
        const answer = await searchPortal(portal, term, {
          fetchImpl,
          timeoutMs,
        });
        found.push(
          ...parseMacroResults(answer.payload, portal, portal.countryIso),
        );
      } catch (error) {
        errors.push({
          stage: 'portal-search',
          portal: portal.title,
          error: String(error?.message || error).slice(0, 180),
        });
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, batch.length) }, worker));

  const sources = new Map(
    (previous.sources || []).map((source) => [sourceKey(source), source]),
  );
  for (const source of found) {
    if (!source.countryIso) continue;
    const key = sourceKey(source);
    const prior = sources.get(key);
    if (!prior || source.discoveredAt > prior.discoveredAt)
      sources.set(key, source);
  }
  const nextSources = [...sources.values()]
    .sort((left, right) =>
      String(right.discoveredAt).localeCompare(String(left.discoveredAt)),
    )
    .slice(0, MACRO_WORLD_SOURCE_LIMIT);

  const state = {
    version: MACRO_WORLD_VERSION,
    runs: (previous.runs || 0) + 1,
    lastRunAt: new Date(now).toISOString(),
    dataGeneratedAt: snapshot?.generatedAt || previous.dataGeneratedAt || null,
    portalCatalogAt:
      portals.length > 0
        ? readJson(portalsFile)?.generatedAt || previous.portalCatalogAt || null
        : previous.portalCatalogAt || null,
    portalCursor:
      searchablePortals.length > 0
        ? ((Number(previous.portalCursor) || 0) + batch.length) %
          searchablePortals.length
        : 0,
    termCursor:
      ((Number(previous.termCursor) || 0) + 1) % MACRO_DISCOVERY_TERMS.length,
    term,
    countries: countries.length,
    withNationalData: worldSnapshotStatus(snapshot).withAny,
    portals: portals.length,
    portalsMatched: matchedPortals.length,
    portalsSearchable: searchablePortals.length,
    countriesWithPortal: new Set(
      matchedPortals.map((portal) => portal.countryIso),
    ).size,
    countriesWithSource: new Set(nextSources.map((source) => source.countryIso))
      .size,
    discoveredThisRun: found.length,
    sources: nextSources,
    errors: [...(previous.errors || []), ...errors].slice(-30),
    source: 'World Bank WDI + DataPortals.org',
    licence: 'CC BY 4.0 pour les valeurs ; licences des portails à vérifier',
  };
  writeJson(stateFile, state);
  return {
    state,
    snapshot: snapshot ? worldSnapshotStatus(snapshot) : null,
    found,
  };
}

let agentTimer = null;
let agentInterval = null;
let agentStartedAt = null;
let agentIntervalMs = MACRO_WORLD_INTERVAL_MS;
let agentRunInFlight = null;

export function macroWorldStatus({
  state = readMacroWorldState(),
  snapshot = readMacroWorldSnapshot(),
  intervalMs = agentIntervalMs,
} = {}) {
  const data = worldSnapshotStatus(snapshot);
  const countries = state?.countries || data.countries || 0;
  const lastRunAt = state?.lastRunAt || null;
  const nextRunAt =
    lastRunAt && intervalMs
      ? new Date(Date.parse(lastRunAt) + intervalMs).toISOString()
      : null;
  return {
    available: Boolean(data.available || state?.portals),
    running: Boolean(agentTimer || agentInterval),
    startedAt: agentStartedAt,
    intervalMs,
    nextRunAt,
    runs: state?.runs || 0,
    lastRunAt,
    countries,
    withNationalData: state?.withNationalData || data.withAny || 0,
    withPopulation: data.withPopulation || 0,
    withPosition: data.withPosition || 0,
    withGdp: data.withGdp || 0,
    portals: state?.portals || 0,
    portalsMatched: state?.portalsMatched || 0,
    portalsSearchable: state?.portalsSearchable || 0,
    countriesWithPortal: state?.countriesWithPortal || 0,
    countriesWithSource: state?.countriesWithSource || 0,
    sources: state?.sources?.length || 0,
    discoveredThisRun: state?.discoveredThisRun || 0,
    term: state?.term || null,
    errors: state?.errors?.slice(-8) || [],
    indicators: data.indicators || [],
    source: 'World Bank WDI + DataPortals.org',
    licence: 'CC BY 4.0 pour les valeurs ; licences des portails à vérifier',
    note: 'Couverture nationale pour tous les pays et économies publiés par la Banque mondiale ; les sources infranationales sont des candidats à licence vérifier, jamais des imports automatiques.',
  };
}

/**
 * Start the always-on loop. The first pass is delayed slightly so the Vite
 * server can finish booting; subsequent passes are unref'd and bounded.
 */
export function startMacroWorldAgent({
  intervalMs = Number(process.env.GEV_MACRO_WORLD_INTERVAL_MS) ||
    MACRO_WORLD_INTERVAL_MS,
  initialDelayMs = Number(process.env.GEV_MACRO_WORLD_DELAY_MS) || 8000,
  forceData = false,
  forcePortals = false,
  fetchImpl = globalThis.fetch,
} = {}) {
  if (process.env.STARNET_LEGACY_LOOPS !== '1') return macroWorldStatus();
  if (process.env.GEV_MACRO_WORLD === '0') return macroWorldStatus();
  if (agentTimer || agentInterval) return macroWorldStatus({ intervalMs });
  agentIntervalMs = Math.max(
    60_000,
    Number(intervalMs) || MACRO_WORLD_INTERVAL_MS,
  );
  agentStartedAt = new Date().toISOString();
  const run = () => {
    if (agentRunInFlight) return;
    agentRunInFlight = runMacroWorldCycle({
      fetchImpl,
      forceData,
      forcePortals,
    })
      .catch(() => {})
      .finally(() => {
        agentRunInFlight = null;
      });
  };
  agentTimer = setTimeout(
    () => {
      agentTimer = null;
      run();
      agentInterval = setInterval(run, agentIntervalMs);
      agentInterval.unref?.();
    },
    Math.max(0, initialDelayMs),
  );
  agentTimer.unref?.();
  return macroWorldStatus({ intervalMs: agentIntervalMs });
}

export function stopMacroWorldAgent() {
  if (agentTimer) clearTimeout(agentTimer);
  if (agentInterval) clearInterval(agentInterval);
  agentTimer = null;
  agentInterval = null;
  agentStartedAt = null;
  agentRunInFlight = null;
  return macroWorldStatus();
}
