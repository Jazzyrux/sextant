/**
 * PostgreSQL as a hub connection.
 *
 * The hub's SQL stays in its own dialect (`?` placeholders, as SQLite accepts);
 * this module translates it to `$1…$n` and sends it through a `pg` pool. The
 * connection string is never hardcoded: it comes from `url` in
 * `connections.json`, from the variable it names in `urlEnv`, or from
 * `HUB_POSTGRES_URL`. A migrated book can therefore move hosts by changing one
 * variable, not the code.
 */

import { postgresType } from '../starnet/agents/dbMigrate.mjs';

const pools = new Map();

/** The connection string for a `kind: postgres` entry, or `null`. */
export function postgresUrl(connection, env = process.env) {
  const explicit = String(connection?.url || '').trim();
  if (explicit) return explicit;
  const named = connection?.urlEnv ? String(env?.[connection.urlEnv] || '').trim() : '';
  if (named) return named;
  const fallback = String(env?.HUB_POSTGRES_URL || '').trim();
  return fallback || null;
}

/** Validated pool settings; throws rather than guessing a host. */
export function postgresConfig(connection, env = process.env) {
  const url = postgresUrl(connection, env);
  if (!url)
    throw new Error(
      `URL PostgreSQL absente pour ${connection?.id || '?'} : renseigne \`url\`, \`urlEnv\` ou HUB_POSTGRES_URL.`,
    );
  if (!/^postgres(ql)?:\/\//i.test(url))
    throw new Error(`URL PostgreSQL invalide pour ${connection?.id || '?'} : attendu postgres://…`);
  return {
    url,
    max: Math.max(1, Number(connection?.max) || 4),
    timeoutMs: Math.max(1000, Number(connection?.timeoutMs) || 60_000),
  };
}

/** One pooled client set per connection + URL; a restart of the URL makes a new pool. */
export async function postgresPool(connection, env = process.env) {
  const config = postgresConfig(connection, env);
  const key = `${connection.id}:${config.url}`;
  const pooled = pools.get(key);
  if (pooled) return pooled;
  const { default: pg } = await import('pg');
  const pool = new pg.Pool({
    connectionString: config.url,
    max: config.max,
    statement_timeout: config.timeoutMs,
  });
  // An idle client dropped by the server must not take the hub down.
  pool.on('error', () => {});
  pools.set(key, pool);
  return pool;
}

/**
 * The hub's `?` placeholders become `$1…$n`, leaving quoted text alone: a `?`
 * inside a literal (`'%?%'`) is data, not a parameter.
 */
export function toPgPlaceholders(sql) {
  const text = String(sql || '');
  let out = '';
  let index = 0;
  let quote = null;
  for (let position = 0; position < text.length; position += 1) {
    const char = text[position];
    if (quote) {
      out += char;
      if (char === quote) {
        if (text[position + 1] === quote) {
          out += text[position + 1];
          position += 1;
        } else quote = null;
      }
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      out += char;
      continue;
    }
    if (char === '?') {
      index += 1;
      out += `$${index}`;
      continue;
    }
    out += char;
  }
  return out;
}

/** Read rows through PostgreSQL, capped like the SQLite path. */
export async function postgresRows(
  connection,
  sql,
  params = [],
  env = process.env,
  { maxRows = 5000 } = {},
) {
  const pool = await postgresPool(connection, env);
  const result = await pool.query(toPgPlaceholders(sql), params);
  return (result.rows || []).slice(0, maxRows);
}

/**
 * Stream every row of a table without loading it all: pages of `batchSize`
 * ordered by the primary key, which is what keeps a 59 M-row book inside a
 * worker's memory.
 */
export async function* postgresRowPages(
  connection,
  { columns = [], entity = 'companies', batchSize = 50_000, env = process.env } = {},
) {
  const pool = await postgresPool(connection, env);
  const quote = (name) => {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(String(name || '')))
      throw new Error(`identifiant refusé : ${name}`);
    return `"${name}"`;
  };
  const table = quote(entity);
  const fields = [...new Set(['id', ...columns])].map(quote).join(', ');
  let cursor = null;
  for (;;) {
    const result = cursor
      ? await pool.query(
          `SELECT ${fields} FROM ${table} WHERE "id" > $1 ORDER BY "id" LIMIT $2`,
          [cursor, batchSize],
        )
      : await pool.query(`SELECT ${fields} FROM ${table} ORDER BY "id" LIMIT $1`, [
          batchSize,
        ]);
    const rows = result.rows || [];
    if (!rows.length) return;
    yield* rows;
    if (rows.length < batchSize) return;
    cursor = rows[rows.length - 1].id;
  }
}

/** Close every pool (tests, graceful shutdown). */
export async function closePostgres() {
  const open = [...pools.values()];
  pools.clear();
  await Promise.all(open.map((pool) => pool.end().catch(() => {})));
}

/** Kept next to the pool so callers can type a column without importing the migrator. */
export { postgresType };
