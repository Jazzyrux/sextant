/**
 * Cas d'usage « requête » — couche 3 : une lecture seule sur une connexion.
 *
 * Aucune connexion demandée, aucune réponse : le contrôleur traduit ce `null`.
 */

import { runSql } from '../repositories/sqlite.mjs';
import { connectionById } from './connections.mjs';

export function runQuery({ connectionId, sql, params = [] }) {
  const connection = connectionById(connectionId);
  if (!connection) return null;
  const started = Date.now();
  const rows = runSql(connection, sql, params);
  return { connection: connection.id, rows, ms: Date.now() - started };
}
