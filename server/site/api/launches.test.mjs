import assert from 'node:assert/strict';
import test from 'node:test';
import { handle, resetForTests, routes } from './launches.js';

const SNAPSHOT = {
  count: 1,
  results: [
    {
      id: 'launch-1',
      name: 'Falcon 9 | Starlink',
      net: '2026-12-01T00:00:00Z',
      status: { id: 3, abbrev: 'Success' },
    },
  ],
};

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

test('the route is /api/launches', () => {
  assert.deepEqual([...routes], ['/api/launches']);
});

test('a fresh snapshot is forwarded untouched, then cached', async () => {
  resetForTests();
  let calls = 0;
  await withFetch(
    async (url) => {
      calls += 1;
      const parsed = new URL(url);
      assert.equal(
        parsed.origin + parsed.pathname,
        'https://ll.thespacedevs.com/2.3.0/launches/',
      );
      assert.equal(parsed.searchParams.get('limit'), '100');
      assert.equal(parsed.searchParams.get('mode'), 'detailed');
      assert.ok(parsed.searchParams.get('net__gte'));
      assert.ok(parsed.searchParams.get('net__lte'));
      return new Response(JSON.stringify(SNAPSHOT), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    },
    async () => {
      const first = await call(handle, '/api/launches');
      assert.equal(first.status, 200);
      assert.equal(first.headers.get('x-gev-cache'), 'MISS');
      assert.equal(first.headers.get('cache-control'), 'public, max-age=900');
      assert.ok(first.headers.get('x-gev-cached-at'));
      assert.deepEqual(await first.json(), SNAPSHOT);

      const second = await call(handle, '/api/launches');
      assert.equal(second.status, 200);
      assert.equal(second.headers.get('x-gev-cache'), 'HIT');
      assert.deepEqual(await second.json(), SNAPSHOT);
      assert.equal(calls, 1, 'the second read never reaches the upstream');
    },
  );
});

test('an upstream 503 propagates with its status and no body leak', async () => {
  resetForTests();
  await withFetch(
    async () =>
      new Response('upstream secret detail', {
        status: 503,
        headers: { 'retry-after': '9' },
      }),
    async () => {
      const response = await call(handle, '/api/launches');
      assert.equal(response.status, 503);
      assert.equal(response.headers.get('x-gev-cache'), 'NONE');
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.equal(response.headers.get('retry-after'), '9');
      const payload = await response.json();
      assert.deepEqual(payload, { error: 'Launch Library 2 unavailable' });
      assert.doesNotMatch(JSON.stringify(payload), /secret/);
    },
  );
});

test('the cooldown answers the same failure without hammering upstream', async () => {
  resetForTests();
  let calls = 0;
  await withFetch(
    async () => {
      calls += 1;
      return new Response('busy', { status: 503 });
    },
    async () => {
      const first = await call(handle, '/api/launches');
      assert.equal(first.status, 503);
      const second = await call(handle, '/api/launches');
      assert.equal(second.status, 503);
      assert.equal(calls, 1, 'the cooldown holds the second read off');
      assert.ok(Number(second.headers.get('retry-after')) > 0);
    },
  );
});

test('a network failure is 502, never an empty 200', async () => {
  resetForTests();
  await withFetch(
    async () => {
      throw new TypeError('network down');
    },
    async () => {
      const response = await call(handle, '/api/launches');
      assert.equal(response.status, 502);
      assert.deepEqual(await response.json(), {
        error: 'Launch Library 2 unavailable',
      });
    },
  );
});

test('a payload without results is malformed, not a snapshot', async () => {
  resetForTests();
  await withFetch(
    async () => new Response(JSON.stringify({ count: 0 }), { status: 200 }),
    async () => {
      const response = await call(handle, '/api/launches');
      assert.equal(response.status, 502);
    },
  );
});

test('other methods are 405 and other paths are left to the caller', async () => {
  resetForTests();
  const post = await call(handle, '/api/launches', 'POST');
  assert.equal(post.status, 405);
  assert.deepEqual(await post.json(), { error: 'Method Not Allowed' });
  const elsewhere = await call(handle, '/api/celestrak/stations');
  assert.equal(elsewhere, null);
});
