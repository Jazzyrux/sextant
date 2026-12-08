// NIFC WFIGS current fire perimeters and InciWeb incident pages, from a Worker.
//
// Published edition of `server/providers/firePerimeters.js`: the same fixed
// upstreams, the same pagination of a service that caps a response at its
// record count, the same normalization (`normalizeFirePerimeterSnapshot`) so a
// row means the same thing here as on the local server, and the same
// stale-while-unreachable rule — a snapshot keeps serving for a day, marked
// `stale`, and never turns into an empty FeatureCollection presented as good.
import { strictFetch } from './fetch.js';
import { normalizeFirePerimeterSnapshot } from '../../../src/layers/perimeters/records.js';

const PREFIX = '/api/fire-perimeters';
const API_URL =
  'https://services3.arcgis.com/T4QMspbfLg3qTGWY/arcgis/rest/services/' +
  'WFIGS_Interagency_Perimeters_Current/FeatureServer/0/query?' +
  new URLSearchParams({
    where: '1=1',
    outFields: [
      'poly_IncidentName',
      'attr_UniqueFireIdentifier',
      'attr_IncidentSize',
      'attr_PercentContained',
      'attr_POOState',
      'attr_IncidentTypeCategory',
      'attr_FireDiscoveryDateTime',
      'poly_DateCurrent',
      'attr_FireCause',
      'attr_FireBehaviorGeneral',
      'attr_TotalIncidentPersonnel',
      'attr_POOCounty',
      'attr_EstimatedCostToDate',
      'attr_IncidentComplexityLevel',
      'attr_CpxName',
    ].join(','),
    maxAllowableOffset: '0.001',
    outSR: '4326',
    f: 'geojson',
  }).toString();

const MAX_PAGES = 5;
const MIB = 1024 * 1024;
const SNAPSHOT_TTL_MS = 300_000;
const INDEX_TTL_MS = 3_600_000;
const PUBLICATION_TTL_MS = 1_800_000;
/** Longest a failed refresh keeps serving the last perimeter snapshot. */
const STALE_MAX_MS = 24 * 60 * 60 * 1000;
const EDGE_ORIGIN = 'https://sextant.invalid/fire-perimeters';

export const routes = Object.freeze([`${PREFIX}`, `${PREFIX}/*`]);

function json(status, body, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...headers,
    },
  });
}

const exceededTransferLimit = (payload) =>
  payload?.exceededTransferLimit === true ||
  payload?.properties?.exceededTransferLimit === true;

/** Read at most `cap` bytes of a response body, aborting past it. */
async function readTextCapped(response, cap, signal) {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > cap) {
        await reader.cancel().catch(() => {});
        throw new Error('upstream_body_too_large');
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    return text;
  } finally {
    signal?.throwIfAborted?.();
  }
}

async function readJsonCapped(response, cap, signal) {
  const text = await readTextCapped(response, cap, signal);
  return JSON.parse(text);
}

async function upstream(url, cap, timeout, options = {}) {
  const signal = AbortSignal.timeout(timeout);
  const response = await strictFetch(url, {
    ...options,
    signal,
    redirect: 'error',
  });
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw new Error('upstream_unavailable');
  }
  return readJsonCapped(response, cap, signal);
}

async function fetchPerimeters(now) {
  const features = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const url =
      page === 0 ? API_URL : `${API_URL}&resultOffset=${features.length}`;
    const payload = await upstream(url, 16 * MIB, 30_000);
    if (!Array.isArray(payload?.features)) throw new Error('invalid_snapshot');
    features.push(...payload.features);
    if (!exceededTransferLimit(payload) || !payload.features.length) break;
  }
  const rows = normalizeFirePerimeterSnapshot({ features });
  if (!rows) throw new Error('invalid_snapshot');
  return { fetchedAt: now, rows };
}

async function fetchIndex() {
  const rows = await upstream(
    'https://inciweb.wildfire.gov/api/single-publication/',
    4 * MIB,
    20_000,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: '' }),
    },
  );
  if (!Array.isArray(rows)) throw new Error('invalid_index');
  return rows;
}

// InciWeb's publication API was retired; incident pages carry origin and update
// times. The `/node/{id}` link 301s to the canonical page, so the redirect is
// followed once, and only to an inciweb.wildfire.gov path.
async function fetchPublication(id) {
  const signal = AbortSignal.timeout(15_000);
  let response = await strictFetch(`https://inciweb.wildfire.gov/node/${id}`, {
    signal,
    redirect: 'manual',
  });
  if ([301, 302, 303, 307, 308].includes(response.status)) {
    await response.body?.cancel().catch(() => {});
    const location = response.headers.get('location');
    if (!location || /\.\.|[?%\\]/.test(location))
      throw new Error('invalid_redirect');
    const url = new URL(location, 'https://inciweb.wildfire.gov/');
    if (
      url.hostname !== 'inciweb.wildfire.gov' ||
      !/^\/[a-z0-9-]+(?:\/[a-z0-9-]+)?$/.test(url.pathname) ||
      !['http:', 'https:'].includes(url.protocol) ||
      url.port ||
      url.username ||
      url.password
    )
      throw new Error('invalid_redirect');
    url.protocol = 'https:';
    url.search = '';
    url.hash = '';
    response = await strictFetch(url.href, { signal, redirect: 'error' });
  }
  if (response.status !== 200) {
    await response.body?.cancel().catch(() => {});
    throw new Error('upstream_unavailable');
  }
  const html = await readTextCapped(response, 2 * MIB, signal);
  const changed = Date.parse(
    html.match(/<meta\s+property="og:updated_time"\s+content="([^"]+)"/)?.[1],
  );
  const created = Date.parse(
    html.match(
      /Date of Origin<\/th>\s*<td[^>]*>\s*<time\s+datetime="([^"]+)"/,
    )?.[1],
  );
  const createdMs = Number.isFinite(created) ? created : null;
  const changedMs = Number.isFinite(changed) ? changed : null;
  if (createdMs === null && changedMs === null)
    throw new Error('invalid_incident_page');
  return { createdMs, changedMs };
}

