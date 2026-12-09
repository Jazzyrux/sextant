/* Couche 4 — contrôleur de relais vers StarNet. Aucune règle métier. */

import { sendJson } from '../http/json.mjs';
import { forwardStarNet } from '../services/forward.mjs';

export async function forward(req, res, url, pathname) {
  try {
    return sendJson(
      res,
      200,
      await forwardStarNet(pathname, url.searchParams.toString()),
    );
  } catch (error) {
    return sendJson(res, 503, {
      error: String(error?.message || error).slice(0, 300),
      code: 'STARNET_UNAVAILABLE',
    });
  }
}
