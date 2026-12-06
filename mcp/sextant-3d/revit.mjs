/**
 * A Revit bridge, read as an MCP client over streamable HTTP.
 *
 * The handshake is the real one — `initialize`, `notifications/initialized`,
 * `tools/list`, `tools/call` — against the bridge a Revit installation exposes
 * beside itself. Both response framings are accepted: plain JSON and
 * `text/event-stream` (the streamable-HTTP transport may answer either).
 *
 * No status is dressed up: an unreachable bridge is `injoignable`, a bridge
 * with no geometry tool is `sans-geometrie`, a bridge whose tool answers with
 * elements that carry no position is `sans-geometrie` too, and the row count
 * says how much it answered. Nothing is invented to fill a screen.
 */

import { normaliserPrimitives } from './primitives.mjs';

export const BASE_DEFAUT = 'http://127.0.0.1:4191/mcp';
export const PROTOCOLE = '2025-06-18';

function messagesDe(text, contentType) {
  const brut = String(text ?? '').trim();
  if (!brut) return [];
  if (String(contentType ?? '').includes('text/event-stream')) {
    const sortie = [];
    for (const bloc of brut.split(/\r?\n\r?\n/)) {
      const donnees = bloc
        .split(/\r?\n/)
        .filter((ligne) => ligne.startsWith('data:'))
        .map((ligne) => ligne.slice(5).trim())
        .join('\n');
      if (!donnees) continue;
      try {
        sortie.push(JSON.parse(donnees));
      } catch {
        /* an event we cannot read is not an answer */
      }
    }
    return sortie;
  }
  try {
    const parsed = JSON.parse(brut);
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    return [];
  }
}

async function envoyer(origine, session, message, options = {}) {
  const timeoutMs = options.timeoutMs ?? 5000;
  const fetchImpl = options.fetchImpl ?? fetch;
  const entetes = {
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
    'mcp-protocol-version': PROTOCOLE,
  };
  if (session) entetes['mcp-session-id'] = session;
  const reponse = await fetchImpl(origine, {
    method: 'POST',
    headers: entetes,
    body: JSON.stringify(message),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const texte = await reponse.text();
  if (reponse.status >= 400) {
    throw new Error(`HTTP ${reponse.status} ${texte.slice(0, 200).replace(/\s+/g, ' ').trim()}`);
  }
  return {
    session: reponse.headers.get('mcp-session-id') || session,
    messages: messagesDe(texte, reponse.headers.get('content-type')),
  };
}

/** Read a bridge's geometry: one documented status per outcome. */
export async function lireGeometrie(options = {}) {
  const base = String(options.base ?? BASE_DEFAUT).trim() || BASE_DEFAUT;
  const limite = Number.isInteger(options.limite) && options.limite > 0 ? options.limite : 5000;
  try {
    const init = await envoyer(base, null, {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: PROTOCOLE, capabilities: {}, clientInfo: { name: 'sextant-3d', version: '1.0.0' } },
    }, options);
    const session = init.session;
    await envoyer(base, session, { jsonrpc: '2.0', method: 'notifications/initialized' }, options);

    const liste = await envoyer(base, session, { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }, options);
    const outils = (liste.messages.find((m) => m.id === 2)?.result?.tools ?? []).map((outil) => outil?.name).filter(Boolean);
    const outil = outils.find((nom) => /geometr/i.test(nom));
    if (!outil) return { etat: 'sans-geometrie', base, outils };

    const appel = await envoyer(base, session, {
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: outil, arguments: { limit: limite } },
    }, options);
    const reponse = appel.messages.find((m) => m.id === 3) ?? appel.messages[0];
    if (reponse?.error) return { etat: 'erreur', base, outil, erreur: String(reponse.error.message ?? reponse.error) };
    const { primitives, lignes, sansPosition } = normaliserPrimitives(reponse?.result);
    if (!primitives.length) return { etat: 'sans-geometrie', base, outil, outils, lignes, sansPosition };
    return { etat: 'ok', base, outil, primitives, lignes, sansPosition };
  } catch (erreur) {
    const message = erreur?.name === 'TimeoutError' ? `délai dépassé (${options.timeoutMs ?? 5000} ms)` : String(erreur?.message ?? erreur);
    return { etat: 'injoignable', base, erreur: message };
  }
}
