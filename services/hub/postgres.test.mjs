import assert from 'node:assert/strict';
import test from 'node:test';

import { postgresConfig, postgresUrl, toPgPlaceholders } from './postgres.mjs';

test('PostgreSQL placeholders replace ? and leave quoted text alone', () => {
  assert.equal(
    toPgPlaceholders('SELECT * FROM companies WHERE id = ? AND country = ?'),
    'SELECT * FROM companies WHERE id = $1 AND country = $2',
  );
  // A ? inside a literal is data, not a parameter.
  assert.equal(
    toPgPlaceholders("SELECT * FROM companies WHERE name LIKE '%?%' AND id = ?"),
    "SELECT * FROM companies WHERE name LIKE '%?%' AND id = $1",
  );
  // Doubled quotes are an escaped quote, and the string continues.
  assert.equal(
    toPgPlaceholders("SELECT 'l''?x' AS q, ? AS p"),
    "SELECT 'l''?x' AS q, $1 AS p",
  );
  // An identifier in double quotes keeps its ? too.
  assert.equal(toPgPlaceholders('SELECT "we?ird" FROM companies WHERE id = ?'), 'SELECT "we?ird" FROM companies WHERE id = $1');
});

test('the connection string comes from url, then urlEnv, then HUB_POSTGRES_URL', () => {
  const env = { HUB_POSTGRES_URL: 'postgres://env-host/db', PG_MIGRATED: 'postgres://named/db' };
  assert.equal(
    postgresUrl({ url: 'postgres://explicit/db', urlEnv: 'PG_MIGRATED' }, env),
    'postgres://explicit/db',
  );
  assert.equal(postgresUrl({ urlEnv: 'PG_MIGRATED' }, env), 'postgres://named/db');
  assert.equal(postgresUrl({}, env), 'postgres://env-host/db');
  assert.equal(postgresUrl({ urlEnv: 'ABSENT' }, {}), null);
});

test('an absent or non-PostgreSQL URL is refused instead of guessed', () => {
  assert.throws(() => postgresConfig({ id: 'business-pg' }, {}), /URL PostgreSQL absente/);
  assert.throws(
    () => postgresConfig({ id: 'business-pg', url: 'mysql://host/db' }, {}),
    /URL PostgreSQL invalide/,
  );
  const config = postgresConfig({ id: 'business-pg', url: 'postgres://host/db', max: 2 }, {});
  assert.equal(config.max, 2);
  assert.equal(config.timeoutMs, 60_000);
});
