/**
 * Dépôt instantanés du hub — couche 1 : lancer une mesure et la ranger.
 *
 * Le worker porte le COUNT lourd ; ce fichier ne décide pas ce qu'un
 * instantané signifie, il le reçoit, l'écrit et le rend.
 */

import { Worker } from 'node:worker_threads';

import { snapshotFile, writeSnapshot } from './files.mjs';

export const building = new Map();

export function buildSnapshot(connection) {
  const inFlight = building.get(connection.id);
  if (inFlight) return inFlight;
  const task = new Promise((settle) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      building.delete(connection.id);
      if (value?.total != null || value?.error) writeSnapshot(connection.id, value);
      settle(value);
    };
    let worker;
    try {
      worker = new Worker(new URL('../snapshot-worker.mjs', import.meta.url), {
        workerData: { connection, file: snapshotFile(connection.id) },
      });
    } catch (error) {
      finish({
        connection: connection.id,
        builtAt: new Date().toISOString(),
        total: null,
        sources: [],
        error: String(error?.message || error),
      });
      return;
    }
    worker.on('message', (message) => {
      finish(message?.snapshot ?? {
        connection: connection.id,
        builtAt: new Date().toISOString(),
        total: null,
        sources: [],
        error: 'mesure sans résultat',
      });
      worker.terminate().catch(() => {});
    });
    worker.on('error', (error) => {
      finish({
        connection: connection.id,
        builtAt: new Date().toISOString(),
        total: null,
        sources: [],
        error: String(error?.message || error),
      });
    });
    worker.on('exit', (code) => {
      if (code !== 0)
        finish({
          connection: connection.id,
          builtAt: new Date().toISOString(),
          total: null,
          sources: [],
          error: `worker sorti avec le code ${code}`,
        });
    });
  });
  building.set(connection.id, task);
  return task;
}
