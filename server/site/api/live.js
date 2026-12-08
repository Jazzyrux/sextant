// The live-source catalogue, served by the published Worker.
//
// The 43 live layers (`src/layers/liveSources/`) read their upstreams straight
// from the browser, and a third of those upstreams send no
// `Access-Control-Allow-Origin`: the layer then fails on CORS before any data
// arrives, even though the feed is public and reachable. This route is the
// same-origin door for them — `/api/live/fetch?url=…` — and it is not an open
// proxy: a target is fetched only when it belongs to the published catalogue,
// by exact URL or by its directory (SMHI asks three parameter paths, openSenseMap
// one box per URL, GBFS one station_information next to its gbfs.json).
//
// `/api/live/catalog` reports what the catalogue holds, so the edition can be
// checked without opening the map.
import { readResponseTextCapped } from '../../../src/sources/httpBody.js';
import {
  LIVE_LAYER_COUNT,
  LIVE_SOURCE_AUDIT_DATE,
  LIVE_SOURCE_COUNT,
  liveLayerEntries,
} from '../../../src/live/registry.mjs';

const PREFIX = '/api/live';
const FETCH_PATH = `${PREFIX}/fetch`;
const CATALOG_PATH = `${PREFIX}/catalog`;
const MAX_BODY_BYTES = 8 * 1024 * 1024;
const TIMEOUT_MS = 15_000;
const USER_AGENT = 'sextant-live-proxy/1.0 (+https://sextant.app)';
/** A private or loopback host is never a catalogue target, whatever the catalog says. */
const PRIVATE_HOST =
  /^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1\]?)/i;
const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

export const routes = Object.freeze([
  { path: CATALOG_PATH, methods: ['GET'] },
  { path: FETCH_PATH, methods: ['GET'] },
]);

/** The catalogue as the layers build it, computed once per isolate. */
export const LIVE_LAYERS = liveLayerEntries();

/** Exact targets, and the directory of each target, the proxy may reach. */
const ALLOWED_EXACT = new Set();
const ALLOWED_DIRS = new Set();

function remember(raw) {
  if (!raw) return;
  let target;
  try {
    target = new URL(String(raw));
  } catch {
    return;
  }
  if (target.protocol !== 'https:' && target.protocol !== 'http:') return;
  ALLOWED_EXACT.add(target.href);
  const cut = target.pathname.lastIndexOf('/');
  // A target at the root of its host only grants itself: allowing the whole
  // origin because one feed lives at `/` would widen the door for nothing.
  if (cut <= 0) return;
  ALLOWED_DIRS.add(`${target.origin}${target.pathname.slice(0, cut + 1)}`);
}

for (const entry of LIVE_LAYERS) {
  remember(entry.url);
  for (const member of entry.urls || []) remember(member);
}

/** Why a target is refused, or null when the catalogue owns it. */
export function targetRefusal(target) {
  if (target.username || target.password) return 'credentials in target';
  if (PRIVATE_HOST.test(target.hostname) || IPV4.test(target.hostname))
    return 'private host';
  if (ALLOWED_EXACT.has(target.href)) return null;
  const cut = target.pathname.lastIndexOf('/');
  const dir = cut > 0 ? target.pathname.slice(0, cut + 1) : '/';
  if (cut > 0 && ALLOWED_DIRS.has(`${target.origin}${dir}`)) return null;
  return 'target not in the live catalogue';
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

/** What the catalogue publishes, with the audit date that confirmed it. */
export function catalogPayload() {
  const groups = LIVE_LAYERS.filter((entry) => entry.group).length;
  return {
    edition: 'published',
    audit: LIVE_SOURCE_AUDIT_DATE,
    totals: {
      layers: LIVE_LAYER_COUNT,
      groups,
      standalone: LIVE_LAYER_COUNT - groups,
      sources: LIVE_SOURCE_COUNT,
      members: LIVE_LAYERS.reduce(
        (sum, entry) => sum + (Number(entry.members) || 1),
        0,
      ),
    },
    layers: LIVE_LAYERS.map((entry) => ({
      id: entry.id,
      name: entry.name,
      family: entry.family,
      protocol: entry.protocol,
      region: entry.region,
      cadence: entry.cadence,
      group: entry.group || null,
      members: Number(entry.members) || 1,
      sample: Number(entry.sample) || null,
      updateIntervalMs: entry.updateIntervalMs ?? null,
      needsKey: Boolean(entry.needsKey),
    })),
  };
}

/** Fetch one catalogue target and hand its bytes back unchanged. */
async function proxyOne(request, target, fetchImpl) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let upstream;
  try {
    upstream = await fetchImpl(target.href, {
      method: 'GET',
      headers: {
        accept: request.headers.get('accept') || '*/*',
        'user-agent': USER_AGENT,
      },
      // Feeds move between http and https, and a Worker must follow or refuse;
      // following is what a browser would have done without the proxy.
      redirect: 'follow',
      signal: controller.signal,
    });
    const body = await readResponseTextCapped(
      upstream,
      MAX_BODY_BYTES,
      controller.signal,
    );
    if (!upstream.ok) {
      return json(
        {
          error: 'live_upstream_error',
          upstreamStatus: upstream.status,
          url: target.href,
        },
        502,
        { 'x-live-upstream-status': String(upstream.status) },
      );
    }
    return new Response(body, {
      status: 200,
      headers: {
        'content-type':
          upstream.headers.get('content-type') || 'application/octet-stream',
        'cache-control': 'no-store',
        'x-live-upstream': target.hostname,
        'x-live-upstream-status': String(upstream.status),
      },
    });
  } catch (error) {
    if (error?.name === 'AbortError')
      return json({ error: 'live_upstream_timeout', url: target.href }, 504);
    if (error?.code === 'RESPONSE_TOO_LARGE')
      return json({ error: 'live_upstream_too_large', url: target.href }, 502);
    return json(
      {
        error: 'live_proxy_error',
        detail: String(error?.message || error).slice(0, 200),
        url: target.href,
      },
      502,
    );
  } finally {
    clearTimeout(timer);
  }
}

/** Handle one `/api/live/...` request, or return null for another route. */
export async function handle(
  request,
  url,
  { fetchImpl = (...args) => globalThis.fetch(...args) } = {},
) {
  if (url.pathname !== PREFIX && !url.pathname.startsWith(`${PREFIX}/`))
    return null;

  if (request.method !== 'GET')
    return json({ error: 'method_not_allowed' }, 405, { Allow: 'GET' });

  if (url.pathname === CATALOG_PATH) return json(catalogPayload(), 200);

  if (url.pathname !== FETCH_PATH)
    return json({ error: 'unknown_live_route' }, 404);

  const raw = url.searchParams.get('url');
  if (!raw) return json({ error: 'missing_url' }, 400);

  let target;
  try {
    target = new URL(raw);
  } catch {
    return json({ error: 'invalid_url' }, 400);
  }
  if (target.protocol !== 'https:' && target.protocol !== 'http:')
    return json({ error: 'unsupported_protocol' }, 400);
  const refusal = targetRefusal(target);
  if (refusal) return json({ error: 'target_refused', reason: refusal }, 403);

  return proxyOne(request, target, fetchImpl);
}
