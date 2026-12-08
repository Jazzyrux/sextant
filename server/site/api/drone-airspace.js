// FAA Special Use Airspace (prohibited + restricted) from a Worker.
//
// Published edition of `server/providers/droneAirspace.js`: the same fixed FAA
// service, the same pagination, the same completeness rule (a page limit
// reached while the service still flags more rows is a failed refresh, never a
// truncated map) and the same normalization, so a zone row is identical here.
import { strictFetch } from './fetch.js';
import { normalizeDroneAirspaceSnapshot } from '../../../src/layers/droneAirspace/records.js';

const PREFIX = '/api/drone-airspace';
const API_URL =
  'https://services6.arcgis.com/ssFJjBXIUyZDrSYZ/arcgis/rest/services/' +
  'Special_Use_Airspace/FeatureServer/0/query?' +
  new URLSearchParams({
    where: "TYPE_CODE IN ('P','R')",
    outFields: [
      'NAME',
      'TYPE_CODE',
      'UPPER_VAL',
      'UPPER_UOM',
      'UPPER_CODE',
      'LOWER_VAL',
      'LOWER_UOM',
      'LOWER_CODE',
      'TIMESOFUSE',
      'CONT_AGENT',
      'CITY',
      'STATE',
      'OBJECTID',
    ].join(','),
    maxAllowableOffset: '0.001',
    outSR: '4326',
    f: 'geojson',
  }).toString();

const MAX_PAGES = 5;
const MIB = 1024 * 1024;
const SNAPSHOT_TTL_MS = 3_600_000;
/** Longest a failed refresh keeps serving the last snapshot. */
const STALE_MAX_MS = 24 * 60 * 60 * 1000;
const EDGE_ORIGIN = 'https://sextant.invalid/drone-airspace';

export const routes = Object.freeze([PREFIX]);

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

async function readJsonCapped(response, cap, signal) {
  if (!response.body) throw new Error('invalid_snapshot');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let bytes = 0;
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
  signal?.throwIfAborted?.();
  return JSON.parse(text);
}

async function upstream(url, cap, timeout) {
  const signal = AbortSignal.timeout(timeout);
  const response = await strictFetch(url, { signal, redirect: 'error' });
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw new Error('upstream_unavailable');
  }
  return readJsonCapped(response, cap, signal);
}

// A snapshot is accepted only once the service says it is complete.
async function fetchZones(now) {
  const features = [];
  let complete = false;
  for (let page = 0; page < MAX_PAGES; page++) {
    const url =
      page === 0 ? API_URL : `${API_URL}&resultOffset=${features.length}`;
    const payload = await upstream(url, 8 * MIB, 30_000);
    if (!Array.isArray(payload?.features)) throw new Error('invalid_snapshot');
    features.push(...payload.features);
    if (!exceededTransferLimit(payload)) {
      complete = true;
      break;
    }
    if (!payload.features.length) break;
  }
  if (!complete) throw new Error('incomplete_snapshot');
  const rows = normalizeDroneAirspaceSnapshot({ features });
  if (!rows?.length) throw new Error('invalid_snapshot');
  return { fetchedAt: now, rows };
}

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

async function edgeWrite(name, value) {
  try {
    await caches.default.put(
      `${EDGE_ORIGIN}/${name}`,
      new Response(JSON.stringify(value), {
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'max-age=3600',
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
          void edgeWrite(key, value);
          return value;
        })
        .catch(() => null)
        .finally(() => inflight.delete(key)),
    );
  }
  const fresh = await inflight.get(key);
  if (fresh) return { value: fresh, stale: false };
  if (previous && now - previous.savedAt <= STALE_MAX_MS)
    return { value: previous.value, stale: true };
  throw new Error('drone_airspace_unavailable');
}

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
  if (url.pathname !== PREFIX && url.pathname !== `${PREFIX}/`) return null;
  if (request.method !== 'GET')
    return json(405, { error: 'method_not_allowed' }, { Allow: 'GET' });
  if (!admitted(request))
    return json(429, { error: 'rate_limited' }, { 'Retry-After': '60' });
  try {
    const { value, stale } = await acquire('zones', SNAPSHOT_TTL_MS, () =>
      fetchZones(Date.now()),
    );
    return json(
      200,
      stale ? { ...value, stale: true } : value,
      stale ? { 'X-Data-Stale': 'true' } : {},
    );
  } catch (failure) {
    return json(502, {
      error: 'drone_airspace_unavailable',
      reason: String(failure?.message || failure),
    });
  }
}
