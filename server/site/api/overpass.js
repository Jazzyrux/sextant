import { strictFetch } from './fetch.js';
/**
 * Overpass, served from the published Worker.
 *
 * The public edition has no Node process, so this module answers the three
 * routes the front actually calls:
 *
 *  - `GET  /api/overpass/status`  → `{ configured }` (the front's capability probe)
 *  - `POST /api/overpass`         → `data=<Overpass QL>` → the raw OSM JSON reply
 *  - `GET  /api/osm/features`     → one curated preset inside a box, summarized
 *
 * The contract is the Node provider's (`server/providers/overpass.js` and
 * `server/providers/overpass/osmFeaturesRoute.js`), so the layers behave the
 * same in both editions:
 *
 * | case                        | answer                                    |
 * |-----------------------------|-------------------------------------------|
 * | non-POST on /api/overpass   | 405 `{error:'Method Not Allowed'}`        |
 * | missing body                | 400 `{error:'Missing Overpass query body'}`|
 * | body over 24 KB             | 413 `{error:'Overpass query too large'}`  |
 * | unbounded / malformed QL    | 400 `{error:<reason>}`                    |
 * | too many requests           | 406/429 + `Retry-After`                   |
 * | every mirror failed         | 502 `{error:'Overpass proxy error'}`      |
 * | upstream timed out          | 504 `{error:'Overpass upstream timeout'}` |
 * | data                        | 200, the OSM JSON reply, `X-Overpass-Cache`|
 *
 * Nothing is invented here: an answer is either the upstream's own body (capped
 * at 32 MB) or an error. The Worker keeps a small in-isolate cache and shares
 * one in-flight request per identical query; both vanish with the isolate,
 * which is fine — the browser caches successful replies for 15 s too.
 *
 * Mirror selection: `OVERPASS_UPSTREAMS` (comma-separated, operator-supplied)
 * when present, otherwise the two public Overpass instances below. A public
 * edition has to query something, and these are the instances the project's
 * own Overpass queries are written against.
 */
import { stripOverpassNoise } from '../../../src/sources/overpass.js';
import {
  compileOsmFeatureQuery,
  summarizeOsmFeatures,
} from '../../providers/overpass/osmFeatures.js';

/** Small public mirrors, used only when the operator configured none. */
const DEFAULT_UPSTREAMS = Object.freeze([
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
]);

/** Every route this module owns; the worker registry dispatches on these. */
export const routes = Object.freeze([
  '/api/overpass',
  '/api/overpass/status',
  '/api/osm/features',
]);

const MAX_BODY_BYTES = 24 * 1024;
const MAX_RESPONSE_BYTES = 32 * 1024 * 1024;
const UPSTREAM_TIMEOUT_MS = 22_000;
const CACHE_TTL_MS = 86_400_000;
const CACHE_MAX_ENTRIES = 80;
const USER_AGENT =
  'sextant/0.1 (+https://github.com/bilawalsidhu/gods-eye-view)';

// --- validation (the Node provider's `sanitizeOverpassBody`) ----------------
const MAX_AROUND_M = 50_000;
const MAX_BBOX_DEG = 12;
const MAX_QL_TIMEOUT = 30;
const ELEMENT_TYPES = 'node|way|relation|nwr|nw|nr|wr|rel';
const SELECTOR_RE = new RegExp(`\\b(?:${ELEMENT_TYPES}|area)\\b`);
const AREA_ELEMENT_RE = new RegExp(
  `\\b(?:${ELEMENT_TYPES})\\s*\\(\\s*area\\b`,
  'i',
);
const BBOX_RE =
  /\(\s*-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?\s*\)/;

function stripTagFilters(text) {
  const parts = [];
  let start = 0;
  let inFilter = false;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '[') {
      if (inFilter) return null;
      parts.push(text.slice(start, i), ' ');
      inFilter = true;
    } else if (text[i] === ']') {
      if (!inFilter) return null;
      inFilter = false;
      start = i + 1;
    }
  }
  if (inFilter) return null;
  parts.push(text.slice(start));
  return parts.join('');
}

