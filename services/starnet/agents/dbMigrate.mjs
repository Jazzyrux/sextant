/**
 * SQLite → PostgreSQL migration.
 *
 * The local book stays authoritative until the copy is verified: this module
 * reads every table, creates it in PostgreSQL with a type it can hold, copies
 * the rows in batches inside one transaction per table, then compares both
 * counts. A mismatch is reported, never silently accepted.
 *
 * Two things a real run taught, and that the code handles:
 *  - a target that already holds rows from another book makes the count check
 *    fail; `reset` truncates the destination table first, so a re-run is
 *    idempotent against the same source and never mixes two books;
 *  - an `INTEGER PRIMARY KEY AUTOINCREMENT` table needs a sequence in
 *    PostgreSQL, otherwise the next insert made by the application has no id.
 *    The column becomes `bigserial` and the sequence is moved to the source's
 *    maximum after the copy.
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
 * A value PostgreSQL can store in the mapped column.
 *
 * SQLite is dynamically typed: an `INTEGER` column can hold `''`, a `REAL` one
 * can hold `'NaN'`. Those become NULL instead of aborting the whole table, and a
 * boolean accepts the shapes SQLite actually stores (`0`/`1`/`'t'`).
 */
export function coerceValue(value, pgType) {
  if (value === null || value === undefined) return null;
  if (pgType === 'bytea')
    return Buffer.isBuffer(value) ? value : Buffer.from(String(value));
  if (pgType === 'boolean') {
    if (typeof value === 'number') return value !== 0;
    const text = String(value).trim().toLowerCase();
    if (['1', 't', 'true', 'y', 'yes', 'on'].includes(text)) return true;
    if (['0', 'f', 'false', 'n', 'no', 'off', ''].includes(text)) return false;
    return Boolean(value);
  }
  if (pgType === 'bigint' || pgType === 'numeric' || pgType === 'double precision') {
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    if (typeof value === 'bigint') return value;
    const text = String(value).trim();
    if (text === '' || /^[+-]?(nan|inf(inity)?)$/i.test(text)) return null;
    return text;
  }
  if (typeof value === 'object' && !Buffer.isBuffer(value)) return JSON.stringify(value);
  return value;
}

/**
 * `CREATE TABLE` equivalent for one SQLite table.
 * `serialColumn` names the single `INTEGER PRIMARY KEY AUTOINCREMENT` column:
 * it becomes `bigserial` so the application can still insert without an id.
 * A composite primary key becomes a table constraint; `rowidColumn` adds a
 * synthetic key for a table that has none, so re-running stays idempotent.
 */
export function createTableSql({
  table,
  columns,
  schema = 'public',
  serialColumn = null,
  rowidColumn = null,
  unlogged = false,
  tablespace = null,
}) {
  const primaryKeys = columns.filter((column) => Number(column.pk) === 1);
  const parts = columns.map((column) => {
    const serial = serialColumn && column.name === serialColumn;
    const type = serial ? 'bigserial' : postgresType(column.type);
    const primary = primaryKeys.length === 1 && primaryKeys[0].name === column.name;
    return `${quoteIdent(column.name)} ${type}${primary ? ' PRIMARY KEY' : ''}`;
  });
  if (rowidColumn) parts.push(`${quoteIdent(rowidColumn)} bigint PRIMARY KEY`);
  else if (primaryKeys.length > 1)
    parts.push(`PRIMARY KEY (${primaryKeys.map((column) => quoteIdent(column.name)).join(', ')})`);
  const head = unlogged ? 'CREATE UNLOGGED TABLE IF NOT EXISTS' : 'CREATE TABLE IF NOT EXISTS';
  const space = tablespace ? ` TABLESPACE ${quoteIdent(tablespace)}` : '';
  return `${head} ${quoteIdent(schema)}.${quoteIdent(table)} (${parts.join(', ')})${space}`;
}

