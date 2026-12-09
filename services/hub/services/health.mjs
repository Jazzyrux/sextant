/**
 * Cas d'usage « santé » — couche 3 : les faits que /health publie.
 */

import { DATA_DIR } from '../config.mjs';
import { registry } from '../repositories/files.mjs';
import { building } from '../repositories/snapshots.mjs';

export function healthFacts() {
  const { connections } = registry();
  return {
    dataDir: DATA_DIR,
    connections: connections.length,
    building: [...building.keys()],
  };
}
