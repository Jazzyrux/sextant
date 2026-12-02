/**
 * SQLite → PostgreSQL migration.
 *
 * The local books stay authoritative until the copy is verified: this module
 * reads every table, creates it in PostgreSQL with a type it can hold, copies
 * the rows in batches and compares both counts. A mismatch is reported, never
 * silently accepted.
 *
 * The translation and the flow are pure apart from the two handles they are
 * given (`DatabaseSync` and a `pg` client), so a test can drive them with a real
 * SQLite file and an in-memory client.
 */

/** PostgreSQL type able to hold a SQLite declared type without losing bytes. */
export function postgresType(declared) {
  const type = String(declared || '').toUpperCase();
  if (type.includes('INT')) return 'bigint';
  if (type.includes('REAL') || type.includes('FLOA') || type.includes('DOUB'))
    return 'double precision';
  if (type.includes('NUM') || type.includes('DEC')) return 'numeric';
  if (type.includes('BLOB')) return 'bytea';
  if (type.includes('BOOL')) return 'boolean';
  if (type.includes('DATE') || type.includes('TIME')) return 'text';
  return 'text';
}

/** One quoted identifier, refusing anything that is not a plain name. */
export function quoteIdent(name) {
  const value = String(name || '');
  if (!/^[A-Za-z_][A-Za-z0-9_$]*$/.test(value))
    throw new Error(`identifiant refusé : ${name}`);
  return `"${value}"`;
}

/**
 * `CREATE TABLE` equivalent for one SQLite table.
 * SQLite is dynamically typed, so a declared INTEGER column can hold text; the
 * mapped PostgreSQL type is the narrow one, and a value that does not fit is
 * reported by the copy instead of being truncated.
 */
export function createTableSql({ table, columns, schema = 'public' }) {
  const parts = columns.map((column) => {
    const type = postgresType(column.type);
    const primary = Number(column.pk) === 1 && columns.filter((entry) => Number(entry.pk) === 1).length === 1;
    return `${quoteIdent(column.name)} ${type}${primary ? ' PRIMARY KEY' : ''}`;
  });
  return `CREATE TABLE IF NOT EXISTS ${quoteIdent(schema)}.${quoteIdent(table)} (${parts.join(', ')})`;
}

/** Tables to migrate, in creation order, skipping SQLite internals and FTS shadows. */
export function listTables(db) {
  const rows = db
    .prepare(
      "SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    )
    .all();
  return rows.filter(
    (row) =>
      !/_fts_|_content$|_segments$|_segdir$|_docsize$|_stat$/.test(row.name) &&
      !/^sqlite_/.test(row.name),
  );
}

/** Columns of one table, as `PRAGMA table_info` reports them. */
export function tableColumns(db, table) {
  return db.prepare(`PRAGMA table_info(${quoteIdent(table)})`).all();
}

function countSqlite(db, table) {
  const row = db.prepare(`SELECT COUNT(*) AS n FROM ${quoteIdent(table)}`).get();
  return Number(row?.n || 0);
}

async function countPostgres(client, schema, table) {
  const result = await client.query(
    `SELECT count(*)::int AS n FROM ${quoteIdent(schema)}.${quoteIdent(table)}`,
  );
  const row = result?.rows?.[0] || {};
  return Number(row.n ?? 0);
}

function insertSql(schema, table, columns, rows) {
  const values = [];
  const tuples = rows.map((row) => {
    const slots = columns.map((column) => {
      values.push(row[column.name] ?? null);
      return `$${values.length}`;
    });
    return `(${slots.join(', ')})`;
  });
  return {
    text:
      `INSERT INTO ${quoteIdent(schema)}.${quoteIdent(table)} ` +
      `(${columns.map((column) => quoteIdent(column.name)).join(', ')}) VALUES ${tuples.join(', ')} ` +
      'ON CONFLICT DO NOTHING',
    values,
  };
}

/**
 * Copy one SQLite database into PostgreSQL.
 *
 * @param {{from: string, client: object, schema?: string, batchSize?: number,
 *   dryRun?: boolean, only?: string[]|null, log?: (line: string) => void,
 *   Database?: Function}} options
 */
export async function migrateSqliteToPostgres({
  from,
  client,
  schema = 'public',
  batchSize = 500,
  dryRun = false,
  only = null,
  log = () => {},
  Database,
} = {}) {
  const { DatabaseSync } = Database ? { DatabaseSync: Database } : await import('node:sqlite');
  const db = new DatabaseSync(from, { readOnly: true });
  try {
    const wanted = only ? new Set(only.map(String)) : null;
    const tables = [];
    for (const entry of listTables(db)) {
      if (wanted && !wanted.has(entry.name)) continue;
      const columns = tableColumns(db, entry.name);
      const createSql = createTableSql({ table: entry.name, columns, schema });
      const report = { name: entry.name, columns: columns.length, rows: 0, pgRows: null, ok: false };
      if (!dryRun) await client.query(createSql);
      const batch = [];
      let copied = 0;
      const flush = async () => {
        if (!batch.length) return;
        if (!dryRun) await client.query(insertSql(schema, entry.name, columns, batch));
        copied += batch.length;
        batch.length = 0;
      };
      const statement = db.prepare(`SELECT * FROM ${quoteIdent(entry.name)}`);
      for (const row of statement.iterate()) {
        batch.push(row);
        if (batch.length >= batchSize) await flush();
      }
      await flush();
      report.rows = copied;
      report.sqliteRows = countSqlite(db, entry.name);
      if (!dryRun) {
        report.pgRows = await countPostgres(client, schema, entry.name);
        report.ok = report.pgRows === report.sqliteRows;
      }
      tables.push(report);
      log(
        `${entry.name}: ${report.rows} ligne(s) copiée(s)` +
          (dryRun ? ' (à blanc)' : ` · ${report.pgRows}/${report.sqliteRows} en PostgreSQL`),
      );
    }
    return {
      from,
      schema,
      dryRun,
      tables,
      mismatches: tables.filter((table) => !dryRun && !table.ok).map((table) => table.name),
    };
  } finally {
    db.close();
  }
}
