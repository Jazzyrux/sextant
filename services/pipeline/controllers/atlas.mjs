/* Couche 4 — contrôleurs Atlas. Aucune règle métier. */

import { sendJson } from '../http/json.mjs';
import { bboxParam, flagParam, limitParam } from '../http/query.mjs';
import {
  atlasLayerPoints,
  atlasLayerStatus,
  atlasOverview,
  atlasSqlStatusPayload,
  discoverAtlas,
} from '../services/atlas.mjs';

export async function overview(req, res) {
  return sendJson(res, 200, await atlasOverview());
}

export function sqlStatus(req, res) {
  return sendJson(res, 200, atlasSqlStatusPayload());
}

export async function discover(req, res, url) {
  const portal = url.searchParams.get('portal');
  if (!portal)
    return sendJson(res, 400, {
      error: 'portal requis',
      code: 'ATLAS_PORTAL_REQUIRED',
    });
  try {
    return sendJson(
      res,
      200,
      await discoverAtlas({
        portal,
        query: url.searchParams.get('q') || '',
        maxDatasets: limitParam(url, 'maxDatasets', 5),
        maxResources: limitParam(url, 'maxResources', 5),
        maxPages: limitParam(url, 'maxPages', 1),
        start: limitParam(url, 'start', 0),
      }),
    );
  } catch (error) {
    return sendJson(res, 502, {
      ok: false,
      error: String(error?.message || error).slice(0, 300),
      code: 'ATLAS_DISCOVERY_FAILED',
    });
  }
}

export async function layer(req, res, url, layerId, action) {
  try {
    if (action === 'status') {
      const status = await atlasLayerStatus(layerId, {
        force: flagParam(url, 'force'),
      });
      return sendJson(res, 200, status);
    }
    return sendJson(
      res,
      200,
      await atlasLayerPoints(layerId, {
        force: flagParam(url, 'force'),
        // Une page à la fois ; `limit=0` demande la couche entière. La route ne
        // pose aucun plafond de points : c'est le client qui boucle.
        limit: limitParam(url, 'limit', 5000),
        offset: limitParam(url, 'offset', 0),
        country: url.searchParams.get('country') || null,
        theme: url.searchParams.get('theme') || null,
        category: url.searchParams.get('category') || null,
        bbox: bboxParam(url),
        // Une couche dense peut demander une maille : elle est calculée sur
        // les points réels du magasin, jamais stockée à part.
        grid: Number(url.searchParams.get('grid')) || null,
      }),
    );
  } catch (error) {
    return sendJson(res, 503, {
      ok: false,
      layerId,
      error: String(error?.message || error).slice(0, 300),
      code: 'ATLAS_LAYER_UNAVAILABLE',
    });
  }
}