/**
 * Accept only a query whose every element selector is individually bounded.
 * Mirrors `server/providers/overpass/query.js`; the copy lives here because
 * that module also carries the disk cache and the Node-only constants.
 * @param {string} rawBody `application/x-www-form-urlencoded` body
 * @returns {{ok: true, body: string} | {ok: false, error: string}}
 */
export function sanitizeOverpassBody(rawBody) {
  let params;
  try {
    params = new URLSearchParams(rawBody);
  } catch {
    return { ok: false, error: 'Malformed query body' };
  }
  const all = params.getAll('data');
  if (all.length !== 1)
    return { ok: false, error: 'Exactly one data query is required' };
  const data = all[0];
  if (!data || !data.trim())
    return { ok: false, error: 'Missing Overpass data query' };

  const stripped = stripOverpassNoise(data);
  const withoutTags = stripTagFilters(stripped);
  if (withoutTags === null)
    return { ok: false, error: 'Malformed Overpass tag filter' };

  for (const m of stripped.matchAll(/around(?:\.\w+)?:\s*([\d.eE+-]+)/gi)) {
    const radius = Number(m[1]);
    if (!Number.isFinite(radius) || radius > MAX_AROUND_M)
      return { ok: false, error: 'Overpass around radius too large' };
  }
  for (const m of stripped.matchAll(
    /\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)/g,
  )) {
    const s = Number(m[1]);
    const w = Number(m[2]);
    const n = Number(m[3]);
    const e = Number(m[4]);
    if (Math.abs(n - s) > MAX_BBOX_DEG || Math.abs(e - w) > MAX_BBOX_DEG)
      return { ok: false, error: 'Overpass bbox too large' };
  }
  if (/\b(?:foreach|complete|retro|compare|convert|make)\b/i.test(stripped))
    return { ok: false, error: 'Unsupported Overpass construct' };
  if (/\bpoly\s*:/i.test(stripped))
    return { ok: false, error: 'Overpass poly filter not allowed' };

  const boundedSets = new Set();
  for (let stmt of withoutTags.split(';')) {
    stmt = stmt.trim();
    if (!stmt || /^out\b/.test(stmt)) continue;
    const outSets = [];
    const probe = stmt.replace(/->\s*\.(\w+)/g, (_, name) => {
      outSets.push(name);
      return ' ';
    });
    if (AREA_ELEMENT_RE.test(probe))
      return {
        ok: false,
        error: 'Overpass area-bounded element selector not allowed',
      };
    const hasSelector = SELECTOR_RE.test(probe);
    const inputSets = [...probe.matchAll(/(?<!\d)\.([a-z_]\w*)/gi)].map(
      (m) => m[1],
    );
    const directBound =
      /around:\s*\d/.test(probe) ||
      BBOX_RE.test(probe) ||
      /is_in\s*\(/.test(probe) ||
      /\barea\s*\(/.test(probe);
    const bounded = directBound || inputSets.some((s) => boundedSets.has(s));
    if (hasSelector && !bounded)
      return { ok: false, error: 'Overpass query has an unbounded selector' };
    if (bounded) for (const name of outSets) boundedSets.add(name);
  }

  const clamped = data.replace(
    /\[\s*timeout\s*:\s*(\d+)\s*\]/gi,
    (_, n) =>
      `[timeout:${Math.min(Number(n) || MAX_QL_TIMEOUT, MAX_QL_TIMEOUT)}]`,
  );
  return { ok: true, body: `data=${encodeURIComponent(clamped)}` };
}

// --- upstreams --------------------------------------------------------------
function resolveUpstreams(env) {
  const raw = String(
    env?.OVERPASS_UPSTREAMS ??
      globalThis.process?.env?.OVERPASS_UPSTREAMS ??
      '',
  );
  const endpoints = [];
  for (const token of raw.split(',')) {
    const value = token.trim();
    if (!value) continue;
    try {
      const url = new URL(value);
      if (!['http:', 'https:'].includes(url.protocol) || url.hash) continue;
      if (!endpoints.includes(url.href)) endpoints.push(url.href);
    } catch {
      // Invalid configuration never becomes an upstream.
    }
  }
  return endpoints.length ? endpoints.slice(0, 8) : [...DEFAULT_UPSTREAMS];
}

/** Per-mirror cooldown, so a failing instance is skipped for a while. */
const cooldowns = new Map();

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

function tooLargeBody(request) {
  const declared = Number(request.headers.get('content-length'));
  return Number.isFinite(declared) && declared > MAX_BODY_BYTES;
}

/** Read the request body, refusing more than `MAX_BODY_BYTES`. */
async function readCappedBody(request) {
  if (!request.body) return { tooLarge: false, text: '' };
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value?.byteLength || 0;
      if (total > MAX_BODY_BYTES) {
        await reader.cancel().catch(() => {});
        return { tooLarge: true, text: '' };
      }
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    text += decoder.decode();
  }
  return { tooLarge: false, text };
}

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function looksRateLimited(text) {
  const body = String(text || '').toLowerCase();
  return (
    body.includes('rate_limited') ||
    body.includes('quota of your ip address') ||
    body.includes('too many requests')
  );
}