/**
 * The column that makes a row unique in PostgreSQL.
 * SQLite allows a keyless table (`data_loads_archive` is one): without a key,
 * `ON CONFLICT DO NOTHING` has nothing to conflict on and a second run
 * duplicates every row. Its `rowid` is stable and unique, so it becomes a
 * synthetic `__rowid` primary key.
 */
export function rowidColumnOf(columns) {
  return columns.some((column) => Number(column.pk) > 0) ? null : '__rowid';
}

/** Tables to migrate, skipping SQLite internals and FTS shadows. */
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

/**
 * The `INTEGER PRIMARY KEY AUTOINCREMENT` column of a table, or `null`.
 * `sqlite_sequence` only has a row for tables that asked for AUTOINCREMENT.
 */
export function serialColumnOf(db, table, columns) {
  const primaryKeys = columns.filter((column) => Number(column.pk) === 1);
  if (primaryKeys.length !== 1) return null;
  if (postgresType(primaryKeys[0].type) !== 'bigint') return null;
  try {
    const row = db
      .prepare('SELECT seq FROM sqlite_sequence WHERE name = ?')
      .get(table);
    return row ? primaryKeys[0].name : null;
  } catch {
    return null; // a database without sqlite_sequence has no AUTOINCREMENT table
  }
}

function countSqlite(db, table) {
  const row = db.prepare(`SELECT COUNT(*) AS n FROM ${quoteIdent(table)}`).get();
  return Number(row?.n || 0);
}

async function tableExists(client, schema, table) {
  const result = await client.query('SELECT to_regclass($1) AS oid', [`${schema}.${table}`]);
  return Boolean(result?.rows?.[0]?.oid);
}

async function countPostgres(client, schema, table) {
  const result = await client.query(
    `SELECT count(*)::int AS n FROM ${quoteIdent(schema)}.${quoteIdent(table)}`,
  );
  return Number(result?.rows?.[0]?.n ?? 0);
}

