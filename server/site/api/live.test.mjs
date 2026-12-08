import test from 'node:test';
import assert from 'node:assert/strict';

import {
  LIVE_LAYERS,
  catalogPayload,
  handle,
  routes,
  targetRefusal,
} from './live.js';
import { LIVE_SOURCE_COUNT } from '../../../src/live/registry.mjs';

const BASE = 'https://site.test';

test('the catalogue publishes every live layer the app builds', () => {
  const payload = catalogPayload();
  assert.equal(payload.totals.layers, LIVE_LAYERS.length);
  assert.equal(payload.totals.sources, LIVE_SOURCE_COUNT);
  assert.ok(payload.totals.groups >= 5);
  assert.equal(
    payload.totals.groups + payload.totals.standalone,
    LIVE_LAYERS.length,
  );
  const ids = payload.layers.map((layer) => layer.id);
  assert.ok(ids.includes('live-air-sensors'));
  assert.ok(ids.includes('live-bikeshare-stations'));
  assert.ok(ids.includes('pegelonline'));
  assert.equal(new Set(ids).size, ids.length);
  for (const layer of payload.layers) {
    assert.ok(layer.name && layer.family && layer.protocol, layer.id);
  }
});

test('the proxy refuses anything the catalogue does not name', () => {
  const known =
    LIVE_LAYERS.find((entry) => entry.urls?.length) || LIVE_LAYERS[0];
  const member = known.urls ? known.urls[0] : known.url;
  assert.equal(targetRefusal(new URL(member)), null);
  assert.equal(
    targetRefusal(new URL('https://example.com/secret')),
    'target not in the live catalogue',
  );
  assert.equal(
    targetRefusal(new URL('http://127.0.0.1:8080/admin')),
    'private host',
  );
  assert.equal(
    targetRefusal(new URL('https://user:pw@api.opensensemap.org/boxes/x')),
    'credentials in target',
  );
});

test('a catalogue directory is allowed, because a layer derives its own paths', () => {
  // openSenseMap: one box per URL, all under /boxes/.
  const box = 'https://api.opensensemap.org/boxes/5b1f4a2b7c9d3e0012f3a4b5';
  assert.equal(targetRefusal(new URL(box)), null);
});

test('the relay hands back the upstream bytes with their content type', async () => {
  const seen = [];
  const fetchImpl = async (target) => {
    seen.push(target);
    return new Response('{"station":[]}', {
      status: 200,
      headers: { 'content-type': 'application/json; charset=utf-8' },
    });
  };
  const target = new URL(
    'https://api.opensensemap.org/boxes/5b1f4a2b7c9d3e0012f3a4b5',
  );
  const url = new URL(
    `${BASE}/api/live/fetch?url=${encodeURIComponent(target.href)}`,
  );
  const response = await handle(new Request(url), url, { fetchImpl });
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /application\/json/);
  assert.equal(await response.text(), '{"station":[]}');
  assert.deepEqual(seen, [target.href]);
});

test('an upstream refusal is reported, never dressed as a 200', async () => {
  const fetchImpl = async () =>
    new Response('nope', {
      status: 403,
      headers: { 'content-type': 'text/plain' },
    });
  const target = new URL('https://api.opensensemap.org/boxes/x');
  const url = new URL(
    `${BASE}/api/live/fetch?url=${encodeURIComponent(target.href)}`,
  );
  const response = await handle(new Request(url), url, { fetchImpl });
  assert.equal(response.status, 502);
  const body = await response.json();
  assert.equal(body.error, 'live_upstream_error');
  assert.equal(body.upstreamStatus, 403);
});

test('a foreign target is refused before any request leaves', async () => {
  let called = false;
  const fetchImpl = async () => {
    called = true;
    return new Response('{}', { status: 200 });
  };
  const url = new URL(
    `${BASE}/api/live/fetch?url=${encodeURIComponent('https://evil.example/x')}`,
  );
  const response = await handle(new Request(url), url, { fetchImpl });
  assert.equal(response.status, 403);
  assert.equal(called, false);
});

test('another route is left to its own handler', async () => {
  assert.equal(
    await handle(new Request(`${BASE}/api/wind`), new URL(`${BASE}/api/wind`)),
    null,
  );
  assert.equal(routes.length, 2);
});
