// GNSS navigation-integrity cells around a view anchor, from a Worker.
//
// Published edition of `server/providers/gnssIntegrity.js`: the same keyless
// adsb.lol regional snapshot, the same per-aircraft classifier from
// `src/layers/gnss/records.js`, the same 60 s cache, the same 429/502 shape.
// Only the fields the layer needs leave this proxy.
//
// Differences forced by the runtime: no socket peer, so admission is keyed on
// `CF-Connecting-IP`; no monotonic disk, so ages are measured on the clock of
// the isolate that filled the cache. Neither changes a value the browser reads.

import { strictFetch } from './fetch.js';
import {
  GNSS_CLASSIFIER,
  GNSS_WINDOW_MS,
  normalizeGnssAircraft,
} from '../../../src/layers/gnss/records.js';

const PREFIX = '/api/gnss-integrity';
const RADIUS_NM = 250;
const CACHE_MS = 10 * 60_000;
const CACHE_MAX = 64;
const FAILURE_COOLDOWN_MS = 5 * 60_000;
const TIMEOUT_MS = 10_000;
const MAX_RESPONSE_BYTES = 8 * 1024 * 1024;
const MAX_IN_FLIGHT = 8;
const RATE_WINDOW_MS = 60_000;
const RATE_MAX = 30;

export const routes = Object.freeze([PREFIX]);

const cache = new Map(); // "lat,lon" -> { value, savedAt }
const inFlight = new Map();
const admission = new Map(); // client -> { count, resetAt }
let cooldownUntil = 0;

function json(status, value, headers = {}) {
  return new Response(JSON.stringify(value), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...headers,
    },
  });
}

