/**
 * Contrôleur couches — couche 4 : catalogue, détail, code de sortie.
 */

import { send } from '../http.mjs';
import { findLayer, layerPayload, listLayers } from '../services/layers.mjs';

export function layers(res) {
  return send(res, 200, listLayers());
}

export async function layer(res, id) {
  const entry = findLayer(id);
  if (!entry) return send(res, 404, { error: `couche inconnue : ${id}` });
  const payload = await layerPayload(entry);
  return send(res, 200, payload.body, payload.contentType);
}
