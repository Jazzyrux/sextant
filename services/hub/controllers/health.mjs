/**
 * Contrôleur santé — couche 4 : composer la réponse, rien de plus.
 */

import { send } from '../http.mjs';
import { healthFacts } from '../services/health.mjs';

export function health(res) {
  const facts = healthFacts();
  return send(res, 200, {
    ok: true,
    service: 'sextant-hub',
    version: 1,
    uptimeSeconds: Math.round(process.uptime()),
    dataDir: facts.dataDir,
    connections: facts.connections,
    building: facts.building,
  });
}
