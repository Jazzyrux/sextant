import pg from 'pg';
import { probeFailed, probeOk, safeErrorDetail } from './probe.js';

const DEFAULT_TIMEOUT_MS = 8_000;

function connectionUrl(value) {
  try {
    const url = new URL(String(value || '').trim());
    if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:')
      return null;
    if (!url.hostname || !url.username) return null;
    return url.href;
  } catch {
    return null;
  }
}

/**
 * Connect, run one read-only statement, and close. `Client` is injectable so
 * the wiring can be tested without a PostgreSQL server; production uses `pg`.
 */
export async function probePostgres(
  env = process.env,
  { Client = pg.Client, timeoutMs = DEFAULT_TIMEOUT_MS } = {},
) {
  const started = Date.now();
  const dsn = connectionUrl(env.POSTGRES_URL);
  if (!dsn) return probeFailed(started, 'POSTGRES_URL absente ou invalide.');

  let client;
  try {
    client = new Client({
      connectionString: dsn,
      connectionTimeoutMillis: timeoutMs,
      query_timeout: timeoutMs,
      statement_timeout: timeoutMs,
      application_name: 'Sextant enterprise connector',
    });
    await client.connect();
    await client.query('SELECT 1');
    return probeOk(started, 'PostgreSQL répond');
  } catch (error) {
    return probeFailed(started, safeErrorDetail(error));
  } finally {
    if (client) {
      try {
        await client.end();
      } catch {
        // A failed connection may have no socket left to close.
      }
    }
  }
}
