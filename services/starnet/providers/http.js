/**
 * Les deux gestes HTTP que chaque proxy répétait : répondre en JSON et lire un
 * corps JSON borné.
 *
 * Un corps illisible donne 400 avec le même message partout ; un corps trop
 * gros est coupé par `readRequestBodyCapped`, jamais lu en entier. La borne est
 * ici : 64 Ko suffisent à toutes les routes de ces proxys.
 */

import { readRequestBodyCapped } from '../../../server/providers/common/request.js';

const MAX_BODY_BYTES = 64 * 1024;

export function sendJson(res, status, body) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(body));
}

/** Le corps JSON de la requête, ou `null` après avoir répondu 400. */
export async function jsonBody(req, res) {
  try {
    const text = (await readRequestBodyCapped(req, MAX_BODY_BYTES)).toString();
    return JSON.parse(text || '{}');
  } catch {
    sendJson(res, 400, { error: 'Invalid JSON body' });
    return null;
  }
}
