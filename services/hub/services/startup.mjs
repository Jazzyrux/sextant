/**
 * Cas d'usage « démarrage » — couche 3 : dire quoi annoncer et quoi mesurer.
 *
 * Au démarrage, un carnet sans instantané frais est mesuré tout de suite :
 * la première page ne doit pas attendre un COUNT qu'elle n'a pas demandé.
 * L'écriture console appartient à la façade.
 */

import { cachedSnapshot, registry } from '../repositories/files.mjs';
import { buildSnapshot } from '../repositories/snapshots.mjs';
import { isStale } from '../domain/snapshot.mjs';

export function startupPlan({ host, port, dataDir }) {
  const { connections } = registry();
  const lines = [
    `sextant-hub ${host}:${port} · données ${dataDir}`,
    `connexions déclarées : ${connections.length}`,
  ];
  const measures = connections.filter(
    (connection) =>
      connection.kind === 'sqlite' &&
      (() => {
        const snapshot = cachedSnapshot(connection.id);
        return !snapshot || isStale(snapshot);
      })(),
  );
  return { lines, measures };
}

export function measureConnection(connection) {
  return buildSnapshot(connection);
}
