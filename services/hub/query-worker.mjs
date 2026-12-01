/**
 * Exécution d'une ou plusieurs requêtes de lecture hors du fil HTTP.
 *
 * `node:sqlite` est synchrone : un `COUNT(DISTINCT …)` sur un carnet de
 * plusieurs millions de lignes gèle `/health` et toutes les lectures tant qu'il
 * tourne. Ce worker les exécute dans son propre fil, avec un délai maximal côté
 * serveur, pour qu'une source lente ne fasse jamais tomber le hub.
 */

import { DatabaseSync } from 'node:sqlite';
import { parentPort, workerData } from 'node:worker_threads';

const { connection, queries = [] } = workerData;

try {
  const db = new DatabaseSync(connection.path, { readOnly: true, timeout: 15_000 });
  try {
    db.exec('PRAGMA query_only = 1');
  } catch {
    /* handle déjà en lecture seule */
  }
  db.exec('PRAGMA busy_timeout = 60000');

  const results = {};
  for (const query of queries)
    results[query.key] = db.prepare(query.sql).all(...(query.params || []));

  db.close?.();
  parentPort.postMessage({ ok: true, results });
} catch (error) {
  parentPort.postMessage({ ok: false, error: String(error?.message || error) });
}