function insertSql(schema, table, columns, rows) {
  const values = [];
  const tuples = rows.map((row) => {
    const slots = columns.map((column) => {
      values.push(coerceValue(row[column.name], postgresType(column.type)));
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

/** Move the PostgreSQL sequence of `column` past the source's maximum. */
async function alignSequence(client, schema, table, column) {
  const sequence = await client.query('SELECT pg_get_serial_sequence($1, $2) AS seq', [
    `${schema}.${table}`,
    column,
  ]);
  const name = sequence?.rows?.[0]?.seq;
  if (!name) return null;
  const max = await client.query(
    `SELECT max(${quoteIdent(column)})::bigint AS m FROM ${quoteIdent(schema)}.${quoteIdent(table)}`,
  );
  const value = max?.rows?.[0]?.m;
  if (value === null || value === undefined)
    await client.query('SELECT setval($1, 1, false)', [name]);
  else await client.query('SELECT setval($1, $2, true)', [name, value]);
  return { sequence: name, value: value ?? null };
}

/**
 * Copy one SQLite database into PostgreSQL.
 *
 * @param {{from: string, client: object, schema?: string, batchSize?: number,
 *   dryRun?: boolean, reset?: boolean, only?: string[]|null,
 *   log?: (line: string) => void, Database?: Function}} options
 */
export async function migrateSqliteToPostgres({
  from,
  client,
  schema = 'public',
  batchSize = 500,
  dryRun = false,
  reset = false,
  only = null,
  unlogged = false,
  tablespace = null,
  bulk = false,
  force = false,
  drop = false,
  copyImpl = null,
  onProgress = null,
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
      const serialColumn = serialColumnOf(db, entry.name, columns);
      const rowidColumn = rowidColumnOf(columns);
      const createSql = createTableSql({
        table: entry.name,
        columns,
        schema,
        serialColumn,
        rowidColumn,
        unlogged,
        tablespace,
      });
      const insertColumns = rowidColumn
        ? [{ name: rowidColumn, type: 'INTEGER' }, ...columns]
        : columns;
      const selectSql = rowidColumn
        ? `SELECT rowid AS ${quoteIdent(rowidColumn)}, * FROM ${quoteIdent(entry.name)}`
        : `SELECT * FROM ${quoteIdent(entry.name)}`;
      const report = {
        name: entry.name,
        columns: columns.length,
        rows: 0,
        sqliteRows: 0,
        pgRows: null,
        serial: serialColumn,
        rowid: rowidColumn,
        ok: false,
      };
      const target = `${quoteIdent(schema)}.${quoteIdent(entry.name)}`;
      const sourceRows = countSqlite(db, entry.name);
      let copied = 0;
      let inserted = 0;
      // A target that already holds exactly the source count is complete: copying
      // it again would scan millions of rows to insert nothing.
      const complete =
        !dryRun &&
        !force &&
        !reset &&
        !drop &&
        sourceRows > 0 &&
        (await tableExists(client, schema, entry.name)) &&
        (await countPostgres(client, schema, entry.name)) === sourceRows;
      if (complete) {
        report.rows = sourceRows;
        report.inserted = 0;
        report.sqliteRows = sourceRows;
        report.pgRows = sourceRows;
        report.skipped = 'déjà complète';
        report.ok = true;
        tables.push(report);
        log(
          `${entry.name}: déjà complète (${sourceRows}/${sourceRows}), 0 ligne insérée`,
        );
        continue;
      }
      if (!dryRun) {
        // `drop` is how a table changes persistence (UNLOGGED → logged): the
        // target is recreated from the source instead of being rewritten.
        if (drop) await client.query(`DROP TABLE IF EXISTS ${target}`);
        await client.query(createSql);
        if (reset) await client.query(`TRUNCATE TABLE ${target}`);
        // One transaction per table: a failed table leaves no half-copy.
        await client.query('BEGIN');
      }
      try {
        if (bulk && !dryRun && copyImpl) {
          const copyColumns = insertColumns.map((column) => ({
            name: column.name,
            pgType: postgresType(column.type),
          }));
          const result = await copyImpl({
            client,
            schema,
            table: entry.name,
            columns: copyColumns,
            rows: db.prepare(selectSql).iterate(),
            onProgress: onProgress
              ? (count) => onProgress({ table: entry.name, rows: count, total: sourceRows })
              : null,
          });
          copied = result.rows;
          inserted = result.rows;
        } else {
          const batch = [];
          const flush = async () => {
            if (!batch.length) return;
            if (!dryRun) {
              const result = await client.query(
                insertSql(schema, entry.name, insertColumns, batch),
              );
              // `rowCount` is what ON CONFLICT actually wrote: a re-run inserts 0.
              inserted += Number(result?.rowCount ?? batch.length);
            }
            copied += batch.length;
            batch.length = 0;
          };
          for (const row of db.prepare(selectSql).iterate()) {
            batch.push(row);
            if (batch.length >= batchSize) await flush();
          }
          await flush();
        }
        if (!dryRun) {
          if (serialColumn) await alignSequence(client, schema, entry.name, serialColumn);
          await client.query('COMMIT');
        }
      } catch (error) {
        if (!dryRun) await client.query('ROLLBACK').catch(() => {});
        throw new Error(`${entry.name}: ${error?.message || error}`);
      }
      report.rows = copied;
      report.inserted = inserted;
      report.sqliteRows = sourceRows;
      if (!dryRun) {
        report.pgRows = await countPostgres(client, schema, entry.name);
        report.ok = report.pgRows === report.sqliteRows;
      }
      tables.push(report);
      log(
        `${entry.name}: ${report.rows} ligne(s) lue(s), ${report.inserted} insérée(s)` +
          (report.serial ? ` · séquence ${report.serial}` : '') +
          (report.rowid ? ` · clé ${report.rowid}` : '') +
          (dryRun ? ' (à blanc)' : ` · ${report.pgRows}/${report.sqliteRows} en PostgreSQL`),
      );
    }
    return {
      from,
      schema,
      dryRun,
      reset,
      tables,
      mismatches: tables.filter((table) => !dryRun && !table.ok).map((table) => table.name),
    };
  } finally {
    db.close();
  }
}
