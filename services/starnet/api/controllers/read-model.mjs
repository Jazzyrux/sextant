/**
 * Contrôleur des lectures StarNet — couche 4 : méthode, requête, réponse.
 */

import { fail, sendJson } from '../http/respond.mjs';
import {
  ReadModelNotFound,
  RoadmapUnavailable,
  readModel,
} from '../services/read-model.mjs';

export function readModelController({ root }) {
  return async function handleRead(req, res, next) {
    const url = new URL(req.url || '/', 'http://localhost');
    const pathname = url.pathname.replace(/\/+$/, '') || '/';
    // POST only: the route below owns it; this read mount must not turn it into a 405.
    if (pathname === '/produce') return next();
    if (req.method !== 'GET')
      return sendJson(res, 405, {
        error:
          'StarNet expose des lectures ; les commandes passent par les routes agents.',
      });
    try {
      const { body, corsOrigin } = await readModel({
        pathname,
        url,
        origin: req.headers.origin,
        root,
      });
      return sendJson(
        res,
        200,
        body,
        corsOrigin
          ? { 'Access-Control-Allow-Origin': corsOrigin, Vary: 'Origin' }
          : null,
      );
    } catch (error) {
      if (error instanceof ReadModelNotFound)
        return sendJson(res, 404, { error: error.message });
      if (error instanceof RoadmapUnavailable)
        return sendJson(res, 503, {
          error: error.message,
          detail: error.detail,
          file: 'data/starnet/roadmap.json',
        });
      return fail(req, res, error);
    }
  };
}
