import test from 'node:test';
import assert from 'node:assert/strict';
import { probeMysql } from './mysql.js';

test('MySQL parses the URI, runs one read, and always closes', async () => {
  const seen = [];
  let options;
  const fake = {
    async query(sql) {
      seen.push(sql);
      return [[{ ok: 1 }]];
    },
    async end() {
      seen.push('end');
    },
  };
  const result = await probeMysql(
    { MYSQL_URL: 'mysql://reader:secret@db.example:3307/app' },
    {
      createConnection: async (value) => {
        options = value;
        seen.push('connect');
        return fake;
      },
    },
  );
  assert.equal(result.ok, true);
  assert.deepEqual(seen, ['connect', 'SELECT 1', 'end']);
  assert.deepEqual(options, {
    host: 'db.example',
    port: 3307,
    user: 'reader',
    password: 'secret',
    database: 'app',
    connectTimeout: 8000,
  });
  assert.equal(JSON.stringify(result).includes('secret'), false);
});

test('MySQL failure is redacted and still closes', async () => {
  let ended = false;
  const fake = {
    async query() {
      throw new Error('token=abc123 mysql://reader:abc123@db.example/app');
    },
    async end() {
      ended = true;
    },
  };
  const result = await probeMysql(
    { MYSQL_URL: 'mysql://reader:abc123@db.example/app' },
    { createConnection: async () => fake },
  );
  assert.equal(result.ok, false);
  assert.equal(result.status, 0);
  assert.equal(ended, true);
  assert.equal(JSON.stringify(result).includes('abc123'), false);
});

test('MySQL refuses a missing or non-MySQL URL without connecting', async () => {
  let connected = 0;
  const result = await probeMysql(
    { MYSQL_URL: 'postgres://db.example/app' },
    {
      createConnection: async () => {
        connected += 1;
        return {};
      },
    },
  );
  assert.equal(result.ok, false);
  assert.equal(connected, 0);
});
