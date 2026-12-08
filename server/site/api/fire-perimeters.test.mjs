import test from 'node:test';
import assert from 'node:assert/strict';

import { handle, resetForTests, routes } from './fire-perimeters.js';

const BASE = 'https://site.test';

/** A square ring, in [lon, lat] order, as ArcGIS emits it. */
const RING = [
  [-121.5, 39.5],
  [-121.4, 39.5],
  [-121.4, 39.6],
  [-121.5, 39.6],
  [-121.5, 39.5],
];

const feature = (id, name) => ({
  type: 'Feature',
  id,
  properties: {
    poly_IncidentName: name,
    attr_UniqueFireIdentifier: `2026-${id}`,
    attr_IncidentSize: 1200,
    attr_PercentContained: 35,
    attr_POOState: 'US-CA',
  },
  geometry: { type: 'Polygon', coordinates: [RING] },
});

function respond(body, { status = 200, headers = {} } = {}) {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

test.beforeEach(() => resetForTests());

async function call(path, init = {}) {
  const url = new URL(`${BASE}${path}`);
  return handle(new Request(url, init), url);
}

test('the snapshot is normalized rows, not raw features', async (t) => {
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  globalThis.fetch = async () =>
    respond({ type: 'FeatureCollection', features: [feature(1, 'Coyote')] });

  const response = await call('/api/fire-perimeters');
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.ok(Array.isArray(body.rows));
  assert.equal(body.rows.length, 1);
  assert.equal(body.rows[0].name, 'Coyote');
  assert.equal(body.rows[0].acres, 1200);
  assert.equal(body.rows[0].polygons.length, 1);
  assert.equal(typeof body.fetchedAt, 'number');
  assert.equal(body.stale, undefined);
});

test('a flagged page is followed to the end of the snapshot', async (t) => {
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  let page = 0;
  globalThis.fetch = async (url) => {
    page += 1;
    const flagged = String(url).includes('resultOffset') ? false : true;
    return respond({
      features: [feature(page, `Fire ${page}`)],
      exceededTransferLimit: flagged,
    });
  };

  const response = await call('/api/fire-perimeters');
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.rows.length, 2);
});

test('a non-GET method is refused with Allow', async () => {
  const response = await call('/api/fire-perimeters', { method: 'POST' });
  assert.equal(response.status, 405);
  assert.equal(response.headers.get('allow'), 'GET');
});

test('a bad publication id is a 400, never an upstream call', async () => {
  const response = await call('/api/fire-perimeters/inciweb/publication/abc');
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), {
    error: 'invalid_publication_id',
  });
});

test('an unknown sub-path is a 404', async () => {
  const response = await call('/api/fire-perimeters/nope');
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: 'unknown_route' });
});

test('an unreachable upstream is a 502 with a reason, never empty rows', async (t) => {
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  globalThis.fetch = async () => respond({ error: 'down' }, { status: 503 });

  const response = await call('/api/fire-perimeters');
  assert.equal(response.status, 502);
  const body = await response.json();
  assert.equal(body.error, 'fire_perimeters_unavailable');
  assert.equal(body.rows, undefined);
});

test('the InciWeb index is relayed as the array it is', async (t) => {
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  let method = null;
  globalThis.fetch = async (_url, init) => {
    method = init?.method;
    return respond([{ incident_id: 329195, incident_title: 'Coyote Fire' }]);
  };

  const response = await call('/api/fire-perimeters/inciweb/index');
  assert.equal(response.status, 200);
  assert.equal(method, 'POST');
  const body = await response.json();
  assert.equal(body.length, 1);
  assert.equal(body[0].incident_id, 329195);
});

test('a publication page yields its created and changed timestamps', async (t) => {
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  globalThis.fetch = async () =>
    respond(
      `<html><head><meta property="og:updated_time" content="2026-08-02T10:00:00+00:00"></head><body><tr><th>Date of Origin</th><td><time datetime="2026-08-01T09:00:00+00:00"></time></td></tr></body></html>`,
      { headers: { 'content-type': 'text/html' } },
    );

  const response = await call(
    '/api/fire-perimeters/inciweb/publication/329195',
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.createdMs, Date.parse('2026-08-01T09:00:00+00:00'));
  assert.equal(body.changedMs, Date.parse('2026-08-02T10:00:00+00:00'));
});

test('another module path is left alone', async () => {
  const url = new URL(`${BASE}/api/weather`);
  assert.equal(await handle(new Request(url), url), null);
  assert.deepEqual(routes, ['/api/fire-perimeters', '/api/fire-perimeters/*']);
});
