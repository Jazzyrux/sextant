// GBFS bike-share proxy for the published Worker.
//
// Same contract as `server/providers/gbfs.js`: GET /api/gbfs/<encoded upstream
// URL>, https-only, host allowlist, station_information/station_status paths
// only, no redirect followed, 5 MB body cap enforced while streaming, and only
// JSON re-serialized under a fixed content type reaches the browser. The
// differences are the ones the runtime forces: no socket peer to key the
// limiter on (the Workers runtime supplies CF-Connecting-IP), and no disk.
import { readResponseTextCapped } from '../../../src/sources/httpBody.js';
import {
  gbfsCacheControl,
  gbfsUpstreamHeaders,
  isAllowedGbfsHost,
  isAllowedGbfsPath,
} from '../../../src/data/gbfsSource.js';

export const GBFS_CLIENT_IDENTIFIER = 'sextant';
export const GBFS_MAX_BODY_BYTES = 5 * 1024 * 1024;
export const GBFS_RATE_PER_MIN = 120;
export const GBFS_TIMEOUT_MS = 12_000;
const GBFS_PREFIX = '/api/gbfs';

export const routes = Object.freeze([
  { path: GBFS_PREFIX, methods: ['GET'] },
  { path: `${GBFS_PREFIX}/*`, methods: ['GET'] },
]);

/** Per-client admission windows; Workers isolates are short-lived by design. */
const buckets = new Map();

/** Reset admission state. Tests only. */
export function _resetGbfsLimiter() {
  buckets.clear();
}

function admit(client, nowMs = Date.now()) {
  const key = String(client || 'client');
  const current = buckets.get(key);
  const entry =
    current && nowMs - current.startedAt < 60_000
      ? current
      : { startedAt: nowMs, count: 0 };
  entry.count += 1;
  buckets.set(key, entry);
  return entry.count <= GBFS_RATE_PER_MIN;
}

function json(body, status, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      ...headers,
    },
  });
}

function errorBody(status, error, headers = {}) {
  return json({ error }, status, { 'cache-control': 'no-store', ...headers });
}

function redirectHost(location, requestUrl) {
  if (!location) return '';
  try {
    return new URL(String(location), requestUrl).hostname;
  } catch {
    return '';
  }
}

/**
 * Fetch one validated GBFS endpoint without following redirects and with the
 * body cap enforced while the response streams. Exported so a test can stand
 * in for a hostile upstream exactly as the Node provider's test does.
 */
export async function fetchGbfsUpstream(
  url,
  {
    fetchImpl = (...args) => globalThis.fetch(...args),
    timeoutMs = GBFS_TIMEOUT_MS,
    maxBytes = GBFS_MAX_BODY_BYTES,
  } = {},
) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  let upstream;
  try {
    upstream = await fetchImpl(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'sextant-gbfs-proxy/1.0',
        // Urban Sharing asks every client to name itself in this header;
        // other operators ignore it. Entur also wants ET-Client-Name.
        'Client-Identifier': GBFS_CLIENT_IDENTIFIER,
        ...gbfsUpstreamHeaders(new URL(url).hostname),
      },
      redirect: 'manual',
      signal: controller.signal,
    });

    if (upstream.status >= 300 && upstream.status < 400) {
      try {
        void upstream.body?.cancel?.().catch(() => {});
      } catch {
        /* no-op */
      }
      const error = new Error(
        'GBFS upstream redirected; redirects are not followed',
      );
      error.code = 'GBFS_REDIRECT';
      error.redirectHost = redirectHost(upstream.headers.get('location'), url);
      throw error;
    }

    const body = await readResponseTextCapped(
      upstream,
      maxBytes,
      controller.signal,
    );
    return {
      status: upstream.status,
      contentType: upstream.headers.get('content-type') || 'application/json',
      body,
    };
  } catch (error) {
    controller.abort();
    if (upstream?.body && !upstream.body.locked) {
      void upstream.body.cancel?.().catch(() => {});
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}

/** Handle one `/api/gbfs/...` request, or return null for another route. */
export async function handle(request, url) {
  if (
    url.pathname !== GBFS_PREFIX &&
    !url.pathname.startsWith(`${GBFS_PREFIX}/`)
  )
    return null;

  if (request.method !== 'GET')
    return errorBody(405, 'Method Not Allowed', { Allow: 'GET' });

  const client = request.headers.get('CF-Connecting-IP') || 'client';
  if (!admit(client))
    return errorBody(429, 'Rate limit exceeded', { 'Retry-After': '10' });

  const encodedTarget = url.pathname
    .slice(GBFS_PREFIX.length)
    .replace(/^\/+/, '');
  if (!encodedTarget) return errorBody(400, 'Missing GBFS upstream target');

  let decodedTarget = '';
  try {
    decodedTarget = decodeURIComponent(encodedTarget);
  } catch {
    return errorBody(400, 'Invalid GBFS target encoding');
  }

  let upstreamUrl = null;
  try {
    upstreamUrl = new URL(decodedTarget);
  } catch {
    return errorBody(400, 'Invalid GBFS upstream URL');
  }

  if (upstreamUrl.protocol !== 'https:')
    return errorBody(400, 'Only https GBFS targets are allowed');
  if (!isAllowedGbfsHost(upstreamUrl.hostname))
    return errorBody(403, 'GBFS host not allowed');
  if (!isAllowedGbfsPath(upstreamUrl.pathname, upstreamUrl.hostname))
    return errorBody(
      400,
      'Only station_information/station_status endpoints are allowed',
    );

  try {
    const upstream = await fetchGbfsUpstream(upstreamUrl.toString());
    let payload;
    try {
      payload = JSON.parse(upstream.body);
    } catch {
      return errorBody(502, 'GBFS upstream returned non-JSON');
    }
    return json(payload, upstream.status, {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': gbfsCacheControl(upstreamUrl.pathname),
      'x-gbfs-upstream': upstreamUrl.hostname,
      'x-gbfs-cache': 'MISS',
    });
  } catch (error) {
    if (error?.name === 'AbortError')
      return errorBody(504, 'GBFS upstream timeout');
    if (error?.code === 'GBFS_REDIRECT')
      return errorBody(502, 'GBFS upstream redirect refused');
    if (error?.code === 'RESPONSE_TOO_LARGE')
      return errorBody(502, 'GBFS upstream response too large');
    return errorBody(502, 'GBFS proxy error');
  }
}
