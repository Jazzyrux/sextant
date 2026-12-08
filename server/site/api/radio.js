// Radio Browser directory broker for the published Worker.
//
// Same contract as `server/providers/radio/catalog.js`: GET /api/radio/stations
// returns the accepted catalog envelope (`stations`, `updatedAt`, `stale`,
// `degraded`, `degradedReason`, `coverage`, `acceptedGeneration`,
// `catalogInstance`, `rejectedStationCount`) and POST /api/radio/click/<uuid>
// reports a click for a station this instance served. Mirrors, health policy,
// selection policy and station normalization are the server's own — the shared
// normalizer is imported, not re-written.
//
// Two runtime differences: the Workers runtime resolves DNS itself, so there is
// no socket pinning (the mirror hostname is still validated against the
// `*.api.radio-browser.info` shape), and state lives in the isolate instead of a
// long-lived process, which is exactly what the instance token already models.
import {
  RADIO_UUID_RE,
  normalizeRadioBrowserStation,
  normalizeRadioTag,
  publicRadioStation,
} from '../../../src/sources/radioBrowser.js';
import { normalizeRadioCountryInput } from '../../../src/data/radioCountry.js';
import { readResponseTextCapped } from '../../../src/sources/httpBody.js';

const PREFIX = '/api/radio';
const DIRECTORY_CACHE_MS = 45 * 60 * 1000;
const DIRECTORY_STALE_MS = 7 * 24 * 60 * 60 * 1000;
const MIRROR_CACHE_MS = 6 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 12_000;
const RESPONSE_MAX_BYTES = 4 * 1024 * 1024;
const DIRECTORY_LIMIT = 750;
const MIN_SUCCESSFUL_QUERIES = 5;
const HEALTHY_MIN_STATIONS = Math.ceil(DIRECTORY_LIMIT / 2);
const USER_AGENT = 'GodsEyeView/1.0 (Radio Browser directory client)';
const REJECTED_STATION_COUNT_MAX = 10_000;
const FALLBACK_MIRRORS = Object.freeze([
  'https://de1.api.radio-browser.info',
  'https://de2.api.radio-browser.info',
  'https://nl1.api.radio-browser.info',
]);
const PRIORITY_COUNTRY_LIMIT = 8;
const COUNTRY_QUERY_LIMIT = 200;
const COUNTRY_RESERVED_STATIONS = 40;
const REFRESH_RETRY_MS = 60_000;
const MAX_MIRROR_ATTEMPTS = 3;
const BASE_TAGS = [
  null,
  'news',
  'talk',
  'weather',
  'emergency',
  'scanner',
  'aviation',
  'marine',
  'traffic',
];

export const routes = Object.freeze([
  { path: `${PREFIX}/stations`, methods: ['GET'] },
  { path: `${PREFIX}/click/*`, methods: ['POST'] },
]);

/** One instance token per isolate, like the server's per-process token. */
let catalogInstance = null;
function instanceToken() {
  // Minted on first use: a Worker cannot generate random values while its
  // modules are being evaluated, only inside a request.
  return (catalogInstance ||= crypto.randomUUID());
}
let mirrorCache = { origins: [...FALLBACK_MIRRORS], cachedAt: 0 };
let mirrorPromise = null;
let catalogCache = null;
let catalogGeneration = 0;
let servedStationIds = new Set();
let refreshPromise = null;
let refreshError = null;
let partialCatalog = null;
let retryAfter = 0;

/** Drop every cached value. Tests only. */
export function _resetRadioState() {
  mirrorCache = { origins: [...FALLBACK_MIRRORS], cachedAt: 0 };
  mirrorPromise = null;
  catalogCache = null;
  catalogGeneration = 0;
  servedStationIds = new Set();
  refreshPromise = null;
  refreshError = null;
  partialCatalog = null;
  retryAfter = 0;
}

function json(body, status, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...headers,
    },
  });
}

/** Only a Radio Browser mirror origin, with no credentials, port or hash. */
export function radioMirrorOrigin(value) {
  const hostname = String(value ?? '')
    .toLowerCase()
    .replace(/\.$/, '');
  if (!/^[a-z0-9-]+\.api\.radio-browser\.info$/.test(hostname)) return null;
  return `https://${hostname}`;
}

