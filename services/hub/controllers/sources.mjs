/**
 * Contrôleur sources — couche 4 : lire la requête, appeler, répondre.
 *
 * Les codes restent ceux du hub : 404 pour une source inconnue, 200 sinon.
 */

import { send } from '../http.mjs';
import { buildDatasets, listAggregates } from '../services/datasets.mjs';
import { sourceDetail } from '../services/sources.mjs';

export function sources(res) {
  const payload = buildDatasets();
  return send(res, 200, {
    generatedAt: payload.generatedAt,
    ready: payload.ready,
    pending: payload.pending,
    sources: payload.sources,
  });
}

export async function source(res, id, { live }) {
  const answer = await sourceDetail(id, { live });
  if (!answer) return send(res, 404, { error: `source inconnue : ${id}` });
  return send(res, 200, answer);
}

export function aggregates(res) {
  return send(res, 200, listAggregates());
}
