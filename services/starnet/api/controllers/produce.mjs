/**
 * Contrôleur de production — couche 4 : corps borné, refus typés, codes.
 */

import { readJsonBody } from '../http/body.mjs';
import { fail, sendJson } from '../http/respond.mjs';
import {
  ProduceConflict,
  ProduceFailed,
  ProduceInvalidAgent,
  ProduceInvalidModel,
  ProduceRosterUnreadable,
  ProduceUnknownAgent,
  produceCell,
} from '../services/produce.mjs';
import { tail } from '../util/text.mjs';

const MAX_PRODUCE_BODY = 16_384;

export async function produceController(req, res, next) {
  const pathname = String(req.url || '/').split(/[?#]/, 1)[0];
  if (pathname !== '/api/starnet/produce') return next();
  if (req.method !== 'POST')
    return sendJson(res, 405, { error: 'POST attendu.' });
  let body = null;
  try {
    body = await readJsonBody(req, { maxBytes: MAX_PRODUCE_BODY });
  } catch (error) {
    return sendJson(res, 400, {
      error: `Corps JSON illisible : ${error?.message || error}`,
    });
  }
  const agentId = String(body?.agentId || '').trim();
  try {
    const result = await produceCell(body);
    return sendJson(res, 200, {
      ok: true,
      agentId: result.agentId,
      name: result.name,
      model: result.model,
      produced: true,
      deliverable: result.deliverable,
      run: result.run,
      stdout: tail(result.stdout, 2_000),
      stderr: tail(result.stderr, 1_000),
    });
  } catch (error) {
    if (error instanceof ProduceInvalidAgent || error instanceof ProduceInvalidModel)
      return sendJson(res, 400, { error: error.message });
    if (error instanceof ProduceConflict)
      return sendJson(res, 409, {
        error: error.message,
        agentId: error.agentId,
      });
    if (error instanceof ProduceRosterUnreadable)
      return sendJson(res, 503, { error: error.message });
    if (error instanceof ProduceUnknownAgent)
      return sendJson(res, 404, { error: error.message });
    if (error instanceof ProduceFailed) {
      const { result } = error;
      return sendJson(res, 502, {
        ok: false,
        agentId,
        model: result.model,
        produced: false,
        error: result.timedOut
          ? 'Le run a dépassé le temps de production (240 s).'
          : 'Le run est terminé sans nouveau livrable tracé.',
        run: { code: result.code ?? null, ms: result.ms },
        stdout: tail(result.stdout),
        stderr: tail(result.stderr),
      });
    }
    return sendJson(res, 500, {
      ok: false,
      agentId,
      error: String(error?.message || error).slice(0, 500),
    });
  }
}
