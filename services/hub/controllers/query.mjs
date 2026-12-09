/**
 * Contrôleur requête — couche 4 : corps JSON en, lignes JSON out.
 */

import { send } from '../http.mjs';
import { runQuery } from '../services/query.mjs';

export function query(res, body) {
  const result = runQuery({
    connectionId: body.connection,
    sql: body.sql,
    params: Array.isArray(body.params) ? body.params : [],
  });
  if (!result) return send(res, 400, { error: 'connexion requise' });
  return send(res, 200, {
    connection: result.connection,
    rows: result.rows,
    count: result.rows.length,
    ms: result.ms,
  });
}
