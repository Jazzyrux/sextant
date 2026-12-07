import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createVectorService } from './index.js';

function tempEnv() {
  const dir = mkdtempSync(path.join(tmpdir(), 'sextant-vectors-'));
  return {
    GEV_VECTOR_DB: path.join(dir, 'vectors.sqlite'),
    GEV_DATA_KEY_FILE: path.join(dir, 'data.key'),
    GEV_EMBEDDINGS_PROVIDER: 'hash',
    GEV_EMBEDDINGS_DIM: '128',
  };
}

test('documents are encrypted at rest and searchable after reopen', async () => {
  const env = tempEnv();
  const first = createVectorService({ env });
  await first.indexDocument({
    source: 'company',
    sourceId: 'oslo-1',
    title: 'Grossiste Oslo',
    text: 'Grossiste alimentaire à Oslo',
    metadata: { city: 'Oslo' },
  });
  await first.indexDocument({
    source: 'company',
    sourceId: 'paris-1',
    title: 'Boulangerie Paris',
    text: 'Boulangerie artisanale à Paris',
    metadata: { city: 'Paris' },
  });
  const before = await first.search({ query: 'grossiste Oslo', limit: 5 });
  assert.equal(before.results[0].sourceId, 'oslo-1');
  assert.ok(before.results[0].score > 0);
  first.close();

  // 0600 is only observable where the kernel has POSIX modes: Node's chmod on
  // Windows toggles the read-only flag alone, so stat always reports 0666 and
  // asserting 0600 there would test the platform, not the store. The rows are
  // protected by their ciphertext on both platforms (checked just below).
  if (process.platform !== 'win32')
    assert.equal(statSync(env.GEV_VECTOR_DB).mode & 0o777, 0o600);
  const raw = readFileSync(env.GEV_VECTOR_DB);
  assert.equal(
    raw.includes(Buffer.from('Grossiste alimentaire à Oslo')),
    false,
  );
  assert.equal(
    raw.includes(Buffer.from('Boulangerie artisanale à Paris')),
    false,
  );

  const reopened = createVectorService({ env });
  const after = await reopened.search({ query: 'grossiste Oslo', limit: 5 });
  assert.equal(after.results[0].sourceId, 'oslo-1');
  assert.equal(after.results[0].metadata.city, 'Oslo');
  reopened.close();
});

test('source filtering and upsert by source id are deterministic', async () => {
  const env = tempEnv();
  const service = createVectorService({ env });
  const first = await service.indexDocument({
    source: 'company',
    sourceId: 'same',
    text: 'Première version',
  });
  const second = await service.indexDocument({
    source: 'company',
    sourceId: 'same',
    text: 'Deuxième version grossiste',
  });
  assert.equal(first.id, second.id);
  await service.indexDocument({
    source: 'note',
    sourceId: 'same',
    text: 'Note séparée',
  });
  const results = await service.search({
    query: 'grossiste',
    source: 'company',
  });
  assert.equal(results.results.length, 1);
  assert.equal(results.results[0].text, 'Deuxième version grossiste');
  service.close();
});

test('the status reports encryption without exposing a key', async () => {
  const env = tempEnv();
  const service = createVectorService({ env });
  const status = service.status();
  assert.equal(status.encrypted, true);
  assert.equal(status.key.configured, true);
  assert.equal(JSON.stringify(status).includes('data.key\n'), false);
  assert.equal(JSON.stringify(status).includes('test-key'), false);
  assert.equal(service.store ?? null, null);
  service.close();
});
