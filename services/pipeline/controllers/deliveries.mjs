/* Couche 4 — contrôleurs des livraisons de données. Aucune règle métier. */

import { sendJson, sendJsonCached } from '../http/json.mjs';
import { DELIVERIES_LAYER_ID, deliveriesGeometry, deliveriesResolved, deliveriesSignature } from '../deliveries.mjs';

const MAX_GEOMETRY_IDS = 32;
const MAX_GEOMETRY_ZONES = 16;
const GEOMETRY_CACHE_CONTROL = 'public, max-age=3600, stale-while-revalidate=86400';

let cachedView = null;

/** Même passage pour la liste, la couche et la géométrie : un seul scan des
 * fichiers. La vue est gardée tant que l'empreinte des livraisons ne change
 * pas ; une livraison qui arrive invalide le cache au passage suivant. */
async function currentView() {
  const key = String(process.env.GEV_DELIVERIES_DIR || '');
  const signature = deliveriesSignature();
  if (cachedView && cachedView.key === key && cachedView.signature === signature) {
    return cachedView.view;
  }
  const view = await deliveriesResolved();
  cachedView = { key, signature, view };
  return view;
}

export async function overview(req, res) {
  const view = await currentView();
  return sendJson(res, 200, {
    ok: true, scanned: view.scanned, roots: view.roots, deliveries: view.deliveries,
    unlocated: view.unlocated, errors: view.errors,
  });
}

export async function catalog(req, res) {
  const view = await currentView();
  return sendJson(res, 200, { ok: true, scanned: view.scanned, layers: view.catalog ? [view.catalog] : [] });
}

export async function layer(req, res, url) {
  const id = url.searchParams.get('id') || DELIVERIES_LAYER_ID;
  if (id !== DELIVERIES_LAYER_ID) return sendJson(res, 404, { ok: false, error: `couche de livraisons inconnue : ${id}` });
  const view = await currentView();
  if (!view.layer) return sendJson(res, 404, { ok: false, id, error: 'aucune livraison lisible' });
  return sendJson(res, 200, view.layer);
}

/** Géométrie complète et entière d’une zone ou d’un petit groupe, avec cache HTTP. */
export async function geometry(req, res, url) {
  const ids = url.searchParams.getAll('ids').flatMap((value) => value.split(',')).map((value) => value.trim()).filter(Boolean);
  const zones = url.searchParams.getAll('zone').map((value) => value.trim()).filter(Boolean);
  if (!ids.length && !zones.length) {
    return sendJson(res, 400, { ok: false, error: 'préciser ids ou zone' });
  }
  if (ids.length > MAX_GEOMETRY_IDS || zones.length > MAX_GEOMETRY_ZONES) {
    return sendJson(res, 400, { ok: false, error: `groupe trop grand (max ${MAX_GEOMETRY_IDS} ids, ${MAX_GEOMETRY_ZONES} zones)` });
  }
  const view = await currentView();
  const payload = deliveriesGeometry(view, { ids, zones });
  return sendJsonCached(req, res, payload, { cacheControl: GEOMETRY_CACHE_CONTROL });
}
