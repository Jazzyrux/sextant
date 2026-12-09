/* Couche 3 — cas d'usage CKAN (silo, catalogue, géojson, extraction). */

import {
  analyzeCkanPortal,
  ckanSiloStatus,
  fetchCkanGeojson,
  inspectPackage,
  readSiloPoints,
  readSiloRows,
  searchCkanCatalog,
} from '../ckan.mjs';
import { loadCkanSurvey } from '../ckanSurvey.mjs';
import { askStarNet } from '../repositories/upstream.mjs';
import { toolPayload } from './tool-payload.mjs';

export function ckanStatus() {
  return ckanSiloStatus();
}

export function siloPortal() {
  return ckanSiloStatus().portals?.[0]?.portal || null;
}

export function ckanSurvey({ force }) {
  return loadCkanSurvey({ force });
}

export function ckanAnalysis(args) {
  return analyzeCkanPortal(args);
}

export function ckanCatalog(args) {
  return searchCkanCatalog(args);
}

export function ckanInspect(args) {
  return inspectPackage(args);
}

export function ckanRecords(args) {
  return readSiloRows(args);
}

export function ckanPoints(args) {
  const result = readSiloPoints(args);
  return { available: result.ok, ...result };
}

export function ckanExtract(args) {
  const query = new URLSearchParams();
  query.set('portal', String(args.portal || ''));
  for (const key of ['q', 'package', 'resource', 'country']) {
    const value = args[key];
    if (value) query.set(key, String(value));
  }
  for (const key of ['maxRecords', 'maxPackages']) {
    const value = Number(args[key]);
    if (Number.isFinite(value) && value > 0) query.set(key, String(value));
  }
  if (args.all) query.set('all', '1');
  if (args.reconcile) query.set('reconcile', '1');
  return askStarNet(`/api/macro/ckan/extract?${query}`, {
    method: 'POST',
    body: '{}',
    timeoutMs: 600_000,
  });
}

export async function ckanServices(args) {
  const payload = await toolPayload('pipeline_services', {
    portal: args.portal,
    query: args.query,
    maxPages: args.maxPages,
    maxPackages: args.maxPackages,
  });
  return { ...payload, schema: 'pipeline-services/1', portal: args.portal };
}

export function ckanGeojson(args) {
  return fetchCkanGeojson(args);
}
