import { test } from 'node:test';
import assert from 'node:assert/strict';

import { latLngToCell } from 'h3-js';

import { AIRCRAFT_REGIONS, createWorldFeedsHandler } from './worldFeeds.js';
import { WORLD_FEEDS, WORLD_LAYERS } from '../../src/worldFeeds/registry.mjs';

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
  assert.equal(payload.layers.length, 57);
  assert.equal(payload.feeds.length, 1305);
  assert.equal(payload.summary.liveLayers, 9);
  assert.equal(payload.summary.keyLayers, 9);
  assert.equal(payload.summary.unavailableLayers, 39);
  assert.equal(payload.summary.refusedFeeds, 61);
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

test('the GPS jamming layer draws the cells of the day file its manifest names', async () => {
  const asked = [];
  const cells = [
    latLngToCell(48.85, 2.35, 4),
    latLngToCell(31.5, 34.9, 4),
  ];
  const ask = harness(async (url) => {
    asked.push(url);
    if (url.endsWith('manifest.csv'))
      return response(
        'date,suspect,num_bad_aircraft_hexes,source\n2026-12-09,false,714,merged\n2026-12-10,false,648,merged\n',
      );
    return response(
      `hex,count_good_aircraft,count_bad_aircraft\n${cells.map((hex) => `${hex},1,2`).join('\n')}\n`,
    );
  });
  const { payload } = await ask('/read?id=gps-jamming');
  assert.deepEqual(asked, [
    'https://gpsjam.org/data/manifest.csv',
    'https://gpsjam.org/data/2026-12-10-h3_4.csv',
  ]);
  assert.equal(payload.ok, true);
  // One point per cell of the file, not the manifest's own count.
  assert.equal(payload.count, cells.length);
  assert.equal(payload.points.length, cells.length);
  assert.equal(payload.unit, 'cellules');
  assert.equal(payload.sample, '2026-12-10');
  assert.equal(payload.meta['Report Date'], '2026-12-10');
  assert.match(payload.meta['Point dérivé'], /centre de la cellule H3 4/);
  for (const [index, point] of payload.points.entries())
    assert.equal(latLngToCell(point.lat, point.lon, 4), cells[index]);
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

test('a feed of another edition is read by the same route and the same reader', async () => {
  const extra = WORLD_FEEDS.find((entry) => entry.edition === 'tech' && !entry.probe);
  assert.ok(extra, 'un flux tech lisible');
  const asked = [];
  const ask = harness(async (url) => {
    asked.push(url);
    return response('<rss><channel><item/><item/></channel></rss>');
  });
  const { payload } = await ask(`/read?id=${encodeURIComponent(extra.id)}`);
  assert.deepEqual(asked, [extra.url]);
  assert.equal(payload.ok, true);
  assert.equal(payload.count, 2);
  assert.equal(payload.unit, 'articles');
});

test('a measured refusal is served with its code, and no count at all', async () => {
  const refused = WORLD_FEEDS.find((entry) => entry.probe?.http === 403);
  assert.ok(refused, 'un flux refuse 403');
  const asked = [];
  const ask = harness(async (url) => {
    asked.push(url);
    return response('nope', 403, { 'Content-Type': 'text/plain' });
  });
  const { payload } = await ask(`/read?id=${encodeURIComponent(refused.id)}`);
  assert.deepEqual(asked, [refused.url]);
  assert.equal(payload.ok, false);
  assert.match(payload.reason, /403/);
  assert.equal(Object.hasOwn(payload, 'count'), false);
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

test('a 12 000-point source is stored whole and drawn whole: no cap anywhere', async () => {
  const events = Array.from({ length: 12_000 }, (_, index) => ({
    title: `Event ${index}`,
    geometry: [{ type: 'Point', coordinates: [(index % 360) - 180, (index % 170) - 85] }],
  }));
  const ask = harness(async () => response({ events }));
  const { payload } = await ask('/read?id=natural');
  assert.equal(payload.ok, true);
  assert.equal(payload.count, 12_000, 'le compte lu');
  assert.equal(payload.stored, 12_000, 'le compte stocké');
  assert.equal(payload.drawn, 12_000, 'le compte dessiné');
  assert.equal(payload.points.length, 12_000);
  assert.equal(payload.hasMore, false);
  assert.equal(Object.hasOwn(payload, 'limite'), false, 'aucune limite de code');
});

test('a page narrows the response, never the stored relevé', async () => {
  const events = Array.from({ length: 12_000 }, (_, index) => ({
    title: `Event ${index}`,
    geometry: [{ type: 'Point', coordinates: [(index % 360) - 180, (index % 170) - 85] }],
  }));
  const ask = harness(async () => response({ events }));

  const first = await ask('/read?id=natural&offset=0&limit=5000');
  assert.equal(first.payload.points.length, 5_000);
  assert.equal(first.payload.drawn, 5_000);
  assert.equal(first.payload.stored, 12_000);
  assert.equal(first.payload.total, 12_000);
  assert.equal(first.payload.offset, 0);
  assert.equal(first.payload.hasMore, true);
  assert.equal(first.payload.nextOffset, 5_000);
  assert.equal(first.payload.count, 12_000);

  const second = await ask('/read?id=natural&offset=5000&limit=5000');
  assert.equal(second.payload.points.length, 5_000);
  assert.equal(second.payload.offset, 5_000);
  assert.equal(second.payload.hasMore, true);
  assert.equal(second.payload.nextOffset, 10_000);

  const third = await ask('/read?id=natural&offset=10000&limit=5000');
  assert.equal(third.payload.points.length, 2_000);
  assert.equal(third.payload.hasMore, false);
  assert.equal(third.payload.nextOffset, null);

  // The pages add up to the stored relevé: page reading loses nothing.
  const seen = new Set([
    ...first.payload.points,
    ...second.payload.points,
    ...third.payload.points,
  ]);
  assert.equal(seen.size, 12_000);
  assert.equal(
    first.payload.points.length + second.payload.points.length + third.payload.points.length,
    12_000,
  );
});
