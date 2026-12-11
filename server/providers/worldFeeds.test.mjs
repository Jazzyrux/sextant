import { test } from 'node:test';
import assert from 'node:assert/strict';

import { AIRCRAFT_REGIONS, createWorldFeedsHandler } from './worldFeeds.js';
import { WORLD_LAYERS } from '../../src/worldFeeds/registry.mjs';

function response(body, status = 200, headers = {}) {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function harness(fetchImpl) {
  // A test answers at once; the pause between two calls to the same host is
  // covered by its own constant, not by slowing every suite down.
  const handler = createWorldFeedsHandler({
    fetchImpl,
    now: () => 1_700_000_000_000,
    pauseMs: 0,
  });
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
  assert.equal(payload.summary.liveLayers, 12);
  assert.equal(payload.summary.keyLayers, 10);
  assert.equal(payload.summary.unavailableLayers, 41);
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
  assert.equal(payload.access, 'key');
  assert.match(payload.reason, /MAP_KEY/);
});

test('a layer without a public source says so and never fetches anything', async () => {
  let calls = 0;
  const ask = harness(async () => {
    calls += 1;
    return response({});
  });
  const { payload } = await ask('/read?id=hotspots');
  assert.equal(calls, 0);
  assert.equal(payload.ok, false);
  assert.equal(payload.access, 'unavailable');
  assert.match(payload.reason, /embarque/);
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

test('the emergency layer joins its three squawk codes', async () => {
  const asked = [];
  const ask = harness(async (url) => {
    asked.push(url);
    return response({ ac: [{ hex: url.slice(-4), lat: 10, lon: 20, squawk: url.slice(-4) }] });
  });
  const { payload } = await ask('/read?id=aircraft-emergencies');
  assert.deepEqual(asked.sort(), [
    'https://api.adsb.lol/v2/sqk/7500',
    'https://api.adsb.lol/v2/sqk/7600',
    'https://api.adsb.lol/v2/sqk/7700',
  ]);
  assert.equal(payload.ok, true);
  assert.equal(payload.count, 3);
  assert.equal(payload.points.length, 3);
});

test('the Canadian alert layer merges its three provincial sources by role', async () => {
  const ask = harness(async (url) => {
    if (url.includes('arcgis.com'))
      return response({
        features: [
          {
            properties: { EVENT_NAME: 'Evacuation' },
            geometry: { type: 'Point', coordinates: [-122.4, 52.8] },
          },
        ],
      });
    if (url.includes('saskatchewan'))
      return response({ entries: [{ point: '58.0 -103.4', event_en: 'snowfall' }] });
    return response('<feed><updated>2026-12-11T07:06:02-06:00</updated></feed>');
  });
  const { payload } = await ask('/read?id=canada-alerts');
  assert.equal(payload.ok, true);
  assert.equal(payload.count, 2);
  assert.equal(payload.points.length, 2);
  assert.equal(payload.unit, 'alertes');
});

test('the GPS jamming layer reads the manifest, then the day it names', async () => {
  const asked = [];
  const ask = harness(async (url) => {
    asked.push(url);
    if (url.endsWith('manifest.csv'))
      return response('date,suspect,num_bad_aircraft_hexes,source\n2026-12-10,false,648,merged\n');
    return response('hex,count_good_aircraft,count_bad_aircraft\n84005a3ffffffff,1,2\n8400749ffffffff,1,0\n');
  });
  const { payload } = await ask('/read?id=gps-jamming');
  assert.deepEqual(asked, [
    'https://gpsjam.org/data/manifest.csv',
    'https://gpsjam.org/data/2026-12-10-h3_4.csv',
  ]);
  assert.equal(payload.ok, true);
  assert.equal(payload.count, 1);
  assert.equal(payload.unit, 'cellules');
});

test('the power plant CSV is read as a CSV, and its cap is the entry cap', async () => {
  const ask = harness(async (url) => {
    assert.equal(url, WORLD_LAYERS.find((entry) => entry.id === 'renewable-installations').sourceUrl);
    return response('name,latitude,longitude,primary_fuel\nKajaki,32.322,65.119,Hydro\nCoal,-1,30,Coal\n');
  });
  const { payload } = await ask('/read?id=renewable-installations');
  assert.equal(payload.ok, true);
  assert.equal(payload.count, 1);
  assert.equal(payload.unit, 'centrales');
});

test('an oversized body is reported, not truncated', async () => {
  const ask = harness(async () =>
    response('{}', 200, { 'content-length': String(64 * 1024 * 1024) }),
  );
  const { payload } = await ask('/read?id=natural');
  assert.equal(payload.ok, false);
  assert.match(payload.reason, /volumineuse/);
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
