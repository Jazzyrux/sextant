import test from 'node:test';
import assert from 'node:assert/strict';

import { handle, resetForTests } from './shipwrecks.js';

const BASE = 'https://site.example';

const EMODNET_PAYLOAD = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      id: 'emodnet-1',
      properties: {
        name: 'HMS Test',
        source_inf: 'EMODnet Human Activities',
        sink_yr: '1912',
        obj_type: 'Battleship',
      },
      geometry: { type: 'Point', coordinates: [2.35, 48.85] },
    },
  ],
};

const WIKIDATA_PAYLOAD = {
  results: {
    bindings: [
      {
        item: { value: 'http://www.wikidata.org/entity/Q42' },
        itemLabel: { value: 'Wreck of the Q42' },
        coord: { value: 'Point(3.1 49.2)' },
        event: { value: 'wreck' },
      },
    ],
  },
};

function withFetch(impl) {
  const original = globalThis.fetch;
  globalThis.fetch = impl;
  return () => {
    globalThis.fetch = original;
  };
}

function request(path = '/api/shipwrecks', init) {
  const url = new URL(`${BASE}${path}`);
  return { request: new Request(url, init), url };
}

test('both sources are merged into one real snapshot', async () => {
  resetForTests();
  const calls = [];
  const restore = withFetch(async (url, init) => {
    calls.push(String(url));
    assert.equal(init?.redirect, 'manual');
    if (String(url).includes('query.wikidata.org'))
      return new Response(JSON.stringify(WIKIDATA_PAYLOAD), { status: 200 });
    return new Response(JSON.stringify(EMODNET_PAYLOAD), { status: 200 });
  });
  try {
    const { request: req, url } = request();
    const response = await handle(req, url);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.ok(Array.isArray(body.records) && body.records.length >= 2);
    assert.equal(body.sources.emodnet, true);
    assert.equal(body.sources.wikidata, true);
    assert.equal(typeof body.version, 'string');
    assert.ok(Number.isFinite(body.fetchedAt));
    assert.ok(Number.isFinite(body.maxAgeMs));
    assert.ok(body.records.some((record) => record.source === 'emodnet'));
    assert.ok(body.records.some((record) => record.source === 'wikidata'));
    assert.equal(calls.length, 2);
  } finally {
    restore();
  }
});

test('a second read is served from this isolate without touching upstreams', async () => {
  resetForTests();
  let calls = 0;
  const restore = withFetch(async () => {
    calls += 1;
    return new Response(JSON.stringify(EMODNET_PAYLOAD), { status: 200 });
  });
  try {
    const first = request();
    await handle(first.request, first.url);
    const before = calls;
    const second = request();
    const response = await handle(second.request, second.url);
    assert.equal(response.status, 200);
    assert.equal(calls, before);
  } finally {
    restore();
  }
});

test('one dead source keeps the other, and says so', async () => {
  resetForTests();
  const restore = withFetch(async (url) => {
    if (String(url).includes('ows.emodnet'))
      return new Response('', { status: 503 });
    return new Response(JSON.stringify(WIKIDATA_PAYLOAD), { status: 200 });
  });
  try {
    const { request: req, url } = request();
    const response = await handle(req, url);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.sources.emodnet, false);
    assert.equal(body.sources.wikidata, true);
    assert.ok(body.records.every((record) => record.source === 'wikidata'));
  } finally {
    restore();
  }
});

test('both sources dead is a 502, never an empty map', async () => {
  resetForTests();
  const restore = withFetch(async () => new Response('', { status: 500 }));
  try {
    const { request: req, url } = request();
    const response = await handle(req, url);
    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), {
      error: 'shipwrecks_unavailable',
    });
  } finally {
    restore();
  }
});

test('an upstream answer with no wreck is a failure, not a success', async () => {
  resetForTests();
  const restore = withFetch(
    async () =>
      new Response(
        JSON.stringify({ type: 'FeatureCollection', features: [] }),
        {
          status: 200,
        },
      ),
  );
  try {
    const { request: req, url } = request();
    const response = await handle(req, url);
    assert.equal(response.status, 502);
  } finally {
    restore();
  }
});

test('only GET on the exact route is answered', async () => {
  resetForTests();
  const child = new URL(`${BASE}/api/shipwrecks/extra`);
  assert.equal((await handle(new Request(child), child)).status, 404);
  const posted = request('/api/shipwrecks', { method: 'POST' });
  const response = await handle(posted.request, posted.url);
  assert.equal(response.status, 405);
  assert.equal(response.headers.get('allow'), 'GET');
});

test('a path outside the route is not this handler', async () => {
  const url = new URL(`${BASE}/api/gnss-integrity?lat=48&lon=2`);
  assert.equal(await handle(new Request(url), url), null);
});
