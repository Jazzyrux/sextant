import assert from 'node:assert/strict';
import test from 'node:test';
import { GRID, handle, resetWindState } from './wind.js';

const realFetch = globalThis.fetch;

function request(path, { method = 'GET' } = {}) {
  const url = new URL(`https://example.test${path}`);
  return [new Request(url, { method }), url];
}

/** Every chunk answers with real-shaped Open-Meteo current objects. */
function openMeteo({ fail = false } = {}) {
  return async (url, init) => {
    assert.equal(String(url), 'https://api.open-meteo.com/v1/forecast');
    if (fail) return new Response('boom', { status: 500 });
    const body = JSON.parse(init.body);
    const rows = body.latitude.map(() => ({
      current: {
        time: '2026-12-08T09:30',
        wind_speed_10m: 10,
        wind_direction_10m: 90,
        temperature_2m: 15.5,
        pressure_msl: 1012.5,
      },
    }));
    return new Response(JSON.stringify(rows), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
}

test.beforeEach(() => {
  resetWindState();
  globalThis.fetch = realFetch;
});

test.after(() => {
  globalThis.fetch = realFetch;
});

test('the manifest describes the real grid the front checks', async () => {
  globalThis.fetch = openMeteo();
  const [req, url] = request('/api/wind/manifest?model=gfs');
  const response = await handle(req, url);
  assert.equal(response.status, 200);
  const manifest = await response.json();
  assert.equal(manifest.model, 'gfs');
  assert.equal(manifest.schemaVersion, 1);
  assert.equal(manifest.unavailable, false);
  assert.equal(manifest.stale, false);
  assert.equal(manifest.reason, null);
  assert.equal(manifest.level, '10 m above ground');
  assert.equal(manifest.units, 'm/s');
  assert.deepEqual(manifest.grid, { ...GRID });
  assert.equal(manifest.grid.nx * manifest.grid.dx, 360);
  assert.equal(manifest.scalar, undefined);
  assert.match(
    manifest.gridUrl,
    /^\/api\/wind\/grid\/gfs-[\w.-]+\.bin\?model=gfs$/,
  );
});

test('the grid binary carries u then v as little-endian floats', async () => {
  globalThis.fetch = openMeteo();
  const [req, url] = request('/api/wind/manifest?model=gfs');
  const manifest = await (await handle(req, url)).json();
  const [gridReq, gridUrl] = request(manifest.gridUrl);
  const response = await handle(gridReq, gridUrl);
  assert.equal(response.status, 200);
  assert.equal(
    response.headers.get('content-type'),
    'application/octet-stream',
  );
  const buffer = await response.arrayBuffer();
  assert.equal(buffer.byteLength, GRID.nx * GRID.ny * 8);
  const values = new Float32Array(buffer);
  assert.equal(values.length, GRID.nx * GRID.ny * 2);
  assert.ok(values.every(Number.isFinite));
  // Wind from the east (90°) blows toward the west: u = -speed, v ≈ 0.
  assert.ok(Math.abs(values[0] + 10) < 1e-5);
  assert.ok(Math.abs(values[GRID.nx * GRID.ny]) < 1e-5);
});

test('an overlay carries its scalar and its declared units', async () => {
  globalThis.fetch = openMeteo();
  const [req, url] = request(
    '/api/wind/manifest?model=gfs&overlay=temperature',
  );
  const response = await handle(req, url);
  const manifest = await response.json();
  assert.deepEqual(manifest.scalar, {
    kind: 'temperature',
    units: '°C',
    level: '2 m above ground',
  });
  assert.match(manifest.gridUrl, /overlay=temperature$/);
  const [gridReq, gridUrl] = request(manifest.gridUrl);
  const buffer = await (await handle(gridReq, gridUrl)).arrayBuffer();
  assert.equal(buffer.byteLength, GRID.nx * GRID.ny * 12);
  const values = new Float32Array(buffer);
  const scalar = values.slice(GRID.nx * GRID.ny * 2);
  assert.ok(scalar.every((value) => value === 15.5));
});

test('the ECMWF model is served from its own upstream model', async () => {
  const seen = [];
  globalThis.fetch = async (url, init) => {
    seen.push(JSON.parse(init.body).models);
    return openMeteo()(url, init);
  };
  const [req, url] = request('/api/wind/manifest?model=ifs');
  const manifest = await (await handle(req, url)).json();
  assert.equal(manifest.model, 'ifs');
  assert.ok(seen.every((model) => model === 'ecmwf_ifs025'));
});

test('status omits the grid URL and an unknown grid is a 404', async () => {
  globalThis.fetch = openMeteo();
  const [req, url] = request('/api/wind/status?model=gfs');
  const status = await (await handle(req, url)).json();
  assert.equal(status.gridUrl, undefined);
  assert.equal(status.model, 'gfs');

  const [gridReq, gridUrl] = request('/api/wind/grid/gfs-nope.bin?model=gfs');
  const response = await handle(gridReq, gridUrl);
  assert.equal(response.status, 404);
  assert.equal((await response.json()).error, 'unknown_grid');
});

test('an unknown model or overlay is refused', async () => {
  globalThis.fetch = openMeteo();
  let [req, url] = request('/api/wind/manifest?model=arome');
  let response = await handle(req, url);
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error, 'unknown_model');

  [req, url] = request('/api/wind/manifest?model=gfs&overlay=rain');
  response = await handle(req, url);
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error, 'unknown_overlay');
});

test('an upstream failure says so instead of zero-filling the field', async () => {
  globalThis.fetch = openMeteo({ fail: true });
  const [req, url] = request('/api/wind/manifest?model=gfs');
  const response = await handle(req, url);
  assert.equal(response.status, 200);
  const manifest = await response.json();
  assert.equal(manifest.unavailable, true);
  assert.equal(manifest.stale, true);
  assert.equal(manifest.reason, 'Wind upstream unavailable');
  assert.equal(manifest.gridUrl, undefined);
});