/** The destinations this broker may call: mirror discovery, search, click. */
export function radioProxyDestination(value) {
  let url;
  try {
    url = new URL(String(value));
  } catch {
    return null;
  }
  const origin = radioMirrorOrigin(url.hostname);
  if (
    !origin ||
    url.origin !== origin ||
    url.username ||
    url.password ||
    url.port ||
    url.hash
  )
    return null;
  const discovery =
    url.hostname.toLowerCase() === 'all.api.radio-browser.info' &&
    url.pathname === '/json/servers' &&
    !url.search;
  const directory = url.pathname === '/json/stations/search';
  const click = /^\/json\/url\/[0-9a-f-]+$/i.test(url.pathname) && !url.search;
  return discovery || directory || click ? url : null;
}

/** Validate an operator-owned priority list exactly as the server does. */
export function parseRadioPriorityCountries(value = '') {
  const entries = Array.isArray(value) ? value : String(value).split(',');
  const countries = [];
  for (const entry of entries) {
    const input = String(entry).trim().toUpperCase();
    if (!input) continue;
    const normalized = normalizeRadioCountryInput(input);
    if (!/^[A-Z]{2}$/.test(input) || !normalized.valid)
      throw new TypeError(
        'RADIO_PRIORITY_COUNTRIES requires ISO alpha-2 country codes',
      );
    const code = normalized.code;
    if (!countries.includes(code)) countries.push(code);
  }
  if (countries.length > PRIORITY_COUNTRY_LIMIT)
    throw new RangeError(
      'RADIO_PRIORITY_COUNTRIES supports at most eight countries',
    );
  return countries;
}

async function fetchJson(url, maxBytes = RESPONSE_MAX_BYTES) {
  const destination = radioProxyDestination(url);
  if (!destination)
    throw new Error('Radio Browser destination is not permitted');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await globalThis.fetch(destination.href, {
      headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
      signal: controller.signal,
      redirect: 'manual',
    });
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel?.().catch(() => {});
      throw new Error('Radio Browser redirects are refused');
    }
    if (!response.ok) {
      await response.body?.cancel?.().catch(() => {});
      throw new Error(`Radio Browser returned ${response.status}`);
    }
    const text = await readResponseTextCapped(
      response,
      maxBytes,
      controller.signal,
    );
    return JSON.parse(text);
  } finally {
    clearTimeout(timer);
  }
}

async function mirrors() {
  if (Date.now() - mirrorCache.cachedAt < MIRROR_CACHE_MS)
    return mirrorCache.origins;
  if (!mirrorPromise) {
    mirrorPromise = (async () => {
      try {
        const rows = await fetchJson(
          'https://all.api.radio-browser.info/json/servers',
          256 * 1024,
        );
        const discovered = [
          ...new Set(
            (Array.isArray(rows) ? rows : [])
              .map((row) => radioMirrorOrigin(row?.name))
              .filter(Boolean),
          ),
        ];
        if (discovered.length) {
          mirrorCache = {
            origins: [
              ...discovered,
              ...FALLBACK_MIRRORS.filter(
                (origin) => !discovered.includes(origin),
              ),
            ],
            cachedAt: Date.now(),
          };
        }
      } catch {
        mirrorCache = { ...mirrorCache, cachedAt: Date.now() };
      }
      return mirrorCache.origins;
    })().finally(() => {
      mirrorPromise = null;
    });
  }
  return mirrorPromise;
}

