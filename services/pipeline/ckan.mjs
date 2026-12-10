/**
 * CKAN — la source branchée dans le pipeline, pas le pipeline client d'un MCP.
 *
 * Ce module ne dépend d'aucun agent StarNet : il parle directement à l'Action
 * API publique d'un portail CKAN, classe ses ressources et lit le silo SQLite
 * que l'extraction a rempli. Le serveur MCP du pipeline expose ensuite ces
 * gestes comme des outils génériques.
 *
 * Ce qu'il ne fait pas : inventer un total, une coordonnée ou une ressource.
 * Un catalogue non terminé est `complete: false`, une ligne sans coordonnées
 * est comptée, un service sans URL reste hors de la liste.
 */

import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import {
  assertPublicUrl,
  ckanUrl,
  createPackageWithResources,
  packageUrl,
  resourceUrl,
  siloPath,
} from '../shared/ckan.js';

export { assertPublicUrl, siloPath };
export { pointFromRecord, readSiloPoints } from '../shared/ckan.js';

const USER_AGENT = 'Sextant pipeline';
const ACTION_TIMEOUT_MS = 45_000;
const MAX_REDIRECTS = 4;
const SEARCH_ROWS = 1000;
const MAX_PACKAGES = 50_000;
const ANALYSIS_TTL_MS = 5 * 60 * 1000;
const analysisCache = new Map();

const GEO_KINDS = new Set(['geojson', 'kml', 'wms', 'wfs', 'arcgis', 'raster']);
const SERVICE_KINDS = new Set(['wms', 'wfs', 'arcgis']);

/** Ce qu'une URL CKAN désigne : portail, jeu ou ressource. */
export function parseCkanTarget(input) {
  const url = assertPublicUrl(input);
  const pathname = url.pathname.replace(/\/+$/, '');
  const action = pathname.match(/^(.*)\/api\/3\/action(?:\/[^/]*)?$/);
  let basePath = action ? action[1] : pathname;
  const packageMatch = basePath.match(/\/dataset\/([^/]+)/);
  const resourceMatch = basePath.match(/\/resource\/([^/]+)/);
  if (packageMatch) basePath = basePath.slice(0, packageMatch.index);
  else if (resourceMatch) basePath = basePath.slice(0, resourceMatch.index);
  basePath = basePath.replace(/\/+$/, '');
  return {
    portal: `${url.origin}${basePath}`,
    origin: url.origin,
    actionBase: `${url.origin}${basePath}/api/3/action`,
    packageId: packageMatch ? decodeURIComponent(packageMatch[1]) : null,
    resourceId: resourceMatch ? decodeURIComponent(resourceMatch[1]) : null,
  };
}

async function fetchFollowing(
  url,
  { fetchImpl, timeoutMs, signal, accept = 'application/json' } = {},
) {
  let current = assertPublicUrl(url);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      timeoutMs || ACTION_TIMEOUT_MS,
    );
    if (signal)
      signal.addEventListener('abort', () => controller.abort(), {
        once: true,
      });
    let response;
    try {
      response = await fetchImpl(current.href, {
        redirect: 'manual',
        signal: controller.signal,
        headers: { Accept: accept, 'User-Agent': USER_AGENT },
      });
    } finally {
      clearTimeout(timer);
    }
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers?.get?.('location');
      if (!location) return response;
      current = assertPublicUrl(new URL(location, current).href);
      continue;
    }
    return response;
  }
  throw new Error('Trop de redirections');
}

async function ckanAction(target, action, params, options = {}) {
  const response = await fetchFollowing(
    ckanUrl(target, action, params),
    options,
  );
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const body = await response.json().catch(() => null);
  if (!body || typeof body !== 'object') throw new Error('réponse non JSON');
  if (body.success === false)
    throw new Error(
      String(body?.error?.message || `${action} refusé`).slice(0, 200),
    );
  return body.result ?? null;
}

