import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { _resetInatCache, handle } from './inaturalist.js';
import { wildlifeGridCellId } from '../../../src/layers/wildlifeSightings/gridViewport.js';

const originalFetch = globalThis.fetch;
const TILE = { z: 4, x: 5, y: 6 };
const NOW = Date.parse('2026-12-08T09:00:00Z');

beforeEach(() => {
  _resetInatCache();
});
afterEach(() => {
  globalThis.fetch = originalFetch;
});

function gridUrl(tile = TILE, extra = '') {
  const query = new URLSearchParams({
    z: String(tile.z),
    x: String(tile.x),
    y: String(tile.y),
    taxa: 'all',
  });
  if (extra) query.set(...extra.split('='));
  return new URL(`/api/inaturalist/grid?${query}`, 'https://site.test');
}

/**
 * One cell at the first logical bin: key index 1 is code 33 (`!`), the only
 * single-character index that the UTFGrid alphabet accepts without shifting.
 */
function gridPayload(cell) {
  const size = 64;
  const rows = Array.from({ length: size }, () => ' '.repeat(size));
  const keys = [''];
  const data = {};
  if (cell) {
    rows[0] = `!${' '.repeat(size - 1)}`;
    keys.push('a1');
    data.a1 = {
      cellCount: cell.cellCount,
      latitude: cell.latitude,
      longitude: cell.longitude,
      quality_grade: 'research',
      'taxon.iconic_taxon_id': 3,
    };
    assert.equal(rows.length, size);
  }
  return { grid: rows, keys, data };
}

function upstream(payload, { status = 200, headers = {} } = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

function nowFn() {
  return NOW;
}

test('a valid tile is projected by the shared decoder, never re-counted', async () => {
  const seen = [];
  globalThis.fetch = async (url, init) => {
    seen.push({ url, init });
    return upstream(
      gridPayload({ cellCount: 4, latitude: 12.5, longitude: 45.5 }),
    );
  };
  const response = await handle(new Request(gridUrl()), gridUrl(), {
    now: nowFn,
  });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.fetchedAt, NOW);
  assert.equal(body.totalResults, 4);
  assert.equal(body.cells.length, 1);
  assert.deepEqual(body.cells[0], {
    id: wildlifeGridCellId(12.5, 45.5, TILE.z),
    cellCount: 4,
    lat: 12.5,
    lon: 45.5,
  });
  assert.equal(seen.length, 1);
  assert.match(
    seen[0].url,
    /^https:\/\/api\.inaturalist\.org\/v1\/grid\/4\/5\/6\.grid\.json\?/,
  );
  assert.equal(new URL(seen[0].url).searchParams.get('verifiable'), 'true');
  assert.equal(new URL(seen[0].url).searchParams.get('captive'), 'false');
  assert.equal(new URL(seen[0].url).searchParams.get('photos'), 'true');
  assert.equal(seen[0].init.redirect, 'manual');
});

test('quality=research and confirmed=true both send quality_grade', async () => {
  const seen = [];
  globalThis.fetch = async (url) => {
    seen.push(new URL(url));
    return upstream(gridPayload(null));
  };
  await handle(
    new Request(gridUrl(TILE, 'quality=research')),
    gridUrl(TILE, 'quality=research'),
    { now: nowFn },
  );
  assert.equal(seen[0].searchParams.get('quality_grade'), 'research');

  _resetInatCache();
  const legacy = gridUrl(TILE, 'confirmed=true');
  await handle(new Request(legacy), legacy, { now: nowFn });
  assert.equal(seen[1].searchParams.get('quality_grade'), 'research');
});

test('a tile without observations is a real empty answer', async () => {
  globalThis.fetch = async () => upstream(gridPayload(null));
  const response = await handle(new Request(gridUrl()), gridUrl(), {
    now: nowFn,
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    fetchedAt: NOW,
    cells: [],
    totalResults: 0,
  });
});

test('a cached tile is served again without a second upstream call', async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return upstream(gridPayload({ cellCount: 1, latitude: -3, longitude: 8 }));
  };
  await handle(new Request(gridUrl()), gridUrl(), { now: nowFn });
  const second = await handle(new Request(gridUrl()), gridUrl(), {
    now: () => NOW + 60_000,
  });
  assert.equal(second.status, 200);
  assert.equal(calls, 1);
});

test('an expired tile is served stale while the upstream is down', async () => {
  globalThis.fetch = async () =>
    upstream(gridPayload({ cellCount: 2, latitude: 1, longitude: 2 }));
  await handle(new Request(gridUrl()), gridUrl(), { now: nowFn });

  globalThis.fetch = async () => upstream({ error: 'boom' }, { status: 500 });
  const stale = await handle(new Request(gridUrl()), gridUrl(), {
    now: () => NOW + 20 * 60_000,
  });
  assert.equal(stale.status, 200);
  assert.equal(stale.headers.get('x-data-stale'), 'true');
  assert.equal(stale.headers.get('x-upstream-status'), '500');
  const body = await stale.json();
  assert.equal(body.stale, true);
  assert.equal(body.totalResults, 2);
});

test('refresh=wait re-reads an expired tile instead of serving it stale', async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return upstream(gridPayload({ cellCount: 1, latitude: 1, longitude: 2 }));
  };
  await handle(new Request(gridUrl()), gridUrl(), { now: nowFn });

  // An expired tile with a healthy upstream is refreshed anyway.
  const refreshed = gridUrl(TILE, 'refresh=wait');
  const response = await handle(new Request(refreshed), refreshed, {
    now: () => NOW + 20 * 60_000,
  });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).stale, undefined);
  assert.equal(calls, 2);
});

test('an invalid tile, another route or another method is refused', async () => {
  globalThis.fetch = async () => {
    throw new Error('must not be called');
  };
  const bad = new URL(
    '/api/inaturalist/grid?z=-1&x=0&y=0',
    'https://site.test',
  );
  const badResponse = await handle(new Request(bad), bad);
  assert.equal(badResponse.status, 400);
  assert.deepEqual(await badResponse.json(), { error: 'invalid_tile' });

  const other = new URL('/api/inaturalist/observations', 'https://site.test');
  assert.equal(await handle(new Request(other), other), null);

  const post = gridUrl();
  const postResponse = await handle(
    new Request(post, { method: 'POST' }),
    post,
  );
  assert.equal(postResponse.status, 405);
});

test('upstream rate limiting and outages surface with their statuses', async () => {
  globalThis.fetch = async () =>
    upstream({}, { status: 429, headers: { 'retry-after': '7' } });
  const limited = await handle(new Request(gridUrl()), gridUrl(), {
    now: nowFn,
  });
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get('retry-after'), '7');
  assert.deepEqual(await limited.json(), {
    error: 'inaturalist_rate_limited',
  });

  _resetInatCache();
  globalThis.fetch = async () => upstream({}, { status: 503 });
  const down = await handle(new Request(gridUrl()), gridUrl(), { now: nowFn });
  assert.equal(down.status, 502);
  assert.equal(down.headers.get('x-upstream-status'), '503');
  assert.deepEqual(await down.json(), { error: 'inaturalist_unavailable' });
});

test('an oversized upstream body is refused, not parsed', async () => {
  globalThis.fetch = async () =>
    new Response('{}', {
      status: 200,
      headers: { 'content-length': String(9 * 1024 * 1024) },
    });
  const response = await handle(new Request(gridUrl()), gridUrl(), {
    now: nowFn,
  });
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), {
    error: 'inaturalist_unavailable',
  });
});