async function fetchPath(pathname) {
  let lastError = null;
  for (const origin of (await mirrors()).slice(0, MAX_MIRROR_ATTEMPTS)) {
    try {
      return await fetchJson(`${origin}${pathname}`);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error('No Radio Browser mirror is available');
}

async function mapConcurrent(values, concurrency, mapper) {
  const results = new Array(values.length);
  let cursor = 0;
  const workers = Array.from(
    { length: Math.min(concurrency, values.length) },
    async () => {
      for (;;) {
        const index = cursor++;
        if (index >= values.length) return;
        results[index] = await mapper(values[index], index);
      }
    },
  );
  await Promise.all(workers);
  return results;
}

async function refreshCatalog(countries) {
  const queries = BASE_TAGS.map((tag) => ({ tag }));
  const baseQueryCount = queries.length;
  queries.push(...countries.map((country) => ({ country })));
  const outcomes = await mapConcurrent(
    queries,
    3,
    async ({ tag, country }, index) => {
      const params = new URLSearchParams({
        has_geo_info: 'true',
        is_https: 'true',
        hidebroken: 'true',
        order: 'clickcount',
        reverse: 'true',
        limit: country
          ? String(COUNTRY_QUERY_LIMIT)
          : index === 0
            ? '1800'
            : '220',
      });
      if (tag) params.set('tag', tag);
      if (country) params.set('countrycode', country);
      try {
        const rows = await fetchPath(`/json/stations/search?${params}`);
        if (!Array.isArray(rows))
          throw new Error('Radio Browser catalog payload was not an array');
        const structuralRows = rows.filter(
          (row) =>
            row &&
            typeof row === 'object' &&
            !Array.isArray(row) &&
            typeof row.stationuuid === 'string' &&
            typeof row.name === 'string' &&
            (typeof row.url_resolved === 'string' ||
              typeof row.url === 'string'),
        );
        const rejectedRows = rows.length - structuralRows.length;
        const stations = structuralRows
          .map(normalizeRadioBrowserStation)
          .filter(
            (station) =>
              station && (!country || station.countryCode === country),
          );
        if (country && rows.length > COUNTRY_QUERY_LIMIT)
          throw new Error('Radio Browser exceeded the country query limit');
        const requestedTag = normalizeRadioTag(tag);
        const requestedTagCovered =
          !requestedTag ||
          stations.some((station) =>
            station.tags.some(
              (stationTag) =>
                stationTag === requestedTag ||
                stationTag.includes(requestedTag),
            ),
          );
        return {
          // Country coverage is advisory; only broad/specialist queries gate
          // health. A specialist response needs an accepted station with its
          // requested tag.
          succeeded: country
            ? rows.length === 0 || structuralRows.length > 0
            : stations.length > 0 && requestedTagCovered,
          stations,
          rejectedRows,
        };
      } catch {
        return { succeeded: false, stations: [], rejectedRows: 0 };
      }
    },
  );
  const resultSets = outcomes.map((outcome) => outcome.stations);

  const selected = [];
  const seen = new Set();
  const take = (station) => {
    if (!station || seen.has(station.id) || selected.length >= DIRECTORY_LIMIT)
      return;
    seen.add(station.id);
    selected.push(station);
  };
  // Reserve country slots first; low-click regional stations cannot lose all
  // representation to the global charts.
  for (const rows of resultSets.slice(baseQueryCount)) {
    const ranked = [...rows].sort(
      (a, b) => b.clickCount - a.clickCount || a.id.localeCompare(b.id),
    );
    let added = 0;
    for (const station of ranked) {
      if (seen.has(station.id)) continue;
      take(station);
      if (++added >= COUNTRY_RESERVED_STATIONS) break;
    }
  }
  // Seed specialist station-tag queries before popularity fill.
  for (const rows of resultSets.slice(1, baseQueryCount))
    rows.slice(0, 45).forEach(take);
  resultSets
    .flat()
    .sort((a, b) => b.clickCount - a.clickCount || a.name.localeCompare(b.name))
    .forEach(take);

  const timestamp = Date.now();
  const successfulQueries = outcomes
    .slice(0, baseQueryCount)
    .filter((outcome) => outcome.succeeded).length;
  const broadQueryHealthy =
    outcomes[0].succeeded && outcomes[0].stations.length > 0;
  const healthReasons = [];
  if (!broadQueryHealthy) healthReasons.push('broad-query-unhealthy');
  if (successfulQueries < MIN_SUCCESSFUL_QUERIES)
    healthReasons.push('query-coverage-below-policy');
  if (selected.length < HEALTHY_MIN_STATIONS)
    healthReasons.push('station-coverage-below-policy');
  const degraded = healthReasons.length > 0;
  const rejectedStationCount = Math.min(
    REJECTED_STATION_COUNT_MAX,
    outcomes.reduce((total, outcome) => total + outcome.rejectedRows, 0),
  );
  const coverage = {
    successfulQueries,
    totalQueries: baseQueryCount,
    ...(countries.length
      ? {
          priorityCountries: countries.map((country, index) => ({
            countryCode: country,
            succeeded: outcomes[baseQueryCount + index].succeeded,
            stationCount: selected.filter(
              (station) => station.countryCode === country,
            ).length,
          })),
        }
      : {}),
    stationCount: selected.length,
    healthyStationMinimum: HEALTHY_MIN_STATIONS,
  };
  const nextCatalog = {
    cachedAt: timestamp,
    updatedAt: new Date(timestamp).toISOString(),
    stations: selected.map(publicRadioStation),
    stationIds: new Set(selected.map((station) => station.id)),
    degraded,
    degradedReason: degraded ? healthReasons.join(',') : null,
    coverage,
    rejectedStationCount,
  };
  if (degraded && catalogCache) {
    const error = new Error(
      'Radio Browser catalog refresh did not meet health policy',
    );
    error.radioCatalogDegraded = true;
    error.radioDegradedReason = nextCatalog.degradedReason;
    error.radioCoverage = coverage;
    throw error;
  }
  if (degraded && !selected.length) {
    const error = new Error(
      'Radio Browser catalog refresh returned no usable stations',
    );
    error.radioCatalogDegraded = true;
    error.radioDegradedReason = nextCatalog.degradedReason;
    error.radioCoverage = coverage;
    throw error;
  }
  if (degraded) {
    servedStationIds = nextCatalog.stationIds;
    return { ...nextCatalog, acceptedGeneration: null };
  }
  catalogCache = {
    ...nextCatalog,
    acceptedGeneration: ++catalogGeneration,
  };
  servedStationIds = catalogCache.stationIds;
  return catalogCache;
}

async function getCatalog(countries) {
  if (catalogCache && Date.now() - catalogCache.cachedAt < DIRECTORY_CACHE_MS)
    return { ...catalogCache, stale: false };
  if (!refreshPromise) {
    refreshPromise = (async () => {
      if (Date.now() < retryAfter) {
        if (refreshError) throw refreshError;
        return partialCatalog;
      }
      try {
        const catalog = await refreshCatalog(countries);
        refreshError = null;
        partialCatalog = catalog.degraded ? catalog : null;
        retryAfter = catalog.degraded ? Date.now() + REFRESH_RETRY_MS : 0;
        return catalog;
      } catch (error) {
        refreshError = error;
        partialCatalog = null;
        retryAfter = Date.now() + REFRESH_RETRY_MS;
        throw error;
      }
    })().finally(() => {
      refreshPromise = null;
    });
  }
  try {
    return { ...(await refreshPromise), stale: false };
  } catch (error) {
    if (
      catalogCache &&
      Date.now() - catalogCache.cachedAt <= DIRECTORY_STALE_MS
    ) {
      return {
        ...catalogCache,
        stale: true,
        degraded: true,
        degradedReason: error?.radioDegradedReason || 'refresh-failed',
        coverage: error?.radioCoverage || catalogCache.coverage,
      };
    }
    throw error;
  }
}

/** Handle one `/api/radio/...` request, or return null for another route. */
export async function handle(request, url, env = {}) {
  if (url.pathname === `${PREFIX}/stations`) {
    if (request.method !== 'GET')
      return new Response(null, {
        status: 405,
        headers: { Allow: 'GET', 'cache-control': 'no-store' },
      });
    let countries;
    try {
      countries = parseRadioPriorityCountries(
        env?.RADIO_PRIORITY_COUNTRIES || '',
      );
    } catch {
      return json(
        { error: 'Radio priority countries configuration is invalid' },
        500,
      );
    }
    try {
      const catalog = await getCatalog(countries);
      return json(
        {
          stations: catalog.stations,
          updatedAt: catalog.updatedAt,
          stale: catalog.stale,
          degraded: Boolean(catalog.degraded),
          degradedReason: catalog.degradedReason || null,
          coverage: catalog.coverage || null,
          acceptedGeneration: catalog.acceptedGeneration ?? null,
          catalogInstance: instanceToken(),
          rejectedStationCount: catalog.rejectedStationCount ?? 0,
        },
        200,
      );
    } catch (error) {
      return json(
        {
          error: 'Radio directory is temporarily unavailable',
          degraded: Boolean(error?.radioCatalogDegraded),
          degradedReason: error?.radioDegradedReason || null,
        },
        503,
      );
    }
  }

  const clickMatch = url.pathname.match(
    new RegExp(`^${PREFIX}/click/([0-9a-f-]+)$`, 'i'),
  );
  if (!clickMatch) return null;
  if (request.method !== 'POST')
    return new Response(null, {
      status: 405,
      headers: { Allow: 'POST', 'cache-control': 'no-store' },
    });
  const id = clickMatch[1].toLowerCase();
  if (!RADIO_UUID_RE.test(id) || !servedStationIds.has(id))
    return json({ error: 'Unknown radio station' }, 404);
  // Best effort, exactly like the server: the click report never delays or
  // fails the listener's response.
  void fetchPath(`/json/url/${id}`).catch(() => {});
  return new Response(null, {
    status: 204,
    headers: { 'cache-control': 'no-store' },
  });
}
