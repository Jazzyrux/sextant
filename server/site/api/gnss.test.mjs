import test from 'node:test';
import assert from 'node:assert/strict';

import { handle, resetForTests } from './gnss.js';

const BASE = 'https://site.example';

function snapshot(overrides = {}) {
  return {
    now: Math.floor(Date.now() / 1000),
    ac: [
      {
        hex: 'abc123',
        type: 'adsb_icao',
        version: 2,
        alt_baro: 30000,
        lat: 48.1,
        lon: 2.3,
        seen_pos: 5,
        nic: 6,
        nac_p: 7,
      },
      {
        hex: 'def456',
        type: 'adsb_icao',
        version: 1,
        alt_baro: 20000,
        lat: 48.4,
        lon: 2.6,
        seen_pos: 10,
        nic: 8,
        nac_p: 9,
      },
    ],
    ...overrides,
  };
}

function withFetch(impl) {
  const original = globalThis.fetch;
  globalThis.fetch = impl;
  return () => {
    globalThis.fetch = original;
  };
}

function request(path = '/api/gnss-integrity?lat=48.2&lon=2.4', init) {
  const url = new URL(`${BASE}${path}`);
  return { request: new Request(url, init), url };
}

test('a real snapshot is reduced to integrity rows', async () => {
  resetForTests();
  let seen = null;
  const restore = withFetch(async (url, init) => {
    seen = {
      url: String(url),
      headers: init?.headers,
      redirect: init?.redirect,
    };
    return new Response(JSON.stringify(snapshot()), { status: 200 });
  });
  try {
    const { request: req, url } = request();
    const response = await handle(req, url);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.classifier, 'gev-nic-nacp-v2');
    assert.equal(body.radiusNm, 250);
    assert.deepEqual(body.anchor, { lat: 48, lon: 2 });
    assert.equal(body.rows.length, 2);
    assert.equal(body.rows[0].degraded, true, 'NIC 6 / NACp 7 is degraded');
    assert.equal(body.rows[1].degraded, false);
    assert.ok(Number.isFinite(body.ageMs) && body.ageMs >= 0);
    assert.match(
      seen.url,
      /^https:\/\/api\.adsb\.lol\/v2\/lat\/48\/lon\/2\/dist\/250$/,
    );
    assert.equal(seen.redirect, 'manual');
    assert.equal(response.headers.get('cache-control'), 'no-store');
  } finally {
    restore();
  }
});

test('a second view of the same anchor reads the isolate cache', async () => {
  resetForTests();
  let calls = 0;
  const restore = withFetch(async () => {
    calls += 1;
    return new Response(JSON.stringify(snapshot()), { status: 200 });
  });
  try {
    const first = request();
    await handle(first.request, first.url);
    const second = request();
    const response = await handle(second.request, second.url);
    assert.equal(response.status, 200);
    assert.equal(calls, 1);
  } finally {
    restore();
  }
});

test('an upstream 429 is relayed as a rate limit, never as data', async () => {
  resetForTests();
  const restore = withFetch(
    async () =>
      new Response('', {
        status: 429,
        headers: { 'retry-after': '30' },
      }),
  );
  try {
    const { request: req, url } = request();
    const response = await handle(req, url);
    assert.equal(response.status, 429);
    assert.deepEqual(await response.json(), {
      error: 'gnss_integrity_rate_limited',
    });
    assert.ok(Number(response.headers.get('retry-after')) >= 1);
  } finally {
    restore();
  }
});

test('an upstream failure is a 502 with a reason, not an empty snapshot', async () => {
  resetForTests();
  const restore = withFetch(async () => new Response('', { status: 503 }));
  try {
    const { request: req, url } = request();
    const response = await handle(req, url);
    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), {
      error: 'gnss_integrity_unavailable',
      reason: 'upstream_unavailable',
    });
  } finally {
    restore();
  }
});

test('a payload without aircraft is refused instead of drawn empty', async () => {
  resetForTests();
  const restore = withFetch(
    async () =>
      new Response(JSON.stringify({ now: Date.now() / 1000 }), { status: 200 }),
  );
  try {
    const { request: req, url } = request();
    const response = await handle(req, url);
    assert.equal(response.status, 502);
  } finally {
    restore();
  }
});

test('an expired snapshot is refused', async () => {
  resetForTests();
  const restore = withFetch(
    async () =>
      new Response(
        JSON.stringify(snapshot({ now: Math.floor(Date.now() / 1000) - 3600 })),
        { status: 200 },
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

test('the anchor must be a real coordinate', async () => {
  resetForTests();
  for (const path of [
    '/api/gnss-integrity',
    '/api/gnss-integrity?lat=abc&lon=2',
    '/api/gnss-integrity?lat=91&lon=2',
    '/api/gnss-integrity?lat=48&lon=-181',
  ]) {
    const { request: req, url } = request(path);
    const response = await handle(req, url);
    assert.equal(response.status, 400, path);
  }
});

test('only GET on the exact route is answered', async () => {
  resetForTests();
  const extra = new URL(`${BASE}/api/gnss-integrity/extra?lat=48&lon=2`);
  const child = await handle(new Request(extra), extra);
  assert.equal(child.status, 404);

  const posted = request('/api/gnss-integrity?lat=48&lon=2', {
    method: 'POST',
  });
  const response = await handle(posted.request, posted.url);
  assert.equal(response.status, 405);
  assert.equal(response.headers.get('allow'), 'GET');
});

test('a path outside the route is not this handler', async () => {
  const url = new URL(`${BASE}/api/celestrak/stations`);
  assert.equal(await handle(new Request(url), url), null);
});

test('a throttled mirror falls back to the other keyless source', async () => {
  resetForTests();
  const seen = [];
  const restore = withFetch(async (url) => {
    seen.push(String(url));
    if (String(url).includes('adsb.lol'))
      return new Response(JSON.stringify({ error: 'rate limited' }), {
        status: 429,
      });
    const { ac, now } = snapshot();
    return new Response(JSON.stringify({ aircraft: ac, now }), { status: 200 });
  });
  try {
    const url = new URL(`${BASE}/api/gnss-integrity?lat=48&lon=2`);
    const response = await handle(new Request(url), url);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.source, 'adsb.fi');
    assert.equal(body.rows.length, 2);
    assert.ok(seen.some((one) => one.includes('opendata.adsb.fi')));
  } finally {
    restore();
  }
});
