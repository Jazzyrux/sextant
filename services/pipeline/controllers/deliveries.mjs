/* Couche 4 — contrôleurs des livraisons de données. Aucune règle métier. */

import { sendJson } from '../http/json.mjs';
import { DELIVERIES_LAYER_ID, deliveriesResolved } from '../deliveries.mjs';

export async function overview(req, res) {
  const view = await deliveriesResolved();
  return sendJson(res, 200, {
    ok: true, scanned: view.scanned, roots: view.roots, deliveries: view.deliveries,
    unlocated: view.unlocated, errors: view.errors,
  });
}

export async function catalog(req, res) {
  const view = await deliveriesResolved();
  return sendJson(res, 200, { ok: true, scanned: view.scanned, layers: view.catalog ? [view.catalog] : [] });
}

export async function layer(req, res, url) {
  const id = url.searchParams.get('id') || DELIVERIES_LAYER_ID;
  if (id !== DELIVERIES_LAYER_ID) return sendJson(res, 404, { ok: false, error: `couche de livraisons inconnue : ${id}` });
  const view = await deliveriesResolved();
  if (!view.layer) return sendJson(res, 404, { ok: false, id, error: 'aucune livraison lisible' });
  return sendJson(res, 200, view.layer);
}