// One cache per isolate plus the colo-wide Cache API: the layer refreshes on a
// timer and a second visitor must not pay for another upstream read.
const memory = new Map();
const inflight = new Map();

async function edgeRead(name) {
  try {
    const hit = await caches.default.match(`${EDGE_ORIGIN}/${name}`);
    return hit ? await hit.json() : null;
  } catch {
    return null;
  }
}

async function edgeWrite(name, value, ttlMs) {
  try {
    await caches.default.put(
      `${EDGE_ORIGIN}/${name}`,
      new Response(JSON.stringify(value), {
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': `max-age=${Math.floor(ttlMs / 1000)}`,
        },
      }),
    );
  } catch {
    // A Worker without the Cache API still serves from memory.
  }
}

async function acquire(key, ttlMs, load) {
  const now = Date.now();
  const previous = memory.get(key);
  if (previous && now - previous.savedAt < ttlMs)
    return { value: previous.value, stale: false };
  const warm = await edgeRead(key);
  if (warm) {
    memory.set(key, { value: warm, savedAt: now });
    return { value: warm, stale: false };
  }
  if (!inflight.has(key)) {
    inflight.set(
      key,
      load()
        .then((value) => {
          memory.set(key, { value, savedAt: Date.now() });
          void edgeWrite(key, value, ttlMs);
          return value;
        })
        .catch(() => null)
        .finally(() => inflight.delete(key)),
    );
  }
  const fresh = await inflight.get(key);
  if (fresh) return { value: fresh, stale: false };
  // A failed refresh serves the last answer, marked stale. A perimeter
  // snapshot only for a day: older than that, it is no picture of current fires.
  if (
    previous &&
    (key !== 'perimeters' || now - previous.savedAt <= STALE_MAX_MS)
  )
    return { value: previous.value, stale: true };
  throw new Error('fire_perimeters_unavailable');
}

// Simple per-client admission, the Worker's `clientKey` equivalent.
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 60;
const admissions = new Map();

function admitted(request) {
  const client =
    request.headers.get('cf-connecting-ip') ||
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    'anonymous';
  const now = Date.now();
  const entry = admissions.get(client);
  if (!entry || now - entry.at > WINDOW_MS) {
    admissions.set(client, { at: now, count: 1 });
    return true;
  }
  entry.count += 1;
  return entry.count <= MAX_PER_WINDOW;
}

/** Test hook: forget every cached snapshot and admission (per-isolate state). */
export function resetForTests() {
  memory.clear();
  inflight.clear();
  admissions.clear();
}

export async function handle(request, url) {
  if (url.pathname !== PREFIX && !url.pathname.startsWith(`${PREFIX}/`))
    return null;
  if (request.method !== 'GET')
    return json(405, { error: 'method_not_allowed' }, { Allow: 'GET' });
  const path = url.pathname.slice(PREFIX.length) || '/';

  let key;
  let ttl;
  let load;
  if (path === '/' || path === '') {
    key = 'perimeters';
    ttl = SNAPSHOT_TTL_MS;
    load = () => fetchPerimeters(Date.now());
  } else if (path === '/inciweb/index') {
    key = 'inciweb-index';
    ttl = INDEX_TTL_MS;
    load = fetchIndex;
  } else if (path.startsWith('/inciweb/publication/')) {
    const id = path.slice('/inciweb/publication/'.length);
    if (!/^\d{1,9}$/.test(id))
      return json(400, { error: 'invalid_publication_id' });
    key = `inciweb-publication:${id}`;
    ttl = PUBLICATION_TTL_MS;
    load = () => fetchPublication(id);
  } else {
    return json(404, { error: 'unknown_route' });
  }

  if (!admitted(request))
    return json(429, { error: 'rate_limited' }, { 'Retry-After': '60' });

  try {
    const { value, stale } = await acquire(key, ttl, load);
    return json(
      200,
      key === 'perimeters' && stale ? { ...value, stale: true } : value,
      stale ? { 'X-Data-Stale': 'true' } : {},
    );
  } catch (failure) {
    return json(502, {
      error: 'fire_perimeters_unavailable',
      reason: String(failure?.message || failure),
    });
  }
}