function looksRuntimeError(text) {
  const body = String(text || '').toLowerCase();
  return (
    body.includes('runtime error') ||
    body.includes('timed out') ||
    body.includes('out of memory')
  );
}

async function readCapped(response) {
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > MAX_RESPONSE_BYTES) {
    await response.body?.cancel().catch(() => {});
    return { tooLarge: true, text: '' };
  }
  if (!response.body) {
    const text = await response.text();
    return text.length > MAX_RESPONSE_BYTES
      ? { tooLarge: true, text: '' }
      : { tooLarge: false, text };
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value?.byteLength || 0;
    if (total > MAX_RESPONSE_BYTES) {
      await reader.cancel().catch(() => {});
      return { tooLarge: true, text: '' };
    }
    text += decoder.decode(value, { stream: true });
  }
  text += decoder.decode();
  return { tooLarge: false, text };
}

/**
 * Ask each mirror in turn for one query. `{status, body}` on a real data reply,
 * `{status, body}` on a refusal, and `{timeout:true}` when the last wait expired.
 */
async function fetchUpstream(body, { env, signal } = {}) {
  const endpoints = resolveUpstreams(env);
  let last = { status: -1, body: '' };
  let timedOut = false;
  let sawRateLimit = false;
  for (const endpoint of endpoints) {
    const until = cooldowns.get(endpoint) || 0;
    if (until > Date.now()) continue;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
    const signals = [controller.signal, signal].filter(Boolean);
    try {
      const upstream = await strictFetch(endpoint, {
        method: 'POST',
        redirect: 'error',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          'user-agent': USER_AGENT,
        },
        body,
        signal: signals.length > 1 ? AbortSignal.any(signals) : signals[0],
      });
      const { tooLarge, text } = await readCapped(upstream);
      if (tooLarge) {
        last = { status: 502, body: '' };
        cooldowns.set(endpoint, Date.now() + 60_000);
        continue;
      }
      const parsed = parseJson(text);
      const failureText = Array.isArray(parsed?.elements)
        ? String(parsed.remark || '')
        : text;
      const rateLimited =
        upstream.status === 406 ||
        upstream.status === 429 ||
        looksRateLimited(failureText);
      if (rateLimited) {
        // One saturated mirror must not hide the next one's answer: remember
        // the throttle and try the remaining instances.
        cooldowns.set(endpoint, Date.now() + 30_000);
        last = { status: 429, body: text };
        sawRateLimit = true;
        continue;
      }
      if (
        upstream.status < 200 ||
        upstream.status >= 300 ||
        looksRuntimeError(failureText)
      ) {
        const delay = Number(upstream.headers.get('retry-after'));
        cooldowns.set(
          endpoint,
          Date.now() +
            (Number.isFinite(delay) && delay > 0 ? delay : 15) * 1000,
        );
        last = { status: 502, body: text };
        continue;
      }
      cooldowns.delete(endpoint);
      return { status: upstream.status, body: text };
    } catch (error) {
      if (signal?.aborted) throw error;
      timedOut = controller.signal.aborted;
      cooldowns.set(endpoint, Date.now() + 15_000);
      last = { status: 502, body: '' };
    } finally {
      clearTimeout(timeout);
    }
  }
  if (sawRateLimit && !timedOut) return { ...last, rateLimited: true };
  return { ...last, timedOut };
}

