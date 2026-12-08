// `/api/terrain/heights` for the published edition.
//
// Same contract as `server/providers/terrain.js`: `points=lon,lat;…` in,
// `{ results }` out, each result the upstream Re:Earth row (`elevation`,
// `geoid`, `ellipsoid`), in request order, at most 64 points per call. The
// Node server keeps a disk cache; a Worker has no disk, so this keeps the point
// cache in the isolate (terrain does not move, so a warm isolate answers from
// memory and a cold one refetches). Nothing is invented: a point without a real
// ellipsoid height is `null` in a 502 `partial`, which is how the browser picks
// its geoid fallback.

const UPSTREAM = 'https://terrain.reearth.land/heights.json';
const MAX_POINTS = 64;
const POINT_PRECISION = 5;
const TTL_MS = 30 * 24 * 3600_000;
const CACHE_MAX_ENTRIES = 50_000;
const ATTEMPT_TIMEOUT_MS = 20_000;
const MAX_ATTEMPTS = 3;

export const routes = ['/api/terrain/heights'];

/** @type {Map<string, {at:number, result:object}>} */
const cache = new Map();
/** @type {Map<string, Promise<Array<object|null>>>} */
const inflight = new Map();

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

function pointKey(lon, lat) {
  return `${lon.toFixed(POINT_PRECISION)},${lat.toFixed(POINT_PRECISION)}`;
}

/** `lon,lat;…` → pairs, or null when a value is not a finite coordinate. */
export function parsePoints(raw) {
  const text = String(raw ?? '').trim();
  if (!text) return null;
  const pairs = text
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean);
  if (!pairs.length) return null;
  const points = [];
  for (const pair of pairs) {
    const parts = pair.split(',');
    if (parts.length !== 2) return null;
    const lon = Number(parts[0]);
    const lat = Number(parts[1]);
    if (
      !Number.isFinite(lon) ||
      !Number.isFinite(lat) ||
      Math.abs(lon) > 180 ||
      Math.abs(lat) > 90
    )
      return null;
    points.push([lon, lat]);
  }
  return points;
}

function validResult(result) {
  return Boolean(result) && Number.isFinite(result.ellipsoid);
}

/** Trim the oldest points; terrain is static, so eviction costs one refetch. */
function trim() {
  for (const key of cache.keys()) {
    if (cache.size <= CACHE_MAX_ENTRIES) return;
    cache.delete(key);
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** One upstream chunk, retried on network errors, 429 and 5xx. */
async function fetchChunk(points, fetchImpl) {
  const param = points.map(([lon, lat]) => pointKey(lon, lat)).join(';');
  const url = `${UPSTREAM}?points=${encodeURIComponent(param)}`;
  let lastError = null;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    try {
      const response = await fetchImpl(url, {
        signal: AbortSignal.timeout(ATTEMPT_TIMEOUT_MS),
      });
      if (!response.ok) {
        const error = new Error(`HTTP ${response.status}`);
        error.retryable = response.status === 429 || response.status >= 500;
        throw error;
      }
      const body = await response.json();
      if (!Array.isArray(body?.results))
        throw new Error('malformed upstream response (no results array)');
      return body.results;
    } catch (error) {
      lastError = error;
      if (error?.retryable === false || attempt === MAX_ATTEMPTS - 1) break;
      await sleep(
        Math.round(400 * 2 ** attempt * (0.75 + Math.random() * 0.5)),
      );
    }
  }
  throw lastError ?? new Error('terrain heights upstream unavailable');
}

/** Fetch the missing points once per identical set, even under concurrency. */
function fetchMissing(points, fetchImpl) {
  const key = points.map(([lon, lat]) => pointKey(lon, lat)).join(';');
  if (!inflight.has(key)) {
    const request = fetchChunk(points, fetchImpl).finally(() => {
      if (inflight.get(key) === request) inflight.delete(key);
    });
    inflight.set(key, request);
  }
  return inflight.get(key);
}

export async function handle(request, url, options = {}) {
  // The registry may hand us a Sites `env` object; only an explicit fetch
  // function (or options.fetchImpl) replaces the global one.
  const fetchImpl =
    typeof options === 'function'
      ? options
      : (options.fetchImpl ?? globalThis.fetch);
  if (url.pathname.replace(/\/+$/, '') !== '/api/terrain/heights') return null;
  if (request.method !== 'GET' && request.method !== 'HEAD')
    return json({ error: 'Method not allowed' }, 405);

  const points = parsePoints(url.searchParams.get('points'));
  if (!points)
    return json(
      {
        error:
          'invalid points parameter — expected "lon,lat;lon,lat;…" with finite numbers',
      },
      400,
    );
  if (points.length > MAX_POINTS)
    return json(
      {
        error: `too many points (${points.length}); max ${MAX_POINTS} per request`,
      },
      413,
    );

  const requested = points.map(([lon, lat]) => ({
    key: pointKey(lon, lat),
    point: [lon, lat],
  }));
  const unique = new Map();
  for (const item of requested)
    if (!unique.has(item.key)) unique.set(item.key, item.point);

  const now = Date.now();
  const missing = [];
  for (const [key, point] of unique) {
    const entry = cache.get(key);
    if (entry && validResult(entry.result) && now - entry.at < TTL_MS) continue;
    missing.push(point);
  }

  let upstreamError = null;
  if (missing.length) {
    try {
      const fetched = await fetchMissing(missing, fetchImpl);
      const at = Date.now();
      for (let i = 0; i < missing.length; i += 1) {
        const result = fetched[i];
        if (!validResult(result)) continue;
        const key = pointKey(missing[i][0], missing[i][1]);
        cache.delete(key);
        cache.set(key, { at, result });
      }
      trim();
      if (fetched.length !== missing.length)
        upstreamError = new Error('upstream omitted terrain positions');
    } catch (error) {
      upstreamError = error;
    }
  }

  const results = requested.map(({ key }) => {
    const entry = cache.get(key);
    return entry && validResult(entry.result) ? entry.result : null;
  });
  if (results.some((result) => result === null)) {
    const partial = results.some((result) => result !== null)
      ? { partial: results }
      : {};
    return json(
      {
        error: upstreamError
          ? 'terrain heights fetch failed and no cache available for every point'
          : 'terrain heights unavailable for some points',
        ...partial,
      },
      502,
    );
  }
  return json({ results });
}
