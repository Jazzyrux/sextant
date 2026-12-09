/**
 * Contrôleur de notation — couche 4 : corps, validation d'entrée typée, code.
 */

import { readJsonBody } from '../http/body.mjs';
import { fail, sendJson } from '../http/respond.mjs';
import {
  HarnessUnavailable,
  RatingInputError,
  rateDeliverable,
} from '../services/ratings.mjs';

export async function ratingsController(req, res, next) {
  const pathname = String(req.url || '/').split(/[?#]/, 1)[0];
  if (pathname !== '/api/starnet/city/rate') return next();
  if (req.method !== 'POST')
    return sendJson(res, 405, { error: 'POST attendu.' });
  let body = null;
  try {
    body = await readJsonBody(req);
  } catch {
    return sendJson(res, 400, { error: 'Corps JSON illisible.' });
  }
  try {
    const { status, body: payload } = await rateDeliverable(body);
    return sendJson(res, status, payload);
  } catch (error) {
    if (error instanceof RatingInputError)
      return sendJson(res, 400, { error: error.message });
    if (error instanceof HarnessUnavailable)
      return sendJson(res, 503, {
        error: error.message,
        detail: error.detail,
      });
    return fail(req, res, error);
  }
}
