import assert from 'node:assert/strict';
import test from 'node:test';
import {
  handle,
  parseWeatherCapabilities,
  resetWeatherState,
} from './weather.js';

const realFetch = globalThis.fetch;

function request(path, { method = 'GET' } = {}) {
  const url = new URL(`https://example.test${path}`);
  return [new Request(url, { method }), url];
}

function capabilitiesXml(times) {
  return `<?xml version="1.0"?>
<WMS_Capabilities><Capability><Layer><Layer>
<Name>conrad</Name>
</Layer><Layer>
<Name>conus_base_reflectivity_mosaic</Name>
<EX_GeographicBoundingBox>
<westBoundLongitude>-126</westBoundLongitude>
<southBoundLatitude>24</southBoundLatitude>
<eastBoundLongitude>-66</eastBoundLongitude>
<northBoundLatitude>50</northBoundLatitude>
</EX_GeographicBoundingBox>
<Dimension name="time" units="ISO8601" default="${times.at(-1)}">${times.join(',')}</Dimension>
</Layer></Layer></Capability></WMS_Capabilities>`;
}

function png(width, height) {
  const bytes = new Uint8Array(33);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10]);
  const view = new DataView(bytes.buffer);
  view.setUint32(8, 13);
  bytes.set([73, 72, 68, 82], 12);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}

function observationTimes() {
  const now = Date.now();
  return [
    new Date(now - 30 * 60_000).toISOString(),
    new Date(now - 15 * 60_000).toISOString(),
  ];
}

test.beforeEach(() => {
  resetWeatherState();
  globalThis.fetch = realFetch;
});

test.after(() => {
  globalThis.fetch = realFetch;
});

test('manifest carries the real bounds, the recent times and the tile template', async () => {
  const times = observationTimes();
  globalThis.fetch = async (url) => {
    assert.match(String(url), /weather_radar\/ows\?service=WMS/);
    return new Response(capabilitiesXml(times), { status: 200 });
  };
  const [req, url] = request('/api/weather/manifest?product=radar');
  const response = await handle(req, url);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.product, 'radar');
  assert.equal(body.unavailable, false);
  assert.deepEqual(body.bounds, {
    west: -126,
    south: 24,
    east: -66,
    north: 50,
  });
  assert.deepEqual(body.times, times);
  assert.equal(body.latest, times.at(-1));
  assert.equal(body.time, times.at(-1));
  assert.equal(body.tileSize, 256);
  assert.equal(body.maxLevel, 6);
  assert.equal(body.tilingScheme, 'geographic');
  assert.equal(body.imageSize.width, 4096);
  assert.ok(body.tileTemplate.includes(encodeURIComponent(times.at(-1))));
  assert.ok(body.imageUrl.startsWith('/api/weather/image?product=radar'));
});

test('unknown product and other methods are refused without an upstream call', async () => {
  globalThis.fetch = async () => {
    throw new Error('upstream must not be called');
  };
  let [req, url] = request('/api/weather/manifest?product=volcanoes');
  let response = await handle(req, url);
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error, 'unknown_weather_product');

  [req, url] = request('/api/weather/manifest?product=radar', {
    method: 'POST',
  });
  response = await handle(req, url);
  assert.equal(response.status, 405);

  [req, url] = request('/api/weather/nope');
  response = await handle(req, url);
  assert.equal(response.status, 404);
});

test('an invalid image size is a 400 before any metadata read', async () => {
  globalThis.fetch = async () => {
    throw new Error('upstream must not be called');
  };
  const [req, url] = request(
    '/api/weather/image?product=clouds&time=2026-12-08T09:00:00.000Z&size=999x999',
  );
  const response = await handle(req, url);
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error, 'invalid_weather_image_size');
});

test('an unreachable upstream yields the unavailable manifest, never fake bounds', async () => {
  globalThis.fetch = async () => {
    throw new Error('network down');
  };
  const [req, url] = request('/api/weather/manifest?product=clouds');
  const response = await handle(req, url);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.unavailable, true);
  assert.equal(body.stale, true);
  // La raison nomme la panne réelle entre parenthèses, jamais un vide muet.
  assert.match(body.reason, /^Weather imagery unavailable \(.+\)$/);
  assert.equal(body.bounds, null);
  assert.deepEqual(body.times, []);
  assert.equal(body.tileTemplate, null);
});

test('tile bytes come from NOAA and keep their real size', async () => {
  const times = observationTimes();
  const image = png(256, 256);
  globalThis.fetch = async (url) => {
    if (String(url).includes('GetCapabilities'))
      return new Response(capabilitiesXml(times), { status: 200 });
    assert.match(String(url), /request=GetMap/);
    assert.match(String(url), /width=256/);
    return new Response(image, {
      status: 200,
      headers: { 'content-type': 'image/png' },
    });
  };
  const [req, url] = request(
    `/api/weather/tile?product=radar&time=${encodeURIComponent(times.at(-1))}&z=0&x=0&y=0`,
  );
  const response = await handle(req, url);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'image/png');
  assert.equal(response.headers.get('content-length'), '33');
  assert.equal((await response.arrayBuffer()).byteLength, 33);
});

test('a tile outside the advertised times is refused', async () => {
  const times = observationTimes();
  globalThis.fetch = async () =>
    new Response(capabilitiesXml(times), { status: 200 });
  const [req, url] = request(
    '/api/weather/tile?product=radar&time=2020-01-01T00:00:00.000Z&z=0&x=0&y=0',
  );
  const response = await handle(req, url);
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error, 'unknown_weather_time');
});

test('capabilities without the product layer are rejected', () => {
  const times = observationTimes();
  const xml = capabilitiesXml(times).replace(
    'conus_base_reflectivity_mosaic',
    'something_else',
  );
  assert.throws(
    () => parseWeatherCapabilities(xml, 'radar', Date.now()),
    /invalid_weather_metadata/,
  );
});
