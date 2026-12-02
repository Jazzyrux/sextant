import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

import {
  coerceValue,
  createTableSql,
  migrateSqliteToPostgres,
  postgresType,
  quoteIdent,
  serialColumnOf,
} from './dbMigrate.mjs';

/** A `pg` client stand-in: it records SQL and keeps a row count per table. */
function fakeClient({ lie = null, failTable = null, insertRowCount = null, existing = [] } = {}) {
  const counts = new Map();
  const maxIds = new Map();
  const truncates = [];
  const client = {
    queries: [],
    counts,
    truncates,
    drops: [],
    async query(textOrConfig, values = []) {
      // `pg` accepts both `query(sql, values)` and `query({ text, values })`.
      const text = typeof textOrConfig === 'string' ? textOrConfig : textOrConfig.text;
      const params =
        typeof textOrConfig === 'string' ? values : textOrConfig.values || [];
      client.queries.push({ text, values: params });
      const trimmed = text.trim();
      if (/^(BEGIN|COMMIT|ROLLBACK)$/.test(trimmed)) return { rows: [] };

      const dropped = /^DROP TABLE IF EXISTS "public"\."([^"]+)"/.exec(text);
      if (dropped) {
        counts.delete(dropped[1]);
        maxIds.delete(dropped[1]);
        client.drops.push(dropped[1]);
        return { rows: [] };
      }
      if (text.startsWith('SELECT to_regclass(')) {
        const name = String(params[0]).split('.')[1];
        return { rows: [{ oid: existing.includes(name) ? name : null }] };
      }
      const truncated = /^TRUNCATE TABLE "public"\."([^"]+)"/.exec(text);
      if (truncated) {
        counts.set(truncated[1], 0);
        maxIds.delete(truncated[1]);
        truncates.push(truncated[1]);
        return { rows: [] };
      }
      const created = /^CREATE TABLE IF NOT EXISTS "public"\."([^"]+)"/.exec(text);
      if (created) {
        if (!counts.has(created[1])) counts.set(created[1], 0);
        return { rows: [] };
      }
      const inserted = /^INSERT INTO "public"\."([^"]+)"/.exec(text);
      if (inserted) {
        if (failTable && inserted[1] === failTable) throw new Error('boom');
        const tuples = text.split('), (').length;
        if (insertRowCount !== 0)
          counts.set(inserted[1], (counts.get(inserted[1]) || 0) + tuples);
        // First column of every tuple is the id: remember the highest one.
        const width = params.length / tuples;
        for (let index = 0; index < tuples; index += 1) {
          const id = Number(params[index * width]);
          if (Number.isFinite(id))
            maxIds.set(inserted[1], Math.max(maxIds.get(inserted[1]) || 0, id));
        }
        return { rows: [], rowCount: insertRowCount ?? tuples };
      }
      if (text.startsWith('SELECT pg_get_serial_sequence')) {
        const table = String(params[0]).split('.')[1];
        const column = params[1];
        return { rows: [{ seq: `"public"."${table}_${column}_seq"` }] };
      }
      const maxed = /^SELECT max\("([^"]+)"\)::bigint AS m FROM "public"\."([^"]+)"/.exec(text);
      if (maxed) return { rows: [{ m: maxIds.get(maxed[2]) ?? null }] };
      if (text.startsWith('SELECT setval(')) {
        client.setval = { sequence: params[0], value: params[1], called: text.includes('true') };
        return { rows: [{ setval: true }] };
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
  return client;
}

function book(t, { rows = 3, autoincrement = false } = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'sextant-migrate-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const file = join(directory, 'business.sqlite');
  const db = new DatabaseSync(file);
  db.exec(`
    CREATE TABLE companies (id INTEGER PRIMARY KEY, name TEXT, revenue REAL, code NUMERIC, raw BLOB);
    CREATE INDEX companies_name ON companies (name);
    CREATE TABLE companies_fts_content (id INTEGER PRIMARY KEY, c0 TEXT);
    CREATE TABLE keyless_events (kind TEXT, at INTEGER);
    INSERT INTO keyless_events (kind, at) VALUES ('load', 1), ('promote', 2), ('promote', 2);
  `);
  if (autoincrement)
    db.exec('CREATE TABLE agent_log (id INTEGER PRIMARY KEY AUTOINCREMENT, message TEXT)');
  const insert = db.prepare(
    'INSERT INTO companies (id, name, revenue, code, raw) VALUES (?, ?, ?, ?, ?)',
  );
  for (let index = 0; index < rows; index += 1)
    insert.run(index + 1, index === 0 ? null : `Société ${index}`, index * 1.5, '12.50', Buffer.from('x'));
  insert.run(rows + 1, 'Sans code', 0, null, null);
  if (autoincrement) {
    const log = db.prepare('INSERT INTO agent_log (message) VALUES (?)');
    for (let index = 0; index < 3; index += 1) log.run(`ligne ${index}`);
  }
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

test('a dynamically typed SQLite value becomes something PostgreSQL stores', () => {
  assert.equal(coerceValue('', 'bigint'), null);
  assert.equal(coerceValue('   ', 'numeric'), null);
  assert.equal(coerceValue('NaN', 'double precision'), null);
  assert.equal(coerceValue('12.50', 'numeric'), '12.50');
  assert.equal(coerceValue(1, 'boolean'), true);
  assert.equal(coerceValue(0, 'boolean'), false);
  assert.equal(coerceValue('t', 'boolean'), true);
  assert.equal(coerceValue(undefined, 'text'), null);
  assert.deepEqual(coerceValue('abc', 'bytea'), Buffer.from('abc'));
});

test('an AUTOINCREMENT table becomes bigserial so the app can still insert', (t) => {
  const { file } = book(t, { autoincrement: true });
  const db = new DatabaseSync(file, { readOnly: true });
  const columns = db.prepare('PRAGMA table_info(agent_log)').all();
  assert.equal(serialColumnOf(db, 'agent_log', columns), 'id');
  assert.equal(serialColumnOf(db, 'companies', db.prepare('PRAGMA table_info(companies)').all()), null);
  db.close();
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
  assert.equal(report.tables.some((table) => table.name === 'companies_fts_content'), false);

  const create = client.queries.find((query) => /^CREATE TABLE/.test(query.text));
  assert.match(create.text, /"id" bigint PRIMARY KEY/);
  const inserts = client.queries.filter((query) =>
    /^INSERT INTO "public"\."companies"/.test(query.text),
  );
  assert.equal(inserts.length, 2);
  assert.equal(inserts[0].values.length, 10);
  assert.equal(inserts[0].values[1], null);
  // The copy runs inside one transaction per table.
  assert.ok(client.queries.some((query) => query.text === 'BEGIN'));
  assert.ok(client.queries.some((query) => query.text === 'COMMIT'));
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
  assert.equal(report.tables.find((table) => table.name === 'companies').ok, false);
});

test('--reset empties the destination first, so a target holding another book matches', async (t) => {
  const { file, rows } = book(t);
  const client = fakeClient();
  // A previous migration of another book left two extra rows behind.
  client.counts.set('companies', rows + 2);
  const report = await migrateSqliteToPostgres({ from: file, client, reset: true });
  assert.deepEqual(client.truncates, ['companies', 'keyless_events']);
  assert.deepEqual(report.mismatches, []);
  assert.equal(report.tables.find((table) => table.name === 'companies').pgRows, rows);
});

test('the sequence of a bigserial column is moved past the copied ids', async (t) => {
  const { file } = book(t, { autoincrement: true });
  const client = fakeClient();
  const report = await migrateSqliteToPostgres({ from: file, client });
  const log = report.tables.find((table) => table.name === 'agent_log');
  assert.equal(log.serial, 'id');
  assert.equal(log.ok, true);
  assert.equal(client.setval.value, 3);
  assert.equal(client.setval.called, true);
});

test('a second run inserts nothing and still matches the source', async (t) => {
  const { file, rows } = book(t);
  const client = fakeClient({ insertRowCount: 0 });
  client.counts.set('companies', rows); // already migrated, nothing new written
  client.counts.set('keyless_events', 3);
  const report = await migrateSqliteToPostgres({ from: file, client });
  const companies = report.tables.find((table) => table.name === 'companies');
  assert.equal(companies.rows, rows);
  assert.equal(companies.inserted, 0);
  assert.equal(companies.ok, true);
  assert.deepEqual(report.mismatches, []);
});

test('a keyless table receives a synthetic __rowid key, so a re-run cannot duplicate it', async (t) => {
  const { file } = book(t);
  const client = fakeClient();
  const report = await migrateSqliteToPostgres({
    from: file,
    client,
    only: ['keyless_events'],
  });
  const events = report.tables.find((table) => table.name === 'keyless_events');
  assert.equal(events.rowid, '__rowid');
  assert.equal(events.rows, 3);
  assert.equal(events.ok, true);
  const create = client.queries.find((query) => /^CREATE TABLE/.test(query.text));
  assert.match(create.text, /"__rowid" bigint PRIMARY KEY/);
  const insert = client.queries.find((query) => /^INSERT INTO/.test(query.text));
  assert.match(insert.text, /"__rowid", "kind", "at"/);
  // The SQLite rowid is copied as is: duplicates in the source stay distinct.
  assert.deepEqual(
    [insert.values[0], insert.values[3], insert.values[6]],
    [1, 2, 3],
  );
});

test('UNLOGGED and a tablespace are part of the target DDL', () => {
  const sql = createTableSql({
    table: 'companies',
    columns: [{ name: 'id', type: 'TEXT', pk: 1 }],
    unlogged: true,
    tablespace: 'gros_volume',
  });
  assert.equal(
    sql,
    'CREATE UNLOGGED TABLE IF NOT EXISTS "public"."companies" ("id" text PRIMARY KEY) TABLESPACE "gros_volume"',
  );
});

test('a table already holding the source count is skipped, not recopied', async (t) => {
  const { file, rows } = book(t);
  const client = fakeClient({ existing: ['companies'] });
  client.counts.set('companies', rows);
  const report = await migrateSqliteToPostgres({ from: file, client, only: ['companies'] });
  const companies = report.tables[0];
  assert.equal(companies.skipped, 'déjà complète');
  assert.equal(companies.inserted, 0);
  assert.equal(companies.ok, true);
  assert.equal(client.queries.some((query) => /^INSERT/.test(query.text)), false);
  assert.equal(client.queries.some((query) => query.text === 'BEGIN'), false);
});

test('--force recopies a complete table', async (t) => {
  const { file, rows } = book(t);
  const client = fakeClient({ existing: ['companies'] });
  client.counts.set('companies', rows);
  const report = await migrateSqliteToPostgres({
    from: file,
    client,
    only: ['companies'],
    force: true,
  });
  assert.equal(report.tables[0].skipped, undefined);
  assert.equal(report.tables[0].inserted, rows);
});

test('--drop recreates the target, which is how UNLOGGED becomes durable', async (t) => {
  const { file, rows } = book(t);
  const client = fakeClient({ existing: ['companies'] });
  client.counts.set('companies', rows);
  const report = await migrateSqliteToPostgres({
    from: file,
    client,
    only: ['companies'],
    drop: true,
  });
  assert.deepEqual(client.drops, ['companies']);
  assert.equal(report.tables[0].inserted, rows);
  assert.equal(report.tables[0].ok, true);
});

test('the bulk path streams rows through the injected COPY implementation', async (t) => {
  const { file, rows } = book(t);
  const client = fakeClient();
  let seen = null;
  const report = await migrateSqliteToPostgres({
    from: file,
    client,
    only: ['companies'],
    bulk: true,
    copyImpl: async ({ columns, rows: source }) => {
      let count = 0;
      for await (const row of source) {
        assert.ok(row.id > 0);
        count += 1;
      }
      seen = columns.map((column) => `${column.name}:${column.pgType}`);
      return { rows: count };
    },
  });
  // The fake client never sees an INSERT on the bulk path.
  assert.equal(client.queries.some((query) => /^INSERT/.test(query.text)), false);
  assert.equal(seen.includes('id:bigint'), true);
  assert.equal(report.tables[0].inserted, rows);
  assert.ok(client.queries.some((query) => query.text === 'COMMIT'));
});

test('a failing table rolls back and names itself', async (t) => {
  const { file } = book(t);
  const client = fakeClient({ failTable: 'companies' });
  await assert.rejects(
    migrateSqliteToPostgres({ from: file, client, batchSize: 1000 }),
    /companies: boom/,
  );
  assert.ok(client.queries.some((query) => query.text === 'ROLLBACK'));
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
