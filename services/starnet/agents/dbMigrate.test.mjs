import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

import {
  createTableSql,
  migrateSqliteToPostgres,
  postgresType,
  quoteIdent,
} from './dbMigrate.mjs';

/** A `pg` client stand-in: it records SQL and keeps a row count per table. */
function fakeClient({ lie = null } = {}) {
  const counts = new Map();
  return {
    queries: [],
    counts,
    async query(textOrConfig, values = []) {
      // `pg` accepts both `query(sql, values)` and `query({ text, values })`.
      const text = typeof textOrConfig === 'string' ? textOrConfig : textOrConfig.text;
      const params =
        typeof textOrConfig === 'string' ? values : textOrConfig.values || [];
      this.queries.push({ text, values: params });
      const created = /^CREATE TABLE IF NOT EXISTS "public"\."([^"]+)"/.exec(text);
      if (created) {
        if (!counts.has(created[1])) counts.set(created[1], 0);
        return { rows: [] };
      }
      const inserted = /^INSERT INTO "public"\."([^"]+)"/.exec(text);
      if (inserted) {
        const tuples = text.split('), (').length;
        counts.set(inserted[1], (counts.get(inserted[1]) || 0) + tuples);
        void params;
        return { rows: [] };
      }
      const counting = /^SELECT count\(\*\)::int AS n FROM "public"\."([^"]+)"/.exec(text);
      if (counting) {
        const table = counting[1];
        const value = lie && table === lie.table ? lie.value : counts.get(table) || 0;
        return { rows: [{ n: value }] };
      }
      throw new Error(`requête inattendue : ${text}`);
    },
  };
}

function book(t, { rows = 3 } = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'sextant-migrate-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const file = join(directory, 'business.sqlite');
  const db = new DatabaseSync(file);
  db.exec(`
    CREATE TABLE companies (id INTEGER PRIMARY KEY, name TEXT, revenue REAL, code NUMERIC, raw BLOB);
    CREATE INDEX companies_name ON companies (name);
    CREATE TABLE companies_fts_content (id INTEGER PRIMARY KEY, c0 TEXT);
  `);
  const insert = db.prepare(
    'INSERT INTO companies (id, name, revenue, code, raw) VALUES (?, ?, ?, ?, ?)',
  );
  for (let index = 0; index < rows; index += 1)
    insert.run(index + 1, index === 0 ? null : `Société ${index}`, index * 1.5, '12.50', Buffer.from('x'));
  insert.run(rows + 1, 'Sans code', 0, null, null);
  db.close();
  return { file, rows: rows + 1 };
}

test('SQLite declared types map to a PostgreSQL type that can hold them', () => {
  assert.equal(postgresType('INTEGER'), 'bigint');
  assert.equal(postgresType('bigint'), 'bigint');
  assert.equal(postgresType('REAL'), 'double precision');
  assert.equal(postgresType('DOUBLE'), 'double precision');
  assert.equal(postgresType('NUMERIC(10,2)'), 'numeric');
  assert.equal(postgresType('BLOB'), 'bytea');
  assert.equal(postgresType('BOOLEAN'), 'boolean');
  assert.equal(postgresType('TEXT'), 'text');
  assert.equal(postgresType(''), 'text');
  assert.equal(postgresType(null), 'text');
});

test('identifiers are quoted, and anything that is not a plain name is refused', () => {
  assert.equal(quoteIdent('companies'), '"companies"');
  assert.throws(() => quoteIdent('companies; drop table x'), /identifiant refusé/);
  assert.throws(() => quoteIdent(''), /identifiant refusé/);
});

test('CREATE TABLE keeps the single-column primary key and the mapped types', () => {
  const sql = createTableSql({
    table: 'companies',
    columns: [
      { name: 'id', type: 'INTEGER', pk: 1 },
      { name: 'name', type: 'TEXT', pk: 0 },
      { name: 'revenue', type: 'REAL', pk: 0 },
    ],
  });
  assert.equal(
    sql,
    'CREATE TABLE IF NOT EXISTS "public"."companies" ("id" bigint PRIMARY KEY, "name" text, "revenue" double precision)',
  );
});

test('a whole SQLite file is copied table by table and verified by count', async (t) => {
  const { file, rows } = book(t);
  const client = fakeClient();
  const report = await migrateSqliteToPostgres({ from: file, client, batchSize: 2 });

  assert.equal(report.dryRun, false);
  assert.deepEqual(report.mismatches, []);
  const companies = report.tables.find((table) => table.name === 'companies');
  assert.equal(companies.rows, rows);
  assert.equal(companies.pgRows, rows);
  assert.equal(companies.sqliteRows, rows);
  assert.equal(companies.ok, true);
  // Internal FTS tables are not migrated as data.
  assert.equal(report.tables.some((table) => table.name === 'companies_fts_content'), false);

  const create = client.queries.find((query) => /^CREATE TABLE/.test(query.text));
  assert.match(create.text, /"id" bigint PRIMARY KEY/);
  const inserts = client.queries.filter((query) => /^INSERT INTO/.test(query.text));
  assert.equal(inserts.length, 2); // batchSize 2 over 3 rows, then the rest
  assert.equal(inserts[0].values.length, 10);
  // A NULL stays a NULL: it is not turned into an empty string or a zero.
  assert.equal(inserts[0].values[1], null);
});

test('a dry run reads the book and creates nothing', async (t) => {
  const { file, rows } = book(t);
  const client = fakeClient();
  const report = await migrateSqliteToPostgres({ from: file, client, dryRun: true });
  assert.equal(report.dryRun, true);
  assert.equal(report.tables.find((table) => table.name === 'companies').rows, rows);
  assert.equal(client.queries.length, 0);
  assert.deepEqual(report.mismatches, []);
});

test('a count that does not match is reported as a mismatch', async (t) => {
  const { file } = book(t);
  const client = fakeClient({ lie: { table: 'companies', value: 1 } });
  const report = await migrateSqliteToPostgres({ from: file, client });
  assert.deepEqual(report.mismatches, ['companies']);
  const companies = report.tables.find((table) => table.name === 'companies');
  assert.equal(companies.ok, false);
  assert.equal(companies.pgRows, 1);
});

test('--only restricts the copy to the named table', async (t) => {
  const { file } = book(t);
  const client = fakeClient();
  const report = await migrateSqliteToPostgres({
    from: file,
    client,
    only: ['companies'],
  });
  assert.deepEqual(
    report.tables.map((table) => table.name),
    ['companies'],
  );
});
