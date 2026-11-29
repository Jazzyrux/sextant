/**
 * Inventaire des catalogues CKAN.
 *
 * Ce module ne télécharge pas 283 000 jeux : il demande à chaque portail son
 * nombre de jeux et ses facettes complètes (`res_format`, `organization`,
 * `license_id`). C'est le catalogue qui est visité en entier, pas chaque
 * ressource ; les compteurs et les formats viennent du portail lui-même.
 *
 * Les huit portails nationaux du registre sont joints aux portails CKAN
 * explicites de DataPortals.org. Un portail qui répond du HTML ou tombe en
 * erreur est consigné en échec, jamais compté comme vide.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const DEFAULT_CACHE = path.join(
  process.env.GEV_PIPELINE_CKAN_SURVEY ||
    path.join(ROOT, '.gev', 'pipeline', 'ckan'),
  'survey.json',
);
const WORLDPORTALS = path.join(ROOT, '.gev', 'macro', 'world-portals.json');
const TTL_MS = 12 * 60 * 60 * 1000;
const USER_AGENT = 'Sextant pipeline survey';

const NATIONAL_PORTALS = Object.freeze([
  ['au', 'data.gov.au', 'https://data.gov.au/data'],
  ['ca', 'open.canada.ca', 'https://open.canada.ca/data'],
  ['uk', 'data.gov.uk', 'https://data.gov.uk'],
  ['ua', 'data.gov.ua', 'https://data.gov.ua'],
  ['hk', 'data.gov.hk', 'https://data.gov.hk/en-data'],
  ['il', 'data.gov.il', 'https://data.gov.il'],
  ['cl', 'datos.gob.cl', 'https://datos.gob.cl'],
  ['ie', 'data.gov.ie', 'https://data.gov.ie'],
]);

function readJson(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function portalFromBase(id, label, base, source = 'registre') {
  const url = new URL(base);
  const pathname = url.pathname.replace(/\/+$/, '');
  const prefix = /\/api\/3$/.test(pathname)
    ? pathname.slice(0, -'/api/3'.length)
    : pathname.replace(/\/api\/3\/action$/, '');
  return {
    id,
    label,
    base: `${url.origin}${prefix}`,
    source,
  };
}

/** Les portails CKAN explicites de l'index DataPortals, dédupliqués par hôte. */
export function candidatePortals(worldFile = WORLDPORTALS) {
  const world = readJson(worldFile, null);
  const rows = Array.isArray(world?.portals) ? world.portals : [];
  return rows
    .filter((portal) => portal?.apiType === 'CKAN API')
    .map((portal) => {
      const endpoint = String(portal.apiEndpoint || '').trim();
      if (!endpoint) return null;
      try {
        return portalFromBase(
          `dp:${portal.id}`,
          portal.title || portal.id,
          endpoint,
          'DataPortals.org',
        );
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

export function surveyPortals(worldFile = WORLDPORTALS) {
  const seen = new Set();
  const rows = [];
  for (const [id, label, base] of NATIONAL_PORTALS) {
    const portal = portalFromBase(id, label, base, 'registre');
    const key = new URL(portal.base).host;
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push(portal);
  }
  for (const portal of candidatePortals(worldFile)) {
    const key = new URL(portal.base).host;
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push(portal);
  }
  return rows;
}

function facetCounts(facets, key) {
  const raw = facets?.[key];
  const values = Array.isArray(raw)
    ? raw.map((entry) => [entry?.name, entry?.count])
    : raw && typeof raw === 'object'
      ? Object.entries(raw)
      : [];
  return Object.fromEntries(
    values
      .map(([name, count]) => [String(name || '').trim(), Number(count)])
      .filter(([name, count]) => name && Number.isFinite(count)),
  );
}

/** Une requête `package_search` par portail, sans page de résultats. */
export async function surveyPortal(
  portal,
  { fetchImpl = globalThis.fetch, timeoutMs = 20_000 } = {},
) {
  const url = new URL(`${portal.base}/api/3/action/package_search`);
  url.searchParams.set('rows', '0');
  url.searchParams.set(
    'facet.field',
    JSON.stringify(['res_format', 'organization', 'license_id']),
  );
  url.searchParams.set('facet.limit', '50');
  try {
    const response = await fetchImpl(url, {
      headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const payload = await response.json();
    if (!payload || payload.success === false)
      throw new Error(
        String(payload?.error?.message || 'réponse CKAN en erreur').slice(
          0,
          200,
        ),
      );
    const result = payload.result || {};
    const formats = facetCounts(result.facets, 'res_format');
    return {
      id: portal.id,
      label: portal.label,
      base: portal.base,
      source: portal.source,
      ok: true,
      count: Number(result.count) || 0,
      formats,
      organizations: facetCounts(result.facets, 'organization'),
      licences: facetCounts(result.facets, 'license_id'),
      error: null,
    };
  } catch (error) {
    return {
      id: portal.id,
      label: portal.label,
      base: portal.base,
      source: portal.source,
      ok: false,
      count: null,
      formats: {},
      organizations: {},
      licences: {},
      error: String(error?.message || error).slice(0, 240),
    };
  }
}

function summarize(portals, generatedAt) {
  const ok = portals.filter((portal) => portal.ok);
  const errors = portals.filter((portal) => !portal.ok);
  const formats = {};
  for (const portal of ok) {
    for (const [format, count] of Object.entries(portal.formats)) {
      const key = format.trim() || 'inconnu';
      formats[key] = (formats[key] || 0) + count;
    }
  }
  return {
    version: 1,
    generatedAt,
    schema: 'ckan-survey/1',
    portalCount: portals.length,
    reachable: ok.length,
    failed: errors.length,
    datasets: ok.reduce((sum, portal) => sum + portal.count, 0),
    formats: Object.fromEntries(
      Object.entries(formats).sort((left, right) => right[1] - left[1]),
    ),
    portals,
    errors: errors.map((portal) => ({
      id: portal.id,
      label: portal.label,
      base: portal.base,
      error: portal.error,
    })),
  };
}

/** Enquête complète, avec un cache et une date explicite. */
export async function loadCkanSurvey({
  force = false,
  fetchImpl = globalThis.fetch,
  cacheFile = DEFAULT_CACHE,
  now = new Date(),
  worldFile = WORLDPORTALS,
  portals = null,
} = {}) {
  const cached = readJson(cacheFile, null);
  const age = cached?.generatedAt
    ? now.getTime() - Date.parse(cached.generatedAt)
    : Infinity;
  if (!force && cached && Number.isFinite(age) && age >= 0 && age < TTL_MS)
    return { ...cached, cached: true };
  const selected = portals || surveyPortals(worldFile);
  const results = await Promise.all(
    selected.map((portal) => surveyPortal(portal, { fetchImpl })),
  );
  const snapshot = summarize(results, now.toISOString());
  if (cacheFile) {
    fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
    const temporary = `${cacheFile}.${process.pid}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify(snapshot));
    fs.renameSync(temporary, cacheFile);
  }
  return { ...snapshot, cached: false };
}

export { DEFAULT_CACHE as CKAN_SURVEY_CACHE, NATIONAL_PORTALS };
