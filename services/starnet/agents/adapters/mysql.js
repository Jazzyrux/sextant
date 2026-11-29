import mysql from 'mysql2/promise';
import { probeFailed, probeOk, safeErrorDetail } from './probe.js';

const DEFAULT_TIMEOUT_MS = 8_000;

function mysqlOptions(value, timeoutMs) {
  try {
    const url = new URL(String(value || '').trim());
    if (url.protocol !== 'mysql:' && url.protocol !== 'mysql2:') return null;
    if (!url.hostname || !url.username) return null;
    const database = decodeURIComponent(url.pathname.replace(/^\/+/, ''));
    return {
      host: url.hostname,
      port: url.port ? Number(url.port) : 3306,
      user: decodeURIComponent(url.username),
      password: decodeURIComponent(url.password),
      ...(database ? { database } : {}),
      connectTimeout: timeoutMs,
    };
  } catch {
    return null;
  }
}

/**
 * Connect, run one read-only statement, and close. `createConnection` is
 * injectable so the adapter can be tested without a MySQL server.
 */
export async function probeMysql(
  env = process.env,
  {
    createConnection = mysql.createConnection,
    timeoutMs = DEFAULT_TIMEOUT_MS,
  } = {},
) {
  const started = Date.now();
  const options = mysqlOptions(env.MYSQL_URL, timeoutMs);
  if (!options) return probeFailed(started, 'MYSQL_URL absente ou invalide.');

  let connection;
  try {
    connection = await createConnection(options);
    await connection.query('SELECT 1');
    return probeOk(started, 'MySQL répond');
  } catch (error) {
    return probeFailed(started, safeErrorDetail(error));
  } finally {
    if (connection) {
      try {
        await connection.end();
      } catch {
        // A failed connection may have no socket left to close.
      }
    }
  }
}
