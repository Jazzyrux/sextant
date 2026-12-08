import test from 'node:test';
import assert from 'node:assert/strict';

import { handle, haversineKm, routes } from './route.js';

const OSRM = {
  code: 'Ok',
  routes: [
    {
      distance: 1234.5,
      duration: 600.4,
      geometry: {
        coordinates: [
          [2.35, 48.85],
          [2.36, 48.86],
        ],
      },
      legs: [
        {
          steps: [
            {
              maneuver: { location: [2.35, 48.85], type: 'depart' },
              name: 'Rue de Rivoli',
              distance: 10.2,
              duration: 5.1,
            },
          ],
        },
      ],
    },
  ],
};

function call(path, options = {}, init) {
  const url = new URL(`https://site.test${path}`);
  return handle(new Request(url, init), url, options);
}

test('route matches only its own path', async () => {
  assert.deepEqual(routes, ['/api/route']);
  assert.equal(await call('/api/geocode?q=x'), null);
});

test('route refuses an unknown profile and bad coordinates', async () => {
  const profile = await call('/api/route?profile=boat&coords=1,2;3,4');
  assert.equal(profile.status, 200);
  assert.deepEqual(await profile.json(), {
    ok: false,
    error: 'invalid profile',
  });

  const one = await call('/api/route?profile=foot&coords=1,2');
  assert.deepEqual(await one.json(), {
    ok: false,
    error: 'need 2-12 coordinates',
  });

  const bad = await call('/api/route?profile=foot&coords=1,2;200,4');
  assert.deepEqual(await bad.json(), {
    ok: false,
    error: 'invalid coordinate',
  });
});

test('route refuses an abusive span before any upstream call', async () => {
  let called = false;
  const response = await call(
    '/api/route?profile=car&coords=2.35,48.85;-74.0,40.7',
    {
      fetchImpl: async () => {
        called = true;
        return new Response('{}');
      },
    },
  );
  assert.deepEqual(await response.json(), {
    ok: false,
    error: 'route leg too long',
  });
  assert.equal(called, false);
});

test('route projects the OSRM answer and keeps maneuvers only when asked', async () => {
  const seen = [];
  const fetchImpl = async (url, init) => {
    seen.push({ url: String(url), init });
    return new Response(JSON.stringify(OSRM), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  const plain = await call(
    '/api/route?profile=foot&coords=2.350000,48.850000;2.360000,48.860000',
    {
      fetchImpl,
    },
  );
  assert.equal(plain.status, 200);
  const body = await plain.json();
  assert.deepEqual(body, {
    ok: true,
    profile: 'foot',
    distanceM: 1235,
    durationS: 600,
    geometry: [
      [2.35, 48.85],
      [2.36, 48.86],
    ],
  });
  assert.match(seen[0].url, /routed-foot\/route\/v1\/foot\//);
  assert.match(seen[0].url, /geometries=geojson/);
  assert.match(seen[0].url, /steps=false/);
  assert.equal(seen[0].init.redirect, 'error');

  const withSteps = await call(
    '/api/route?profile=foot&coords=2.350000,48.850000;2.360000,48.860000&steps=1',
    { fetchImpl },
  );
  const stepsBody = await withSteps.json();
  assert.equal(stepsBody.steps.length, 1);
  assert.equal(stepsBody.steps[0].name, 'Rue de Rivoli');
  assert.match(seen[1].url, /steps=true/);
});

test('route reports a routing refusal as ok:false and an outage as 502', async () => {
  const refused = await call('/api/route?profile=car&coords=1.1,2.1;1.2,2.2', {
    fetchImpl: async () => new Response('', { status: 400 }),
  });
  assert.deepEqual(await refused.json(), {
    ok: false,
    error: 'no route found',
  });

  const outage = await call('/api/route?profile=bike&coords=3.1,4.1;3.2,4.2', {
    fetchImpl: async () => new Response('error', { status: 500 }),
  });
  assert.equal(outage.status, 502);
  assert.deepEqual(await outage.json(), {
    ok: false,
    error: 'routing service unavailable',
  });
});

test('route relays an upstream rate limit as a 429 with Retry-After', async () => {
  const limited = await call('/api/route?profile=car&coords=5.1,6.1;5.2,6.2', {
    fetchImpl: async () =>
      new Response('{}', { status: 429, headers: { 'retry-after': '7' } }),
  });
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get('retry-after'), '7');
  assert.equal((await limited.json()).error, 'routing service is rate limited');
});

test('route answers a warm query from its cache', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return new Response(JSON.stringify(OSRM), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  const path =
    '/api/route?profile=car&coords=7.100000,8.100000;7.200000,8.200000';
  await call(path, { fetchImpl });
  const second = await call(path, { fetchImpl });
  assert.equal(second.status, 200);
  assert.equal((await second.json()).ok, true);
  assert.equal(calls, 1);
});

test('haversineKm measures the short way round', () => {
  assert.equal(Math.round(haversineKm(48.85, 2.35, 48.86, 2.36) * 1000), 1331);
  assert.equal(Math.round(haversineKm(0, 179, 0, -179)), 222);
});
