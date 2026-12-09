/* Couche 4 — contrôleurs des couches servies. Aucune règle métier. */

import { sendJson } from '../http/json.mjs';
import { bboxParam, flagParam } from '../http/query.mjs';
import {
  defibrillatorPointsPayload,
  defibrillatorStatusPayload,
  gdpPointsPayload,
  gdpStatusPayload,
  placePointsPayload,
  placeStatusPayload,
} from '../services/layers.mjs';

export async function gdpStatus(req, res) {
  try {
    return sendJson(res, 200, await gdpStatusPayload());
  } catch (error) {
    return sendJson(res, 503, {
      ok: false,
      layerId: 'gdp',
      error: String(error?.message || error).slice(0, 300),
      code: 'GDP_UNAVAILABLE',
    });
  }
}

export async function gdpPoints(req, res, url) {
  try {
    return sendJson(
      res,
      200,
      await gdpPointsPayload({
        force: flagParam(url, 'force'),
        level: url.searchParams.get('level') || null,
        country: url.searchParams.get('country') || null,
        bbox: bboxParam(url),
        limit: Number(url.searchParams.get('limit')) || 5000,
      }),
    );
  } catch (error) {
    return sendJson(res, 503, {
      ok: false,
      layerId: 'gdp',
      error: String(error?.message || error).slice(0, 300),
      code: 'GDP_UNAVAILABLE',
    });
  }
}

export async function defibrillatorStatus(req, res) {
  try {
    return sendJson(res, 200, await defibrillatorStatusPayload());
  } catch (error) {
    return sendJson(res, 503, {
      ok: false,
      layerId: 'defibrillators',
      error: String(error?.message || error).slice(0, 300),
      code: 'DEFIBRILLATORS_UNAVAILABLE',
    });
  }
}

export async function defibrillatorPoints(req, res, url) {
  try {
    return sendJson(
      res,
      200,
      await defibrillatorPointsPayload({
        force: flagParam(url, 'force'),
        country: url.searchParams.get('country') || null,
        source: url.searchParams.get('source') || null,
        bbox: bboxParam(url),
        limit: Number(url.searchParams.get('limit')) || 5000,
      }),
    );
  } catch (error) {
    return sendJson(res, 503, {
      ok: false,
      layerId: 'defibrillators',
      error: String(error?.message || error).slice(0, 300),
      code: 'DEFIBRILLATORS_UNAVAILABLE',
    });
  }
}

export async function placeStatus(req, res, theme) {
  try {
    return sendJson(res, 200, await placeStatusPayload(theme));
  } catch (error) {
    return sendJson(res, 503, {
      ok: false,
      layerId: theme,
      error: String(error?.message || error).slice(0, 300),
      code: 'PLACES_UNAVAILABLE',
    });
  }
}

export async function placePoints(req, res, url, theme) {
  try {
    return sendJson(
      res,
      200,
      await placePointsPayload(theme, {
        force: flagParam(url, 'force'),
        category: url.searchParams.get('category') || null,
        bbox: bboxParam(url),
        limit: Number(url.searchParams.get('limit')) || 5000,
      }),
    );
  } catch (error) {
    return sendJson(res, 503, {
      ok: false,
      layerId: theme,
      error: String(error?.message || error).slice(0, 300),
      code: 'PLACES_UNAVAILABLE',
    });
  }
}
