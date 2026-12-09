/**
 * Dépôt des mesures — couche 1 : sonder une connexion, décrire les requêtes
 * d'une source. Aucune décision sur ce que les lignes signifient.
 */

import { openSqlite, quoted } from './sqlite.mjs';

export function probeSqlite(connection) {
  const started = Date.now();
  const db = openSqlite(connection);
  db.prepare('SELECT 1 AS ok').get();
  return { ok: true, ms: Date.now() - started };
}

export async function probeHttp(connection) {
  const started = Date.now();
  const response = await fetch(
    new URL(connection.health || '/health', connection.baseUrl),
    {
      method: 'GET',
      signal: AbortSignal.timeout(Number(connection.timeoutMs || 4000)),
      headers: { Accept: 'application/json' },
    },
  );
  return { ok: response.ok, status: response.status, ms: Date.now() - started };
}

/** Les requêtes de détail d'une source ; `rows` est déjà connu ou non. */
export function sourceQueries(connection, entry, { rows = true, live = false } = {}) {
  const table = quoted(connection.entity || 'companies');
  const column = quoted(connection.sourceColumn || 'source');
  const queries = [];
  if (rows)
    queries.push({
      key: 'rows',
      sql: `SELECT COUNT(*) AS rows FROM ${table} WHERE ${column} = ?`,
      params: [entry.id],
    });
  if (entry.distinct && live)
    queries.push({
      key: 'keys',
      sql: `SELECT COUNT(DISTINCT ${quoted(entry.distinct)}) AS keys FROM ${table} WHERE ${column} = ?`,
      params: [entry.id],
    });
  if (entry.statusColumn && live)
    queries.push({
      key: 'statuses',
      sql: `SELECT ${quoted(entry.statusColumn)} AS status, COUNT(*) AS rows FROM ${table} WHERE ${column} = ? GROUP BY 1 ORDER BY rows DESC`,
      params: [entry.id],
    });
  return queries;
}
