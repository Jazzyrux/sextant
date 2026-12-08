import assert from 'node:assert/strict';
import test from 'node:test';
import {
  attachCycloneGeometry,
  handle,
  parseCycloneStatus,
  resetCycloneState,
} from './cyclones.js';

const realFetch = globalThis.fetch;

function request(path, { method = 'GET' } = {}) {
  const url = new URL(`https://example.test${path}`);
  return [new Request(url, { method }), url];
}

function isoAgo(ms) {
  return new Date(Date.now() - ms).toISOString();
}

function storm() {
  return {
    activeStorms: [
      {
        id: 'al012026',
        name: 'Ana',
        classification: 'TS',
        longitudeNumeric: -40.5,
        latitudeNumeric: 15.2,
        lastUpdate: isoAgo(2 * 3600_000),
        intensity: 45,
        pressure: 1000,
        movementDir: 290,
        movementSpeed: 12,
        forecastAdvisory: {
          issuance: isoAgo(3600_000),
          advNum: '05',
          url: 'https://www.nhc.noaa.gov/text/AL012026.shtml',
        },
      },
    ],
  };
}

function featureCollection(kind) {
  const base = { type: 'Feature' };
  if (kind === 'pts')
    return {
      type: 'FeatureCollection',
      features: [
        {
          ...base,
          properties: {
            idp_source: 'AL012026-05_5day_pts',
            advisnum: '05',
            tau: '12',
            maxwind: '40',
            gust: '50',
          },
          geometry: { type: 'Point', coordinates: [-42.1, 16.8] },
        },
        {
          ...base,
          properties: {
            idp_source: 'AL012026-05_5day_pts',
            advisnum: '05',
            tau: '24',
            maxwind: '35',
            gust: '45',
          },
          geometry: { type: 'Point', coordinates: [-44.5, 18.1] },
        },
      ],
    };
  if (kind === 'lin')
    return {
      type: 'FeatureCollection',
      features: [
        {
          ...base,
          properties: { idp_source: 'AL012026-05_5day_lin', advisnum: '05' },
          geometry: {
            type: 'LineString',
            coordinates: [
              [-40.5, 15.2],
              [-42.1, 16.8],
              [-44.5, 18.1],
            ],
          },
        },
      ],
    };
  return {
    type: 'FeatureCollection',
    features: [
      {
        ...base,
        properties: { idp_source: 'AL012026-05_5day_pgn', advisnum: '05' },
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [-40, 15],
              [-44, 18],
              [-45, 16],
              [-40, 15],
            ],
          ],
        },
      },
    ],
  };
}

test.beforeEach(() => {
  resetCycloneState();
  globalThis.fetch = realFetch;
});

test.after(() => {
  globalThis.fetch = realFetch;
});

test('the status document is normalized with real advisory and movement values', () => {
  const [parsed] = parseCycloneStatus(storm(), Date.now());
  assert.equal(parsed.id, 'al012026');
  assert.equal(parsed.name, 'Ana');
  assert.equal(parsed.basin, 'AL');
  assert.equal(parsed.advisoryNumber, '5');
  assert.deepEqual(parsed.position, { longitude: -40.5, latitude: 15.2 });
  assert.equal(parsed.windKt, 45);
  assert.equal(parsed.pressureHpa, 1000);
  assert.equal(parsed.movement.directionDegrees, 290);
  assert.equal(parsed.movement.speedKt, 10);
  assert.equal(parsed.geometryStatus, 'pending');
});

test('geometry is attached only when its advisory matches the status', () => {
  const [stormRow] = parseCycloneStatus(storm(), Date.now());
  const [current] = attachCycloneGeometry(
    [stormRow],
    [
      featureCollection('pts'),
      featureCollection('lin'),
      featureCollection('pgn'),
    ],
  );
  assert.equal(current.geometryStatus, 'current');
  assert.equal(current.geometryAdvisoryNumber, '5');
  assert.equal(current.forecastPoints.length, 2);
  assert.deepEqual(
    current.forecastPoints.map((point) => point.tauHours),
    [12, 24],
  );
  assert.equal(current.track.type, 'LineString');
  assert.equal(current.cone.type, 'Polygon');
});

test('a status document alone yields the pending geometry, not a stale track', () => {
  const [stormRow] = parseCycloneStatus(storm(), Date.now());
  const [pending] = attachCycloneGeometry(
    [stormRow],
    [
      { type: 'FeatureCollection', features: [] },
      { type: 'FeatureCollection', features: [] },
      { type: 'FeatureCollection', features: [] },
    ],
  );
  assert.equal(pending.geometryStatus, 'pending');
  assert.equal(pending.track, null);
});

test('the endpoint serves one official snapshot', async () => {
  globalThis.fetch = async (url) => {
    const href = String(url);
    if (href.includes('CurrentStorms.json'))
      return new Response(JSON.stringify(storm()), { status: 200 });
    if (href.includes('/5/query'))
      return new Response(JSON.stringify(featureCollection('pts')), {
        status: 200,
      });
    if (href.includes('/6/query'))
      return new Response(JSON.stringify(featureCollection('lin')), {
        status: 200,
      });
    if (href.includes('/7/query'))
      return new Response(JSON.stringify(featureCollection('pgn')), {
        status: 200,
      });
    throw new Error(`unexpected upstream ${href}`);
  };
  const [req, url] = request('/api/cyclones');
  const response = await handle(req, url);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.schemaVersion, 1);
  assert.equal(body.source, 'NOAA NHC / CPHC');
  assert.equal(body.unavailable, false);
  assert.equal(body.storms.length, 1);
  assert.equal(body.storms[0].geometryStatus, 'current');
  assert.match(body.coverage, /Atlantic/);
});

test('an upstream failure is reported as unavailable, not as an empty world', async () => {
  globalThis.fetch = async () => new Response('boom', { status: 500 });
  const [req, url] = request('/api/cyclones');
  const response = await handle(req, url);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.unavailable, true);
  assert.equal(body.reason, 'Cyclone data unavailable');
  assert.deepEqual(body.storms, []);
  assert.equal(body.stale, true);
});

test('queries and other methods are refused', async () => {
  let [req, url] = request('/api/cyclones?basin=al');
  let response = await handle(req, url);
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error, 'invalid_cyclone_query');

  [req, url] = request('/api/cyclones', { method: 'POST' });
  response = await handle(req, url);
  assert.equal(response.status, 405);
});
