/**
 * Contrôleur jeux de données — couche 4 : la règle « mesuré ou 202 ».
 *
 * Un instantané pas encore prêt répond 202 sauf si l'appelant accepte
 * d'attendre (`wait=1`), exactement comme avant le découpage.
 */

import { send } from '../http.mjs';
import { buildDatasets } from '../services/datasets.mjs';
import { refreshTargets } from '../services/refresh.mjs';

export function datasets(res, { wait }) {
  const payload = buildDatasets();
  if (!payload.ready && !wait)
    return send(res, 202, { ...payload, message: 'mesure en cours' });
  return send(res, 200, payload);
}

export async function refresh(res, { connectionId }) {
  return send(res, 202, { refreshed: await refreshTargets(connectionId) });
}
