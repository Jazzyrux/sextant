// EMODnet + Wikidata shipwreck snapshot, from a Worker.
//
// Published edition of `server/providers/shipwrecks.js`: the same two keyless
// sources, the same record normalisation and merge from
// `src/layers/shipwrecks/records.js`, the same refresh/stale rules and the same
// response shape.
//
// The sources change about once a year (EMODnet) and daily at most (Wikidata),
// so what is cached here is the normalised snapshot, not the raw payloads:
// memory per isolate, plus the Cache API so a new isolate does not re-read
// four megabytes of WFS for the same answer. A source that fails keeps its
// last good records, marked stale — never an empty map.

import { strictFetch } from './fetch.js';
import {
  EMODNET_WFS_URL,
  WIKIDATA_QUERY,
  mergeShipwreckRecords,
  normalizeEmodnetFeatures,
  normalizeWikidataResults,
} from '../../../src/layers/shipwrecks/records.js';

const PREFIX = '/api/shipwrecks';
const EMODNET_PROPERTIES = [
  'source_id',
  'country',
  'name',
  'least_depth',
  'depth_prec',
  'loc_prec',
  'sink_context',
  'sink_yr',
  'dating',
  'period',
  'statutory',
  'ship_char',
  'obj_type',
  'artefacts',
  'source_inf',
  'website1',
  'point_info',
  'the_geom',
].join(',');
const EMODNET_URL = `${EMODNET_WFS_URL}&propertyName=${EMODNET_PROPERTIES}`;
const WIKIDATA_URL =
  'https://query.wikidata.org/sparql?format=json&query=' +
  encodeURIComponent(WIKIDATA_QUERY);
const USER_AGENT =
  'Sextant shipwrecks layer (https://github.com/bilawalsidhu/gods-eye-view)';

const REFRESH_MS = 24 * 60 * 60 * 1000;
const STALE_MAX_MS = 7 * REFRESH_MS;
const RETRY_MS = 15 * 60 * 1000;
const MIN_KEEP_RATIO = 0.5;
const TIMEOUT_MS = 60_000;
const EMODNET_CAP = 32 * 1024 * 1024;
const WIKIDATA_CAP = 16 * 1024 * 1024;
const RATE_WINDOW_MS = 60_000;
const RATE_MAX = 30;
const EDGE_ORIGIN = 'https://sextant.invalid/shipwrecks';

export const routes = Object.freeze([PREFIX]);

const states = {
  emodnet: { good: null, retryAt: 0 },
  wikidata: { good: null, retryAt: 0 },
};
const inFlight = new Map();
const admission = new Map();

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

function clientOf(request) {
  return request.headers.get('cf-connecting-ip') || 'anonymous';
}

function admit(client, now) {
  const entry = admission.get(client);
  if (!entry || now >= entry.resetAt) {
    admission.set(client, { count: 1, resetAt: now + RATE_WINDOW_MS });
    if (admission.size > 512)
      for (const [key, value] of admission)
        if (now >= value.resetAt) admission.delete(key);
    return true;
  }
  if (entry.count >= RATE_MAX) return false;
  entry.count += 1;
  return true;
}

async function upstreamJson(url, cap) {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  const response = await strictFetch(url, {
    signal,
    redirect: 'error',
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
  });
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw new Error('upstream_unavailable');
  }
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

async function fetchEmodnet() {
  const records = normalizeEmodnetFeatures(
    await upstreamJson(EMODNET_URL, EMODNET_CAP),
  );
  if (!records.length) throw new Error('invalid_emodnet_layer');
  return records;
}

async function fetchWikidata() {
  const payload = await upstreamJson(WIKIDATA_URL, WIKIDATA_CAP);
  if (!Array.isArray(payload?.results?.bindings))
    throw new Error('invalid_wikidata_results');
  const records = normalizeWikidataResults(payload);
  if (!records.length) throw new Error('invalid_wikidata_results');
  return records;
}

const loaders = { emodnet: fetchEmodnet, wikidata: fetchWikidata };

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
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'max-age=86400',
        },
      }),
    );
  } catch {
    // Without the Cache API the isolate's memory still serves the snapshot.
  }
}

