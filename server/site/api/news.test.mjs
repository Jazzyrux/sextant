import assert from 'node:assert/strict';
import test from 'node:test';
import { createNewsHandler, routes, workerFetch } from './news.js';

const URL_BASE = 'https://worker.test';

/** A handler whose engine records what it was asked and answers a fixed body. */
function stubEngine(body = { hotspots: [], categories: [], windowHours: 24 }) {
  const calls = [];
  return {
    calls,
    engine: {
      async answer(path, params) {
        calls.push([path, [...params]]);
        return { status: 200, body };
      },
    },
  };
}

test('the three read routes are the ones the client sends', () => {
  assert.deepEqual(routes, [
    '/api/news/hotspots',
    '/api/news/feed',
    '/api/news/outline',
  ]);
});

test('a path outside the news routes is not ours', async () => {
  const { engine } = stubEngine();
  const handle = createNewsHandler({ engine });
  assert.equal(
    await handle(
      new Request(`${URL_BASE}/api/news/other`),
      new URL(`${URL_BASE}/api/news/other`),
    ),
    null,
  );
  assert.equal(
    await handle(
      new Request(`${URL_BASE}/api/flights`),
      new URL(`${URL_BASE}/api/flights`),
    ),
    null,
  );
});

test('only GET is answered', async () => {
  const { engine, calls } = stubEngine();
  const handle = createNewsHandler({ engine });
  const url = new URL(`${URL_BASE}/api/news/hotspots`);
  const response = await handle(new Request(url, { method: 'POST' }), url);
  assert.equal(response.status, 405);
  assert.equal(response.headers.get('allow'), 'GET');
  assert.deepEqual(calls, []);
});

test('a query the client never sends is refused before any read', async () => {
  const { engine, calls } = stubEngine();
  const handle = createNewsHandler({ engine });
  // `hotspot` twice: newsQueryAllowed refuses duplicate keys.
  const url = new URL(`${URL_BASE}/api/news/feed?hotspot=worldwide&hotspot=x`);
  const response = await handle(new Request(url), url);
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: 'invalid_news_request' });
  assert.deepEqual(calls, []);

  const unknown = new URL(`${URL_BASE}/api/news/feed?nope=1`);
  assert.equal((await handle(new Request(unknown), unknown)).status, 400);
});

test('an admitted read is relayed with the engine path under the mount', async () => {
  const { engine, calls } = stubEngine({
    hotspots: [{ id: 'worldwide', name: 'Worldwide' }],
  });
  const handle = createNewsHandler({ engine });
  const url = new URL(`${URL_BASE}/api/news/hotspots`);
  const response = await handle(new Request(url), url);
  assert.equal(response.status, 200);
  assert.equal(
    response.headers.get('content-type'),
    'application/json; charset=utf-8',
  );
  assert.deepEqual(await response.json(), {
    hotspots: [{ id: 'worldwide', name: 'Worldwide' }],
  });
  assert.deepEqual(calls, [['/hotspots', []]]);
});

test('the engine receives the query values', async () => {
  const { engine, calls } = stubEngine({ reports: [] });
  const handle = createNewsHandler({ engine });
  const url = new URL(
    `${URL_BASE}/api/news/feed?hotspot=worldwide&limit=20&events=1`,
  );
  const response = await handle(new Request(url), url);
  assert.equal(response.status, 200);
  assert.deepEqual(calls, [
    [
      '/feed',
      [
        ['hotspot', 'worldwide'],
        ['limit', '20'],
        ['events', '1'],
      ],
    ],
  ]);
});

test('an engine failure is a 502, never an empty feed', async () => {
  const handle = createNewsHandler({
    engine: {
      async answer() {
        throw new Error('upstream');
      },
    },
  });
  const url = new URL(`${URL_BASE}/api/news/feed?hotspot=worldwide`);
  const response = await handle(new Request(url), url);
  assert.equal(response.status, 502);
  const body = await response.json();
  // The refusal carries the reason the panel shows instead of a feed, and it
  // never carries reports.
  assert.equal(body.error, 'news_unavailable');
  assert.equal(body.reason, 'upstream');
  assert.equal(body.reports, undefined);
  assert.equal(body.hotspots, undefined);
});

test('the engine status and body pass through unchanged', async () => {
  const handle = createNewsHandler({
    engine: {
      async answer() {
        return { status: 503, body: { error: 'no_key', key: 'worldnewsapi' } };
      },
    },
  });
  const url = new URL(`${URL_BASE}/api/news/feed?at=48.85,2.35`);
  const response = await handle(new Request(url), url);
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), {
    error: 'no_key',
    key: 'worldnewsapi',
  });
});

test("workerFetch turns Node's redirect:'error' into manual and refuses the redirect", async () => {
  const seen = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    seen.push(init?.redirect);
    return new Response(null, {
      status: init?.redirect === 'manual' ? 302 : 200,
      headers: { location: 'https://example.test/elsewhere' },
    });
  };
  try {
    await assert.rejects(() =>
      workerFetch('https://example.test/a', { redirect: 'error' }),
    );
    assert.deepEqual(seen, ['manual']);
  } finally {
    globalThis.fetch = original;
  }
});

test('workerFetch leaves an ordinary request untouched', async () => {
  const seen = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    seen.push(init);
    return new Response('{"ok":true}', { status: 200 });
  };
  try {
    const response = await workerFetch('https://example.test/b');
    assert.equal(response.status, 200);
    assert.deepEqual(seen, [{}]);
  } finally {
    globalThis.fetch = original;
  }
});