/** Toutes les pages de `package_search`, plafonnées explicitement. */
export async function searchAllPackages({
  target,
  query = '',
  rows = SEARCH_ROWS,
  maxPages = 0,
  maxPackages = 0,
  stopAfter = 0,
  fetchImpl = globalThis.fetch,
  signal = null,
} = {}) {
  const parsed = typeof target === 'string' ? parseCkanTarget(target) : target;
  const seen = new Set();
  const packages = [];
  let announced = null;
  let pages = 0;
  let complete = false;
  let reason = null;
  const limit = Math.max(1, Math.min(Number(rows) || SEARCH_ROWS, 10_000));
  const pageLimit = Math.max(0, Number(maxPages) || 0);
  const packageLimit = Math.max(0, Number(maxPackages) || 0);
  const resultLimit = Math.max(0, Number(stopAfter) || 0);
  let stopped = false;
  let start = 0;
  for (;;) {
    if (pageLimit && pages >= pageLimit) {
      reason = `plafond de ${pageLimit} page(s) atteint`;
      break;
    }
    if (packageLimit && packages.length >= packageLimit) {
      reason = `plafond de ${packageLimit} jeu(x) atteint`;
      break;
    }
    let result;
    try {
      result = await ckanAction(
        parsed,
        'package_search',
        { q: query || undefined, rows: limit, start },
        { fetchImpl, signal },
      );
    } catch (error) {
      reason = String(error?.message || error).slice(0, 200);
      break;
    }
    const batch = Array.isArray(result?.results) ? result.results : [];
    if (announced === null) {
      const count = Number(result?.count);
      announced = Number.isFinite(count) ? count : null;
    }
    pages += 1;
    const before = packages.length;
    for (const dataset of batch) {
      const id = String(dataset?.id || dataset?.name || '');
      if (!id || seen.has(id)) continue;
      seen.add(id);
      packages.push(dataset);
      if (resultLimit && packages.length >= resultLimit) {
        stopped = true;
        break;
      }
      if (packageLimit && packages.length >= packageLimit) break;
    }
    if (stopped) {
      // The cap and the portal's announced count can coincide: that is a
      // complete read. Compare with the rows actually consumed, not with the
      // whole batch, because the loop can stop inside that batch.
      const consumed = start + (packages.length - before);
      if (announced !== null && consumed >= announced) {
        complete = true;
        reason = null;
      } else {
        reason = resultLimit
          ? `limite de ${resultLimit} résultat(s) atteinte`
          : `plafond de ${packageLimit} jeu(x) atteint`;
      }
      break;
    }
    if (!batch.length) {
      complete = true;
      break;
    }
    if (announced !== null && start + batch.length >= announced) {
      complete = true;
      break;
    }
    if (packages.length === before) {
      reason = 'le portail a rendu la même page (start ignoré)';
      break;
    }
    start += batch.length;
    if (packages.length >= MAX_PACKAGES) {
      reason = `plafond absolu de ${MAX_PACKAGES} jeux atteint`;
      break;
    }
  }
  return {
    portal: parsed.portal,
    query,
    packages,
    total: announced,
    pages,
    complete,
    reason,
    truncated: Boolean(reason),
  };
}

/** Une fiche de jeu, avec ses ressources telles que le portail les publie. */
export const packageWithResources = createPackageWithResources({
  parseTarget: parseCkanTarget,
  ckanAction,
});

/** Une recherche directe dans un datastore CKAN, sans passer par StarNet. */
export async function datastoreSearch({
  target,
  resourceId,
  limit = 100,
  offset = 0,
  fetchImpl = globalThis.fetch,
  signal = null,
} = {}) {
  const parsed = typeof target === 'string' ? parseCkanTarget(target) : target;
  const id = resourceId || parsed.resourceId;
  if (!id) throw new Error('resource requis');
  return ckanAction(
    parsed,
    'datastore_search',
    {
      resource_id: id,
      limit: Math.max(1, Math.min(Number(limit) || 100, 5000)),
      offset: Math.max(0, Number(offset) || 0),
    },
    { fetchImpl, signal },
  );
}

function formatOf(resource) {
  return String(resource?.format || '')
    .trim()
    .toUpperCase();
}

function urlOf(resource) {
  return String(resource?.url || '').toLowerCase();
}

/**
 * Le type réel d'une ressource CKAN. `datastore` est un indicateur séparé :
 * un CSV peut être à la fois tabulaire et interrogeable dans le datastore.
 */
