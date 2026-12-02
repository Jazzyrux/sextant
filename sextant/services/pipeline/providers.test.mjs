import assert from 'node:assert/strict';
import test from 'node:test';

import {
  PROVIDER_SOURCES,
  providerDescriptors,
  providerForPrefix,
  providerPath,
} from './providers.mjs';

test('the provider registry is explicit, unique and excludes secrets', () => {
  const ids = PROVIDER_SOURCES.map((source) => source.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.includes('news'));
  assert.ok(ids.includes('intel'));
  assert.ok(ids.includes('local-receivers'));
  for (const forbidden of [
    'pipeline',
    'setup',
    'billing',
    'ai',
    'openai',
    'admin',
  ])
    assert.equal(ids.includes(forbidden), false, forbidden);
  for (const source of PROVIDER_SOURCES) {
    assert.match(source.root, /^\/api\/[a-z-]+$/);
    assert.ok(['sextant', 'starnet'].includes(source.transport));
  }
});

test('a provider path cannot leave its declared root', () => {
  const source = providerForPrefix('news');
  assert.equal(providerPath(source, '/feed'), '/api/news/feed');
  assert.equal(providerPath(source, ''), '/api/news');
  assert.throws(() => providerPath(source, '../admin'), /invalide/);
  assert.throws(() => providerPath(source, '/../../secret'), /invalide/);
  assert.throws(() => providerPath(source, '/%2e%2e/admin'), /invalide/);
  assert.equal(
    providerPath(
      providerForPrefix('gbfs'),
      '/https%3A%2F%2Fexample.test%2Fgbfs.json',
    ),
    '/api/gbfs/https%3A%2F%2Fexample.test%2Fgbfs.json',
  );
  assert.throws(() => providerPath(null), /inconnu/);
  assert.equal(providerForPrefix('setup'), null);
  assert.equal(providerForPrefix('admin'), null);
});

test('provider descriptors expose the gateway endpoint, not the upstream', () => {
  const descriptors = providerDescriptors();
  assert.equal(descriptors.length, PROVIDER_SOURCES.length);
  const news = descriptors.find((row) => row.id === 'news');
  assert.equal(news.endpoint, '/api/pipeline/provider/news');
  assert.equal(news.operations.includes('read'), true);
  assert.equal(Object.hasOwn(news, 'root'), false);
});
