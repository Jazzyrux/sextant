import test from 'node:test';
import assert from 'node:assert/strict';

import { handle, routes, upstreamQuery } from './geocode.js';

const HIT = {
  lat: '48.8566',
  lon: '2.3522',
  display_name: 'Paris, Île-de-France, France',
  name: 'Paris',
  class: 'place',
  type: 'city',
  addresstype: 'city',
  boundingbox: ['48.815', '48.902', '2.224', '2.469'],
};

function request(path) {
  const url = new URL(`https://site.test${path}`);
  return { request: new Request(url), url };
}

test('geocode routes and status', async () => {
  assert.deepEqual(routes, ['/api/geocode', '/api/geocode/status']);
  const unknown = request('/api/other');
  assert.equal(await handle(unknown.request, unknown.url), null);
  const status = request('/api/geocode/status');
  const response = await handle(status.request, status.url);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { configured: true });
});

test('geocode refuses a missing or oversized query', async () => {
  const missing = request('/api/geocode');
  const response = await handle(missing.request, missing.url);
  assert.equal(response.status, 400);
  const long = request(`/api/geocode?q=${'a'.repeat(201)}`);
  assert.equal((await handle(long.request, long.url)).status, 400);
});

test('geocode answers the geocodeResult shape the app reads', async () => {
  let asked = '';
  const fetchImpl = async (url) => {
    asked = String(url);
    return new Response(JSON.stringify([HIT]), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  const { request: req, url } = request(
    '/api/geocode?q=Paris&bounds=48.8,2.2|48.9,2.5',
  );
  const response = await handle(req, url, { fetchImpl });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.status, 'OK');
  assert.equal(body.results.length, 1);
  assert.equal(
    body.results[0].formatted_address,
    'Paris, Île-de-France, France',
  );
  assert.equal(body.results[0].geometry.location.lat, 48.8566);
  assert.equal(body.results[0].geometry.location.lng, 2.3522);
  assert.ok(body.results[0].geometry.viewport);
  assert.match(asked, /format=jsonv2/);
  assert.match(asked, /accept-language=en/);
  assert.match(asked, /viewbox=/);
});

test('geocode reports a genuine no-result and caches it', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return new Response(JSON.stringify([]), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  const { request: req, url } = request('/api/geocode?q=Nowhere-at-all');
  const first = await handle(req, url, { fetchImpl });
  assert.deepEqual(await first.json(), { status: 'ZERO_RESULTS', results: [] });
  const second = await handle(req, url, { fetchImpl });
  assert.deepEqual(await second.json(), {
    status: 'ZERO_RESULTS',
    results: [],
  });
  assert.equal(calls, 1);
});

test('geocode never turns an upstream failure into "not found"', async () => {
  const fetchImpl = async () => new Response('nope', { status: 500 });
  const { request: req, url } = request('/api/geocode?q=Failure-case');
  const response = await handle(req, url, { fetchImpl });
  assert.equal(response.status, 503);
  const body = await response.json();
  assert.equal(body.code, 'NOMINATIM_UNAVAILABLE');
  assert.equal(body.results, undefined);
});

test('geocode maps an upstream 429 to a retryable busy answer', async () => {
  const fetchImpl = async () => new Response('{}', { status: 429 });
  const { request: req, url } = request('/api/geocode?q=Busy-case');
  const response = await handle(req, url, { fetchImpl });
  assert.equal(response.status, 429);
  assert.equal((await response.json()).code, 'NOMINATIM_BUSY');
  assert.equal(response.headers.get('retry-after'), '10');
});

test('upstreamQuery normalises whitespace without changing the words', () => {
  assert.equal(upstreamQuery('  New   York  '), 'New York');
});
