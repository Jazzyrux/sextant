// CelesTrak TLE and SATCAT, served from a Worker.
//
// CelesTrak sends no CORS headers, so the published site cannot read it from
// the browser; the Node server answers these routes from its own middleware
// (`server/providers/space/celestrak.js`) and this module is the same contract
// for the static edition: same groups, same validations, same cache headers,
// same stale-beats-empty rule. Only the storage changes — a per-isolate memory
// map instead of a disk cache — because a Worker has no disk.
//
// Contract, read from `src/layers/satellites/source.js` and
// `src/layers/launches/source.js`:
//   GET /api/celestrak/<group>         TLE text, `x-tle-cache`
//   GET /api/celestrak-satcat/<group>  SATCAT CSV, `x-satcat-cache`
// A group outside the layer's own list is 400, not a fetch.
const TLE_ROUTE = '/api/celestrak';
const SATCAT_ROUTE = '/api/celestrak-satcat';

const TLE_TTL_MS = 6 * 3600_000;
const SATCAT_TTL_MS = 24 * 3600_000;
const MAX_BODY_BYTES = 16 * 1024 * 1024;

/** The satellites layer's core groups (src/layers/satellites/policy.js). */
const CORE_GROUPS = [
  'stations',
  'visual',
  'gps-ops',
  'glo-ops',
  'galileo',
  'geo',
  'resource',
  'weather',
  'planet',
  'sar',
  'science',
];

const TLE_GROUPS = new Set([
  ...CORE_GROUPS,
  'starlink',
  // Space Missions (`getActiveTle`) reads the full active catalog.
  'active',
]);

/** Fixed upstream request URLs (src/data/spaceProviderRequests.js). */
function tleUrl(group) {
  const url = new URL('https://celestrak.org/NORAD/elements/gp.php');
  url.searchParams.set('GROUP', group);
  url.searchParams.set('FORMAT', 'tle');
  return url;
}

