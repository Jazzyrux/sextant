/**
 * Mesure d'une connexion, hors du fil HTTP.
 *
 * `node:sqlite` est synchrone : un GROUP BY de plusieurs dizaines de secondes
 * sur un carnet de 60 millions de lignes bloquerait `/health` et toute lecture
 * tant qu'il tourne. Ce worker fait la mesure dans son propre fil et dépose
 * l'instantané sur disque ; le serveur ne lit qu'un fichier.
 */

import { statSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { parentPort, workerData } from 'node:worker_threads';

const { connection, file } = workerData;
const started = Date.now();

const quoted = (name) => {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(String(name || '')))
    throw new Error(`identifiant refusé : ${name}`);
  return `"${name}"`;
};

try {
  const db = new DatabaseSync(connection.path, { readOnly: true, timeout: 15_000 });
  try {
    db.exec('PRAGMA query_only = 1');
  } catch {
    /* handle déjà en lecture seule */
  }
  db.exec('PRAGMA busy_timeout = 60000');

  const table = quoted(connection.entity || 'companies');
  const column = quoted(connection.sourceColumn || 'source');

  /* Le planificateur de SQLite préfère parfois balayer les 60 millions de
   * lignes au lieu de lire l'index partiel des lignes géolocalisées. On le lui
   * impose quand cet index existe : 6 s au lieu de plusieurs minutes. */
  /* Même chose pour le comptage par source : l'index (source, …) couvre la
   * requête, alors qu'un balayage complet relit des dizaines de millions de
   * lignes pour un simple GROUP BY. */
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

  const snapshot = {
    connection: connection.id,
    builtAt: new Date().toISOString(),
    durationMs: Date.now() - started,
    total,
    bytes,
    sources: grouped,
  };
  writeFileSync(file, `${JSON.stringify(snapshot, null, 2)}\n`);
  db.close?.();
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