async function hydrate() {
  if (states.emodnet.good || states.wikidata.good) return;
  const cached = await edgeRead('snapshot');
  if (!cached?.sources) return;
  for (const name of ['emodnet', 'wikidata']) {
    const entry = cached.sources[name];
    if (
      Array.isArray(entry?.records) &&
      entry.records.length &&
      Number.isFinite(entry.fetchedAt)
    )
      states[name].good = {
        records: entry.records,
        fetchedAt: entry.fetchedAt,
      };
  }
}

const fresh = (state, at) =>
  state.good !== null && at - state.good.fetchedAt < REFRESH_MS;
const usable = (state, at) =>
  state.good !== null && at - state.good.fetchedAt <= STALE_MAX_MS;
const due = (state, at) => !fresh(state, at) && at >= state.retryAt;

async function refresh() {
  await hydrate();
  const at = Date.now();
  const names = Object.keys(states).filter((name) => due(states[name], at));
  if (!names.length) return;
  const results = await Promise.allSettled(
    names.map((name) => loaders[name]()),
  );
  const done = Date.now();
  results.forEach((result, index) => {
    const name = names[index];
    const state = states[name];
    const shrunk =
      result.status === 'fulfilled' &&
      usable(state, done) &&
      result.value.length < state.good.records.length * MIN_KEEP_RATIO;
    if (result.status === 'fulfilled' && !shrunk)
      state.good = { records: result.value, fetchedAt: done };
    else state.retryAt = done + RETRY_MS;
  });
  await edgeWrite('snapshot', {
    sources: {
      emodnet: states.emodnet.good
        ? {
            records: states.emodnet.good.records,
            fetchedAt: states.emodnet.good.fetchedAt,
          }
        : null,
      wikidata: states.wikidata.good
        ? {
            records: states.wikidata.good.records,
            fetchedAt: states.wikidata.good.fetchedAt,
          }
        : null,
    },
  });
}

let merged = null;
let mergedKey = null;

function compose(at) {
  const sources = {};
  const ages = {};
  let stale = false;
  let fetchedAt = null;
  for (const name of ['emodnet', 'wikidata']) {
    const state = states[name];
    sources[name] = usable(state, at);
    ages[name] = sources[name] ? at - state.good.fetchedAt : null;
    if (!sources[name]) continue;
    if (!fresh(state, at)) stale = true;
    fetchedAt = Math.min(fetchedAt ?? Infinity, state.good.fetchedAt);
  }
  if (!sources.emodnet && !sources.wikidata) return null;
  const version = `${sources.emodnet && states.emodnet.good.fetchedAt}:${
    sources.wikidata && states.wikidata.good.fetchedAt
  }`;
  if (mergedKey !== version) {
    const copy = (name) =>
      sources[name]
        ? states[name].good.records.map((record) => ({ ...record }))
        : [];
    merged = mergeShipwreckRecords(copy('emodnet'), copy('wikidata'));
    mergedKey = version;
  }
  return {
    value: {
      fetchedAt,
      version,
      sources,
      ages,
      maxAgeMs: STALE_MAX_MS,
      records: merged,
    },
    stale,
  };
}

async function acquire() {
  await hydrate();
  const at = Date.now();
  if (Object.values(states).some((state) => due(state, at))) {
    if (!inFlight.has('refresh'))
      inFlight.set(
        'refresh',
        refresh().finally(() => inFlight.delete('refresh')),
      );
    await inFlight.get('refresh');
  }
  const composed = compose(Date.now());
  if (!composed) throw new Error('shipwrecks_unavailable');
  return composed;
}

export async function handle(request, url, env) {
  if (url.pathname !== PREFIX && !url.pathname.startsWith(`${PREFIX}/`))
    return null;
  if (url.pathname !== PREFIX) return json(404, { error: 'unknown_route' });
  if (request.method !== 'GET')
    return json(405, { error: 'method_not_allowed' }, { Allow: 'GET' });
  if (!admit(clientOf(request), Date.now()))
    return json(429, { error: 'rate_limited' }, { 'Retry-After': '60' });
  try {
    const { value, stale } = await acquire();
    return json(
      200,
      stale ? { ...value, stale: true } : value,
      stale ? { 'X-Data-Stale': 'true' } : {},
    );
  } catch {
    return json(502, { error: 'shipwrecks_unavailable' });
  }
}

/** Test hook: forget this isolate's snapshot, retry clocks and admission. */
export function resetForTests() {
  for (const name of Object.keys(states)) {
    states[name].good = null;
    states[name].retryAt = 0;
  }
  inFlight.clear();
  admission.clear();
  merged = null;
  mergedKey = null;
}
