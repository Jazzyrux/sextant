// Launch Library 2 recent launches, served from a Worker.
//
// The Node middleware (`server/providers/space/launch-library.js`) keeps a
// fifteen-minute cache with a disk copy and serves a stale snapshot when the
// upstream is down; a Worker has no disk, so this module keeps the same
// fifteen-minute window in a per-isolate map and the same stale rule. The
// request it sends is the one in `src/data/spaceProviderRequests.js`, and the
// payload is forwarded untouched: `src/layers/launches/model.js` reads
// `results` and nothing else.
//
// Contract, read from `src/layers/launches/source.js`:
//   GET /api/launches  JSON, `x-gev-cache`, `cache-control`, `retry-after`
const LAUNCHES_ROUTE = '/api/launches';
const TTL_MS = 15 * 60_000;
const MAX_BODY_BYTES = 12 * 1024 * 1024;

let cache = null; // { at, body }
let cooldownUntil = 0;
let cooldownStatus = 502;
let inflight = null;

/** Fixed upstream URL for the last thirty days, on a minute boundary. */
function recentLaunchesUrl(end = new Date()) {
  const roundedEnd = new Date(Math.floor(end.getTime() / 60000) * 60000);
  const start = new Date(roundedEnd.getTime() - 30 * 86400000);
  const url = new URL('https://ll.thespacedevs.com/2.3.0/launches/');
  url.searchParams.set('net__gte', start.toISOString());
  url.searchParams.set('net__lte', roundedEnd.toISOString());
  url.searchParams.set('limit', '100');
  url.searchParams.set('mode', 'detailed');
  return url;
}

/** Optional token, from the Worker binding or the Node-style environment. */
function launchLibraryToken(env) {
  const fromProcess =
    typeof process !== 'undefined' ? process.env?.LL2_API_TOKEN : undefined;
  const normalized = String(fromProcess || env?.LL2_API_TOKEN || '').trim();
  return normalized || '';
}

function requestHeaders(env) {
  const token = launchLibraryToken(env);
  return {
    Accept: 'application/json',
    'User-Agent':
      'sextant-launch-library-proxy/1.0 (+https://github.com/bilawalsidhu/gods-eye-view)',
    ...(token ? { Authorization: `Token ${token}` } : {}),
  };
}

/** Bound an upstream Retry-After delay, in seconds or as an HTTP date. */
function cooldownMs(response, now = Date.now()) {
  const raw = response?.headers?.get?.('retry-after')?.trim();
  const seconds = raw && /^\d+(?:\.\d+)?$/.test(raw) ? Number(raw) : NaN;
  const deadline = raw && !Number.isFinite(seconds) ? Date.parse(raw) : NaN;
  const delay = Number.isFinite(seconds)
    ? seconds * 1000
    : Number.isFinite(deadline)
      ? deadline - now
      : 60000;
  return Math.min(30 * 60000, Math.max(5000, delay));
}

function respond(status, body, cacheState) {
  return new Response(body, {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control':
        status === 200 && cacheState !== 'STALE-ERROR'
          ? 'public, max-age=900'
          : 'no-store',
      ...(cache ? { 'X-GEV-Cached-At': new Date(cache.at).toISOString() } : {}),
      ...(Date.now() < cooldownUntil
        ? {
            'retry-after': String(
              Math.ceil((cooldownUntil - Date.now()) / 1000),
            ),
          }
        : {}),
      'X-GEV-Cache': cacheState,
    },
  });
}

async function refreshUpstream(env) {
  const upstream = await fetch(recentLaunchesUrl(), {
    signal: AbortSignal.timeout(20000),
    headers: requestHeaders(env),
  });
  if (!upstream.ok) {
    const deadline = Date.now() + cooldownMs(upstream);
    // Never shorten a longer cooldown that is already in force.
    if (deadline >= cooldownUntil) {
      cooldownUntil = deadline;
      cooldownStatus = upstream.status;
    }
    void upstream.body?.cancel?.().catch(() => {});
    const error = new Error(`upstream HTTP ${upstream.status}`);
    error.upstreamStatus = upstream.status;
    throw error;
  }
  const body = await upstream.text();
  if (body.length > MAX_BODY_BYTES) throw new Error('upstream body too large');
  const parsed = JSON.parse(body);
  if (!Array.isArray(parsed?.results))
    throw new Error('malformed upstream response');
  const fresh = { at: Date.now(), body };
  cache = fresh;
  cooldownUntil = 0;
  return fresh;
}

export const routes = Object.freeze([LAUNCHES_ROUTE]);

/**
 * Serve `/api/launches`, or `null` when the path is not ours.
 * @param {Request} request
 * @param {URL} url
 * @param {Record<string, string> | undefined} env Worker bindings (LL2 token)
 * @returns {Promise<Response|null>}
 */
export async function handle(request, url, env) {
  const path = url.pathname.replace(/\/+$/, '') || '/';
  if (path !== LAUNCHES_ROUTE) return null;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return respond(
      405,
      JSON.stringify({ error: 'Method Not Allowed' }),
      'NONE',
    );
  }
  const now = Date.now();
  if (cache && now - cache.at < TTL_MS) return respond(200, cache.body, 'HIT');
  const stale = cache;
  if (now < cooldownUntil) {
    return respond(
      stale ? 200 : cooldownStatus,
      stale?.body || JSON.stringify({ error: 'Launch Library 2 unavailable' }),
      stale ? 'STALE-ERROR' : 'NONE',
    );
  }
  const shared = Boolean(inflight);
  if (!inflight) {
    inflight = refreshUpstream(env).finally(() => {
      inflight = null;
    });
  }
  try {
    const fresh = await inflight;
    return respond(200, fresh.body, shared ? 'INFLIGHT' : 'MISS');
  } catch (error) {
    if (Date.now() >= cooldownUntil) {
      cooldownUntil = Date.now() + 60000;
      cooldownStatus = 502;
    }
    const status = Number.isInteger(error?.upstreamStatus)
      ? error.upstreamStatus
      : 502;
    if (stale) return respond(200, stale.body, 'STALE-ERROR');
    return respond(
      status,
      JSON.stringify({ error: 'Launch Library 2 unavailable' }),
      'NONE',
    );
  }
}

/** Test hook: forget the cached snapshot and cooldown (per-isolate state). */
export function resetForTests() {
  cache = null;
  cooldownUntil = 0;
  cooldownStatus = 502;
  inflight = null;
}
