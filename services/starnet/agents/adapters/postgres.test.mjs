import test from 'node:test';
import assert from 'node:assert/strict';
import { probePostgres } from './postgres.js';

test('PostgreSQL connects, runs one read, and always closes', async () => {
  const seen = [];
  class FakeClient {
    constructor(options) {
      this.options = options;
    }
    async connect() {
      seen.push('connect');
    }
    async query(sql) {
      seen.push(sql);
      return { rows: [{ '?column?': 1 }] };
    }
    async end() {
      seen.push('end');
    }
  }
  const result = await probePostgres(
    { POSTGRES_URL: 'postgres://reader:secret@db.example/app' },
    { Client: FakeClient },
  );
  assert.equal(result.ok, true);
  assert.equal(result.status, 200);
  assert.deepEqual(seen, ['connect', 'SELECT 1', 'end']);
  assert.equal(JSON.stringify(result).includes('secret'), false);
});

test('PostgreSQL failure is bounded, closed, and redacts the DSN', async () => {
  let ended = false;
  class FailingClient {
    async connect() {
      throw new Error(
        'password=super-secret postgres://reader:super-secret@db.example/app',
      );
    }
    async end() {
      ended = true;
    }
  }
  const result = await probePostgres(
    { POSTGRES_URL: 'postgres://reader:super-secret@db.example/app' },
    { Client: FailingClient },
  );
  assert.equal(result.ok, false);
  assert.equal(result.status, 0);
  assert.equal(ended, true);
  assert.equal(JSON.stringify(result).includes('super-secret'), false);
});

test('PostgreSQL refuses a missing or non-postgres URL without connecting', async () => {
  let constructed = 0;
  class Forbidden {
    constructor() {
      constructed += 1;
    }
  }
  const missing = await probePostgres({}, { Client: Forbidden });
  const wrong = await probePostgres(
    { POSTGRES_URL: 'https://db.example/app' },
    { Client: Forbidden },
  );
  assert.equal(missing.ok, false);
  assert.equal(wrong.ok, false);
  assert.equal(constructed, 0);
});
