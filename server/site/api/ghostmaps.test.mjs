import test from 'node:test';
import assert from 'node:assert/strict';

import { handle, resetForTests } from './ghostmaps.js';

const SHA = 'a'.repeat(40);
const KMZ = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]);
const PRODUCT_PATH =
  'ArcGIS Data for ATAK (KMZs)/Common Intelligence Picture/Master Database/Common_Intelligence_Picture_December_01_2026.kmz';

const REFS = `001e# service=git-upload-pack\n0000\n003f${SHA} refs/heads/main\0multi_ack thin-pack\n0000\n`;

function tree() {
  return {
    truncated: false,
    tree: [
      { path: PRODUCT_PATH, type: 'blob', sha: 'b'.repeat(40), size: 2048 },
    ],
  };
}

function mockFetch(routes) {
  const calls = [];
  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.url;
    calls.push({ url, init });
    for (const [pattern, reply] of routes) {
      if (url.includes(pattern)) return reply(url, init);
    }
    return new Response('not found', { status: 404 });
  };
  return calls;
}

const okJson = (value) =>
  new Response(JSON.stringify(value), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });

const standardRoutes = () => [
  ['info/refs', () => new Response(REFS, { status: 200 })],
  ['/git/trees/', () => okJson(tree())],
  [
    '/commits/',
    () =>
      okJson({
        commit: {
          committer: { date: '2026-12-01T10:00:00Z' },
          message: 'drop',
        },
      }),
  ],
  ['raw.githubusercontent.com', () => new Response(KMZ, { status: 200 })],
];

test.beforeEach(() => resetForTests());

test('the catalog is built from the real repository head and tree', async () => {
  const calls = mockFetch(standardRoutes());
  const url = new URL('https://site.test/api/ghostmaps/catalog');
  const response = await handle(new Request(url), url, {});
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.commit, SHA);
  assert.equal(body.branch, 'main');
  assert.equal(body.committedAt, Date.parse('2026-12-01T10:00:00Z'));
  assert.equal(body.message, 'drop');
  assert.equal(body.products.length, 1);
  assert.equal(body.products[0].id, 'cip');
  assert.equal(body.products[0].version, 'b'.repeat(40));
  assert.ok(calls.some((call) => call.url.includes('info/refs')));
});

test('a file is relayed as KMZ, pinned to the commit', async () => {
  mockFetch(standardRoutes());
  const catalogUrl = new URL('https://site.test/api/ghostmaps/catalog');
  await handle(new Request(catalogUrl), catalogUrl, {});
  const url = new URL(
    `https://site.test/api/ghostmaps/file/cip?v=${'b'.repeat(40)}`,
  );
  const response = await handle(new Request(url), url, {});
  assert.equal(response.status, 200);
  assert.equal(
    response.headers.get('content-type'),
    'application/vnd.google-earth.kmz',
  );
  assert.equal(response.headers.get('x-ghostmaps-version'), 'b'.repeat(40));
  assert.equal(
    response.headers.get('cache-control'),
    'private, max-age=31536000, immutable',
  );
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), KMZ);
});

test('an unreachable repository is a 502 with its reason, never an empty catalog', async () => {
  mockFetch([['info/refs', () => new Response('nope', { status: 503 })]]);
  const url = new URL('https://site.test/api/ghostmaps/catalog');
  const response = await handle(new Request(url), url, {});
  assert.equal(response.status, 502);
  const body = await response.json();
  assert.equal(body.error, 'ghostmaps_unavailable');
  assert.match(body.reason, /HTTP 503/);
  assert.equal(body.products, undefined);
});

test('an unknown product and an unknown path are 404, other methods 405', async () => {
  const calls = mockFetch(standardRoutes());
  const catalogUrl = new URL('https://site.test/api/ghostmaps/catalog');
  await handle(new Request(catalogUrl), catalogUrl, {});

  const missing = new URL('https://site.test/api/ghostmaps/file/nope');
  assert.equal((await handle(new Request(missing), missing, {})).status, 404);

  const unknown = new URL('https://site.test/api/ghostmaps/elsewhere');
  assert.equal((await handle(new Request(unknown), unknown, {})).status, 404);

  const before = calls.length;
  const post = new URL('https://site.test/api/ghostmaps/catalog');
  const posted = await handle(new Request(post, { method: 'POST' }), post, {});
  assert.equal(posted.status, 405);
  assert.equal(posted.headers.get('allow'), 'GET');
  // A refused method costs no upstream call.
  assert.equal(calls.length, before);
});

test('a route outside the prefix is not this handler', async () => {
  const url = new URL('https://site.test/api/celestrak');
  assert.equal(await handle(new Request(url), url, {}), null);
});

test('the events stream opens with the catalog event', async () => {
  mockFetch(standardRoutes());
  const url = new URL('https://site.test/api/ghostmaps/events');
  const response = await handle(new Request(url), url, {});
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'text/event-stream');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  // The first read is the retry line; the catalogue arrives in the next chunk.
  while (!text.includes('event: catalog') && text.length < 4096) {
    const { value, done } = await reader.read();
    if (done) break;
    text += decoder.decode(value);
  }
  assert.match(text, /retry: 5000/);
  assert.match(text, /event: catalog/);
  assert.match(text, /"branch":"main"/);
  await reader.cancel();
});

test('a cold isolate keeps serving the last catalogue from the edge cache', async () => {
  resetForTests();
  const saved = {
    commit: SHA,
    committedAt: Date.parse('2026-12-01T10:00:00Z'),
    message: 'drop',
    products: [
      {
        id: 'cip',
        title: 'Common Intelligence Picture',
        defaultOn: true,
        path: PRODUCT_PATH,
        fileName: 'Common_Intelligence_Picture_December_01_2026.kmz',
        fileTitle: 'Common Intelligence Picture',
        version: 'b'.repeat(40),
        size: 2048,
        dateMs: Date.parse('2026-12-01T00:00:00Z'),
      },
    ],
    changedAt: Number(globalThis.Date.now()),
    checkedAt: Number(globalThis.Date.now()),
  };
  const original = globalThis.caches;
  globalThis.caches = {
    default: {
      match: async () => new Response(JSON.stringify(saved), { status: 200 }),
      put: async () => {},
    },
  };
  // GitHub's REST API answers 403 from a shared Worker address: the snapshot is
  // what keeps the catalogue, and therefore the layer, alive.
  mockFetch([['info/refs', () => new Response('forbidden', { status: 403 })]]);
  try {
    const url = new URL('https://site.example/api/ghostmaps/catalog');
    const response = await handle(new Request(url), url, {});
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.products.length, 1);
    assert.equal(body.products[0].id, 'cip');
    assert.equal(body.commit, SHA);
  } finally {
    globalThis.caches = original;
    resetForTests();
  }
});

test('a rate-limited GitHub tree falls back to the keyless mirror listing', async () => {
  resetForTests();
  mockFetch([
    ['info/refs', () => new Response(REFS, { status: 200 })],
    ['/git/trees/', () => new Response('rate limited', { status: 403 })],
    [
      'ungh.cc',
      () =>
        okJson({
          meta: { sha: SHA },
          files: [
            {
              path: PRODUCT_PATH,
              mode: '100644',
              sha: 'c'.repeat(40),
              size: 4096,
            },
          ],
        }),
    ],
  ]);
  const url = new URL('https://site.example/api/ghostmaps/catalog');
  const response = await handle(new Request(url), url, {});
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.products.length, 1);
  assert.equal(body.products[0].id, 'cip');
  assert.equal(body.products[0].size, 4096);
  assert.equal(body.error, null);
});