export function classifyResource(resource) {
  const format = formatOf(resource);
  const url = urlOf(resource);
  const datastore = Boolean(resource?.datastore_active);
  // The URL's service parameter wins over a mislabelled format: a resource
  // tagged `WMS` whose URL is a WFS endpoint is a WFS service.
  const urlService = /[?&]service=(wms|wfs)(?:&|$)/i.exec(url)?.[1] || null;
  let kind = 'other';
  if (format === 'GEOJSON' || /\.geojson(?:\.gz)?(?:\?|$)/i.test(url))
    kind = 'geojson';
  else if (
    format === 'KML' ||
    format === 'KMZ' ||
    /\.kml(?:\.gz)?(?:\?|$)/i.test(url)
  )
    kind = 'kml';
  else if (
    format === 'WFS' ||
    urlService === 'wfs' ||
    /\/wfs(?:\?|$|\/)/i.test(url)
  )
    kind = 'wfs';
  else if (
    format === 'WMS' ||
    urlService === 'wms' ||
    /\/wms(?:\?|$|\/)/i.test(url)
  )
    kind = 'wms';
  else if (
    format === 'ARCGIS' ||
    /\/(?:map|feature|image)server(?:\/|$|\?)/i.test(url)
  )
    kind = 'arcgis';
  else if (
    ['GEOTIFF', 'TIFF', 'TIF', 'RASTER', 'ECW', 'JP2', 'IMG'].includes(
      format,
    ) ||
    /\.(?:tif|tiff|geotiff|ecw|jp2)(?:\?|$)/i.test(url)
  )
    kind = 'raster';
  else if (
    ['CSV', 'TSV', 'XLS', 'XLSX', 'ODS', 'PARQUET'].includes(format) ||
    /\.(?:csv|tsv|xls|xlsx|ods|parquet)(?:\.gz)?(?:\?|$)/i.test(url)
  )
    kind = 'tabular';
  else if (
    ['JSON', 'JSONL', 'NDJSON'].includes(format) ||
    /\.(?:json|jsonl|ndjson)(?:\.gz)?(?:\?|$)/i.test(url)
  )
    kind = 'json';
  else if (
    ['XML', 'RDF', 'RSS', 'ATOM'].includes(format) ||
    /\.(?:xml|rdf|rss|atom)(?:\.gz)?(?:\?|$)/i.test(url)
  )
    kind = 'xml';
  else if (
    ['PDF', 'DOC', 'DOCX', 'TXT', 'MD', 'HTML', 'RTF'].includes(format) ||
    /\.(?:pdf|docx?|txt|md|html?|rtf)(?:\?|$)/i.test(url)
  )
    kind = 'document';
  else if (
    ['ZIP', 'GZ', 'GZIP', 'TAR', '7Z', 'RAR', 'BZ2'].includes(format) ||
    /\.(?:zip|gz|tgz|tar|7z|rar|bz2)(?:\?|$)/i.test(url)
  )
    kind = 'archive';
  else if (format === 'API' || /\/api(?:\/|$|\?)/i.test(url)) kind = 'api';
  return {
    kind,
    format: format || null,
    datastore,
    geo: GEO_KINDS.has(kind),
    service: SERVICE_KINDS.has(kind),
  };
}

/** Le catalogue CKAN, sans télécharger les ressources. */
export async function searchCkanCatalog({
  target,
  query = '',
  maxPages = 0,
  maxPackages = 0,
  limit = 50,
  fetchImpl = globalThis.fetch,
  signal = null,
} = {}) {
  const parsed = parseCkanTarget(target);
  const resultLimit = Math.max(1, Math.min(Number(limit) || 50, 500));
  const search = await searchAllPackages({
    target: parsed,
    query,
    maxPages,
    maxPackages,
    stopAfter: resultLimit,
    fetchImpl,
    signal,
  });
  const rows = search.packages.slice(0, resultLimit).map((dataset) => ({
    id: dataset.id || dataset.name || null,
    name: dataset.name || null,
    title: dataset.title || dataset.name || dataset.id || null,
    organisation:
      dataset.organization?.title || dataset.organization?.name || null,
    licence: dataset.license_title || dataset.license_id || null,
    resources: Array.isArray(dataset.resources) ? dataset.resources.length : 0,
    formats: [
      ...new Set(
        (Array.isArray(dataset.resources) ? dataset.resources : [])
          .map((resource) => formatOf(resource))
          .filter(Boolean),
      ),
    ],
    updated: dataset.metadata_modified || null,
    url: packageUrl(parsed.portal, dataset),
  }));
  return {
    ok: true,
    portal: parsed.portal,
    query,
    total: search.total,
    returned: rows.length,
    pages: search.pages,
    complete: search.complete,
    truncated: search.truncated || rows.length < search.packages.length,
    reason: search.reason,
    datasets: rows,
  };
}

