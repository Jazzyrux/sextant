import assert from 'node:assert/strict';
import test from 'node:test';
import {
  decodeCompanyRow,
  toPostgresSql,
  writeStoreKind,
} from './pgStore.mjs';

test('the agents dialect turns ? into $n, and leaves native SQL alone', () => {
  assert.equal(
    toPostgresSql('SELECT * FROM companies WHERE source = ? AND id = ?', 2),
    'SELECT * FROM companies WHERE source = $1 AND id = $2',
  );
  // A query already written for PostgreSQL is passed through: the cleanup path
  // and any hand-written query must not be rewritten twice.
  assert.equal(
    toPostgresSql('DELETE FROM companies WHERE id = ANY($1::text[])', 1),
    'DELETE FROM companies WHERE id = ANY($1::text[])',
  );
  // A mismatch between placeholders and values is a bug, not a silent query.
  assert.throws(() => toPostgresSql('SELECT ?', 3), /1 paramètre/);
});

test('a book row decodes to the camelCase shape the agents read', () => {
  const row = {
    id: 'brreg:1',
    source: 'brreg',
    source_id: '999000001',
    enrich_state: 'pending',
    enrich_attempts: '2',
    field_sources: '{"name":"brreg"}',
    evidence: '{"registry":"Enhetsregisteret"}',
  };
  const decoded = decodeCompanyRow(row);
  assert.equal(decoded.sourceId, '999000001');
  assert.equal(decoded.enrichState, 'pending');
  assert.equal(decoded.enrichAttempts, '2');
  assert.deepEqual(decoded.fieldSources, { name: 'brreg' });
  assert.deepEqual(decoded.evidence, { registry: 'Enhetsregisteret' });
  assert.equal(decoded.id, 'brreg:1');
});

test('PostgreSQL is the default writer as soon as its URL is configured', () => {
  assert.equal(writeStoreKind({}), 'sqlite');
  assert.equal(writeStoreKind({ HUB_POSTGRES_URL: 'postgres://x/y' }), 'postgres');
  assert.equal(writeStoreKind({ GEV_WRITE_DB_URL: 'postgres://x/y' }), 'postgres');
  // A per-book work script still opts out explicitly.
  assert.equal(
    writeStoreKind({ GEV_WRITE_STORE: 'sqlite', HUB_POSTGRES_URL: 'postgres://x/y' }),
    'sqlite',
  );
});