// --- in-isolate cache + per-IP admission ------------------------------------
const cache = new Map();
const inFlight = new Map();
const admission = new Map();

/** Sliding one-minute window, per client address, per route class. */
function admit(ip, key, max) {
  const now = Date.now();
  const bucketKey = `${key}|${ip}`;
  const bucket = admission.get(bucketKey);
  if (!bucket || now - bucket.start >= 60_000) {
    admission.set(bucketKey, { start: now, count: 1 });
    if (admission.size > 2000) {
      for (const [k, v] of admission)
        if (now - v.start >= 60_000) admission.delete(k);
    }
    return true;
  }
  if (bucket.count >= max) return false;
  bucket.count += 1;
  return true;
}

function clientIp(request) {
  return (
    request.headers.get('cf-connecting-ip') ||
    request.headers.get('x-real-ip') ||
    'unknown'
  );
}

function cacheRead(key) {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.at > CACHE_TTL_MS) {
    cache.delete(key);
    return null;
  }
  // Refresh recency: Map preserves insertion order, so re-set on a hit.
  cache.delete(key);
  cache.set(key, entry);
  return entry.body;
}

function cacheWrite(key, body) {
  cache.set(key, { at: Date.now(), body });
  while (cache.size > CACHE_MAX_ENTRIES) {
    cache.delete(cache.keys().next().value);
  }
}

/** True when the upstream payload is real data (not a 200-with-error page). */
function payloadIsData(status, text) {
  if (!(status >= 200 && status < 300)) return false;
  const parsed = parseJson(text);
  if (!Array.isArray(parsed?.elements)) return false;
  const remark = String(parsed.remark || '');
  return !looksRateLimited(remark) && !looksRuntimeError(remark);
}

// --- handlers ---------------------------------------------------------------
async function overpass(request, url, env) {
  const path = url.pathname.replace(/\/+$/, '') || '/';

  if (path === '/api/overpass/status') {
    if (request.method !== 'GET' && request.method !== 'HEAD')
      return json({ error: 'Method Not Allowed' }, 405);
    return json({ configured: resolveUpstreams(env).length > 0 }, 200);
  }
  if (path !== '/api/overpass') return null;

  if (request.method !== 'POST')
    return json({ error: 'Method Not Allowed' }, 405);

  if (tooLargeBody(request))
    return json({ error: 'Overpass query too large' }, 413);

  const ip = clientIp(request);
  if (!admit(ip, 'overpass', 60))
    return json({ error: 'Rate limit exceeded' }, 429, { 'retry-after': '60' });

  const { tooLarge, text } = await readCappedBody(request);
  if (tooLarge) return json({ error: 'Overpass query too large' }, 413);
  if (!text) return json({ error: 'Missing Overpass query body' }, 400);

  const sanitized = sanitizeOverpassBody(text);
  if (!sanitized.ok) return json({ error: sanitized.error }, 400);

  const cacheKey = sanitized.body.replace(/\s+/g, ' ').trim();
  const held = cacheRead(cacheKey);
  if (held)
    return new Response(held, {
      status: 200,
      headers: {
        'content-type': 'application/json',
        'cache-control': 'public, max-age=15',
        'x-overpass-cache': 'HIT',
      },
    });

  let pending = inFlight.get(cacheKey);
  if (!pending) {
    pending = fetchUpstream(sanitized.body, { env });
    inFlight.set(cacheKey, pending);
    const settle = () => {
      if (inFlight.get(cacheKey) === pending) inFlight.delete(cacheKey);
    };
    pending.then(settle, settle);
  }
  const payload = await pending;

  if (payload.rateLimited)
    return json({ error: 'Rate limit exceeded' }, 429, { 'retry-after': '5' });
  if (payload.timedOut)
    return json({ error: 'Overpass upstream timeout' }, 504, {
      'retry-after': '10',
    });
  if (!payloadIsData(payload.status, payload.body))
    return json({ error: 'Overpass proxy error' }, 502);

  cacheWrite(cacheKey, payload.body);
  return new Response(payload.body, {
    status: 200,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'public, max-age=15',
      'x-overpass-cache': 'MISS',
    },
  });
}

