import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmbedder, hashEmbedding, tokenize } from './embeddings.js';

test('tokenization normalizes accents and keeps words and numbers', () => {
  assert.deepEqual(tokenize('Grossiste DÉMO à Oslo 2026'), [
    'grossiste',
    'demo',
    'a',
    'oslo',
    '2026',
  ]);
});

test('hash embeddings are deterministic, normalized and dimension-aware', () => {
  const first = hashEmbedding('grossiste alimentaire Oslo', {
    dimensions: 128,
  });
  const second = hashEmbedding('grossiste alimentaire Oslo', {
    dimensions: 128,
  });
  assert.deepEqual(first, second);
  assert.equal(first.length, 128);
  assert.ok(Math.abs(Math.hypot(...first) - 1) < 1e-9);
  assert.notDeepEqual(
    first,
    hashEmbedding('boulangerie Paris', { dimensions: 128 }),
  );
});

test('the hash provider declares itself lexical and offline', () => {
  const embedder = createEmbedder({ env: {} });
  const status = embedder.describe();
  assert.equal(status.provider, 'hash');
  assert.equal(status.semantic, false);
  assert.equal(status.offline, true);
  assert.equal(status.configured, true);
});

test('the OpenAI provider sends the key only in the request header', async () => {
  const calls = [];
  const embedder = createEmbedder({
    env: {
      GEV_EMBEDDINGS_PROVIDER: 'openai',
      GEV_EMBEDDINGS_API_KEY: 'test-key',
      GEV_EMBEDDINGS_MODEL: 'test-embedding',
      GEV_EMBEDDINGS_BASE_URL: 'https://embeddings.example/v1',
    },
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ data: [{ embedding: [3, 4] }] }),
      };
    },
  });
  const vector = await embedder.embed('Oslo');
  assert.deepEqual(vector, [0.6, 0.8]);
  assert.equal(calls[0].url, 'https://embeddings.example/v1/embeddings');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer test-key');
  assert.equal(JSON.parse(calls[0].options.body).model, 'test-embedding');
});

test('the OpenAI provider refuses to run without a key', async () => {
  const embedder = createEmbedder({
    env: {
      GEV_EMBEDDINGS_PROVIDER: 'openai',
      GEV_EMBEDDINGS_API_KEY: '',
      OPENAI_API_KEY: '',
    },
  });
  await assert.rejects(
    () => embedder.embed('Oslo'),
    (error) => error.code === 'EMBEDDINGS_NOT_CONFIGURED',
  );
});
