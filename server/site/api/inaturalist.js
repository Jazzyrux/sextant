import { strictFetch } from './fetch.js';
// iNaturalist density-grid proxy for the published Worker.
//
// Contract taken from `server/providers/inaturalist/observations.js` and the
// client that reads it (`src/layers/wildlifeSightings/source.js`):
// GET /api/inaturalist/grid?z=&x=&y=&taxa=&quality=|confirmed=&refresh=wait.
// The tile is validated and projected by the very same module the Node server
// uses (`projectInatGrid`), so a cell count cannot be invented here. The Node
// server persists a daily upstream budget on disk; a Worker has no disk, so the
// budget is not claimed — the request is still bounded by validation, the
// timeout, the body cap and an isolate-local cache.
import { readResponseTextCapped } from '../../../src/sources/httpBody.js';
import {
  projectInatGrid,
  validInatGridTile,
} from '../../providers/inaturalist/grid.js';
import { providerUserAgent } from '../../providers/common/userAgent.js';

const PREFIX = '/api/inaturalist';
const GRID_TTL_MS = 15 * 60_000;
const STALE_MAX_MS = 3_600_000;
const CACHE_MAX = 400;
const TIMEOUT_MS = 20_000;
const MAX_RESPONSE_BYTES = 8 * 1024 * 1024;
const HOUR_MS = 3_600_000;
const API_URL = 'https://api.inaturalist.org/v1';
const TAXA = Object.freeze([
  'all',
  'Aves',
  'Mammalia',
  'Insecta',
  'Plantae',
  'whales',
]);

export const routes = Object.freeze([
  { path: `${PREFIX}/grid`, methods: ['GET'] },
]);

/** Projected tiles keyed by tile + filters + observation hour window. */
const cache = new Map();

/** Reset the tile cache. Tests only. */
export function _resetInatCache() {
  cache.clear();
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

function tileParams(query, nowMs) {
  const tile = {
    z: Number(query.get('z')),
    x: Number(query.get('x')),
    y: Number(query.get('y')),
  };
  if (!validInatGridTile(tile)) return { error: 'invalid_tile' };
  // `confirmed` is the legacy spelling of quality=research, still sent by an
  // older client; both mean the same upstream filter.
  const quality =
    query.get('quality') === 'research' || query.get('confirmed') === 'true'
      ? 'research'
      : 'all';
  const taxa = TAXA.includes(query.get('taxa')) ? query.get('taxa') : 'all';
  const windowMs = (taxa === 'whales' ? 7 * 24 : 48) * HOUR_MS;
  const observedD1 = new Date(
    Math.floor((nowMs - windowMs) / HOUR_MS) * HOUR_MS,
  )
    .toISOString()
    .slice(0, 10);
  return {
    tile,
    quality,
    taxa,
    observedD1,
    waitForFresh: query.get('refresh') === 'wait',
    key: `grid:v1:${tile.z}/${tile.x}/${tile.y}:${quality}:${taxa}:${observedD1}`,
  };
}

/** The upstream filter set, identical to `observationFilters` for a grid tile. */
function upstreamQuery(params) {
  const query = new URLSearchParams({
    verifiable: 'true',
    captive: 'false',
    d1: params.observedD1,
  });
  if (params.taxa !== 'whales') query.set('photos', 'true');
  if (params.quality === 'research') query.set('quality_grade', 'research');
  if (params.taxa === 'whales') query.set('taxon_id', '152871');
  else if (['Aves', 'Mammalia', 'Insecta', 'Plantae'].includes(params.taxa))
    query.set('iconic_taxa', params.taxa);
  return query;
}

async function fetchGrid(params, { nowMs }) {
  const query = upstreamQuery(params);
  const url = `${API_URL}/grid/${params.tile.z}/${params.tile.x}/${params.tile.y}.grid.json?${query}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let upstreamStatus;
  try {
    const response = await strictFetch(url, {
      signal: controller.signal,
      redirect: 'error',
      headers: {
        Accept: 'application/json',
        'User-Agent': providerUserAgent('wildlife-sightings'),
      },
    });
    upstreamStatus = response.status;
    if (!response.ok) {
      await response.body?.cancel?.().catch(() => {});
      const error = new Error(`iNaturalist HTTP ${response.status}`);
      error.upstreamStatus = response.status;
      if (response.status === 429) {
        const retryAfter = response.headers.get('retry-after');
        const seconds = Number(retryAfter);
        error.retryAfterS =
          Number.isFinite(seconds) && seconds >= 0
            ? Math.ceil(seconds)
            : undefined;
      }
      throw error;
    }
    const text = await readResponseTextCapped(
      response,
      MAX_RESPONSE_BYTES,
      controller.signal,
    );
    const payload = JSON.parse(text);
    const projected = projectInatGrid(payload, params.tile);
    return { fetchedAt: nowMs, ...projected };
  } catch (error) {
    if (!error.upstreamStatus) error.upstreamStatus = upstreamStatus;
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function trim() {
  while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
}

/** Handle one `/api/inaturalist/grid` request, or return null. */
export async function handle(request, url, { now = () => Date.now() } = {}) {
  if (url.pathname !== `${PREFIX}/grid`) return null;
  if (request.method !== 'GET')
    return json({ error: 'method_not_allowed' }, 405, { Allow: 'GET' });

  const nowMs = now();
  const params = tileParams(url.searchParams, nowMs);
  if (params.error) return json({ error: params.error }, 400);

  const current = cache.get(params.key);
  const age = current ? Math.max(0, nowMs - current.savedAt) : Infinity;

  if (current && age < GRID_TTL_MS)
    return json(current.value, 200, {
      'x-data-stale': current.value.stale ? 'true' : 'false',
    });

  try {
    const value = await fetchGrid(params, { nowMs });
    cache.delete(params.key);
    cache.set(params.key, { value, savedAt: nowMs });
    trim();
    return json(value, 200);
  } catch (error) {
    // A stale tile is useful immediately; the client joins the next refresh
    // itself (it re-asks with refresh=wait only when the server says stale).
    const stale = cache.get(params.key);
    if (
      !params.waitForFresh &&
      stale &&
      nowMs - stale.savedAt <= STALE_MAX_MS
    ) {
      const value = { ...stale.value, stale: true };
      cache.delete(params.key);
      cache.set(params.key, { value, savedAt: stale.savedAt });
      return json(value, 200, {
        'x-data-stale': 'true',
        ...(Number.isFinite(error.retryAfterS)
          ? { 'retry-after': String(error.retryAfterS) }
          : {}),
        ...(error.upstreamStatus
          ? { 'x-upstream-status': String(error.upstreamStatus) }
          : {}),
      });
    }
    if (error?.name === 'AbortError' || error?.name === 'TimeoutError')
      return json({ error: 'inaturalist_unavailable' }, 502, {
        'x-upstream-status': error.upstreamStatus
          ? String(error.upstreamStatus)
          : '',
      });
    const rateLimited = error?.status === 429 || error?.upstreamStatus === 429;
    return json(
      {
        error: rateLimited
          ? 'inaturalist_rate_limited'
          : 'inaturalist_unavailable',
      },
      rateLimited ? 429 : 502,
      {
        ...(Number.isFinite(error?.retryAfterS)
          ? { 'retry-after': String(error.retryAfterS) }
          : {}),
        ...(error?.upstreamStatus
          ? { 'x-upstream-status': String(error.upstreamStatus) }
          : {}),
      },
    );
  }
}