async function osmFeatures(request, url, env) {
  if (request.method !== 'GET')
    return json({ error: 'Method Not Allowed' }, 405);
  if (!admit(clientIp(request), 'features', 12))
    return json({ error: 'Rate limit exceeded' }, 429, { 'retry-after': '10' });

  const compiled = compileOsmFeatureQuery({
    preset: url.searchParams.get('preset'),
    bbox: url.searchParams.get('bbox'),
    mode: url.searchParams.get('mode'),
    limit: url.searchParams.get('limit'),
  });
  if (!compiled.ok)
    return json({ error: compiled.error, code: compiled.code }, 400);

  const cacheKey = `features|${compiled.ql}`;
  const held = cacheRead(cacheKey);
  if (held)
    return new Response(held, {
      status: 200,
      headers: {
        'content-type': 'application/json',
        'cache-control': 'no-store',
        'x-osm-cache': 'HIT',
      },
    });

  let pending = inFlight.get(cacheKey);
  if (!pending) {
    pending = fetchUpstream(`data=${encodeURIComponent(compiled.ql)}`, { env });
    inFlight.set(cacheKey, pending);
    const settle = () => {
      if (inFlight.get(cacheKey) === pending) inFlight.delete(cacheKey);
    };
    pending.then(settle, settle);
  }
  const payload = await pending;

  if (payload.rateLimited)
    return json({ error: 'Rate limit exceeded' }, 429, { 'retry-after': '10' });
  if (payload.timedOut)
    return json({ error: 'OpenStreetMap took too long to answer.' }, 504, {
      'retry-after': '10',
    });
  if (!payloadIsData(payload.status, payload.body))
    return json(
      { error: 'OpenStreetMap search is unavailable right now.' },
      503,
      { 'retry-after': '10' },
    );

  let parsed;
  try {
    parsed = JSON.parse(payload.body);
  } catch {
    return json({ error: 'OpenStreetMap returned an unreadable answer.' }, 502);
  }
  let summarized;
  try {
    summarized = summarizeOsmFeatures(parsed, compiled);
  } catch {
    return json({ error: 'OpenStreetMap returned an unreadable answer.' }, 502);
  }
  const body = JSON.stringify(summarized);
  cacheWrite(cacheKey, body);
  return new Response(body, {
    status: 200,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'no-store',
      'x-osm-cache': 'MISS',
    },
  });
}

/**
 * @param {Request} request
 * @param {URL} url
 * @param {Record<string, unknown>} [env] Worker bindings (OVERPASS_UPSTREAMS)
 * @returns {Promise<Response|null>} null when the path is not ours
 */
export async function handle(request, url, env) {
  const path = url.pathname.replace(/\/+$/, '') || '/';
  if (path === '/api/osm/features') return osmFeatures(request, url, env);
  if (path === '/api/overpass' || path === '/api/overpass/status')
    return overpass(request, url, env);
  return null;
}
