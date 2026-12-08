import assert from 'node:assert/strict';
import test from 'node:test';
import { handle, routes } from './transit.js';

const URL_BASE = 'https://worker.test';

const call = (path, init) => {
  const url = new URL(`${URL_BASE}${path}`);
  return handle(new Request(url, init), url);
};

test('the adapter claims the transit prefix only', async () => {
  assert.deepEqual(routes, ['/api/transit/*']);
  assert.equal(await call('/api/rail/feeds'), null);
  assert.equal(await call('/api/news/feed'), null);
  assert.equal(await call('/'), null);
});

test('the catalog is the registry the app ships, served without upstream', async () => {
  const response = await call('/api/transit/feeds');
  assert.equal(response.status, 200);
  assert.equal(
    response.headers.get('content-type'),
    'application/json; charset=utf-8',
  );
  const body = await response.json();
  assert.ok(Array.isArray(body.feeds));
  assert.ok(body.feeds.length > 0, 'the transit registry names feeds');
  for (const feed of body.feeds) {
    assert.equal(typeof feed.id, 'string');
    assert.ok(feed.id.length > 0);
  }
});

test('a method other than GET is refused by the service', async () => {
  const response = await call('/api/transit/feeds', { method: 'POST' });
  assert.equal(response.status, 405);
});

test('an unknown feed is a 404, not an empty snapshot', async () => {
  const response = await call('/api/transit/vehicles/not-a-feed');
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: 'Unknown transit feed' });
});

test('an unknown route under the prefix is a 404', async () => {
  const response = await call('/api/transit/nope');
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: 'Unknown transit feed' });
});
