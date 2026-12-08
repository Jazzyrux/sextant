import { strictFetch } from './fetch.js';
// `/api/military-installations` for the published edition.
//
// Same contract as `server/providers/military-installations.js`: a bounded
// viewport (≤10° span, no dateline) becomes `{ elements, saturated, elementCap,
// retrievedAt, status }` from an allow-listed Overpass query, never arbitrary
// QL from the browser. Two pieces of the Node server do not exist here: the
// disk cache (a Worker has no disk, so answers live in the isolate for five
// minutes) and the operator's unset configuration — with no `OVERPASS_UPSTREAMS`
// the Node server answers the same 200 `OVERPASS_NOT_CONFIGURED` capability,
// which the browser reads as "fall back to OpenStreetMap tiles", not as empty
// data. That is reproduced verbatim rather than inventing installations.

const ELEMENT_CAP = 700;
const MAX_RESPONSE_BYTES = 16 * 1024 * 1024;
const CACHE_TTL_MS = 5 * 60_000;
const CACHE_MAX_ENTRIES = 80;
const BBOX_STEP_DEG = 0.05;
const UPSTREAM_TIMEOUT_MS = 25_000;
const USER_AGENT =
  'sextant/0.1 (+https://github.com/bilawalsidhu/gods-eye-view)';

export const routes = ['/api/military-installations'];

/** @type {Map<string, {payload:object, cachedAt:number}>} */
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

/** Snap a viewport outward onto the shared installation grid. */
export function quantizeBox(box, stepDeg = BBOX_STEP_DEG) {
  const snap = (value, grow) => {
    const cells = Number((value / stepDeg).toFixed(9));
    return Number(
      ((grow > 0 ? Math.ceil(cells) : Math.floor(cells)) * stepDeg).toFixed(6),
    );
  };
  return {
    south: Math.max(-90, snap(box.south, -1)),
    west: Math.max(-180, snap(box.west, -1)),
    north: Math.min(90, snap(box.north, 1)),
    east: Math.min(180, snap(box.east, 1)),
  };
}

function finiteParam(params, name) {
  const value = Number(params.get(name));
  return params.get(name) !== null && Number.isFinite(value) ? value : NaN;
}

/** A non-dateline box no larger than 10° a side, or null. */
export function validBox(params) {
  const south = finiteParam(params, 'south');
  const west = finiteParam(params, 'west');
  const north = finiteParam(params, 'north');
  const east = finiteParam(params, 'east');
  if (![south, west, north, east].every(Number.isFinite)) return null;
  if (
    south < -90 ||
    north > 90 ||
    west < -180 ||
    east > 180 ||
    south >= north ||
    west >= east
  )
    return null;
  if (north - south > 10 || east - west > 10) return null;
  return { south, west, north, east };
}

/** The operator's Overpass chain: HTTP(S) endpoints only, at most eight. */
export function parseUpstreams(raw) {
  const endpoints = [];
  for (const token of String(raw ?? '').split(',')) {
    try {
      const url = new URL(token.trim());
      if (
        !['http:', 'https:'].includes(url.protocol) ||
        !url.hostname ||
        url.hash
      )
        continue;
      if (!endpoints.includes(url.href)) endpoints.push(url.href);
    } catch {
      /* not an endpoint */
    }
  }
  return endpoints.slice(0, 8);
}

function cacheKey(box, exact) {
  const decimals = exact ? 5 : 3;
  return [box.south, box.west, box.north, box.east]
    .map((value) => value.toFixed(decimals))
    .join(',');
}

function trim() {
  for (const key of cache.keys()) {
    if (cache.size <= CACHE_MAX_ENTRIES) return;
    cache.delete(key);
  }
}

async function readCapped(response) {
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > MAX_RESPONSE_BYTES)
    throw new Error('upstream answer too large');
  const text = await response.text();
  if (text.length > MAX_RESPONSE_BYTES)
    throw new Error('upstream answer too large');
  return text;
}