/** Une fiche de jeu avec chaque ressource classée. */
export async function inspectPackage({
  target,
  packageId,
  fetchImpl = globalThis.fetch,
  signal = null,
} = {}) {
  const { target: parsed, dataset } = await packageWithResources({
    target,
    packageId,
    fetchImpl,
    signal,
  });
  const resources = (
    Array.isArray(dataset?.resources) ? dataset.resources : []
  ).map((resource) => {
    const classification = classifyResource(resource);
    return {
      id: resource.id || null,
      name: resource.name || resource.id || null,
      format: classification.format,
      kind: classification.kind,
      datastore: classification.datastore,
      geo: classification.geo,
      service: classification.service,
      url: resource.url || null,
      page: resourceUrl(parsed.portal, dataset, resource),
      size: Number(resource.size) || null,
      updated: resource.last_modified || null,
    };
  });
  return {
    ok: true,
    portal: parsed.portal,
    id: dataset?.id || dataset?.name || packageId || null,
    name: dataset?.name || null,
    title: dataset?.title || dataset?.name || dataset?.id || null,
    organisation:
      dataset?.organization?.title || dataset?.organization?.name || null,
    licence: dataset?.license_title || dataset?.license_id || null,
    notes: dataset?.notes || null,
    updated: dataset?.metadata_modified || null,
    url: packageUrl(parsed.portal, dataset),
    resources,
    kinds: countBy(resources, (row) => row.kind),
  };
}

function countBy(rows, keyOf) {
  const out = {};
  for (const row of rows) {
    const key = keyOf(row) || 'other';
    out[key] = (out[key] || 0) + 1;
  }
  return out;
}

function topFormats(rows, limit = 20) {
  const counts = countBy(rows, (row) => row.format || 'INCONNU');
  return Object.entries(counts)
    .sort((left, right) => right[1] - left[1])
    .slice(0, limit)
    .map(([format, count]) => ({ format, count }));
}

/**
 * L'analyse demandée : tous les types de ressources d'un portail, comptés sur
 * les fiches réellement lues, avec les services et GeoJSON qui peuvent devenir
 * des couches. Aucun type n'est supposé présent avant d'avoir été vu.
 */
export async function analyzeCkanPortal({
  target,
  query = '',
  maxPages = 0,
  maxPackages = 0,
  limit = 200,
  rows = 100,
  fetchImpl = globalThis.fetch,
  signal = null,
} = {}) {
  const parsed = parseCkanTarget(target);
  const cacheKey = `${parsed.portal}|${query}|${maxPages}|${maxPackages}|${rows}|${limit}`;
  const cached = analysisCache.get(cacheKey);
  if (cached && Date.now() - cached.at < ANALYSIS_TTL_MS) return cached.value;
  const search = await searchAllPackages({
    target: parsed,
    query,
    rows,
    maxPages,
    maxPackages,
    fetchImpl,
    signal,
  });
  const resources = [];
  const services = [];
  const geoResources = [];
  let datasetsWithResources = 0;
  for (const dataset of search.packages) {
    const list = Array.isArray(dataset.resources) ? dataset.resources : [];
    if (list.length) datasetsWithResources += 1;
    for (const resource of list) {
      const classification = classifyResource(resource);
      const row = {
        datasetId: dataset.id || dataset.name || null,
        dataset: dataset.title || dataset.name || dataset.id || null,
        id: resource.id || null,
        name: resource.name || resource.id || null,
        format: classification.format,
        kind: classification.kind,
        datastore: classification.datastore,
        geo: classification.geo,
        service: classification.service,
        url: resource.url || null,
        page: resourceUrl(parsed.portal, dataset, resource),
      };
      resources.push(row);
      if (row.service && row.url) services.push(row);
      if (row.geo && row.url && !row.service) geoResources.push(row);
    }
  }
  const counts = countBy(resources, (row) => row.kind);
  const datastore = resources.filter((row) => row.datastore).length;
  const layers = [];
  layers.push({
    id: 'ckan-points',
    source: 'ckan',
    kind: 'points',
    label: 'CKAN — lignes géolocalisées du silo',
    endpoint: '/api/pipeline/ckan/points',
    portal: parsed.portal,
    geometry: 'point',
  });
  for (const row of geoResources.slice(0, 50)) {
    layers.push({
      id: `ckan-${row.kind}-${String(row.id || row.name || layers.length).slice(0, 40)}`,
      source: 'ckan',
      kind: row.kind,
      label: row.name || row.dataset || 'Ressource CKAN',
      url: row.url,
      page: row.page,
      dataset: row.dataset,
      format: row.format,
      geometry: row.kind === 'geojson' ? 'mixed' : row.kind,
    });
  }
  for (const row of services.slice(0, 50)) {
    layers.push({
      id: `ckan-${row.kind}-${String(row.id || row.name || layers.length).slice(0, 40)}`,
      source: 'ckan',
      kind: row.kind,
      label: row.name || row.dataset || 'Service CKAN',
      url: row.url,
      page: row.page,
      dataset: row.dataset,
      format: row.format,
      service: true,
    });
  }
  const result = {
    ok: true,
    schema: 'pipeline-ckan-analysis/1',
    portal: parsed.portal,
    query,
    total: search.total,
    packages: search.packages.length,
    datasetsWithResources,
    pages: search.pages,
    complete: search.complete,
    truncated: search.truncated,
    reason: search.reason,
    resources: resources.length,
    datastore,
    counts,
    formats: topFormats(resources),
    services: services.slice(0, limit),
    geoResources: geoResources.slice(0, limit),
    layers,
    samples: resources.slice(
      0,
      Math.max(1, Math.min(Number(limit) || 200, 1000)),
    ),
  };
  analysisCache.set(cacheKey, { at: Date.now(), value: result });
  return result;
}

