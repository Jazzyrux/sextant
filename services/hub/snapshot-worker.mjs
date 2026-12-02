/**
 * Mesure d'une connexion, hors du fil HTTP.
 *
 * `node:sqlite` est synchrone : un GROUP BY de plusieurs dizaines de secondes
 * sur un carnet de 60 millions de lignes bloquerait `/health` et toute lecture
 * tant qu'il tourne. Ce worker fait la mesure dans son propre fil et dépose
 * l'instantané sur disque ; le serveur ne lit qu'un fichier.
 *
 * Une connexion `kind: postgres` fait la même mesure en SQL côté serveur : le
 * comptage ne rapatrie jamais les 59 millions de lignes.
 */

import { statSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { parentPort, workerData } from 'node:worker_threads';

import { postgresRows } from './postgres.mjs';

const { connection, file } = workerData;
const started = Date.now();

const quoted = (name) => {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(String(name || '')))
    throw new Error(`identifiant refusé : ${name}`);
  return `"${name}"`;
};

const table = quoted(connection.entity || 'companies');
const column = quoted(connection.sourceColumn || 'source');

async function measurePostgres() {
  const [totalRows, groupedRows, sizeRows] = await Promise.all([
    postgresRows(connection, `SELECT COUNT(*)::bigint AS rows FROM ${table}`, [], process.env, {
      maxRows: 1,
    }),
    postgresRows(
      connection,
      `SELECT ${column} AS id, COUNT(*)::bigint AS rows FROM ${table} GROUP BY ${column} ORDER BY rows DESC`,
      [],
      process.env,
      { maxRows: 10_000 },
    ),
    postgresRows(connection, 'SELECT pg_database_size(current_database()) AS bytes', [], process.env, {
      maxRows: 1,
    }),
  ]);
  return {
    total: Number(totalRows[0]?.rows || 0),
    bytes: sizeRows[0]?.bytes == null ? null : Number(sizeRows[0].bytes),
    sources: groupedRows.map((row) => ({ id: String(row.id ?? ''), rows: Number(row.rows) })),
  };
}

function measureSqlite() {
  const db = new DatabaseSync(connection.path, { readOnly: true, timeout: 15_000 });
  try {
    db.exec('PRAGMA query_only = 1');
  } catch {
    /* handle déjà en lecture seule */
  }
  db.exec('PRAGMA busy_timeout = 60000');

  /* Le planificateur de SQLite préfère parfois balayer les 60 millions de
   * lignes au lieu de lire l'index partiel des lignes géolocalisées. On le lui
   * impose quand cet index existe : 6 s au lieu de plusieurs minutes. */
  const sourceIndex = (() => {
    try {
      const rows = db
        .prepare(
          "SELECT name, sql FROM sqlite_master WHERE type = 'index' AND tbl_name = ?",
        )
        .all(String(connection.entity || 'companies'));
      const match = rows.find((row) => /\(\s*source\b/i.test(row.sql || ''));
      return match ? quoted(match.name) : null;
    } catch {
      return null;
    }
  })();
  const bySource = sourceIndex ? `${table} INDEXED BY ${sourceIndex}` : table;
  const total = Number(db.prepare(`SELECT COUNT(*) AS rows FROM ${table}`).get().rows);
  const grouped = db
    .prepare(
      `SELECT ${column} AS id, COUNT(*) AS rows FROM ${bySource} GROUP BY ${column} ORDER BY rows DESC`,
    )
    .all()
    .map((row) => ({ id: String(row.id ?? ''), rows: Number(row.rows) }));

  let bytes = null;
  try {
    bytes = statSync(connection.path).size;
  } catch {
    bytes = null;
  }
  db.close?.();
  return { total, bytes, sources: grouped };
}

try {
  const measured =
    connection?.kind === 'postgres' ? await measurePostgres() : measureSqlite();
  const snapshot = {
    connection: connection.id,
    builtAt: new Date().toISOString(),
    durationMs: Date.now() - started,
    total: measured.total,
    bytes: measured.bytes,
    sources: measured.sources,
  };
  writeFileSync(file, `${JSON.stringify(snapshot, null, 2)}\n`);
  parentPort.postMessage({ ok: true, snapshot });
} catch (error) {
  parentPort.postMessage({
    ok: false,
    snapshot: {
      connection: connection.id,
      builtAt: new Date().toISOString(),
      durationMs: Date.now() - started,
      total: null,
      bytes: null,
      sources: [],
      error: String(error?.message || error),
    },
  });
}
