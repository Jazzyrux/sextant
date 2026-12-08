import test from 'node:test';
import assert from 'node:assert/strict';

import { handle, parsePoints, routes } from './terrain.js';

function get(path) {
  return new Request(`https://site.test${path}`);
}

test('terrain routes and path matching', async () => {
  assert.deepEqual(routes, ['/api/terrain/heights']);
  assert.equal(
    await handle(get('/api/route'), new URL('https://site.test/api/route')),
    null,
  );
});

test('terrain refuses a malformed points parameter', async () => {
  const response = await handle(
    get('/api/terrain/heights?points=1,2;nope'),
    new URL('https://site.test/api/terrain/heights?points=1,2;nope'),
  );
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /invalid points parameter/);
});

test('terrain refuses more than 64 points', async () => {
  const points = Array.from({ length: 65 }, (_, i) => `${i * 0.001},0`).join(
    ';',
  );
  const url = new URL(
    `https://site.test/api/terrain/heights?points=${encodeURIComponent(points)}`,
  );
  const response = await handle(get(url.pathname + url.search), url);
  assert.equal(response.status, 413);
  assert.match((await response.json()).error, /max 64 per request/);
});

test('terrain returns upstream heights in request order and caches them', async () => {
  const seen = [];
  const fetchImpl = async (url) => {
    seen.push(url);
    return new Response(
      JSON.stringify({
        results: [
          { elevation: 10, geoid: -20, ellipsoid: -10 },
          { elevation: 30, geoid: -20, ellipsoid: 10 },
        ],
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };
  const url = new URL(
    'https://site.test/api/terrain/heights?points=2.5,48.5;3.5,49.5',
  );
  const first = await handle(get(url.pathname + url.search), url, fetchImpl);
  assert.equal(first.status, 200);
  const body = await first.json();
  assert.equal(body.results.length, 2);
  assert.equal(body.results[0].ellipsoid, -10);
  assert.match(seen[0], /terrain\.reearth\.land\/heights\.json\?points=/);
  assert.match(
    decodeURIComponent(seen[0]),
    /points=2\.50000,48\.50000;3\.50000,49\.50000/,
  );

  const second = await handle(get(url.pathname + url.search), url, fetchImpl);
  assert.equal(second.status, 200);
  assert.equal(seen.length, 1, 'a warm point is not refetched');
});

test('terrain reports a missing height as a 502 partial, never as sea level', async () => {
  const url = new URL('https://site.test/api/terrain/heights?points=10.5,20.5');
  const fetchImpl = async () =>
    new Response(JSON.stringify({ results: [null] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  const response = await handle(get(url.pathname + url.search), url, fetchImpl);
  assert.equal(response.status, 502);
  const body = await response.json();
  assert.equal(body.partial, undefined);
  assert.match(body.error, /terrain heights/);
});

test('terrain refuses other methods', async () => {
  const url = new URL('https://site.test/api/terrain/heights?points=1,2');
  const response = await handle(
    new Request(url, { method: 'POST' }),
    url,
    async () => new Response('{}'),
  );
  assert.equal(response.status, 405);
});

test('parsePoints accepts finite coordinates only', () => {
  assert.deepEqual(parsePoints('1,2;3,4'), [
    [1, 2],
    [3, 4],
  ]);
  assert.equal(parsePoints('1,2;3'), null);
  assert.equal(parsePoints('200,0'), null);
  assert.equal(parsePoints(''), null);
});
