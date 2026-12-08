import test from 'node:test';
import assert from 'node:assert/strict';

import { LIVE_PROXY_PATH, createLiveFetch } from './proxyFetch.mjs';

const target = 'https://api.opensensemap.org/boxes/5b1f4a2b7c9d3e0012f3a4b5';

test('an absolute upstream goes through the published relay', async () => {
  const calls = [];
  const liveFetch = createLiveFetch({
    fetchImpl: async (url, init) => {
      calls.push([url, init?.headers?.accept]);
      return new Response('{"ok":true}', { status: 200 });
    },
  });
  const response = await liveFetch(target, {
    headers: { accept: 'application/json' },
  });
  assert.equal(response.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(
    calls[0][0],
    `${LIVE_PROXY_PATH}?url=${encodeURIComponent(target)}`,
  );
  assert.equal(calls[0][1], 'application/json');
});

test('a missing relay falls back to the upstream and stays direct', async () => {
  const calls = [];
  const liveFetch = createLiveFetch({
    fetchImpl: async (url) => {
      calls.push(url);
      if (url.startsWith(LIVE_PROXY_PATH))
        return new Response('not here', { status: 404 });
      return new Response('{"direct":true}', { status: 200 });
    },
  });
  const first = await liveFetch(target);
  assert.equal(await first.text(), '{"direct":true}');
  const second = await liveFetch(target);
  assert.equal(await second.text(), '{"direct":true}');
  assert.equal(calls.length, 3);
  assert.equal(calls[1], target);
  assert.equal(calls[2], target);
});

test('a same-origin path is never relayed', async () => {
  const calls = [];
  const liveFetch = createLiveFetch({
    fetchImpl: async (url) => {
      calls.push(url);
      return new Response('{}', { status: 200 });
    },
  });
  await liveFetch('/business-snapshot.json');
  assert.deepEqual(calls, ['/business-snapshot.json']);
});

test('a relay error before any decision keeps the direct path', async () => {
  const calls = [];
  const liveFetch = createLiveFetch({
    fetchImpl: async (url) => {
      calls.push(url);
      if (url.startsWith(LIVE_PROXY_PATH)) throw new TypeError('offline');
      return new Response('{"direct":true}', { status: 200 });
    },
  });
  const response = await liveFetch(target);
  assert.equal(await response.text(), '{"direct":true}');
  assert.deepEqual(calls.slice(-1), [target]);
});
