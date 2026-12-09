/* Couche 4 — contrôleurs des jeux de données. Aucune règle métier. */

import { sendJson, readBody } from '../http/json.mjs';
import { datasetsPage, runDatasets, scanDatasets } from '../services/datasets.mjs';

export async function datasets(req, res, url) {
  try {
    return sendJson(
      res,
      200,
      await datasetsPage({
        limit: Number(url.searchParams.get('limit')) || 25,
        status: url.searchParams.get('status') || '',
      }),
    );
  } catch (error) {
    return sendJson(res, 503, {
      error: String(error?.message || error).slice(0, 300),
      code: 'STARNET_UNAVAILABLE',
    });
  }
}

export async function scan(req, res) {
  const body = await readBody(req);
  const pages = Math.max(1, Math.min(Number(body.pages) || 1, 20));
  try {
    return sendJson(res, 200, await scanDatasets(pages));
  } catch (error) {
    return sendJson(res, 503, {
      error: String(error?.message || error).slice(0, 300),
      code: 'PIPELINE_SCAN_FAILED',
    });
  }
}

export async function run(req, res) {
  const body = await readBody(req);
  const limit = Math.max(1, Math.min(Number(body.limit) || 1, 20));
  try {
    return sendJson(
      res,
      200,
      await runDatasets({ limit, force: body.force, ids: body.ids }),
    );
  } catch (error) {
    return sendJson(res, 503, {
      error: String(error?.message || error).slice(0, 300),
      code: 'PIPELINE_RUN_FAILED',
    });
  }
}
