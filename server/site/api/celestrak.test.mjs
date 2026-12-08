import assert from 'node:assert/strict';
import test from 'node:test';
import { handle, resetForTests, routes } from './celestrak.js';

const TLE = [
  'ISS (ZARYA)',
  '1 25544U 98067A   24274.51782528  .00016717  00000+0  30777-3 0  9993',
  '2 25544  51.6396 208.6932 0004381  47.7169  63.6002 15.50109913473901',
  '',
].join('\n');

const SATCAT = [
  'OBJECT_NAME,OBJECT_ID,NORAD_CAT_ID,OBJECT_TYPE,OPS_STATUS_CODE,OWNER,LAUNCH_DATE,LAUNCH_SITE,DECAY_DATE,PERIOD,INCLINATION,APOGEE,PERIGEE,RCS,DATA_STATUS_CODE,ORBIT_CENTER,ORBIT_TYPE',
  'ISS (ZARYA),1998-067A,25544,PAYLOAD,+,ISS,1998-11-20,TYMSC,,,,,,,1,EA,ORB',
  '',
].join('\n');

const CELESTRAK_HEADERS = {
  'x-tle-cache': 'MISS',
  'content-type': 'text/plain',
};

/** Run a handler against a fake Request and a parsed URL. */
function call(handler, path, method = 'GET') {
  return handler(
    new Request(`https://app.test${path}`, { method }),
    new URL(`https://app.test${path}`),
  );
}

async function withFetch(impl, run) {
  const original = globalThis.fetch;
  globalThis.fetch = impl;
  try {
    return await run();
  } finally {
    globalThis.fetch = original;
  }
}

test('routes name the two CelesTrak families', () => {
  assert.deepEqual(
    [...routes].sort(),
    [
      '/api/celestrak',
      '/api/celestrak-satcat',
      '/api/celestrak-satcat/*',
      '/api/celestrak/*',
    ].sort(),
  );
});

test('a TLE group is fetched once, then served from the isolate cache', async () => {
  resetForTests();
  let calls = 0;
  await withFetch(
    async (url) => {
      calls += 1;
      const group = new URL(url).searchParams.get('GROUP');
      assert.equal(group, 'stations');
      assert.match(String(url), /gp\.php/);
      return new Response(TLE, { status: 200, headers: CELESTRAK_HEADERS });
    },
    async () => {
      const first = await call(handle, '/api/celestrak/stations');
      assert.equal(first.status, 200);
      assert.equal(first.headers.get('x-tle-cache'), 'MISS');
      assert.equal(first.headers.get('cache-control'), 'no-store');
      assert.equal(await first.text(), TLE);

      const second = await call(handle, '/api/celestrak/stations');
      assert.equal(second.status, 200);
      assert.equal(second.headers.get('x-tle-cache'), 'HIT');
      assert.equal(calls, 1, 'the second read never reaches CelesTrak');
    },
  );
});

test('the active catalog is an allowed TLE group', async () => {
  resetForTests();
  let seen = null;
  await withFetch(
    async (url) => {
      seen = new URL(url).searchParams.get('GROUP');
      return new Response(TLE, { status: 200, headers: CELESTRAK_HEADERS });
    },
    async () => {
      const response = await call(handle, '/api/celestrak/active');
      assert.equal(response.status, 200);
      assert.equal(seen, 'active');
    },
  );
});

test('an unknown group is refused before any fetch', async () => {
  resetForTests();
  let calls = 0;
  await withFetch(
    async () => {
      calls += 1;
      return new Response(TLE, { status: 200 });
    },
    async () => {
      const response = await call(handle, '/api/celestrak/not-a-group');
      assert.equal(response.status, 400);
      assert.equal(await response.text(), 'invalid group');
      assert.equal(calls, 0);
    },
  );
});

test('SATCAT reads the CSV endpoint and validates its header', async () => {
  resetForTests();
  await withFetch(
    async (url) => {
      assert.match(String(url), /satcat\/records\.php/);
      assert.equal(new URL(url).searchParams.get('FORMAT'), 'CSV');
      return new Response(SATCAT, { status: 200 });
    },
    async () => {
      const response = await call(handle, '/api/celestrak-satcat/stations');
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('x-satcat-cache'), 'MISS');
      assert.match(await response.text(), /^OBJECT_NAME,/);
    },
  );
});

test('SATCAT refuses the TLE-only groups', async () => {
  resetForTests();
  let calls = 0;
  await withFetch(
    async () => {
      calls += 1;
      return new Response(SATCAT, { status: 200 });
    },
    async () => {
      for (const group of ['starlink', 'active']) {
        const response = await call(handle, `/api/celestrak-satcat/${group}`);
        assert.equal(response.status, 400, group);
      }
      assert.equal(calls, 0);
    },
  );
});

test('an upstream 503 propagates as 502 when no cache exists', async () => {
  resetForTests();
  await withFetch(
    async () =>
      new Response('busy', {
        status: 503,
        headers: { 'retry-after': '7' },
      }),
    async () => {
      const response = await call(handle, '/api/celestrak/weather');
      assert.equal(response.status, 502);
      assert.equal(response.headers.get('x-tle-cache'), 'NONE');
      assert.equal(response.headers.get('retry-after'), '7');
      assert.match(await response.text(), /celestrak fetch failed/);
    },
  );
});

test('an upstream error page with no TLE line is a failure, not an empty catalog', async () => {
  resetForTests();
  await withFetch(
    async () => new Response('<html>rate limited</html>', { status: 200 }),
    async () => {
      const response = await call(handle, '/api/celestrak/galileo');
      assert.equal(response.status, 502);
      assert.doesNotMatch(await response.text(), /<html>/);
    },
  );
});

test('a network failure never answers 200', async () => {
  resetForTests();
  await withFetch(
    async () => {
      throw new TypeError('network down');
    },
    async () => {
      const response = await call(handle, '/api/celestrak/stations');
      assert.equal(response.status, 502);
    },
  );
});

test('other methods are 405 and other paths are left to the caller', async () => {
  resetForTests();
  const post = await call(handle, '/api/celestrak/stations', 'POST');
  assert.equal(post.status, 405);
  const elsewhere = await call(handle, '/api/launches');
  assert.equal(elsewhere, null);
});
