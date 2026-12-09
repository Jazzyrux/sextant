/* Couche 4 — contrôleurs CKAN. Aucune règle métier. */

import { sendJson, readBody } from '../http/json.mjs';
import { bboxParam, flagParam, limitParam } from '../http/query.mjs';
import {
  ckanAnalysis,
  ckanCatalog,
  ckanExtract,
  ckanGeojson,
  ckanInspect,
  ckanPoints,
  ckanRecords,
  ckanServices,
  ckanStatus,
  ckanSurvey,
  siloPortal,
} from '../services/ckan.mjs';

export function status(req, res) {
  return sendJson(res, 200, ckanStatus());
}

export async function survey(req, res, url) {
  try {
    return sendJson(res, 200, await ckanSurvey({ force: flagParam(url, 'force') }));
  } catch (error) {
    return sendJson(res, 503, {
      ok: false,
      error: String(error?.message || error).slice(0, 300),
      code: 'CKAN_SURVEY_UNAVAILABLE',
    });
  }
}

export async function analysis(req, res, url) {
  const portal = url.searchParams.get('portal');
  if (!portal)
    return sendJson(res, 400, {
      error: 'portal requis',
      code: 'CKAN_PORTAL_REQUIRED',
    });
  try {
    return sendJson(
      res,
      200,
      await ckanAnalysis({
        target: portal,
        query: url.searchParams.get('q') || '',
        maxPages: limitParam(url, 'maxPages', 3),
        maxPackages: limitParam(url, 'maxPackages', 1000),
        limit: Number(url.searchParams.get('limit')) || 200,
      }),
    );
  } catch (error) {
    return sendJson(res, 400, {
      error: String(error?.message || error).slice(0, 300),
      code: 'CKAN_ANALYSIS_FAILED',
    });
  }
}

export async function catalog(req, res, url) {
  const portal = url.searchParams.get('portal');
  if (!portal)
    return sendJson(res, 400, {
      error: 'portal requis',
      code: 'CKAN_PORTAL_REQUIRED',
    });
  try {
    return sendJson(
      res,
      200,
      await ckanCatalog({
        target: portal,
        query: url.searchParams.get('q') || '',
        limit: Number(url.searchParams.get('limit')) || 50,
        maxPages: limitParam(url, 'maxPages', 3),
        maxPackages: limitParam(url, 'maxPackages', 500),
      }),
    );
  } catch (error) {
    return sendJson(res, 400, {
      error: String(error?.message || error).slice(0, 300),
      code: 'CKAN_CATALOG_FAILED',
    });
  }
}

export async function inspect(req, res, url) {
  const portal = url.searchParams.get('portal');
  const packageId = url.searchParams.get('package');
  if (!portal || !packageId)
    return sendJson(res, 400, {
      error: 'portal et package requis',
      code: 'CKAN_PACKAGE_REQUIRED',
    });
  try {
    return sendJson(res, 200, await ckanInspect({ target: portal, packageId }));
  } catch (error) {
    return sendJson(res, 400, {
      error: String(error?.message || error).slice(0, 300),
      code: 'CKAN_INSPECT_FAILED',
    });
  }
}

export function records(req, res, url) {
  try {
    return sendJson(
      res,
      200,
      ckanRecords({
        portal: url.searchParams.get('portal'),
        dataset: url.searchParams.get('dataset'),
        resource: url.searchParams.get('resource'),
        offset: Number(url.searchParams.get('offset')) || 0,
        limit: Number(url.searchParams.get('limit')) || 100,
      }),
    );
  } catch (error) {
    return sendJson(res, 503, {
      error: String(error?.message || error).slice(0, 300),
      code: 'CKAN_SILO_UNAVAILABLE',
    });
  }
}

export function points(req, res, url) {
  try {
    return sendJson(
      res,
      200,
      ckanPoints({
        portal: url.searchParams.get('portal'),
        dataset: url.searchParams.get('dataset'),
        resource: url.searchParams.get('resource'),
        limit: Number(url.searchParams.get('limit')) || 20_000,
        scanLimit: Number(url.searchParams.get('scanLimit')) || 50_000,
        bbox: bboxParam(url),
      }),
    );
  } catch (error) {
    return sendJson(res, 503, {
      available: false,
      error: String(error?.message || error).slice(0, 300),
      code: 'CKAN_POINTS_UNAVAILABLE',
    });
  }
}

export async function extract(req, res, url) {
  const body = await readBody(req);
  const portal = String(body.portal || url.searchParams.get('portal') || '');
  if (!portal)
    return sendJson(res, 400, {
      error: 'portal requis',
      code: 'CKAN_PORTAL_REQUIRED',
    });
  const args = { portal };
  for (const key of ['q', 'package', 'resource', 'country']) {
    args[key] = body[key] || url.searchParams.get(key);
  }
  for (const key of ['maxRecords', 'maxPackages']) {
    args[key] = Number(body[key] ?? url.searchParams.get(key));
  }
  args.all = Boolean(body.all || url.searchParams.get('all') === '1');
  args.reconcile = Boolean(
    body.reconcile || url.searchParams.get('reconcile') === '1',
  );
  try {
    return sendJson(res, 200, await ckanExtract(args));
  } catch (error) {
    return sendJson(res, 502, {
      error: String(error?.message || error).slice(0, 300),
      code: 'CKAN_EXTRACT_FAILED',
    });
  }
}

export async function services(req, res, url) {
  const portal = url.searchParams.get('portal') || siloPortal();
  if (!portal)
    return sendJson(res, 400, {
      error: 'portal requis (aucun portail dans le silo)',
      code: 'CKAN_PORTAL_REQUIRED',
    });
  try {
    return sendJson(
      res,
      200,
      await ckanServices({
        portal,
        query: url.searchParams.get('q') || '',
        maxPages: limitParam(url, 'maxPages', 3),
        maxPackages: limitParam(url, 'maxPackages', 500),
      }),
    );
  } catch (error) {
    return sendJson(res, 502, {
      error: String(error?.message || error).slice(0, 300),
      code: 'CKAN_SERVICES_FAILED',
    });
  }
}

export async function geojson(req, res, url) {
  const portal = url.searchParams.get('portal') || siloPortal();
  if (!portal)
    return sendJson(res, 400, {
      error: 'portal requis (aucun portail dans le silo)',
      code: 'CKAN_PORTAL_REQUIRED',
    });
  try {
    return sendJson(
      res,
      200,
      await ckanGeojson({
        target: portal,
        query: url.searchParams.get('q') || '',
        maxPages: limitParam(url, 'maxPages', 3),
        maxPackages: limitParam(url, 'maxPackages', 300),
        maxResources: Number(url.searchParams.get('maxResources')) || 3,
      }),
    );
  } catch (error) {
    return sendJson(res, 502, {
      error: String(error?.message || error).slice(0, 300),
      code: 'CKAN_GEOJSON_FAILED',
    });
  }
}
