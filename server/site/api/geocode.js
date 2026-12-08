import { strictFetch } from './fetch.js';
// `/api/geocode` and `/api/geocode/status` for the published edition.
//
// Same contract as `server/providers/regional/place.js`: a place name becomes
// `{ status: 'OK'|'ZERO_RESULTS', results: [geocodeResult] }`, shaped by the
// same pure converter the Node server uses (`src/nominatimGeocode.js`), so the
// browser reads one payload whatever served it. Nominatim is keyless but asks
// for identification and caching; the isolate keeps answers for the same TTLs
// the server's disk cache uses, and never caches a failure as "not found".

import {
  nominatimToGeocodeResult,
  nominatimViewboxFromBounds,
} from '../../../src/nominatimGeocode.js';

const DEFAULT_ENDPOINT = 'https://nominatim.openstreetmap.org/search';
const SEARCH_MAX_QUERY = 200;
const HIT_TTL_MS = 30 * 24 * 3600_000;
const MISS_TTL_MS = 24 * 3600_000;
const CACHE_MAX_ENTRIES = 500;
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const USER_AGENT =
  'sextant/0.1 (+https://github.com/bilawalsidhu/gods-eye-view)';

export const routes = ['/api/geocode', '/api/geocode/status'];

/** @type {Map<string, {at:number, ttl:number, payload:object}>} */
const cache = new Map();

function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...headers,
    },
  });
}

function trim() {
  for (const key of cache.keys()) {
    if (cache.size <= CACHE_MAX_ENTRIES) return;
    cache.delete(key);
  }
}

/** The text actually sent upstream: Unicode-composed, whitespace collapsed. */
export function upstreamQuery(query) {
  return String(query ?? '')
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim();
}

async function readCapped(response, maxBytes) {
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes)
    throw new Error('upstream answer too large');
  const text = await response.text();
  if (text.length > maxBytes) throw new Error('upstream answer too large');
  return text;
}

/**
 * One Nominatim answer for one query, cached by the exact upstream parameters.
 * @returns {Promise<{payload:object, cached:boolean}>}
 */
export async function searchPlace(query, bounds, { fetchImpl, endpoint } = {}) {
  const params = new URLSearchParams({
    format: 'jsonv2',
    q: upstreamQuery(query),
    addressdetails: '1',
    limit: '1',
    'accept-language': 'en',
  });
  const viewbox = nominatimViewboxFromBounds(bounds);
  if (viewbox) params.set('viewbox', viewbox);
  const key = `${endpoint}|${params}`;
  const now = Date.now();
  const cached = cache.get(key);
  if (cached && now - cached.at < cached.ttl)
    return { payload: cached.payload, cached: true };

  const response = await (fetchImpl ?? globalThis.fetch)(
    `${endpoint}?${params}`,
    {
      headers: {
        accept: 'application/json',
        'user-agent': USER_AGENT,
      },
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    },
  );
  if (!response.ok) {
    const error = new Error(`Nominatim HTTP ${response.status}`);
    error.status = response.status;
    throw error;
  }
  const rows = JSON.parse(await readCapped(response, MAX_RESPONSE_BYTES));
  if (!Array.isArray(rows)) throw new Error('Place answer was not understood');
  const result = rows.length ? nominatimToGeocodeResult(rows[0]) : null;
  if (rows.length && !result)
    throw new Error('Place answer was not understood');
  const payload = result
    ? { status: 'OK', results: [result] }
    : { status: 'ZERO_RESULTS', results: [] };
  cache.delete(key);
  cache.set(key, {
    at: now,
    ttl: result ? HIT_TTL_MS : MISS_TTL_MS,
    payload,
  });
  trim();
  return { payload, cached: false };
}

/**
 * @param {Request} request
 * @param {URL} url
 * @param {{fetchImpl?:Function, endpoint?:string, env?:object}} [options]
 */
export async function handle(request, url, options = {}) {
  const path = url.pathname.replace(/\/+$/, '');
  if (path !== '/api/geocode' && path !== '/api/geocode/status') return null;

  // A registry may pass the Sites `env` object directly as the third argument.
  const env = options.env ?? options;
  const endpoint = String(
    options.endpoint ??
      env.NOMINATIM_URL ??
      env.GEV_NOMINATIM_URL ??
      DEFAULT_ENDPOINT,
  );

  if (path === '/api/geocode/status') {
    if (request.method !== 'GET' && request.method !== 'HEAD')
      return json({ error: 'Method Not Allowed' }, 405);
    return json({ configured: Boolean(endpoint) });
  }

  if (request.method !== 'GET')
    return json({ error: 'Method Not Allowed' }, 405);
  const query = String(url.searchParams.get('q') ?? '').trim();
  if (!query || query.length > SEARCH_MAX_QUERY)
    return json(
      { error: 'A place query of 1-200 characters is required' },
      400,
    );

  try {
    const { payload, cached } = await searchPlace(
      query,
      url.searchParams.get('bounds'),
      { fetchImpl: options.fetchImpl, endpoint },
    );
    return json({ status: payload.status, results: payload.results }, 200, {
      'cache-control': cached ? 'private, max-age=60' : 'no-store',
    });
  } catch (error) {
    if (error?.status === 429)
      return json(
        {
          error: 'Place search is busy',
          code: 'NOMINATIM_BUSY',
          retryable: true,
        },
        429,
        { 'retry-after': '10' },
      );
    return json(
      {
        error: 'Place search is temporarily unavailable',
        code: 'NOMINATIM_UNAVAILABLE',
      },
      503,
    );
  }
}
