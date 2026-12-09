/**
 * Cas d'usage « connexions » — couche 3 : déclaré + vivant.
 *
 * Le registre déclare, le dépôt mesure. La règle est de ne jamais inventer un
 * état : une connexion injoignable sort avec `ok: false` et son erreur.
 */

import { DATA_DIR } from '../config.mjs';
import { cachedSnapshot, registry } from '../repositories/files.mjs';
import { probeHttp, probeSqlite } from '../repositories/probes.mjs';

export function connectionById(id) {
  return registry().connections.find((connection) => connection.id === id) || null;
}

export async function ping(connection) {
  const started = Date.now();
  try {
    if (connection.kind === 'sqlite') {
      const result = probeSqlite(connection);
      return { id: connection.id, kind: 'sqlite', ok: true, ms: result.ms };
    }
    if (connection.kind === 'http') {
      const result = await probeHttp(connection);
      return {
        id: connection.id,
        kind: 'http',
        ok: result.ok,
        status: result.status,
        ms: result.ms,
      };
    }
    return { id: connection.id, kind: connection.kind, ok: false, error: 'type inconnu' };
  } catch (error) {
    return {
      id: connection.id,
      kind: connection.kind,
      ok: false,
      ms: Date.now() - started,
      error: String(error?.message || error),
    };
  }
}

export async function listConnections() {
  const { connections } = registry();
  const statuses = await Promise.all(connections.map(ping));
  return {
    dataDir: DATA_DIR,
    connections: connections.map((connection) => {
      const state = statuses.find((entry) => entry.id === connection.id);
      return {
        id: connection.id,
        label: connection.label || connection.id,
        kind: connection.kind,
        entity: connection.entity || null,
        path: connection.path || null,
        baseUrl: connection.baseUrl || null,
        licence: connection.licence || null,
        note: connection.note || null,
        live: state || null,
        snapshot: cachedSnapshot(connection.id)?.builtAt || null,
      };
    }),
  };
}