function numberParam(params, name) {
  const raw = params.get(name);
  if (raw === null || !/^-?\d+(?:\.\d+)?$/.test(raw.trim())) return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

/** Whole-degree anchor: nearby views share one upstream read. */
function anchorOf(url) {
  const lat = numberParam(url.searchParams, 'lat');
  const lon = numberParam(url.searchParams, 'lon');
  if (lat === null || lat < -90 || lat > 90) return null;
  if (lon === null || lon < -180 || lon > 180) return null;
  return { lat: Math.round(lat), lon: Math.round(lon) };
}

function clientOf(request) {
  return request.headers.get('cf-connecting-ip') || 'anonymous';
}

function admit(client, now) {
  const entry = admission.get(client);
  if (!entry || now >= entry.resetAt) {
    admission.set(client, { count: 1, resetAt: now + RATE_WINDOW_MS });
    if (admission.size > 512) {
      for (const [key, value] of admission)
        if (now >= value.resetAt) admission.delete(key);
    }
    return true;
  }
  if (entry.count >= RATE_MAX) return false;
  entry.count += 1;
  return true;
}

/** Read a JSON body without letting a huge or stalled answer through. */
async function readJsonCapped(response, cap, signal) {
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > cap) {
    await response.body?.cancel();
    throw new Error('upstream_body_too_large');
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error('upstream_body_missing');
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (signal?.aborted) {
      await reader.cancel();
      throw new Error('upstream_aborted');
    }
    total += value.byteLength;
    if (total > cap) {
      await reader.cancel();
      throw new Error('upstream_body_too_large');
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return JSON.parse(new TextDecoder().decode(bytes));
}

// Two keyless readsb mirrors: the layer must survive one of them throttling a
// Worker's shared egress address, which is exactly what a single upstream did.
const SOURCES = Object.freeze([
  {
    name: 'adsb.lol',
    url: ({ lat, lon }) =>
      `https://api.adsb.lol/v2/lat/${lat}/lon/${lon}/dist/${RADIUS_NM}`,
    read: (raw) => raw,
  },
  {
    name: 'airplanes.live',
    url: ({ lat, lon }) =>
      `https://api.airplanes.live/v2/point/${lat}/${lon}/${RADIUS_NM}`,
    read: (raw) => raw,
  },
  {
    name: 'adsb.fi',
    url: ({ lat, lon }) =>
      `https://opendata.adsb.fi/api/v2/lat/${lat}/lon/${lon}/dist/${RADIUS_NM}`,
    read: (raw) => ({
      ...raw,
      ac: Array.isArray(raw?.aircraft) ? raw.aircraft : raw?.ac,
      now: raw?.now,
    }),
  },
]);

async function loadFrom(source, { lat, lon }) {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  const response = await strictFetch(source.url({ lat, lon }), {
    signal,
    redirect: 'error',
    headers: {
      Accept: 'application/json',
      'User-Agent': 'sextant-gnss-integrity/1.0',
    },
  });
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    // Both mirrors answer 403 when they throttle a datacenter address; it is
    // the same condition as a 429 and must not be retried in a tight loop.
    if (response.status === 429 || response.status === 403)
      throw Object.assign(new Error('upstream_rate_limited'), {
        status: 429,
      });
    throw Object.assign(new Error('upstream_unavailable'), { status: 502 });
  }
  const payload = source.read(
    await readJsonCapped(response, MAX_RESPONSE_BYTES, signal),
  );
  const rows = normalizeGnssAircraft(payload);
  if (!rows)
    throw Object.assign(new Error('invalid_snapshot'), { status: 502 });
  const sourceNow = payload.now;
  if (!Number.isFinite(sourceNow) || sourceNow <= 0)
    throw Object.assign(new Error('undated_snapshot'), { status: 502 });
  const fetchedAt = Math.min(
    Date.now(),
    sourceNow > 10_000_000_000 ? sourceNow : sourceNow * 1000,
  );
  const now = Date.now();
  if (now - fetchedAt > GNSS_WINDOW_MS)
    throw Object.assign(new Error('expired_snapshot'), { status: 502 });
  return {
    fetchedAt,
    anchor: { lat, lon },
    radiusNm: RADIUS_NM,
    classifier: GNSS_CLASSIFIER.id,
    source: source.name,
    rows,
  };
}

async function load(anchor) {
  let lastError = null;
  for (const source of SOURCES) {
    try {
      return await loadFrom(source, anchor);
    } catch (failure) {
      lastError = failure;
    }
  }
  throw (
    lastError ??
    Object.assign(new Error('upstream_unavailable'), { status: 502 })
  );
}

async function acquire(anchor) {
  const key = `${anchor.lat},${anchor.lon}`;
  const now = Date.now();
  const previous = cache.get(key);
  const previousAge = previous ? Math.max(0, now - previous.savedAt) : null;
  if (previous && previousAge < CACHE_MS)
    return { value: previous.value, ageMs: previousAge, stale: false };
  if (!inFlight.has(key) && inFlight.size >= MAX_IN_FLIGHT)
    throw Object.assign(new Error('busy'), { status: 429, local: true });
  if (!inFlight.has(key)) {
    inFlight.set(
      key,
      (async () => {
        if (now < cooldownUntil)
          throw Object.assign(new Error('cooling_down'), { status: 502 });
        const value = await load(anchor);
        cache.delete(key);
        cache.set(key, { value, savedAt: Date.now() });
        while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
        return value;
      })(),
    );
  }
  try {
    const value = await inFlight.get(key);
    return {
      value,
      ageMs: Math.max(0, Date.now() - value.fetchedAt),
      stale: false,
    };
  } catch (error) {
    if (previous) {
      const ageMs = Math.max(0, Date.now() - previous.savedAt);
      if (ageMs <= GNSS_WINDOW_MS)
        return { value: previous.value, ageMs, stale: true };
    }
    if (error.status !== 429 && Date.now() >= cooldownUntil)
      cooldownUntil = Date.now() + FAILURE_COOLDOWN_MS;
    throw error;
  } finally {
    inFlight.delete(key);
  }
}

export async function handle(request, url, env) {
  if (url.pathname !== PREFIX && !url.pathname.startsWith(`${PREFIX}/`))
    return null;
  if (url.pathname !== PREFIX) return json(404, { error: 'unknown_route' });
  if (request.method !== 'GET')
    return json(405, { error: 'method_not_allowed' }, { Allow: 'GET' });

  const now = Date.now();
  const anchor = anchorOf(url);
  if (!anchor) return json(400, { error: 'invalid_anchor' });
  if (!admit(clientOf(request), now))
    return json(429, { error: 'rate_limited' }, { 'Retry-After': '60' });

  try {
    const { value, ageMs, stale } = await acquire(anchor);
    return json(
      200,
      { ...value, ageMs, ...(stale ? { stale: true } : {}) },
      stale ? { 'X-Data-Stale': 'true' } : {},
    );
  } catch (error) {
    if (error.status === 429) {
      const retryAfter = error.local
        ? 60
        : Math.max(1, Math.ceil((cooldownUntil - Date.now()) / 1000));
      return json(
        429,
        { error: 'gnss_integrity_rate_limited' },
        { 'Retry-After': String(retryAfter) },
      );
    }
    return json(
      502,
      {
        error: 'gnss_integrity_unavailable',
        reason: error?.message || String(error),
      },
      {
        'Retry-After': String(
          Math.max(1, Math.ceil((cooldownUntil - Date.now()) / 1000)),
        ),
      },
    );
  }
}

/** Test hook: forget this isolate's cache, cooldown and admission. */
export function resetForTests() {
  cache.clear();
  inFlight.clear();
  admission.clear();
  cooldownUntil = 0;
}
