import { strictFetch } from './fetch.js';
// `/api/route` for the published edition.
//
// Same contract as `server/providers/places/routes.js`: FOSSGIS OSRM by
// profile, `{ ok, profile, distanceM, durationS, geometry }`, optional
// `steps`, refusals as `{ ok: false, error }`, and the public routing policy
// honoured — one outbound request per second across the isolate, at most eight
// waiting, 10-minute answer cache, 600 km per leg and 2500 km per route.

import {
  normalizeRouteProfile,
  projectRouteResult,
} from '../../../src/data/placeProviderPayloads.js';
import { normalizeOsrmSteps } from '../../../src/data/routeSteps.js';

const PROFILE_BASE = {
  foot: 'https://routing.openstreetmap.de/routed-foot',
  bike: 'https://routing.openstreetmap.de/routed-bike',
  car: 'https://routing.openstreetmap.de/routed-car',
};
const OSRM_PROFILE = { foot: 'foot', bike: 'bike', car: 'driving' };

const CACHE_TTL_MS = 10 * 60_000;
const MAX_RESPONSE_BYTES = 8 * 1024 * 1024;
const UPSTREAM_INTERVAL_MS = 1000;
const UPSTREAM_QUEUE_MAX = 8;
const MAX_LEG_KM = 600;
const MAX_TOTAL_KM = 2500;
const MAX_COORDS = 12;

export const routes = ['/api/route'];

/** @type {Map<string, {payload:object, hasSteps:boolean, cachedAt:number}>} */
const cache = new Map();
/** @type {Map<string, Promise<{payload:object|null, error:string|null}>>} */
const inflight = new Map();

let nextUpstreamAt = 0;
let queueDepth = 0;

function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      ...headers,
    },
  });
}

/** Great-circle kilometres; the route policy's leg and total caps use it. */
export function haversineKm(lat1, lon1, lat2, lon2) {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(a)));
}

class BusyError extends Error {
  constructor(retryAfterMs) {
    super('routing busy');
    this.retryAfterMs = retryAfterMs;
  }
}

class UpstreamRateLimitError extends Error {
  constructor(retryAfterSec) {
    super('routing service is rate limited');
    this.retryAfterSec = retryAfterSec;
  }
}

class UpstreamUnavailableError extends Error {
  constructor() {
    super('routing service unavailable');
  }
}

/** Wait for this isolate's one-per-second outbound slot. */
async function throughGate(run) {
  if (queueDepth >= UPSTREAM_QUEUE_MAX)
    throw new BusyError(
      Math.max(0, nextUpstreamAt - Date.now()) + UPSTREAM_INTERVAL_MS,
    );
  queueDepth += 1;
  try {
    const now = Date.now();
    const slot = Math.max(now, nextUpstreamAt);
    nextUpstreamAt = slot + UPSTREAM_INTERVAL_MS;
    const wait = slot - now;
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    return await run();
  } finally {
    queueDepth -= 1;
  }
}

async function fetchRoute({ profile, base, coords, withSteps, fetchImpl }) {
  const url =
    `${base.replace(/\/$/, '')}/route/v1/${OSRM_PROFILE[profile]}/${coords}` +
    `?overview=full&geometries=geojson&alternatives=false&steps=${withSteps ? 'true' : 'false'}`;
  const osrm = await throughGate(async () => {
    let response;
    try {
      response = await fetchImpl(url, {
        redirect: 'error',
        headers: {
          accept: 'application/json',
          'user-agent': 'sextant-route/1.0 (+https://sextant.app)',
        },
        signal: AbortSignal.timeout(12_000),
      });
    } catch (e) {
      throw new UpstreamUnavailableError();
    }
    if (response.status === 429) {
      await response.body?.cancel().catch(() => {});
      const retryAfter = Number(response.headers.get('retry-after'));
      throw new UpstreamRateLimitError(
        Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 5,
      );
    }
    if (response.status === 400) {
      await response.body?.cancel().catch(() => {});
      return null;
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      throw new UpstreamUnavailableError();
    }
    if (!(response.headers.get('content-type') || '').includes('json')) {
      await response.body?.cancel().catch(() => {});
      throw new UpstreamUnavailableError();
    }
    const declared = Number(response.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > MAX_RESPONSE_BYTES)
      throw new UpstreamUnavailableError();
    try {
      const text = await response.text();
      if (text.length > MAX_RESPONSE_BYTES) throw new Error('too large');
      return JSON.parse(text);
    } catch (e) {
      throw new UpstreamUnavailableError();
    }
  });
  if (osrm === null) return { payload: null, error: 'no route found' };
  const route = osrm?.routes?.[0];
  if (osrm?.code !== 'Ok' || !route?.geometry?.coordinates?.length)
    return { payload: null, error: 'no route found' };
  const payload = projectRouteResult(route, profile);
  if (withSteps) {
    const { steps, truncated } = normalizeOsrmSteps(route);
    payload.steps = steps;
    if (truncated) payload.stepsTruncated = true;
  }
  return { payload, error: null };
}

