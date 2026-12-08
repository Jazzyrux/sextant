import test from 'node:test';
import assert from 'node:assert/strict';

import {
  handle,
  parseUpstreams,
  quantizeBox,
  routes,
  validBox,
} from './installations.js';

const ENDPOINT = 'https://overpass.example/api/interpreter';

function call(path, options = {}, init) {
  const url = new URL(`https://site.test${path}`);
  return handle(new Request(url, init), url, options);
}

test('installations matches only its own path and refuses non-GET', async () => {
  assert.deepEqual(routes, ['/api/military-installations']);
  assert.equal(await call('/api/route'), null);
  const post = await call(
    '/api/military-installations?south=1&west=1&north=2&east=2',
    {},
    { method: 'POST' },
  );
  assert.equal(post.status, 405);
});

test('installations refuses an unusable viewport', async () => {
  const missing = await call('/api/military-installations?south=1&west=1');
  assert.equal(missing.status, 400);
  const tooBig = await call(
    '/api/military-installations?south=1&west=1&north=20&east=2',
  );
  assert.equal(tooBig.status, 400);
  const dateline = await call(
    '/api/military-installations?south=1&west=10&north=2&east=-10',
  );
  assert.equal(dateline.status, 400);
});

test('installations answers the operator capability when Overpass is unset', async () => {
  let called = false;
  const response = await call(
    '/api/military-installations?south=48.8&west=2.2&north=48.9&east=2.5',
    {
      env: {},
      fetchImpl: async () => {
        called = true;
        return new Response('{}');
      },
    },
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.code, 'OVERPASS_NOT_CONFIGURED');
  assert.equal(body.retryable, false);
  assert.equal(
    called,
    false,
    'no upstream is touched without a configured chain',
  );
});

test('installations queries the snapped viewport and caches the answer', async () => {
  const bodies = [];
  const fetchImpl = async (url, init) => {
    bodies.push({ url, body: init.body });
    return new Response(
      JSON.stringify({
        elements: [
          {
            type: 'node',
            id: 1,
            lat: 48.85,
            lon: 2.35,
            tags: { military: 'barracks', name: 'Caserne' },
          },
        ],
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };
  const path =
    '/api/military-installations?south=48.82&west=2.21&north=48.91&east=2.46';
  const first = await call(path, { overpassUpstreams: ENDPOINT, fetchImpl });
  assert.equal(first.status, 200);
  const body = await first.json();
  assert.equal(body.status, 'ready');
  assert.equal(body.elements.length, 1);
  assert.equal(body.elementCap, 700);
  assert.equal(body.saturated, false);
  assert.match(bodies[0].url, /overpass\.example/);
  const ql = decodeURIComponent(String(bodies[0].body).replace(/^data=/, ''));
  assert.match(ql, /military/);
  assert.match(ql, /48\.8,2\.2,48\.95,2\.5/, 'the box is snapped outward');

  const second = await call(path, { overpassUpstreams: ENDPOINT, fetchImpl });
  assert.equal((await second.json()).status, 'cached');
  assert.equal(bodies.length, 1);
});

test('installations marks a full element cap as saturated', async () => {
  const elements = Array.from({ length: 700 }, (_, index) => ({
    type: 'node',
    id: index + 1,
    lat: 10,
    lon: 10,
    tags: { military: 'base' },
  }));
  const response = await call(
    '/api/military-installations?south=9.8&west=9.8&north=10.2&east=10.2',
    {
      overpassUpstreams: ENDPOINT,
      fetchImpl: async () =>
        new Response(JSON.stringify({ elements }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
    },
  );
  const body = await response.json();
  assert.equal(body.saturated, true);
  assert.equal(body.elements.length, 700);
});

test('installations reports an upstream failure without inventing sites', async () => {
  const response = await call(
    '/api/military-installations?south=20.1&west=20.1&north=20.4&east=20.4',
    {
      overpassUpstreams: ENDPOINT,
      fetchImpl: async () => new Response('down', { status: 503 }),
    },
  );
  assert.equal(response.status, 503);
  const body = await response.json();
  assert.equal(body.elements, undefined);
  assert.equal(body.reason, 'unavailable');
  assert.match(body.error, /temporarily unavailable/);
});

test('parseUpstreams keeps HTTP(S) endpoints only, capped at eight', () => {
  assert.deepEqual(parseUpstreams('ftp://x, https://a.test/api/interpreter '), [
    'https://a.test/api/interpreter',
  ]);
  const many = Array.from(
    { length: 12 },
    (_, i) => `https://o${i}.test/q`,
  ).join(',');
  assert.equal(parseUpstreams(many).length, 8);
});

test('quantizeBox snaps outward onto the shared grid', () => {
  assert.deepEqual(
    quantizeBox({ south: 48.82, west: 2.21, north: 48.91, east: 2.46 }),
    {
      south: 48.8,
      west: 2.2,
      north: 48.95,
      east: 2.5,
    },
  );
});

test('validBox accepts a small non-dateline box only', () => {
  assert.deepEqual(
    validBox(new URLSearchParams('south=1&west=2&north=3&east=4')),
    { south: 1, west: 2, north: 3, east: 4 },
  );
  assert.equal(
    validBox(new URLSearchParams('south=3&west=2&north=1&east=4')),
    null,
  );
});
