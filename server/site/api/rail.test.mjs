import assert from 'node:assert/strict';
import test from 'node:test';
import { handle, routes } from './rail.js';

const URL_BASE = 'https://worker.test';

const call = (path, init) => {
  const url = new URL(`${URL_BASE}${path}`);
  return handle(new Request(url, init), url);
};

test('the adapter claims the rail prefix only', async () => {
  assert.deepEqual(routes, ['/api/rail/*']);
  assert.equal(await call('/api/transit/feeds'), null);
  assert.equal(await call('/'), null);
});

test('the catalog lists the registry without a schedule pack', async () => {
  const response = await call('/api/rail/feeds');
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.ok(Array.isArray(body.feeds));
  for (const feed of body.feeds) {
    assert.equal(typeof feed.id, 'string');
    assert.ok(feed.id.length > 0);
  }
});

test('only GET reaches the service', async () => {
  const response = await call('/api/rail/feeds', { method: 'POST' });
  assert.equal(response.status, 405);
  assert.equal(response.headers.get('allow'), 'GET');
});

test('an unknown feed is a 404', async () => {
  const response = await call('/api/rail/trains/not-a-feed');
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: 'Unknown rail feed' });
});

test('a pack the static origin does not build is reported, not invented', async () => {
  const feeds = await (await call('/api/rail/feeds')).json();
  const feed = feeds.feeds[0];
  assert.ok(feed, 'a feed to ask a pack for');
  const response = await call(`/api/rail/paths/${feed.id}`);
  assert.notEqual(response.status, 200);
  const body = await response.json();
  assert.equal(typeof body.error, 'string');
});