function parseCoords(raw) {
  const pairs = String(raw ?? '')
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean);
  if (pairs.length < 2 || pairs.length > MAX_COORDS)
    return { error: 'need 2-12 coordinates' };
  const clean = [];
  const points = [];
  for (const pair of pairs) {
    const parts = pair.split(',');
    if (parts.length !== 2) return { error: 'invalid coordinate' };
    const lon = Number(parts[0]);
    const lat = Number(parts[1]);
    if (
      !Number.isFinite(lon) ||
      !Number.isFinite(lat) ||
      Math.abs(lat) > 90 ||
      Math.abs(lon) > 180
    )
      return { error: 'invalid coordinate' };
    clean.push(`${lon},${lat}`);
    points.push([lon, lat]);
  }
  let totalKm = 0;
  for (let i = 1; i < points.length; i += 1) {
    const legKm = haversineKm(
      points[i - 1][1],
      points[i - 1][0],
      points[i][1],
      points[i][0],
    );
    if (legKm > MAX_LEG_KM) return { error: 'route leg too long' };
    totalKm += legKm;
  }
  if (totalKm > MAX_TOTAL_KM) return { error: 'route too long' };
  return { coords: clean.join(';') };
}

/**
 * @param {Request} request
 * @param {URL} url
 * @param {{fetchImpl?:Function, endpoints?:object}} [options]
 */
export async function handle(request, url, options = {}) {
  const path = url.pathname.replace(/\/+$/, '');
  if (path !== '/api/route') return null;
  const fetchImpl = options.fetchImpl ?? strictFetch;

  if (request.method !== 'GET')
    return json({ error: 'Method Not Allowed' }, 405, { allow: 'GET' });

  const fail = (message) => json({ ok: false, error: message }, 200);
  const rateLimited = (message, retryAfterSec) =>
    json({ ok: false, error: message }, 429, {
      'retry-after': String(Math.max(1, Math.round(retryAfterSec || 5))),
    });

  const profile = normalizeRouteProfile(
    String(url.searchParams.get('profile') ?? 'foot').toLowerCase(),
  );
  if (!profile) return fail('invalid profile');
  const parsed = parseCoords(url.searchParams.get('coords'));
  if (parsed.error) return fail(parsed.error);

  const coords = parsed.coords;
  const wantSteps = url.searchParams.get('steps') === '1';
  const base = options.endpoints?.[profile] ?? PROFILE_BASE[profile];
  const key = `${profile}|${coords}`;
  const shape = (payload) => {
    if (wantSteps) return payload;
    const { steps, ...rest } = payload;
    void steps;
    return rest;
  };

  const cached = cache.get(key);
  if (
    cached &&
    Date.now() - cached.cachedAt <= CACHE_TTL_MS &&
    (!wantSteps || cached.hasSteps)
  )
    return json(shape(cached.payload));

  const inflightKey = `${base}|${key}|${wantSteps ? 's' : 'n'}`;
  let pending =
    inflight.get(inflightKey) ||
    (wantSteps ? null : inflight.get(`${base}|${key}|s`));
  if (!pending) {
    pending = fetchRoute({
      profile,
      base,
      coords,
      withSteps: wantSteps,
      fetchImpl,
    });
    inflight.set(inflightKey, pending);
    const settle = () => {
      if (inflight.get(inflightKey) === pending) inflight.delete(inflightKey);
    };
    pending.then(settle, settle);
  }

  let payload;
  let error;
  try {
    ({ payload, error } = await pending);
  } catch (upstreamError) {
    if (upstreamError instanceof BusyError)
      return rateLimited(
        'routing busy — too many routes at once',
        Math.ceil(upstreamError.retryAfterMs / 1000),
      );
    if (upstreamError instanceof UpstreamRateLimitError)
      return rateLimited(
        'routing service is rate limited',
        upstreamError.retryAfterSec,
      );
    if (upstreamError instanceof UpstreamUnavailableError)
      return json({ ok: false, error: upstreamError.message }, 502);
    return json({ ok: false, error: 'route proxy error' }, 502);
  }
  if (error || !payload) return fail(error ?? 'no route found');

  cache.set(key, {
    payload,
    hasSteps: Array.isArray(payload.steps),
    cachedAt: Date.now(),
  });
  if (cache.size > 200) cache.delete(cache.keys().next().value);
  return json(shape(payload));
}
