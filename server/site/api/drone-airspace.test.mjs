import test from 'node:test';
import assert from 'node:assert/strict';

import { handle, resetForTests, routes } from './drone-airspace.js';

const BASE = 'https://site.test';

const RING = [
  [-77.5, 38.9],
  [-77.4, 38.9],
  [-77.4, 39.0],
  [-77.5, 39.0],
  [-77.5, 38.9],
];

const feature = (id) => ({
  type: 'Feature',
  properties: {
    OBJECTID: id,
    NAME: `Zone ${id}`,
    TYPE_CODE: 'R',
    LOWER_VAL: 0,
    LOWER_UOM: 'FT',
    LOWER_CODE: 'SFC',
    UPPER_VAL: 18000,
    UPPER_UOM: 'FT',
    UPPER_CODE: 'MSL',
    TIMESOFUSE: 'Continuous',
    CONT_AGENT: 'FAA',
    CITY: 'Washington',
    STATE: 'DC',
  },
  geometry: { type: 'Polygon', coordinates: [RING] },
});

function respond(body, { status = 200 } = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

test.beforeEach(() => resetForTests());

async function call(path, init = {}) {
  const url = new URL(`${BASE}${path}`);
  return handle(new Request(url, init), url);
}

test('the zone snapshot is normalized rows', async (t) => {
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  globalThis.fetch = async () =>
    respond({ features: [feature(1)], exceededTransferLimit: false });

  const response = await call('/api/drone-airspace');
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.rows.length, 1);
  assert.equal(body.rows[0].name, 'Zone 1');
  assert.equal(body.rows[0].typeCode, 'R');
  assert.equal(typeof body.fetchedAt, 'number');
});

test('a page limit still flagged is a failed refresh, not a truncated map', async (t) => {
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  globalThis.fetch = async () =>
    respond({ features: [feature(2)], exceededTransferLimit: true });

  const response = await call('/api/drone-airspace');
  assert.equal(response.status, 502);
  const body = await response.json();
  assert.equal(body.error, 'drone_airspace_unavailable');
  assert.equal(body.rows, undefined);
});

test('an unreachable upstream is a 502 with its reason', async (t) => {
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  globalThis.fetch = async () => respond({}, { status: 500 });

  const response = await call('/api/drone-airspace');
  assert.equal(response.status, 502);
  const body = await response.json();
  assert.equal(body.error, 'drone_airspace_unavailable');
  assert.equal(body.rows, undefined);
});

test('a non-GET method is refused with Allow', async () => {
  const response = await call('/api/drone-airspace', { method: 'PUT' });
  assert.equal(response.status, 405);
  assert.equal(response.headers.get('allow'), 'GET');
});

test('another module path is left alone', async () => {
  const url = new URL(`${BASE}/api/fire-perimeters`);
  assert.equal(await handle(new Request(url), url), null);
  assert.deepEqual(routes, ['/api/drone-airspace']);
});
