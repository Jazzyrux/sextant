/**
 * Cas d'usage « rafraîchir » — couche 3 : reconstruire un ou tous les instantanés.
 *
 * Sans identifiant, toutes les connexions SQLite sont remesurées ; avec un
 * identifiant inconnu, la liste est vide et la réponse le dit.
 */

import { registry } from '../repositories/files.mjs';
import { buildSnapshot } from '../repositories/snapshots.mjs';
import { connectionById } from './connections.mjs';

export async function refreshTargets(connectionId) {
  const targets = connectionId
    ? [connectionById(connectionId)].filter(Boolean)
    : registry().connections.filter((connection) => connection.kind === 'sqlite');
  const snapshots = await Promise.all(targets.map(buildSnapshot));
  return snapshots.map((snapshot) => ({
    connection: snapshot.connection,
    total: snapshot.total,
    builtAt: snapshot.builtAt,
    durationMs: snapshot.durationMs,
    error: snapshot.error || null,
  }));
}
