/**
 * Contrôleur connexions — couche 4 : entrée/sortie seulement.
 */

import { send } from '../http.mjs';
import { listConnections } from '../services/connections.mjs';

export async function connections(res) {
  return send(res, 200, await listConnections());
}