async function queryOverpass(endpoints, box, fetchImpl) {
  const bbox = `${box.south},${box.west},${box.north},${box.east}`;
  const ql =
    `[out:json][timeout:20];(` +
    `nwr["military"~"^(airfield|naval_base|range|barracks|base)$"](${bbox});` +
    `nwr["landuse"="military"](${bbox});` +
    `);out center tags geom ${ELEMENT_CAP};`;
  let lastError = new Error('Overpass upstream unavailable');
  for (const endpoint of endpoints) {
    try {
      const response = await fetchImpl(endpoint, {
        method: 'POST',
        redirect: 'error',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          'user-agent': USER_AGENT,
        },
        body: `data=${encodeURIComponent(ql)}`,
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      });
      const text = await readCapped(response);
      const parsed = (() => {
        try {
          return JSON.parse(text);
        } catch {
          return undefined;
        }
      })();
      const failureText = Array.isArray(parsed?.elements)
        ? String(parsed.remark ?? '')
        : text;
      const rateLimited =
        response.status === 429 ||
        response.status === 406 ||
        /rate_limited|too many requests|quota of your ip/i.test(failureText);
      const runtimeError = /runtime error|timed out|out of memory/i.test(
        failureText,
      );
      if (
        response.status < 200 ||
        response.status >= 300 ||
        rateLimited ||
        runtimeError
      ) {
        lastError = Object.assign(
          new Error('Mapped installation upstream unavailable'),
          {
            reason: rateLimited
              ? 'rate_limited'
              : response.status === 504 || runtimeError
                ? 'timeout'
                : 'unavailable',
          },
        );
        continue;
      }
      if (!Array.isArray(parsed?.elements)) {
        lastError = Object.assign(
          new Error('Mapped installation upstream unavailable'),
          { reason: 'query_failed' },
        );
        continue;
      }
      const elements = parsed.elements.slice(0, ELEMENT_CAP);
      return {
        elements,
        saturated: elements.length >= ELEMENT_CAP,
        elementCap: ELEMENT_CAP,
        retrievedAt: new Date().toISOString(),
        status: 'ready',
      };
    } catch (error) {
      lastError = Object.assign(
        new Error('Mapped installation upstream unavailable'),
        {
          reason: ['AbortError', 'TimeoutError'].includes(error?.name)
            ? 'timeout'
            : 'unavailable',
        },
      );
    }
  }
  throw lastError;
}

/**
 * @param {Request} request
 * @param {URL} url
 * @param {{fetchImpl?:Function, env?:object}} [options]
 */
export async function handle(request, url, options = {}) {
  const path = url.pathname.replace(/\/+$/, '');
  if (path !== '/api/military-installations') return null;

  if (request.method !== 'GET')
    return json({ error: 'Method Not Allowed' }, 405);

  const requested = validBox(url.searchParams);
  if (!requested)
    return json(
      { error: 'A non-dateline bbox no larger than 10 degrees is required' },
      400,
    );

  const exact = url.searchParams.get('exact') === '1';
  const box = exact ? requested : quantizeBox(requested);
  const key = `${exact ? 'exact:' : ''}${cacheKey(box, exact)}`;
  // A registry may pass the Sites `env` object directly as the third argument.
  const env = options.env ?? options;
  const endpoints = parseUpstreams(
    options.overpassUpstreams ?? env.OVERPASS_UPSTREAMS,
  );

  if (!endpoints.length)
    return json({
      error: 'Detailed OpenStreetMap queries are not configured',
      code: 'OVERPASS_NOT_CONFIGURED',
      retryable: false,
    });

  const cached = cache.get(key);
  if (cached && Date.now() - cached.cachedAt <= CACHE_TTL_MS)
    return json({ ...cached.payload, status: 'cached' }, 200, {
      'cache-control': 'public, max-age=60',
    });

  try {
    const payload = await queryOverpass(
      endpoints,
      box,
      options.fetchImpl ?? globalThis.fetch,
    );
    cache.delete(key);
    cache.set(key, { payload, cachedAt: Date.now() });
    trim();
    return json(payload, 200, { 'cache-control': 'public, max-age=60' });
  } catch (error) {
    if (cached)
      return json({ ...cached.payload, status: 'stale' }, 200, {
        'cache-control': 'no-store',
      });
    return json(
      {
        error: 'Mapped installation context is temporarily unavailable',
        reason: ['rate_limited', 'timeout', 'query_failed'].includes(
          error?.reason,
        )
          ? error.reason
          : 'unavailable',
      },
      503,
    );
  }
}