function satcatUrl(group) {
  const url = new URL('https://celestrak.org/satcat/records.php');
  url.searchParams.set('GROUP', group);
  url.searchParams.set('FORMAT', 'CSV');
  return url;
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

/**
 * A colo-wide cache, shared by every isolate in it.
 *
 * The satellite layer asks for eleven groups at once, and Cloudflare may run
 * those requests in different isolates: a per-isolate Map cannot dedupe them,
 * but the Cache API can, so a returning visitor costs one upstream read per
 * group instead of another burst.
 */
const EDGE_ORIGIN = 'https://sextant.invalid/celestrak';

async function edgeRead(name) {
  try {
    const hit = await caches.default.match(`${EDGE_ORIGIN}/${name}`);
    return hit ? await hit.text() : null;
  } catch {
    return null;
  }
}

async function edgeWrite(name, body) {
  try {
    await caches.default.put(
      `${EDGE_ORIGIN}/${name}`,
      new Response(body, {
        headers: {
          'content-type': 'text/plain; charset=utf-8',
          'cache-control': 'max-age=21600',
        },
      }),
    );
  } catch {
    // A Worker without the Cache API still serves the answer from memory.
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// CelesTrak throttles the client, not the endpoint: a 403 or 429 holds both
// feeds off, any other failure holds off only the feed that failed.
let hostCooldownUntil = 0;

/* eslint-disable no-unused-vars */
// Upstream calls are queued per isolate: the satellite layer asks for every
// group at once, and CelesTrak answers a burst with 403.
let activeUpstreams = 0;
const waitingUpstreams = [];
async function withSlot(work) {
  if (activeUpstreams >= 3)
    await new Promise((resolve) => waitingUpstreams.push(resolve));
  activeUpstreams += 1;
  try {
    return await work();
  } finally {
    activeUpstreams -= 1;
    waitingUpstreams.shift()?.();
  }
}
/* eslint-enable no-unused-vars */

/** Feed state that a test can drop; one object per route family. */
const feeds = [];

function createFeed({
  groups,
  ttlMs,
  cacheHeader,
  cachedAtHeader,
  upstreamUrl,
  validate,
  invalid,
}) {
  const mem = new Map(); // group -> { at, body }
  const inflight = new Map(); // group -> Promise<{ at, body } | null>
  let feedCooldownUntil = 0;
  const cooldownUntil = () => Math.max(hostCooldownUntil, feedCooldownUntil);

  async function fetchUpstream(group, attempt = 0) {
    // The layer asks for every group at once. CelesTrak throttles the client,
    // not the endpoint, so the upstream calls are queued: three in flight,
    // never eleven, and a 403 burst cannot cost the whole catalogue.
    return withSlot(async () => {
      const signal = AbortSignal.timeout(25000);
      const upstream = await fetch(upstreamUrl(group), {
        signal,
        // CelesTrak 403s bulk groups (e.g. `active`) unless the request carries a
        // descriptive User-Agent with a contact point.
        headers: {
          'User-Agent':
            'sextant-celestrak-proxy/1.0 (+https://github.com/bilawalsidhu/gods-eye-view)',
        },
      });
      if (
        attempt < 1 &&
        (upstream.status === 403 ||
          upstream.status === 429 ||
          upstream.status >= 500)
      ) {
        // The burst is the cause as often as the endpoint: wait once, briefly,
        // then decide. A second failure is taken at face value.
        void upstream.body?.cancel?.().catch(() => {});
        await sleep(Math.min(2000, cooldownMs(upstream)));
        return fetchUpstream(group, attempt + 1);
      }
      if (!upstream.ok) {
        // Refresh failures run in parallel: a later failure without Retry-After
        // must never shorten a longer deadline an earlier one already set.
        const until = Date.now() + cooldownMs(upstream);
        if (upstream.status === 403 || upstream.status === 429)
          hostCooldownUntil = Math.max(hostCooldownUntil, until);
        else feedCooldownUntil = Math.max(feedCooldownUntil, until);
        void upstream.body?.cancel?.().catch(() => {});
        throw new Error(`HTTP ${upstream.status}`);
      }
      const body = await upstream.text();
      if (body.length > MAX_BODY_BYTES)
        throw new Error('upstream body too large');
      if (!validate(body)) throw new Error(invalid);
      return { at: Date.now(), body };
    });
  }

  function respond(status, body, cacheStatus, entry) {
    const headers = {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'no-store',
      [cacheHeader]: cacheStatus,
      ...(entry ? { [cachedAtHeader]: new Date(entry.at).toISOString() } : {}),
      ...(cooldownUntil() > Date.now()
        ? {
            'retry-after': String(
              Math.ceil((cooldownUntil() - Date.now()) / 1000),
            ),
          }
        : {}),
    };
    return new Response(body, { status, headers });
  }

  async function serve(group) {
    const now = Date.now();
    const entry = mem.get(group);
    if (entry && now - entry.at < ttlMs)
      return respond(200, entry.body, 'HIT', entry);
    if (now < cooldownUntil()) {
      return entry
        ? respond(200, entry.body, 'STALE-ERROR', entry)
        : respond(502, 'celestrak upstream cooling down', 'NONE');
    }
    const edge = await edgeRead(`${cacheHeader}-${group}`);
    if (edge && validate(edge)) {
      const warm = { at: now, body: edge };
      mem.set(group, warm);
      return respond(200, edge, 'HIT', warm);
    }
    if (!inflight.has(group)) {
      inflight.set(
        group,
        fetchUpstream(group)
          .then((fresh) => {
            mem.set(group, fresh);
            void edgeWrite(`${cacheHeader}-${group}`, fresh.body);
            return fresh;
          })
          .catch(() => {
            // A transient upstream 5xx must not silence every other group for
            // a minute: only a real throttle (set above) holds the feed off.
            return null;
          })
          .finally(() => inflight.delete(group)),
      );
    }
    const fresh = await inflight.get(group);
    if (fresh) return respond(200, fresh.body, 'MISS', fresh);
    // Upstream down: a stale TLE beats an empty satellites layer.
    if (entry) return respond(200, entry.body, 'STALE-ERROR', entry);
    return respond(
      502,
      'celestrak fetch failed and no cache available',
      'NONE',
    );
  }

  const feed = {
    groups,
    serve,
    reset: () => {
      mem.clear();
      feedCooldownUntil = 0;
    },
  };
  feeds.push(feed);
  return feed;
}

const tleFeed = createFeed({
  groups: TLE_GROUPS,
  ttlMs: TLE_TTL_MS,
  cacheHeader: 'x-tle-cache',
  cachedAtHeader: 'X-TLE-Cached-At',
  upstreamUrl: tleUrl,
  // An upstream error page parses to zero TLEs — treat it as a failure.
  validate: (body) => /^1 /m.test(body),
  invalid: 'no TLE lines in response',
});

const satcatFeed = createFeed({
  groups: new Set(CORE_GROUPS),
  ttlMs: SATCAT_TTL_MS,
  cacheHeader: 'x-satcat-cache',
  cachedAtHeader: 'X-SATCAT-Cached-At',
  upstreamUrl: satcatUrl,
  // A real answer, even for an empty group, starts with the CSV header.
  validate: (body) => /^OBJECT_NAME,/.test(body),
  invalid: 'no SATCAT header in response',
});

export const routes = Object.freeze([
  SATCAT_ROUTE,
  `${SATCAT_ROUTE}/*`,
  TLE_ROUTE,
  `${TLE_ROUTE}/*`,
]);

/**
 * Serve one CelesTrak route, or `null` when the path is not ours.
 * @param {Request} request
 * @param {URL} url
 * @returns {Promise<Response|null>}
 */
export async function handle(request, url) {
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const isSatcat = path === SATCAT_ROUTE || path.startsWith(`${SATCAT_ROUTE}/`);
  const isTle =
    !isSatcat && (path === TLE_ROUTE || path.startsWith(`${TLE_ROUTE}/`));
  if (!isSatcat && !isTle) return null;
  const base = isSatcat ? SATCAT_ROUTE : TLE_ROUTE;
  const group = path.slice(base.length).replace(/^\//, '');
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(null, {
      status: 405,
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    });
  }
  const feed = isSatcat ? satcatFeed : tleFeed;
  if (!feed.groups.has(group))
    return new Response('invalid group', {
      status: 400,
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    });
  const response = await feed.serve(group);
  if (request.method === 'HEAD')
    return new Response(null, {
      status: response.status,
      headers: response.headers,
    });
  return response;
}

/** Test hook: forget every cached body and cooldown (per-isolate state). */
export function resetForTests() {
  hostCooldownUntil = 0;
  for (const feed of feeds) feed.reset();
}
