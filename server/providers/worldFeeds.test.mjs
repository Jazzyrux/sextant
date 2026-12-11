import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  AIRCRAFT_REGIONS,
  createWorldFeedsHandler,
} from './worldFeeds.js';

function response(body, status = 200) {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function harness(fetchImpl) {
  const handler = createWorldFeedsHandler({ fetchImpl, now: () => 1_700_000_000_000 });
  return async function ask(path) {
    let status = 0;
    let payload = null;
    const res = {
      writeHead(code) {
        status = code;
      },
      end(text) {
        payload = JSON.parse(text);
      },
    };
    await handler.handle({ method: 'GET', url: path }, res);
    return { status, payload };
  };
}

test('the catalogue route serves the registry without touching the network', async () => {
  let calls = 0;
  const ask = harness(async () => {
    calls += 1;
    return response({});
  });
  const { status, payload } = await ask('/catalogue');
  assert.equal(status, 200);
  assert.equal(calls, 0);
  assert.equal(payload.layers.length, 63);
  assert.equal(payload.feeds.length, 1005);
  assert.equal(payload.summary.keyLayers, 4);
  assert.equal(
    payload.layers.find((entry) => entry.id === 'ais').reason.includes('AISStream'),
    true,
  );
});

test('a keyed layer is reported unavailable, with its reason, and never fetched', async () => {
  let calls = 0;
  const ask = harness(async () => {
    calls += 1;
    return response({});
  });
  const { status, payload } = await ask('/read?id=fires');
  assert.equal(status, 200);
  assert.equal(calls, 0);
  assert.equal(payload.ok, false);
  assert.match(payload.reason, /MAP_KEY/);
});

test('a readable layer returns a real count, its points and the read time', async () => {
  const ask = harness(async (url) => {
    assert.equal(url, 'https://eonet.gsfc.nasa.gov/api/v3/events?days=30');
    return response({
      events: [
        { title: 'A', geometry: [{ type: 'Point', coordinates: [1, 2] }] },
        { title: 'B', geometry: [{ type: 'Point', coordinates: [3, 4] }] },
      ],
    });
  });
  const { payload } = await ask('/read?id=natural');
  assert.equal(payload.ok, true);
  assert.equal(payload.count, 2);
  assert.equal(payload.points.length, 2);
  assert.equal(payload.readAt, 1_700_000_000_000);
  assert.equal(payload.provider, 'NASA EONET');
  assert.match(payload.license, /NASA/);
});

test('the aircraft reader joins every declared region', async () => {
  const asked = [];
  const ask = harness(async (url) => {
    asked.push(url);
    return response({ ac: [{ flight: 'X', lat: 1, lon: 2, dbFlags: 1 }] });
  });
  const { payload } = await ask('/read?id=military');
  assert.equal(asked.length, AIRCRAFT_REGIONS.length);
  assert.equal(payload.ok, true);
  assert.equal(payload.count, AIRCRAFT_REGIONS.length);
  assert.equal(payload.sample, AIRCRAFT_REGIONS.length);
});

test('a source that refuses is reported with the observed status', async () => {
  const ask = harness(async () => response({ error: 'nope' }, 403));
  const { payload } = await ask('/read?id=natural');
  assert.equal(payload.ok, false);
  assert.match(payload.reason, /403/);
});

test('an unknown entry is a 404, and a feed is read as a feed', async () => {
  const ask = harness(async () => response('<rss><channel><item/></channel></rss>'));
  const missing = await ask('/read?id=not-in-registry');
  assert.equal(missing.status, 404);

  const feed = await ask('/read?id=bbc-world-1');
  assert.equal(feed.payload.ok, true);
  assert.equal(feed.payload.count, 1);
  assert.equal(feed.payload.unit, 'articles');
});