const MAX_GEOJSON_BYTES = 8 * 1024 * 1024;

async function fetchTextResource(
  url,
  {
    fetchImpl = globalThis.fetch,
    signal = null,
    maxBytes = MAX_GEOJSON_BYTES,
  } = {},
) {
  const response = await fetchFollowing(url, {
    fetchImpl,
    signal,
    accept: 'application/geo+json,application/json,*/*',
    timeoutMs: 45_000,
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const declared = Number(response.headers?.get?.('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes)
    throw new Error(
      `fichier de ${Math.round(declared / (1024 * 1024))} Mo (plafond ${Math.round(maxBytes / (1024 * 1024))} Mo)`,
    );
  const body = await response.text();
  if (body.length > maxBytes) throw new Error('fichier au-delà du plafond');
  return body;
}

function featuresOf(value) {
  if (!value || typeof value !== 'object') return [];
  if (value.type === 'FeatureCollection' && Array.isArray(value.features))
    return value.features;
  if (value.type === 'Feature') return [value];
  if (Array.isArray(value)) return value.flatMap(featuresOf);
  return [];
}

/**
 * Les ressources GeoJSON d'un portail, chargées et fusionnées en une seule
 * collection. Chaque ressource garde sa fiche et son URL ; une ressource qui
 * échoue est nommée, jamais remplacée par des features inventées.
 */
export async function fetchCkanGeojson({
  target,
  query = '',
  maxPages = 3,
  maxPackages = 0,
  maxResources = 3,
  fetchImpl = globalThis.fetch,
  signal = null,
} = {}) {
  const parsed = parseCkanTarget(target);
  const analysis = await analyzeCkanPortal({
    target: parsed.portal,
    query,
    maxPages,
    maxPackages,
    limit: 500,
    fetchImpl,
    signal,
  });
  const resources = analysis.geoResources
    .filter((resource) => resource.kind === 'geojson')
    .slice(0, Math.max(1, Math.min(Number(maxResources) || 3, 10)));
  const features = [];
  const loaded = [];
  const errors = [];
  for (const resource of resources) {
    if (!resource.url) {
      errors.push({ resource: resource.name, error: 'URL absente' });
      continue;
    }
    try {
      const body = await fetchTextResource(resource.url, { fetchImpl, signal });
      const parsedJson = JSON.parse(body);
      const rows = featuresOf(parsedJson);
      if (!rows.length) throw new Error('aucune feature GeoJSON');
      for (const feature of rows) {
        if (!feature || typeof feature !== 'object' || !feature.geometry)
          continue;
        features.push({
          ...feature,
          properties: {
            ...(feature.properties || {}),
            ckanDataset: resource.dataset,
            ckanResource: resource.name,
            ckanUrl: resource.page,
          },
        });
      }
      loaded.push({
        id: resource.id,
        name: resource.name,
        dataset: resource.dataset,
        page: resource.page,
        url: resource.url,
        features: rows.length,
      });
    } catch (error) {
      errors.push({
        resource: resource.name || resource.id || resource.url,
        error: String(error?.message || error).slice(0, 220),
      });
    }
  }
  return {
    ok: true,
    schema: 'pipeline-geojson/1',
    portal: parsed.portal,
    query,
    packages: analysis.packages,
    resources: loaded.length,
    availableResources: analysis.geoResources.filter(
      (resource) => resource.kind === 'geojson',
    ).length,
    features: features.length,
    truncated:
      analysis.truncated ||
      analysis.geoResources.filter((resource) => resource.kind === 'geojson')
        .length > resources.length,
    geojson: { type: 'FeatureCollection', features },
    sources: loaded,
    errors,
  };
}

/* ------------------------------------------------------------------ */
/* Silo SQLite — lecture seulement                                     */
/* ------------------------------------------------------------------ */

function rowsFromDb(db, sql, params = []) {
  try {
    return db.prepare(sql).all(...params);
  } catch {
    return [];
  }
}

/** L'état du silo, sans en créer un s'il n'existe pas encore. */
export function ckanSiloStatus({ file = siloPath() } = {}) {
  if (file !== ':memory:' && !fs.existsSync(file))
    return { available: false, path: file, records: 0, portals: [], runs: [] };
  let db;
  try {
    db = new DatabaseSync(file, { readOnly: true });
    const total = db
      .prepare('SELECT COUNT(*) AS total FROM records')
      .get()?.total;
    const portals = rowsFromDb(
      db,
      'SELECT portal, COUNT(*) AS records, MAX(first_seen) AS lastSeen FROM records GROUP BY portal ORDER BY records DESC',
    );
    const runs = rowsFromDb(
      db,
      'SELECT * FROM runs ORDER BY started_at DESC LIMIT 10',
    );
    const byResource = rowsFromDb(
      db,
      'SELECT resource, dataset, COUNT(*) AS records FROM records GROUP BY resource ORDER BY records DESC LIMIT 20',
    );
    return {
      available: true,
      path: file,
      records: Number(total) || 0,
      portals: portals.map((row) => ({
        portal: row.portal,
        records: Number(row.records) || 0,
        lastSeen: row.lastSeen
          ? new Date(Number(row.lastSeen)).toISOString()
          : null,
      })),
      resources: byResource.map((row) => ({
        resource: row.resource,
        dataset: row.dataset,
        records: Number(row.records) || 0,
      })),
      runs: runs.map((row) => ({
        id: row.id,
        startedAt: new Date(Number(row.started_at)).toISOString(),
        finishedAt: row.finished_at
          ? new Date(Number(row.finished_at)).toISOString()
          : null,
        status: row.status,
        portal: row.portal,
        target: row.target,
        query: row.query,
        rowsRead: Number(row.rows_read) || 0,
        rowsNew: Number(row.rows_new) || 0,
        rowsDuplicate: Number(row.rows_dup) || 0,
        companies: Number(row.companies) || 0,
        inserted: Number(row.inserted) || 0,
        matched: Number(row.matched) || 0,
        unmapped: Number(row.unmapped) || 0,
        error: row.error,
      })),
    };
  } catch (error) {
    return {
      available: false,
      path: file,
      records: 0,
      portals: [],
      runs: [],
      error: String(error?.message || error).slice(0, 220),
    };
  } finally {
    try {
      db?.close();
    } catch {
      // already closed
    }
  }
}

/** Les lignes dédoublonnées du silo, pour un export ou une vérification. */
export function readSiloRows({
  file = siloPath(),
  portal = null,
  dataset = null,
  resource = null,
  offset = 0,
  limit = 100,
} = {}) {
  if (file !== ':memory:' && !fs.existsSync(file))
    return { ok: false, reason: 'silo absent', total: 0, rows: [] };
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const clauses = [];
    const params = [];
    if (portal) {
      clauses.push('portal = ?');
      params.push(portal);
    }
    if (dataset) {
      clauses.push('dataset = ?');
      params.push(dataset);
    }
    if (resource) {
      clauses.push('resource = ?');
      params.push(resource);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const total = db
      .prepare(`SELECT COUNT(*) AS total FROM records ${where}`)
      .get(...params)?.total;
    const rows = db
      .prepare(
        `SELECT uid, portal, dataset, resource, row, first_seen FROM records ${where} ORDER BY first_seen ASC LIMIT ? OFFSET ?`,
      )
      .all(
        ...params,
        Math.max(1, Math.min(Number(limit) || 100, 1000)),
        Math.max(0, Number(offset) || 0),
      )
      .map((row) => ({
        uid: row.uid,
        portal: row.portal,
        dataset: row.dataset,
        resource: row.resource,
        firstSeen: row.first_seen
          ? new Date(Number(row.first_seen)).toISOString()
          : null,
        record: (() => {
          try {
            return JSON.parse(row.row);
          } catch {
            return null;
          }
        })(),
      }));
    return {
      ok: true,
      total: Number(total) || 0,
      offset: Number(offset) || 0,
      rows,
    };
  } finally {
    db.close();
  }
}
