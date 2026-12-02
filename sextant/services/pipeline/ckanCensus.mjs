/**
 * CKAN census — the exhaustive, resumable pass the atlas was missing.
 *
 * The 415 436 packages announced by the 19 reachable CKAN portals are not
 * downloaded as one blob. Each portal is read page by page, each package is
 * stored with its own metadata and resources, and each package is then examined
 * on its own: geometry, coordinate columns, datastore rows, place names, or the
 * country the portal publishes for. Nothing is inferred without a basis: a
 * package with no readable position stays `country-anchor` or `no-location`
 * with its reason, never a fake point.
 *
 * State lives in `.gev/pipeline/ckan/census.sqlite`; a re-run resumes at the
 * last page of each portal and never duplicates a package.
 */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { classifyResource } from './ckan.mjs';
import {
  coordinateFromValue,
  parseCsv,
  pointsFromRecords,
  sniffDelimiter,
} from '../starnet/agents/countryMacroIntegration.js';
import {
  loadCommuneIndex,
  pointsFromOfficialPlaces,
} from '../starnet/agents/communeIndex.js';
import {
  countryPlaceIndex,
  normalizePlace,
} from '../starnet/agents/placeIndex.js';

export const CKAN_CENSUS_SCHEMA = 'ckan-census/1';
export const CKAN_CENSUS_DEFAULT_FILE =
  process.env.GEV_CKAN_CENSUS_DB || '.gev/pipeline/ckan/census.sqlite';
export const CKAN_CENSUS_DEFAULT_SURVEY = '.gev/pipeline/ckan/survey.json';
export const CKAN_CENSUS_ROWS = 1000;
export const CKAN_CENSUS_MAX_BYTES = 10 * 1024 * 1024;
export const CKAN_CENSUS_MAX_POINTS_PER_DATASET = 120;

const USER_AGENT = 'Sextant CKAN census';
const FETCH_TIMEOUT_MS = 90_000;
const MAX_RESOURCE_ATTEMPTS = 2;

/**
 * The portal's own country. A national portal can carry a world map, but the
 * atlas has one source per country: points outside the portal's country stay
 * out of that source instead of being relabelled.
 */
export const CKAN_PORTAL_COUNTRY = Object.freeze({
  au: 'AU',
  ca: 'CA',
  uk: 'GB',
  ua: 'UA',
  hk: 'HK',
  il: 'IL',
  cl: 'CL',
  ie: 'IE',
  'dp:city-of-boston': 'US',
  'dp:opencom-no': 'NO',
  'dp:dados-abertos-tce-rs': 'BR',
  'dp:dados-rs': 'BR',
  'dp:datos-gob-ar': 'AR',
  'dp:data-catalogue-suisse-government': 'CH',
  'dp:opendata-com-pk': 'PK',
  'dp:dados-belo-horizonte': 'BR',
  'dp:dados-sao-paulo': 'BR',
  'dp:city-of-santa-monica': 'US',
  'dp:wprdc': 'US',
});

/** Stable atlas source id for each portal. One source per country, never per package. */
export const CKAN_PORTAL_SOURCE = Object.freeze({
  au: 'ckan-au',
  ca: 'ckan-ca',
  uk: 'ckan-uk',
  ua: 'ckan-ua',
  hk: 'ckan-hk',
  il: 'ckan-il',
  cl: 'ckan-cl',
  ie: 'ckan-ie',
  'dp:city-of-boston': 'ckan-boston',
  'dp:opencom-no': 'ckan-stavanger',
  'dp:dados-abertos-tce-rs': 'ckan-tce-rs',
  'dp:dados-rs': 'ckan-rs',
  'dp:datos-gob-ar': 'ckan-ar',
  'dp:data-catalogue-suisse-government': 'ckan-swiss',
  'dp:opendata-com-pk': 'ckan-pk',
  'dp:dados-belo-horizonte': 'ckan-belo-horizonte',
  'dp:dados-sao-paulo': 'ckan-sao-paulo',
  'dp:city-of-santa-monica': 'ckan-santa-monica',
  'dp:wprdc': 'ckan-wprdc',
});

const LOCATION_WORDS =
  /\b(popul|habit|population|census|recensement|recensement|municip|commune|city|town|county|district|region|province|state|postcode|zip|code postal|local|territ|geo|spatial|address|adresse|locality|localite|suburb|ward|borough|arrondissement|department|departement|oblast|raion|hromada|municipio|municipal|prefeitura|estado|provincia|kanton|canton|gemeinde|commune|quartier|cartograph|map)\b/i;

const TITLE_PLACE_STOP = new Set([
  'de',
  'da',
  'do',
  'das',
  'dos',
  'des',
  'du',
  'la',
  'le',
  'les',
  'the',
  'of',
  'and',
  'et',
  'en',
  'for',
  'sur',
  'au',
  'aux',
  'city',
  'county',
  'district',
  'region',
  'state',
  'municipality',
  'municipio',
  'commune',
  'province',
]);

const GEOMETRY_EXTENSIONS =
  /\.(?:geojson|json|kml|kmz|csv|tsv|xlsx?|ods)(?:\.gz)?(?:[?#]|$)/i;

function nowIso() {
  return new Date().toISOString();
}

function textOf(value, limit = 2000) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') {
    for (const key of ['fr', 'en', 'de', 'it', 'es', 'pt']) {
      if (typeof value[key] === 'string') return value[key].slice(0, limit);
    }
    return JSON.stringify(value).slice(0, limit);
  }
  return String(value).slice(0, limit);
}

function titleOf(dataset) {
  return (
    textOf(dataset?.title, 300) ||
    textOf(dataset?.name, 200) ||
    textOf(dataset?.id, 200)
  );
}

function finite(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(String(value).replace(',', '.').trim());
  return Number.isFinite(number) ? number : null;
}

function actionBaseFor(base) {
  const clean = String(base || '').replace(/\/+$/, '');
  if (/\/api\/3\/action$/.test(clean)) return clean;
  if (/\/api$/.test(clean)) return `${clean}/3/action`;
  return `${clean}/api/3/action`;
}

function packageUrl(base, dataset) {
  const slug = dataset?.name || dataset?.id;
  return slug ? `${String(base).replace(/\/+$/, '')}/dataset/${encodeURIComponent(slug)}` : base;
}

function isArcgis(format, url) {
  return (
    /arcgis|esri/i.test(format || '') ||
    /\/(?:map|feature|image)server(?:\/|$|\?)/i.test(url || '')
  );
}

function resourceKind(resource) {
  const classified = classifyResource(resource);
  if (isArcgis(classified.format, resource?.url)) {
    return { ...classified, kind: 'arcgis', geo: true, service: true };
  }
  return classified;
}

function isHtmlBody(buffer) {
  const head = Buffer.from(buffer || []).subarray(0, 512).toString('utf8').trimStart().toLowerCase();
  return head.startsWith('<!doctype html') || head.startsWith('<html') || head.includes('<head>');
}

function isCkanLanding(url) {
  try {
    const parsed = new URL(String(url || ''));
    return /\/dataset\//i.test(parsed.pathname) &&
      !/\.(?:csv|tsv|xlsx?|ods|json|geojson|kml|kmz|zip|gz)(?:$|[?#])/i.test(parsed.pathname + parsed.search);
  } catch {
    return false;
  }
}

const RESOLVED_RESOURCE_CACHE = new Map();

/**
 * A CKAN `/dataset/.../resource/...` URL is a landing page, not a file. Ask
 * the portal's own package_show for the download URL of the same resource
 * before giving up on it. The result is cached for the process: two resources
 * of one package share one API call.
 */
async function resolveCkanResource(dataset, portal, resource, { fetchImpl, timeoutMs }) {
  if (!resource?.url || !isCkanLanding(resource.url)) return resource;
  const base = portal?.base || dataset.portalBase || dataset.base;
  const packageId = dataset.packageId || dataset.package_id;
  if (!base || !packageId) return resource;
  const key = `${String(base).replace(/\/+$/, '')}|${packageId}`;
  let entries = RESOLVED_RESOURCE_CACHE.get(key);
  if (!entries) {
    try {
      const payload = await fetchJson(
        `${actionBaseFor(base)}/package_show?id=${encodeURIComponent(packageId)}`,
        { fetchImpl, timeoutMs },
      );
      entries = Array.isArray(payload?.result?.resources) ? payload.result.resources : [];
      RESOLVED_RESOURCE_CACHE.set(key, entries);
    } catch {
      entries = [];
    }
  }
  const matched =
    entries.find((entry) => resource.id && String(entry?.id) === String(resource.id)) ||
    entries.find((entry) => entry?.url && String(entry.url) === String(resource.url)) ||
    null;
  if (!matched?.url) return resource;
  return {
    ...resource,
    ...resourceKind(matched),
    id: resource.id || matched.id || null,
    name: resource.name || matched.name || resource.name,
    format: matched.format || resource.format,
    datastore: Boolean(matched.datastore_active),
    url: String(matched.url),
  };
}

function compactResource(resource) {
  const classification = resourceKind(resource);
  return {
    id: resource?.id || null,
    name: textOf(resource?.name || resource?.id, 160) || null,
    format: classification.format || null,
    kind: classification.kind,
    datastore: Boolean(classification.datastore),
    geo: Boolean(classification.geo),
    service: Boolean(classification.service),
    url: resource?.url ? String(resource.url).slice(0, 2000) : null,
    size: finite(resource?.size),
  };
}

function priorityOf({ resources, spatial, text }) {
  const kinds = new Set(resources.map((resource) => resource.kind));
  let priority = 0;
  if (kinds.has('geojson')) priority = 100;
  else if (kinds.has('kml')) priority = 95;
  else if (kinds.has('arcgis') || kinds.has('wfs')) priority = 90;
  else if (resources.some((resource) => resource.datastore)) priority = 85;
  else if (kinds.has('tabular')) priority = 75;
  else if (kinds.has('json') || kinds.has('api')) priority = 70;
  else if (kinds.has('archive')) priority = 45;
  else if (kinds.has('raster')) priority = 35;
  if (spatial) priority += 25;
  if (LOCATION_WORDS.test(text)) priority += 15;
  if (resources.some((resource) => resource.geo)) priority += 5;
  return priority;
}

/** A package, reduced to what the census can actually use and audit. */
export function compactDataset(portal, dataset) {
  const resources = (Array.isArray(dataset?.resources) ? dataset.resources : [])
    .slice(0, 40)
    .map(compactResource);
  const title = titleOf(dataset);
  const notes = textOf(dataset?.notes, 1200);
  const spatial = textOf(dataset?.spatial, 1200);
  const locationExtras = {};
  for (const extra of Array.isArray(dataset?.extras) ? dataset.extras : []) {
    const key = String(extra?.key || '');
    if (!/spatial|geo|location|country|region|city|commune|municip|coverage|bbox|lat|lon|place|territ|iso/i.test(key))
      continue;
    locationExtras[key] = textOf(extra?.value, 500);
  }
  const formats = [
    ...new Set(resources.map((resource) => resource.format).filter(Boolean)),
  ];
  return {
    id: `${portal.id}:${dataset?.id || dataset?.name || title}`,
    portal: portal.id,
    packageId: dataset?.id || dataset?.name || null,
    name: dataset?.name || null,
    title,
    organization:
      textOf(dataset?.organization?.title || dataset?.organization?.name, 200) ||
      null,
    licence: textOf(dataset?.license_title || dataset?.license_id, 200) || null,
    modified: dataset?.metadata_modified || null,
    url: packageUrl(portal.base, dataset),
    notes,
    spatial,
    extras: locationExtras,
    resources,
    formats,
    priority: priorityOf({ resources, spatial, text: `${title} ${notes}` }),
    country: CKAN_PORTAL_COUNTRY[portal.id] || null,
  };
}

function ensureSchema(db) {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    CREATE TABLE IF NOT EXISTS census_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS census_portals (
      id TEXT PRIMARY KEY,
      label TEXT,
      base TEXT NOT NULL,
      country TEXT,
      announced INTEGER,
      scanned INTEGER NOT NULL DEFAULT 0,
      next_start INTEGER NOT NULL DEFAULT 0,
      pages INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending',
      error TEXT,
      updated_at TEXT
    );
    CREATE TABLE IF NOT EXISTS census_datasets (
      id TEXT PRIMARY KEY,
      portal TEXT NOT NULL,
      package_id TEXT,
      name TEXT,
      title TEXT NOT NULL,
      organization TEXT,
      licence TEXT,
      modified TEXT,
      url TEXT,
      notes TEXT,
      spatial TEXT,
      extras TEXT NOT NULL DEFAULT '{}',
      resources TEXT NOT NULL DEFAULT '[]',
      formats TEXT NOT NULL DEFAULT '[]',
      priority INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending',
      reason TEXT,
      country TEXT,
      location_basis TEXT,
      points INTEGER NOT NULL DEFAULT 0,
      resource_id TEXT,
      examined_at TEXT,
      online_status TEXT,
      online_reason TEXT,
      online_at TEXT,
      online_basis TEXT,
      online_resource TEXT,
      online_field TEXT,
      first_seen TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS census_datasets_queue
      ON census_datasets(status, priority DESC, id);
    CREATE INDEX IF NOT EXISTS census_datasets_portal
      ON census_datasets(portal, status);
    CREATE INDEX IF NOT EXISTS census_datasets_country
      ON census_datasets(country);
    CREATE TABLE IF NOT EXISTS census_points (
      dataset_id TEXT NOT NULL,
      seq INTEGER NOT NULL,
      lat REAL NOT NULL,
      lon REAL NOT NULL,
      country TEXT,
      name TEXT,
      metric TEXT,
      value REAL,
      properties TEXT NOT NULL DEFAULT '{}',
      PRIMARY KEY (dataset_id, seq)
    );
    CREATE INDEX IF NOT EXISTS census_points_country
      ON census_points(country);
    CREATE INDEX IF NOT EXISTS census_points_bbox
      ON census_points(lat, lon);
    CREATE TABLE IF NOT EXISTS census_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL,
      started_at TEXT NOT NULL,
      ended_at TEXT,
      detail TEXT
    );
  `);
  // Existing censuses predate the online pass: add the checkpoint columns
  // without rebuilding the multi-hundred-megabyte table.
  const columns = new Set(
    db.prepare(`PRAGMA table_info(census_datasets)`).all().map((row) => row.name),
  );
  for (const [name, type] of [
    ['online_status', 'TEXT'],
    ['online_reason', 'TEXT'],
    ['online_at', 'TEXT'],
    ['online_basis', 'TEXT'],
    ['online_resource', 'TEXT'],
    ['online_field', 'TEXT'],
  ]) {
    if (!columns.has(name)) db.exec(`ALTER TABLE census_datasets ADD COLUMN ${name} ${type}`);
  }
}

export function censusFile(file = CKAN_CENSUS_DEFAULT_FILE) {
  if (String(file) === ':memory:') return ':memory:';
  return path.resolve(file);
}

export function openCensus({ file = CKAN_CENSUS_DEFAULT_FILE } = {}) {
  const target = censusFile(file);
  if (target !== ':memory:') fs.mkdirSync(path.dirname(target), { recursive: true });
  const db = new DatabaseSync(target);
  ensureSchema(db);
  return db;
}

export function readSurvey(file = CKAN_CENSUS_DEFAULT_SURVEY) {
  const survey = JSON.parse(fs.readFileSync(path.resolve(file), 'utf8'));
  return (Array.isArray(survey?.portals) ? survey.portals : []).map((portal) => ({
    id: String(portal.id),
    label: portal.label || portal.id,
    base: String(portal.base || ''),
    country: CKAN_PORTAL_COUNTRY[portal.id] || null,
    ok: portal.ok === true,
    count: Number(portal.count) || null,
    error: portal.error || null,
  }));
}

/** The page URL is explicit: CKAN's `start` is the only cursor we trust. */
export function packageSearchUrl(portal, start = 0, rows = CKAN_CENSUS_ROWS) {
  const url = new URL(`${actionBaseFor(portal.base)}/package_search`);
  url.searchParams.set('rows', String(Math.max(1, Number(rows) || CKAN_CENSUS_ROWS)));
  url.searchParams.set('start', String(Math.max(0, Number(start) || 0)));
  return url.href;
}

async function fetchJson(
  url,
  { fetchImpl = globalThis.fetch, signal = null, timeoutMs = FETCH_TIMEOUT_MS } = {},
) {
  let lastError = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      Math.max(1000, Number(timeoutMs) || FETCH_TIMEOUT_MS),
    );
    const abort = () => controller.abort();
    if (signal) signal.addEventListener('abort', abort, { once: true });
    try {
      const response = await fetchImpl(url, {
        signal: controller.signal,
        redirect: 'follow',
        headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const body = await response.json();
      if (body?.success === false)
        throw new Error(textOf(body?.error?.message || 'action refusée', 200));
      return body;
    } catch (error) {
      lastError = error;
      if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 800 * (attempt + 1)));
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', abort);
    }
  }
  throw lastError || new Error('page CKAN illisible');
}

async function fetchText(
  url,
  {
    fetchImpl = globalThis.fetch,
    maxBytes = CKAN_CENSUS_MAX_BYTES,
    timeoutMs = 45_000,
  } = {},
) {
  let parsed;
  try {
    parsed = new URL(String(url || ''));
  } catch {
    throw new Error('URL de ressource illisible');
  }
  if (!/^https?:$/.test(parsed.protocol)) throw new Error('protocole non http');
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    Math.max(1000, Number(timeoutMs) || 45_000),
  );
  try {
    const response = await fetchImpl(parsed.href, {
      signal: controller.signal,
      redirect: 'follow',
      headers: { Accept: 'application/geo+json,application/json,text/csv,*/*', 'User-Agent': USER_AGENT },
    });
    if (!response.ok) {
      const final = response.url && response.url !== parsed.href ? ` après redirection vers ${response.url.slice(0, 160)}` : '';
      throw new Error(`HTTP ${response.status}${final}`);
    }
    const declared = Number(response.headers?.get?.('content-length'));
    if (Number.isFinite(declared) && declared > maxBytes)
      throw new Error(`fichier de ${Math.round(declared / 1024 / 1024)} Mo`);
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > maxBytes) throw new Error('fichier au-delà du plafond');
    return buffer;
  } finally {
    clearTimeout(timer);
  }
}

function upsertPortal(db, portal) {
  db.prepare(`
    INSERT INTO census_portals (id, label, base, country, announced, status, updated_at)
    VALUES (?, ?, ?, ?, ?, 'pending', ?)
    ON CONFLICT(id) DO UPDATE SET
      label = excluded.label,
      base = excluded.base,
      country = excluded.country,
      announced = COALESCE(excluded.announced, census_portals.announced),
      updated_at = excluded.updated_at
  `).run(
    portal.id,
    portal.label,
    portal.base,
    portal.country,
    portal.count,
    nowIso(),
  );
}

/**
 * Read all pages of every reachable portal, in parallel, and stop cleanly on a
 * page error. Re-running resumes at each portal's `next_start`.
 */
export async function scanCensus({
  db = openCensus(),
  survey = readSurvey(),
  concurrency = 3,
  rows = CKAN_CENSUS_ROWS,
  maxPages = 0,
  fetchImpl = globalThis.fetch,
  onProgress = null,
} = {}) {
  const portals = survey.filter((portal) => portal.ok && portal.base);
  for (const portal of portals) upsertPortal(db, portal);
  let nextPortal = 0;
  let pages = 0;
  let packages = 0;
  let stopped = false;
  const limit = Math.max(0, Number(maxPages) || 0);

  const insert = db.prepare(`
    INSERT INTO census_datasets (
      id, portal, package_id, name, title, organization, licence, modified, url,
      notes, spatial, extras, resources, formats, priority, country, first_seen
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      portal = excluded.portal,
      package_id = excluded.package_id,
      name = excluded.name,
      title = excluded.title,
      organization = excluded.organization,
      licence = excluded.licence,
      modified = excluded.modified,
      url = excluded.url,
      notes = excluded.notes,
      spatial = excluded.spatial,
      extras = excluded.extras,
      resources = excluded.resources,
      formats = excluded.formats,
      priority = excluded.priority,
      country = COALESCE(census_datasets.country, excluded.country)
  `);
  const stateOf = db.prepare(`SELECT * FROM census_portals WHERE id = ?`);
  const updateState = db.prepare(`
    UPDATE census_portals
    SET announced = COALESCE(?, announced), scanned = ?, next_start = ?,
        pages = ?, status = ?, error = ?, updated_at = ?
    WHERE id = ?
  `);

  async function worker() {
    while (!stopped) {
      const index = nextPortal++;
      if (index >= portals.length) return;
      const portal = portals[index];
      for (;;) {
        if (stopped) return;
        if (limit && pages >= limit) {
          stopped = true;
          return;
        }
        const state = stateOf.get(portal.id);
        if (!state || state.status === 'complete') break;
        if (Number(state.announced) > 0 && Number(state.next_start) >= Number(state.announced)) {
          updateState.run(state.announced, state.scanned, state.next_start, state.pages, 'complete', null, nowIso(), portal.id);
          break;
        }
        let page;
        try {
          page = await fetchJson(
            packageSearchUrl(portal, Number(state.next_start) || 0, rows),
            { fetchImpl },
          );
        } catch (error) {
          updateState.run(
            state.announced,
            state.scanned,
            state.next_start,
            state.pages,
            'error',
            String(error?.message || error).slice(0, 300),
            nowIso(),
            portal.id,
          );
          break;
        }
        const batch = Array.isArray(page?.result?.results) ? page.result.results : [];
        const announced = Number.isFinite(Number(page?.result?.count))
          ? Number(page.result.count)
          : Number(state.announced) || null;
        if (!batch.length) {
          updateState.run(announced, state.scanned, state.next_start, state.pages, 'complete', null, nowIso(), portal.id);
          break;
        }
        db.exec('BEGIN IMMEDIATE');
        try {
          for (const dataset of batch) {
            const compact = compactDataset(portal, dataset);
            insert.run(
              compact.id,
              compact.portal,
              compact.packageId,
              compact.name,
              compact.title,
              compact.organization,
              compact.licence,
              compact.modified,
              compact.url,
              compact.notes,
              compact.spatial,
              JSON.stringify(compact.extras),
              JSON.stringify(compact.resources),
              JSON.stringify(compact.formats),
              compact.priority,
              compact.country,
              nowIso(),
            );
            packages += 1;
          }
          const nextStart = (Number(state.next_start) || 0) + batch.length;
          pages += 1;
          const complete = announced !== null && nextStart >= announced;
          updateState.run(
            announced,
            (Number(state.scanned) || 0) + batch.length,
            nextStart,
            (Number(state.pages) || 0) + 1,
            complete ? 'complete' : 'reading',
            null,
            nowIso(),
            portal.id,
          );
          db.exec('COMMIT');
          onProgress?.({
            portal: portal.id,
            page: (Number(state.pages) || 0) + 1,
            scanned: (Number(state.scanned) || 0) + batch.length,
            announced,
            pages,
            packages,
          });
          if (complete || batch.length < rows) {
            if (batch.length < rows)
              updateState.run(announced, (Number(state.scanned) || 0) + batch.length, nextStart, (Number(state.pages) || 0) + 1, 'complete', null, nowIso(), portal.id);
            break;
          }
        } catch (error) {
          db.exec('ROLLBACK');
          updateState.run(
            announced,
            state.scanned,
            state.next_start,
            state.pages,
            'error',
            String(error?.message || error).slice(0, 300),
            nowIso(),
            portal.id,
          );
          break;
        }
      }
    }
  }

  const startedAt = nowIso();
  const run = db
    .prepare(`INSERT INTO census_runs (kind, started_at) VALUES ('scan', ?)`)
    .run(startedAt);
  await Promise.all(
    Array.from({ length: Math.max(1, Math.min(Number(concurrency) || 3, 6)) }, () => worker()),
  );
  const detail = { pages, packages, portals: portals.length, stopped, rows };
  db.prepare(`UPDATE census_runs SET ended_at = ?, detail = ? WHERE id = ?`).run(
    nowIso(),
    JSON.stringify(detail),
    Number(run.lastInsertRowid),
  );
  return { ok: true, ...detail };
}

/* ------------------------------------------------------------------------- */
/* Country polygons and place names                                          */
/* ------------------------------------------------------------------------- */

let countryPacks = null;

function loadCountryPacks() {
  if (countryPacks) return countryPacks;
  const file = path.resolve('src/data/local_data/natural_earth/countries.json');
  const payload = JSON.parse(fs.readFileSync(file, 'utf8'));
  const decimals = Number(payload?.meta?.decimals) || 3;
  const factor = 10 ** decimals;
  const decodeRing = (encoded) => {
    const ring = [];
    let x = 0;
    let y = 0;
    for (let index = 0; index + 1 < encoded.length; index += 2) {
      x += Number(encoded[index]);
      y += Number(encoded[index + 1]);
      ring.push([x / factor, y / factor]);
    }
    return ring;
  };
  countryPacks = [];
  for (const feature of payload.features || []) {
    const code = String(feature.iso2 || '').toUpperCase();
    if (!/^[A-Z]{2}$/.test(code)) continue;
    const polygons = [];
    for (const encodedPolygon of Array.isArray(feature.polygons) ? feature.polygons : []) {
      const polygon = (Array.isArray(encodedPolygon) ? encodedPolygon : []).map(decodeRing);
      const outer = Array.isArray(polygon?.[0]) ? polygon[0] : null;
      if (!outer?.length) continue;
      let west = Infinity;
      let south = Infinity;
      let east = -Infinity;
      let north = -Infinity;
      for (const point of outer) {
        const lon = Number(point?.[0]);
        const lat = Number(point?.[1]);
        if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
        west = Math.min(west, lon);
        east = Math.max(east, lon);
        south = Math.min(south, lat);
        north = Math.max(north, lat);
      }
      if (west <= east && south <= north)
        polygons.push({ rings: polygon, bbox: [west, south, east, north] });
    }
    countryPacks.push({
      code,
      name: feature.name || feature.country || code,
      polygons,
      bbox: polygons.reduce(
        (box, polygon) => [
          Math.min(box[0], polygon.bbox[0]),
          Math.min(box[1], polygon.bbox[1]),
          Math.max(box[2], polygon.bbox[2]),
          Math.max(box[3], polygon.bbox[3]),
        ],
        [Infinity, Infinity, -Infinity, -Infinity],
      ),
    });
  }
  return countryPacks;
}

function insideRing(lat, lon, ring) {
  let inside = false;
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index++) {
    const xi = Number(ring[index]?.[0]);
    const yi = Number(ring[index]?.[1]);
    const xj = Number(ring[previous]?.[0]);
    const yj = Number(ring[previous]?.[1]);
    if (
      yi > lat !== yj > lat &&
      lon < ((xj - xi) * (lat - yi)) / (yj - yi || Number.EPSILON) + xi
    )
      inside = !inside;
  }
  return inside;
}

/** The country polygon that contains the point, or null. */
export function countryAt(lat, lon) {
  const latitude = Number(lat);
  const longitude = Number(lon);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null;
  for (const pack of loadCountryPacks()) {
    if (longitude < pack.bbox[0] || longitude > pack.bbox[2]) continue;
    if (latitude < pack.bbox[1] || latitude > pack.bbox[3]) continue;
    for (const polygon of pack.polygons) {
      const [west, south, east, north] = polygon.bbox;
      if (longitude < west || longitude > east || latitude < south || latitude > north)
        continue;
      const inside = polygon.rings.some((ring) => insideRing(latitude, longitude, ring));
      if (inside) return pack.code;
    }
  }
  return null;
}

export function countryPack(code) {
  const wanted = String(code || '').toUpperCase();
  const packs = loadCountryPacks().filter((pack) => pack.code === wanted);
  if (!packs.length) return null;
  if (packs.length === 1) return packs[0];
  // France is published as mainland plus Clipperton and overseas units; a
  // country bbox must union them all, never keep the first small island.
  return {
    code: wanted,
    name: packs[0].name,
    polygons: packs.flatMap((pack) => pack.polygons),
    bbox: packs.reduce(
      (box, pack) => [
        Math.min(box[0], pack.bbox[0]),
        Math.min(box[1], pack.bbox[1]),
        Math.max(box[2], pack.bbox[2]),
        Math.max(box[3], pack.bbox[3]),
      ],
      [Infinity, Infinity, -Infinity, -Infinity],
    ),
  };
}

/* ------------------------------------------------------------------------- */
/* Resource reading                                                          */
/* ------------------------------------------------------------------------- */

function extractRecords(payload) {
  if (Array.isArray(payload)) return payload;
  for (const candidate of [
    payload?.data,
    payload?.results,
    payload?.records,
    payload?.rows,
    payload?.result?.records,
    payload?.result?.results,
    payload?.result?.data,
    payload?.features,
  ]) {
    if (Array.isArray(candidate)) return candidate;
  }
  return [];
}

function geometryCentroid(geometry) {
  if (!geometry || typeof geometry !== 'object') return null;
  const type = String(geometry.type || '');
  const coordinates = geometry.coordinates;
  if (type === 'Point' && Array.isArray(coordinates))
    return { lon: finite(coordinates[0]), lat: finite(coordinates[1]) };
  const ring =
    type === 'Polygon'
      ? coordinates?.[0]
      : type === 'MultiPolygon'
        ? coordinates?.[0]?.[0]
        : type === 'LineString'
          ? coordinates
          : null;
  if (!Array.isArray(ring) || !ring.length) return null;
  let sumLon = 0;
  let sumLat = 0;
  let count = 0;
  for (const point of ring) {
    const lon = finite(point?.[0]);
    const lat = finite(point?.[1]);
    if (Number.isFinite(lon) && Number.isFinite(lat)) {
      sumLon += lon;
      sumLat += lat;
      count += 1;
    }
  }
  return count ? { lon: sumLon / count, lat: sumLat / count } : null;
}

function collectGeojsonFeatures(node, out, depth = 0) {
  if (!node || depth > 5) return;
  if (Array.isArray(node)) {
    for (const entry of node.slice(0, 10_000)) collectGeojsonFeatures(entry, out, depth + 1);
    return;
  }
  if (node.type === 'FeatureCollection' && Array.isArray(node.features)) {
    for (const entry of node.features.slice(0, 10_000)) collectGeojsonFeatures(entry, out, depth + 1);
    return;
  }
  if (node.type === 'Feature') out.push(node);
}

function positionFromProperties(properties) {
  if (!properties || typeof properties !== 'object') return null;
  const parsed = pointsFromRecords(
    [properties],
    { id: 'geojson-properties', country: 'XX', source: 'geojson-properties' },
    null,
  );
  const point = parsed?.points?.[0];
  if (!point || !Number.isFinite(Number(point.lat)) || !Number.isFinite(Number(point.lon)))
    return null;
  return { lat: Number(point.lat), lon: Number(point.lon) };
}

/** Geometry first, then the feature's own lat/lon/x/y properties. */
function geojsonRecords(payload) {
  const features = [];
  collectGeojsonFeatures(payload, features);
  const records = [];
  for (const feature of features) {
    const properties = feature?.properties && typeof feature.properties === 'object'
      ? feature.properties
      : {};
    const position =
      geometryCentroid(feature?.geometry) ||
      positionFromProperties({ ...feature, ...properties });
    if (!position || position.lat === null || position.lon === null) continue;
    records.push({
      ...properties,
      latitude: position.lat,
      longitude: position.lon,
    });
  }
  return records;
}

function gmlRecords(text) {
  const records = [];
  const push = (lat, lon) => {
    if (Number.isFinite(lat) && Number.isFinite(lon)) records.push({ latitude: lat, longitude: lon });
  };
  // GML 3: <gml:pos>lat lon</gml:pos>, one position per feature.
  for (const match of String(text || '').matchAll(/<(?:\w+:)?pos[^>]*>\s*([-\d.]+)\s+([-\d.]+)\s*<\/(?:\w+:)?pos>/gi)) {
    push(Number(match[1]), Number(match[2]));
  }
  // GML 2: <gml:coordinates>lon,lat</gml:coordinates>.
  for (const match of String(text || '').matchAll(/<(?:\w+:)?coordinates[^>]*>\s*([-\d.]+)\s*,\s*([-\d.]+)\s*<\/(?:\w+:)?coordinates>/gi)) {
    push(Number(match[2]), Number(match[1]));
  }
  // GML 3 posList: lat lon pairs separated by whitespace.
  for (const match of String(text || '').matchAll(/<(?:\w+:)?posList[^>]*>([^<]+)<\/(?:\w+:)?posList>/gi)) {
    const values = match[1].trim().split(/\s+/).map(Number);
    if (values.length >= 2 && values.length % 2 === 0)
      push(values[0], values[1]);
  }
  return records;
}

function spatialPosition(value) {
  if (!value) return null;
  let parsed = value;
  if (typeof value === 'string') {
    const text = value.trim();
    if (!text) return null;
    try {
      parsed = JSON.parse(text);
    } catch {
      const bbox = text.split(/[, ]+/).map(Number);
      if (bbox.length === 4 && bbox.every(Number.isFinite))
        return { lon: (bbox[0] + bbox[2]) / 2, lat: (bbox[1] + bbox[3]) / 2, basis: 'spatial-bbox' };
      return null;
    }
  }
  if (Array.isArray(parsed) && parsed.length >= 4) {
    const numbers = parsed.map(Number);
    if (numbers.slice(0, 4).every(Number.isFinite))
      return {
        lon: (numbers[0] + numbers[2]) / 2,
        lat: (numbers[1] + numbers[3]) / 2,
        basis: 'spatial-bbox',
      };
  }
  if (parsed?.type === 'FeatureCollection' && Array.isArray(parsed.features)) {
    for (const feature of parsed.features) {
      const position = geometryCentroid(feature?.geometry);
      if (position && position.lat !== null && position.lon !== null)
        return { ...position, basis: 'spatial-geometry' };
    }
  }
  if (parsed?.type === 'Feature') {
    const position = geometryCentroid(parsed.geometry);
    if (position && position.lat !== null && position.lon !== null)
      return { ...position, basis: 'spatial-geometry' };
  }
  if (parsed?.type && parsed.coordinates) {
    const position = geometryCentroid(parsed);
    if (position && position.lat !== null && position.lon !== null)
      return { ...position, basis: 'spatial-geometry' };
  }
  return null;
}

/** A place named in the title/notes, matched only against the country gazetteer. */
export function placeInText(text, gazetteer) {
  if (!gazetteer?.size) return null;
  const words = normalizePlace(text).split(' ').filter(Boolean);
  let best = null;
  for (let index = 0; index < words.length; index += 1) {
    let phrase = '';
    for (let length = 1; length <= 4 && index + length <= words.length; length += 1) {
      phrase = phrase ? `${phrase} ${words[index + length - 1]}` : words[index];
      if (phrase.length < 3 || TITLE_PLACE_STOP.has(phrase)) continue;
      const hit = gazetteer.get(phrase);
      if (hit && (!best || phrase.length > best.phrase.length))
        best = { ...hit, phrase };
    }
  }
  return best;
}

function metaPoint({ id, country, title, source, licence, position, basis, name, metric = null, value = null, granularity = 'dataset', properties = {} }) {
  return {
    id: `${id}:meta`,
    country,
    name: String(name || title || '').slice(0, 180),
    lat: Number(position.lat),
    lon: Number(position.lon),
    metric,
    value,
    granularity,
    positionBasis: basis,
    source,
    licence: licence || null,
    dataset: title,
    ...properties,
  };
}

function locatePoints(points, country, { allowOutside = false } = {}) {
  const kept = [];
  const skipped = {};
  const pack = countryPack(country);
  for (const point of points) {
    const lat = Number(point.lat);
    const lon = Number(point.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    // (0, 0) is a missing coordinate, not a place in the Gulf of Guinea.
    if (lat === 0 && lon === 0) {
      skipped.zero = (skipped.zero || 0) + 1;
      continue;
    }
    // A coarse bbox guard catches ocean/other-continent coordinates before
    // the expensive polygon test. The margin keeps overseas territories in.
    if (
      !allowOutside &&
      pack &&
      (lon < pack.bbox[0] - 2 ||
        lon > pack.bbox[2] + 2 ||
        lat < pack.bbox[1] - 2 ||
        lat > pack.bbox[3] + 2)
    ) {
      skipped.outside = (skipped.outside || 0) + 1;
      continue;
    }
    const actual = countryAt(lat, lon);
    if (actual && actual !== country && !allowOutside) {
      skipped.outside = (skipped.outside || 0) + 1;
      continue;
    }
    kept.push({ ...point, country: actual || country });
  }
  return { points: kept, skipped };
}

function recordPoints(records, meta, gazetteer) {
  const parsed = pointsFromRecords(records, meta, gazetteer);
  return {
    points: parsed?.points || [],
    fields: parsed?.fields || {},
    reason: parsed?.reason || null,
  };
}

/**
 * A French table without a coordinate column can still name its commune. The
 * official commune index is a reference already shipped by Sextant; it is used
 * only when the code or the name is unambiguous, otherwise no point is made.
 */
async function officialPlacePoints(records, { id, country, title, source, licence }, fetchImpl) {
  if (String(country).toUpperCase() !== 'FR' || !records?.length) return null;
  const index = await loadCommuneIndex({ fetchImpl });
  if (!index?.communes?.size) return null;
  return pointsFromOfficialPlaces(
    records,
    { id, country, title, source, licence },
    { index },
  );
}

async function readDatastore(portal, resourceId, fetchImpl, timeoutMs = FETCH_TIMEOUT_MS) {
  const url = new URL(`${actionBaseFor(portal.base)}/datastore_search`);
  url.searchParams.set('resource_id', resourceId);
  url.searchParams.set('limit', '2000');
  const body = await fetchJson(url.href, { fetchImpl, timeoutMs });
  const result = body?.result;
  const records = Array.isArray(result?.records) ? result.records : [];
  return {
    records,
    fields: Array.isArray(result?.fields) ? result.fields.map((field) => field.id) : [],
  };
}

function arcgisQueryUrl(url) {
  const value = String(url || '');
  let base = value.replace(/\/+$/, '');
  if (/\/query\?/i.test(value)) {
    base = value;
  } else if (/\/\d+\/?$/.test(base)) {
    base = `${base}/query`;
  } else if (/\/(?:FeatureServer|MapServer)\/?$/i.test(base)) {
    // A service root still exposes its first layer at /0.
    base = `${base}/0/query`;
  } else {
    return null;
  }
  let urlObject;
  try {
    urlObject = new URL(base);
  } catch {
    return null;
  }
  urlObject.searchParams.set('where', '1=1');
  urlObject.searchParams.set('outFields', '*');
  urlObject.searchParams.set('f', 'geojson');
  urlObject.searchParams.set('resultRecordCount', '1000');
  return urlObject.href;
}

async function readResource(
  dataset,
  resource,
  { portal, country, gazetteer, fetchImpl, timeoutMs = 45_000 },
) {
  try {
    resource = await resolveCkanResource(dataset, portal, resource, { fetchImpl, timeoutMs });
  } catch {
    // Keep the original URL: package_show can be forbidden while the file works.
  }
  if (resource.datastore && resource.id) {
    try {
      const store = await readDatastore(portal, resource.id, fetchImpl, timeoutMs);
      if (store.records.length) {
        const parsed = recordPoints(
          store.records,
          {
            id: dataset.id,
            country,
            title: dataset.title,
            source: resource.format || 'datastore',
            licence: dataset.licence,
            granularity: 'row',
          },
          gazetteer,
        );
        if (parsed.points.length)
          return { ...parsed, resourceId: resource.id, basis: 'datastore' };
      }
    } catch {
      // A datastore flag can be stale, or the resource can belong to another
      // portal (HTTP 302). The file URL below is still worth one read.
    }
  }
  let kind = resource.kind;
  let format = String(resource.format || '');
  const isWfs =
    kind === 'wfs' ||
    /wfs/i.test(format) ||
    /wfs/i.test(resource.name || '') ||
    /wfs/i.test(resource.url || '');
  if (isWfs) {
    let base;
    try {
      base = new URL(resource.url);
    } catch {
      return { points: [], reason: 'URL WFS illisible', resourceId: resource.id };
    }
    let typeName =
      base.searchParams.get('typeName') || base.searchParams.get('typename') || null;
    if (!typeName) {
      try {
        const caps = new URL(base.href);
        caps.search = '';
        caps.searchParams.set('service', 'WFS');
        caps.searchParams.set('version', '2.0.0');
        caps.searchParams.set('request', 'GetCapabilities');
        const text = (await fetchText(caps.href, { fetchImpl, timeoutMs })).toString('utf8');
        typeName = [...text.matchAll(/<(?:\w+:)?Name>([^<]+)<\/(?:\w+:)?Name>/gi)]
          .map((match) => match[1].trim())
          .find((name) => name && !/^(WFS|GetCapabilities|GetFeature)$/i.test(name));
      } catch (error) {
        return {
          points: [],
          reason: `WFS capacités illisibles : ${String(error?.message || error).slice(0, 120)}`,
          resourceId: resource.id,
        };
      }
    }
    if (!typeName)
      return { points: [], reason: 'WFS sans type de couche annoncé', resourceId: resource.id };
    const featureUrl = new URL(base.href);
    featureUrl.searchParams.set('service', 'WFS');
    featureUrl.searchParams.set('version', '2.0.0');
    featureUrl.searchParams.set('request', 'GetFeature');
    featureUrl.searchParams.set('typeName', typeName);
    featureUrl.searchParams.set('srsName', 'EPSG:4326');
    featureUrl.searchParams.set('count', '500');
    let records = [];
    let lastError = null;
    for (const outputFormat of ['application/json', 'GML3']) {
      try {
        featureUrl.searchParams.set('outputFormat', outputFormat);
        const text = (await fetchText(featureUrl.href, { fetchImpl, timeoutMs })).toString('utf8');
        if (outputFormat === 'application/json') {
          const payload = JSON.parse(text);
          records = geojsonRecords(payload);
        } else {
          records = gmlRecords(text);
        }
        if (records.length) break;
      } catch (error) {
        lastError = error;
      }
    }
    if (records.length) {
      const parsed = recordPoints(
        records,
        {
          id: dataset.id,
          country,
          title: dataset.title,
          source: resource.name || format || 'WFS',
          licence: dataset.licence,
          granularity: 'row',
        },
        null,
      );
      if (parsed.points.length)
        return { ...parsed, resourceId: resource.id, basis: 'wfs', field: typeName };
    }
    return {
      points: [],
      reason: `WFS ${typeName} sans géométrie exploitable${lastError ? ` : ${String(lastError?.message || lastError).slice(0, 100)}` : ''}`,
      resourceId: resource.id,
    };
  }
  let url = resource.url;
  if (kind === 'arcgis') url = arcgisQueryUrl(url);
  if (!url) return { points: [], reason: 'aucun endpoint lisible', resourceId: resource.id };
  const readable =
    kind === 'geojson' ||
    kind === 'arcgis' ||
    kind === 'kml' ||
    kind === 'tabular' ||
    kind === 'json' ||
    kind === 'api' ||
    /xlsx?|ods|csv|tsv|json|geojson|kml/i.test(format);
  if (!readable)
    return {
      points: [],
      reason: `format ${format || kind} non lu sans extraction dédiée`,
      resourceId: resource.id,
    };
  let body = await fetchText(url, { fetchImpl, timeoutMs });
  if (isHtmlBody(body)) {
    // A file URL can redirect to a landing page. Resolve the package once more
    // from that final page, then retry the real download.
    try {
      const resolved = await resolveCkanResource(
        dataset,
        portal,
        { ...resource, url: String(url) },
        { fetchImpl, timeoutMs },
      );
      if (resolved?.url && resolved.url !== url) {
        resource = resolved;
        kind = resource.kind;
        format = String(resource.format || '');
        url = resolved.url;
        body = await fetchText(url, { fetchImpl, timeoutMs });
      }
    } catch {
      // The HTML page is still reported below as a non-tabular resource.
    }
  }
  if (isHtmlBody(body))
    return { points: [], reason: 'page HTML sans fichier lisible', resourceId: resource.id };
  if (kind === 'geojson' || kind === 'arcgis' || /geojson/i.test(format)) {
    let payload;
    try {
      payload = JSON.parse(body.toString('utf8'));
    } catch {
      return { points: [], reason: 'GeoJSON illisible', resourceId: resource.id };
    }
    const records = geojsonRecords(payload);
    if (!records.length) {
      const properties = [];
      collectGeojsonFeatures(payload, properties);
      const official = await officialPlacePoints(
        properties.map((feature) => feature?.properties || {}),
        {
          id: dataset.id,
          country,
          title: dataset.title,
          source: resource.name || resource.format || 'GeoJSON',
          licence: dataset.licence,
        },
        fetchImpl,
      );
      if (official?.points?.length)
        return {
          points: official.points,
          fields: official.fields,
          resourceId: resource.id,
          basis: 'geojson-commune-index',
        };
    }
    if (records.length) {
      const parsed = recordPoints(
        records,
        {
          id: dataset.id,
          country,
          title: dataset.title,
          source: resource.name || resource.format || 'GeoJSON',
          licence: dataset.licence,
          granularity: 'row',
        },
        null,
      );
      if (parsed.points.length)
        return { ...parsed, resourceId: resource.id, basis: 'geojson' };
    }
    return { points: [], reason: 'GeoJSON sans géométrie exploitable', resourceId: resource.id };
  }
  if (kind === 'kml') {
    const text = body.toString('utf8');
    const records = [];
    for (const match of text.matchAll(/<coordinates>\s*([^<]+)<\/coordinates>/gi)) {
      const values = match[1].trim().split(/[,\s]+/).map(Number);
      if (values.length >= 2 && Number.isFinite(values[0]) && Number.isFinite(values[1]))
        records.push({ longitude: values[0], latitude: values[1] });
    }
    if (records.length) {
      const parsed = recordPoints(
        records,
        {
          id: dataset.id,
          country,
          title: dataset.title,
          source: resource.name || 'KML',
          licence: dataset.licence,
          granularity: 'row',
        },
        null,
      );
      if (parsed.points.length)
        return { ...parsed, resourceId: resource.id, basis: 'kml' };
    }
    return { points: [], reason: 'KML sans coordonnée', resourceId: resource.id };
  }
  if (
    kind === 'xlsx' ||
    kind === 'xls' ||
    /xlsx?|ods|parquet/i.test(resource.format || '') ||
    /\.(?:xlsx?|ods)(?:\.gz)?(?:[?#]|$)/i.test(url)
  ) {
    try {
      const xlsx = await import('xlsx');
      const workbook = xlsx.read(body, { type: 'buffer', cellDates: false });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      const records = xlsx.utils.sheet_to_json(sheet, { defval: null, raw: true });
      const parsed = recordPoints(
        records,
        {
          id: dataset.id,
          country,
          title: dataset.title,
          source: resource.name || 'tableur',
          licence: dataset.licence,
          granularity: 'row',
        },
        gazetteer,
      );
      if (parsed.points.length)
        return { ...parsed, resourceId: resource.id, basis: 'xlsx' };
      const official = await officialPlacePoints(
        records,
        {
          id: dataset.id,
          country,
          title: dataset.title,
          source: resource.name || 'tableur',
          licence: dataset.licence,
        },
        fetchImpl,
      );
      if (official?.points?.length)
        return {
          points: official.points,
          fields: official.fields,
          reason: null,
          resourceId: resource.id,
          basis: 'commune-index',
        };
      return {
        points: [],
        reason:
          [parsed.reason, official?.reason].filter(Boolean).join(' · ') ||
          'tableur sans position',
        resourceId: resource.id,
      };
    } catch (error) {
      return {
        points: [],
        reason: `tableur illisible : ${String(error?.message || error).slice(0, 120)}`,
        resourceId: resource.id,
      };
    }
  }
  if (kind === 'tabular' || kind === 'json' || kind === 'api' || /csv|tsv|json/i.test(resource.format || '')) {
    const text = body.toString('utf8').replace(/^\uFEFF/, '');
    let records = null;
    if (text.trim().startsWith('[') || text.trim().startsWith('{')) {
      try {
        const payload = JSON.parse(text);
        if (payload?.type === 'FeatureCollection' || payload?.type === 'Feature') {
          const geo = geojsonRecords(payload);
          if (geo.length) records = geo;
        } else records = extractRecords(payload);
      } catch {
        return { points: [], reason: 'JSON illisible', resourceId: resource.id };
      }
    } else {
      const rows = parseCsv(text, sniffDelimiter(text));
      if (rows.length >= 2) {
        const [header, ...bodyRows] = rows;
        records = bodyRows.slice(0, 20_000).map((line) => {
          const record = {};
          header.forEach((column, index) => {
            record[String(column || '').trim() || `col_${index}`] = line[index];
          });
          return record;
        });
      }
    }
    if (records?.length) {
      const parsed = recordPoints(
        records,
        {
          id: dataset.id,
          country,
          title: dataset.title,
          source: resource.name || resource.format || 'table',
          licence: dataset.licence,
          granularity: 'row',
        },
        gazetteer,
      );
      if (parsed.points.length)
        return { ...parsed, resourceId: resource.id, basis: kind };
      const official = await officialPlacePoints(
        records,
        {
          id: dataset.id,
          country,
          title: dataset.title,
          source: resource.name || resource.format || 'table',
          licence: dataset.licence,
        },
        fetchImpl,
      );
      if (official?.points?.length)
        return {
          points: official.points,
          fields: official.fields,
          reason: null,
          resourceId: resource.id,
          basis: 'commune-index',
        };
      return {
        points: [],
        reason:
          [parsed.reason, official?.reason].filter(Boolean).join(' · ') ||
          'table sans position',
        resourceId: resource.id,
      };
    }
    return { points: [], reason: 'table vide ou non reconnue', resourceId: resource.id };
  }
  return { points: [], reason: `format ${resource.format || resource.kind} non lu`, resourceId: resource.id };
}

function resourceOrder(resource) {
  if (resource.datastore) return 0;
  if (resource.kind === 'arcgis') return 1;
  if (resource.kind === 'wfs') return 2;
  if (resource.kind === 'geojson') return 3;
  if (resource.kind === 'kml') return 4;
  if (resource.kind === 'tabular' || resource.kind === 'json') return 5;
  if (resource.kind === 'api') return 6;
  return 9;
}

/**
 * Examine one package. A package can succeed through its metadata (a place in
 * its title), its geometry, its datastore, or its tabular rows; the first real
 * position wins. A failed resource is not a failed package while another one
 * can answer.
 */
export async function examineDataset(
  dataset,
  {
    fetchImpl = globalThis.fetch,
    maxPoints = CKAN_CENSUS_MAX_POINTS_PER_DATASET,
    placeIndex = null,
    offline = false,
    timeoutMs = 45_000,
    maxResources = 4,
  } = {},
) {
  const country = String(dataset.country || '').toUpperCase();
  if (!/^[A-Z]{2}$/.test(country))
    return { status: 'no-country', reason: 'portail sans pays publié', points: [], country: null };
  const resources = Array.isArray(dataset.resources)
    ? dataset.resources
    : (() => {
        try {
          return JSON.parse(dataset.resources || '[]');
        } catch {
          return [];
        }
      })();
  const gazetteer = placeIndex
    ? await placeIndex(country, { fetchImpl })
    : await countryPlaceIndex(country, { fetchImpl });
  const titlePlace = placeInText(`${dataset.title} ${dataset.organization || ''}`, gazetteer);
  const spatial = spatialPosition(dataset.spatial);
  const attempts = [];
  const ordered = [...resources]
    .filter((resource) => resource?.url || resource?.datastore)
    .sort((left, right) => resourceOrder(left) - resourceOrder(right))
    .slice(0, Math.max(1, Number(maxResources) || 4));
  // A statistical table named after its commune is already located by that
  // name. Fetching 73 000 TCE-RS CSVs one by one would spend the night on the
  // same three columns; the title point is the dataset's own coverage, and the
  // point keeps `positionBasis` so a row-level read can replace it later.
  const metadataFirst =
    Boolean(titlePlace) &&
    !ordered.some(
      (resource) =>
        resource.geo ||
        resource.datastore ||
        resource.kind === 'api' ||
        resource.kind === 'wfs',
    );
  if (metadataFirst)
    return {
      status: 'connected',
      country,
      reason: null,
      basis: 'title-gazetteer',
      points: [
        {
          ...metaPoint({
            id: dataset.id,
            country,
            title: dataset.title,
            source: 'titre + gazetteer',
            licence: dataset.licence,
            position: titlePlace,
            basis: `title-gazetteer:${titlePlace.level || 'city'}`,
            granularity: titlePlace.level || 'city',
            name: titlePlace.name,
            properties: { place: titlePlace.name, placeMatched: true },
          }),
          seq: 1,
        },
      ],
      skipped: {},
      fields: {},
    };
  for (const resource of offline ? [] : ordered) {
    if (attempts.length >= MAX_RESOURCE_ATTEMPTS && !(resource.datastore || resource.geo)) break;
    try {
      const read = await readResource(dataset, resource, {
        portal: { id: dataset.portal, base: dataset.portalBase || dataset.base },
        country,
        gazetteer,
        fetchImpl,
        timeoutMs,
      });
      if (read.points?.length) {
        const located = locatePoints(read.points, country);
        if (located.points.length) {
          const points = located.points.slice(0, maxPoints).map((point, index) => ({
            ...point,
            id: `${dataset.id}:${index}`,
            seq: index + 1,
          }));
          return {
            status: 'connected',
            country,
            reason: null,
            basis: read.basis,
            resourceId: read.resourceId,
            points,
            skipped: located.skipped,
            fields: read.fields,
          };
        }
        attempts.push({ resource: resource.id, reason: 'points hors pays du portail' });
      } else {
        attempts.push({ resource: resource.id, reason: read.reason || 'aucun point' });
      }
    } catch (error) {
      attempts.push({ resource: resource.id, reason: String(error?.message || error).slice(0, 160) });
    }
  }
  if (titlePlace) {
    const located = locatePoints(
      [
        metaPoint({
          id: dataset.id,
          country,
          title: dataset.title,
          source: 'titre + gazetteer',
          licence: dataset.licence,
          position: titlePlace,
          basis: `title-gazetteer:${titlePlace.level || 'city'}`,
          granularity: titlePlace.level || 'city',
          name: titlePlace.name,
          properties: { place: titlePlace.name, placeMatched: true },
        }),
      ],
      country,
    );
    if (located.points.length)
      return {
        status: 'connected',
        country,
        reason: null,
        basis: 'title-gazetteer',
        points: located.points.map((point, index) => ({ ...point, seq: index + 1 })),
        skipped: located.skipped,
        fields: {},
      };
  }
  if (spatial) {
    const located = locatePoints(
      [
        metaPoint({
          id: dataset.id,
          country,
          title: dataset.title,
          source: 'couverture spatiale CKAN',
          licence: dataset.licence,
          position: spatial,
          basis: spatial.basis,
          granularity: 'zone',
          name: dataset.title,
        }),
      ],
      country,
    );
    if (located.points.length)
      return {
        status: 'connected',
        country,
        reason: null,
        basis: spatial.basis,
        points: located.points.map((point, index) => ({ ...point, seq: index + 1 })),
        skipped: located.skipped,
        fields: {},
      };
  }
  return {
    status: ordered.length ? (attempts.length ? 'unreadable' : 'no-location') : 'country-anchor',
    country,
    reason: attempts.length
      ? attempts.map((attempt) => attempt.reason).filter(Boolean).slice(0, 3).join(' · ')
      : 'aucune position dans les ressources ; pays du portail conservé',
    points: [],
    attempts,
    fields: {},
  };
}

/**
 * Examine pending packages one by one, highest priority first. Re-running picks
 * up the rows left `pending`; a package examined once is never counted twice.
 */
export async function examineCensus({
  db = openCensus(),
  limit = 500,
  concurrency = 3,
  maxPriority = 0,
  offline = false,
  retry = false,
  statuses: onlyStatuses = null,
  fetchImpl = globalThis.fetch,
  onProgress = null,
} = {}) {
  const statuses = Array.isArray(onlyStatuses) && onlyStatuses.length
    ? onlyStatuses
    : retry
      ? ['pending', 'country-anchor', 'no-location', 'unreadable', 'connected']
      : ['pending'];
  const placeholders = statuses.map(() => '?').join(', ');
  const rows = db
    .prepare(`
      SELECT * FROM census_datasets
      WHERE status IN (${placeholders}) AND priority >= ?
      ORDER BY priority DESC, id
      LIMIT ?
    `)
    .all(
      ...statuses,
      Math.max(0, Number(maxPriority) || 0),
      Math.max(1, Number(limit) || 500),
    );
  const insertPoint = db.prepare(`
    INSERT OR REPLACE INTO census_points
      (dataset_id, seq, lat, lon, country, name, metric, value, properties)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const update = db.prepare(`
    UPDATE census_datasets
    SET status = ?, reason = ?, country = COALESCE(country, ?),
        location_basis = ?, points = ?, resource_id = ?, examined_at = ?
    WHERE id = ?
  `);
  let done = 0;
  let connected = 0;
  let points = 0;
  const failures = [];
  const run = db
    .prepare(`INSERT INTO census_runs (kind, started_at) VALUES ('examine', ?)`)
    .run(nowIso());

  async function examineOne(row) {
    const portal = db.prepare(`SELECT base FROM census_portals WHERE id = ?`).get(row.portal);
    const dataset = { ...row, portalBase: portal?.base || row.portal };
    let result;
    try {
      result = await examineDataset(dataset, { fetchImpl, offline });
    } catch (error) {
      result = {
        status: 'failed',
        country: row.country || null,
        reason: String(error?.message || error).slice(0, 220),
        points: [],
      };
    }
    const existing = db
      .prepare(`SELECT points FROM census_datasets WHERE id = ?`)
      .get(row.id);
    // A title/coverage point is already a real location. A deeper pass that
    // cannot read the file must not erase it: the point stays, the reason says
    // why the row-level read added nothing.
    if (!result.points?.length && Number(existing?.points) > 0) {
      db.prepare(`UPDATE census_datasets SET reason = ?, examined_at = ? WHERE id = ?`).run(
        result.reason || 'lecture détaillée sans nouveau point',
        nowIso(),
        row.id,
      );
      done += 1;
      connected += 1;
      points += Number(existing.points) || 0;
      onProgress?.({
        dataset: row.id,
        portal: row.portal,
        status: 'connected',
        points: Number(existing.points) || 0,
        done,
        connected,
        examined: points,
      });
      return;
    }
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('DELETE FROM census_points WHERE dataset_id = ?').run(row.id);
      for (const point of result.points || []) {
        insertPoint.run(
          row.id,
          Number(point.seq) || 0,
          Number(point.lat),
          Number(point.lon),
          point.country || result.country || row.country || null,
          point.name || null,
          point.metric || (finite(point.population) !== null ? 'population' : null),
          finite(point.value) ?? finite(point.population),
          JSON.stringify(point),
        );
      }
      update.run(
        result.status,
        result.reason || null,
        result.country || row.country || null,
        result.basis || null,
        result.points?.length || 0,
        result.resourceId || null,
        nowIso(),
        row.id,
      );
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      failures.push({ id: row.id, reason: String(error?.message || error).slice(0, 200) });
      return;
    }
    done += 1;
    if (result.status === 'connected') connected += 1;
    points += result.points?.length || 0;
    onProgress?.({
      dataset: row.id,
      portal: row.portal,
      status: result.status,
      points: result.points?.length || 0,
      done,
      connected,
      examined: points,
    });
  }

  let cursor = 0;
  async function worker() {
    while (cursor < rows.length) {
      const row = rows[cursor++];
      if (row) await examineOne(row);
    }
  }
  await Promise.all(
    Array.from({ length: Math.max(1, Math.min(Number(concurrency) || 3, 6)) }, () => worker()),
  );
  const detail = { requested: rows.length, done, connected, points, failures: failures.slice(0, 10) };
  db.prepare(`UPDATE census_runs SET ended_at = ?, detail = ? WHERE id = ?`).run(
    nowIso(),
    JSON.stringify(detail),
    Number(run.lastInsertRowid),
  );
  return { ok: true, ...detail };
}

/**
 * How likely a resource is to answer with a point. The online pass reads the
 * best two resources of a package first; a dead HTML page or a WMS thumbnail
 * must not consume the whole probe budget.
 */
function resourcePromise(resource) {
  const kind = String(resource?.kind || '').toLowerCase();
  const format = String(resource?.format || '').toLowerCase();
  let score = 0;
  if (resource?.datastore) score = 130;
  else if (kind === 'arcgis') score = 110;
  else if (kind === 'geojson') score = 100;
  else if (kind === 'wfs') score = 85;
  else if (kind === 'kml') score = 80;
  else if (kind === 'tabular') score = 60;
  else if (kind === 'json') score = 50;
  else if (kind === 'api') score = 40;
  if (resource?.geo) score += 15;
  if (/csv|tsv|xlsx?|ods|geojson|json|feature|mapserver|wfs/i.test(format)) score += 8;
  if (/arcgis|feature|mapserver|wfs|geojson|kml|csv|xlsx?/i.test(String(resource?.url || ''))) score += 4;
  return score;
}

function datasetPromise(row) {
  let resources = [];
  try {
    resources = JSON.parse(row.resources || '[]');
  } catch {
    resources = [];
  }
  const scores = resources
    .filter((resource) => resource?.url || resource?.datastore)
    .map(resourcePromise)
    .filter((score) => score > 0)
    .sort((left, right) => right - left);
  if (!scores.length) return 0;
  return scores[0] + (scores[1] || 0) / 10 + (Number(row.priority) || 0) / 100;
}

/**
 * Read the resources of `no-location` packages in the order most likely to
 * carry a position. Each row is checkpointed in SQLite before the next one, so
 * an interrupted pass resumes with the remaining packages instead of replaying
 * the successful reads. A failed endpoint stays `no-location` with the exact
 * HTTP/parse reason; it is never converted into an invented coordinate.
 */
export async function probeCensusOnline({
  db = openCensus(),
  limit = 200,
  concurrency = 4,
  timeoutMs = 12_000,
  maxResources = 2,
  maxPriority = 0,
  resourceKinds = null,
  onProgress = null,
  fetchImpl = globalThis.fetch,
} = {}) {
  const window = Math.max(1000, Math.min(50_000, Number(limit) * 40 || 8000));
  const kinds = (Array.isArray(resourceKinds) ? resourceKinds : String(resourceKinds || '').split(','))
    .map((kind) => String(kind || '').trim().toLowerCase())
    .filter((kind) => /^[a-z0-9_-]+$/.test(kind));
  const kindClause = kinds.length
    ? `AND (${kinds.map(() => 'resources LIKE ?').join(' OR ')})`
    : '';
  const candidates = db
    .prepare(`
      SELECT * FROM census_datasets
      WHERE status = 'no-location'
        AND online_at IS NULL
        AND priority >= ?
        ${kindClause}
      ORDER BY priority DESC, id
      LIMIT ?
    `)
    .all(
      Math.max(0, Number(maxPriority) || 0),
      ...kinds.map((kind) => `%"kind":"${kind}"%`),
      window,
    )
    .map((row) => ({ row, promise: datasetPromise(row) }))
    .filter((entry) => entry.promise > 0)
    .sort((left, right) => right.promise - left.promise)
    .slice(0, Math.max(1, Number(limit) || 200))
    .map((entry) => entry.row);

  const insertPoint = db.prepare(`
    INSERT OR REPLACE INTO census_points
      (dataset_id, seq, lat, lon, country, name, metric, value, properties)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const update = db.prepare(`
    UPDATE census_datasets
    SET status = ?, reason = ?, country = COALESCE(country, ?),
        location_basis = ?, points = ?, resource_id = ?, examined_at = ?,
        online_status = ?, online_reason = ?, online_at = ?,
        online_basis = ?, online_resource = ?, online_field = ?
    WHERE id = ?
  `);
  const insertPointFor = (row, points, result) => {
    db.prepare('DELETE FROM census_points WHERE dataset_id = ?').run(row.id);
    for (const point of points || []) {
      insertPoint.run(
        row.id,
        Number(point.seq) || 0,
        Number(point.lat),
        Number(point.lon),
        point.country || result.country || row.country || null,
        point.name || null,
        point.metric || (finite(point.population) !== null ? 'population' : null),
        finite(point.value) ?? finite(point.population),
        JSON.stringify(point),
      );
    }
  };

  let done = 0;
  let connected = 0;
  let points = 0;
  const newlyConnected = [];
  const reasons = {};
  const failures = [];
  const run = db
    .prepare(`INSERT INTO census_runs (kind, started_at) VALUES ('online', ?)`)
    .run(nowIso());

  async function probeOne(row) {
    const portal = db.prepare(`SELECT base FROM census_portals WHERE id = ?`).get(row.portal);
    const dataset = { ...row, portalBase: portal?.base || row.portal };
    let result;
    try {
      result = await examineDataset(dataset, {
        fetchImpl,
        offline: false,
        timeoutMs,
        maxResources,
      });
    } catch (error) {
      result = {
        status: 'no-location',
        country: row.country || null,
        reason: String(error?.message || error).slice(0, 240),
        points: [],
      };
    }
    const connectedNow = result.status === 'connected' && result.points?.length;
    const field = result.fields
      ? [result.fields.lat, result.fields.lon].filter(Boolean).join(',') || result.basis
      : result.basis;
    const reason = connectedNow
      ? null
      : `en ligne: ${result.reason || 'aucune position dans les ressources lues'}`;
    db.exec('BEGIN IMMEDIATE');
    try {
      if (connectedNow) insertPointFor(row, result.points, result);
      update.run(
        connectedNow ? 'connected' : 'no-location',
        reason,
        result.country || row.country || null,
        result.basis || null,
        connectedNow ? result.points.length : Number(row.points) || 0,
        result.resourceId || null,
        nowIso(),
        connectedNow ? 'connected' : 'no-location',
        reason,
        nowIso(),
        result.basis || null,
        result.resourceId || null,
        field || null,
        row.id,
      );
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      failures.push({ id: row.id, reason: String(error?.message || error).slice(0, 200) });
      return;
    }
    done += 1;
    if (connectedNow) {
      connected += 1;
      points += result.points.length;
      newlyConnected.push({
        id: row.id,
        title: row.title,
        country: result.country || row.country || null,
        resource: result.resourceId || null,
        basis: result.basis || null,
        field: field || null,
        points: result.points.length,
      });
    } else {
      const key = String(result.reason || 'sans position').slice(0, 120);
      reasons[key] = (reasons[key] || 0) + 1;
    }
    onProgress?.({
      dataset: row.id,
      status: connectedNow ? 'connected' : 'no-location',
      points: result.points?.length || 0,
      done,
      connected,
      total: candidates.length,
      reason,
    });
  }

  let cursor = 0;
  async function worker() {
    while (cursor < candidates.length) {
      const row = candidates[cursor++];
      if (row) await probeOne(row);
    }
  }
  await Promise.all(
    Array.from({ length: Math.max(1, Math.min(Number(concurrency) || 4, 16)) }, () => worker()),
  );
  const detail = {
    requested: candidates.length,
    done,
    connected,
    points,
    newlyConnected: newlyConnected.slice(0, 20),
    reasons,
    failures: failures.slice(0, 10),
  };
  db.prepare(`UPDATE census_runs SET ended_at = ?, detail = ? WHERE id = ?`).run(
    nowIso(),
    JSON.stringify(detail),
    Number(run.lastInsertRowid),
  );
  return { ok: true, ...detail };
}

function atlasKey(point) {
  const name = normalizePlace(point.name || '');
  return `${Number(point.lat).toFixed(3)},${Number(point.lon).toFixed(3)}:${name}`;
}

/** Granularity read from the resource, kept as an explicit map level. */
function levelForGranularity(granularity) {
  const value = String(granularity || '').toLowerCase();
  if (value === 'country') return { level: 1, levelLabel: 'Pays' };
  if (/(region|province|state|departement|department|county)/.test(value))
    return { level: 2, levelLabel: value.includes('depart') || value.includes('county') ? 'Département' : 'Région' };
  if (/(commune|city|town|municipal|place|localite|postal)/.test(value))
    return { level: 2, levelLabel: value.includes('postal') ? 'Secteur postal' : 'Commune' };
  if (/(site|row|point|geometry)/.test(value)) return { level: 3, levelLabel: 'Site' };
  if (value === 'dataset') return { level: 2, levelLabel: 'Territoire couvert' };
  return { level: 2, levelLabel: 'Zone' };
}

/**
 * Turn the examined rows into one atlas snapshot per portal. Several packages
 * naming the same commune become one place with `datasetCount`, not 73 000
 * copies of the same coordinate; the package ids stay in `datasets` so every
 * point can still be traced back to its source.
 */
export function buildCensusAtlas({
  db = openCensus(),
  outDir = '.gev/pipeline/ckan',
  maxPointsPerPortal = 5000,
  now = new Date().toISOString(),
} = {}) {
  const target = path.resolve(outDir);
  fs.mkdirSync(target, { recursive: true });
  const portals = db.prepare(`SELECT id, label, base, country FROM census_portals ORDER BY id`).all();
  const select = db.prepare(`
    SELECT d.id AS dataset_id, d.portal, d.title, d.country, d.licence, d.url,
           d.location_basis, d.priority, p.seq, p.lat, p.lon, p.name,
           p.metric, p.value, p.properties
    FROM census_datasets d
    JOIN census_points p ON p.dataset_id = d.id
    WHERE d.portal = ? AND d.status = 'connected'
    ORDER BY d.priority DESC, d.id, p.seq
  `);
  const written = [];
  for (const portal of portals) {
    const sourceId = CKAN_PORTAL_SOURCE[portal.id] || `ckan-${portal.id.replace(/[^a-z0-9]+/gi, '-')}`;
    const places = new Map();
    let rows = 0;
    for (const row of select.iterate(portal.id)) {
      rows += 1;
      const key = atlasKey(row);
      const previous = places.get(key);
      if (previous) {
        previous.datasetCount += 1;
        if (previous.datasets.length < 8 && !previous.datasets.includes(row.dataset_id))
          previous.datasets.push(row.dataset_id);
        if (row.metric && previous.metrics.length < 3)
          previous.metrics.push({ metric: row.metric, value: finite(row.value) });
        continue;
      }
      let properties = {};
      try {
        properties = JSON.parse(row.properties || '{}');
      } catch {
        properties = {};
      }
      const level = levelForGranularity(properties.granularity);
      places.set(key, {
        id: `${row.dataset_id}:${row.seq}`,
        country: row.country || portal.country || null,
        name: String(row.name || row.title || '').slice(0, 180),
        lat: Number(row.lat),
        lon: Number(row.lon),
        category: 'observation',
        granularity: properties.granularity || 'place',
        level: level.level,
        levelLabel: level.levelLabel,
        positionBasis: properties.positionBasis || row.location_basis || null,
        source: row.title,
        sourceUrl: row.url,
        // The portal sometimes publishes a package without a licence field.
        // Keep that fact explicit instead of borrowing another package's terms.
        licence: row.licence || 'Licence non publiée par le portail',
        datasetCount: 1,
        datasets: [row.dataset_id],
        metrics: row.metric
          ? [{ metric: row.metric, value: finite(row.value) }]
          : finite(properties.population) !== null
            ? [{ metric: 'population', value: finite(properties.population) }]
            : [],
      });
    }
    const cap = Math.max(1, Number(maxPointsPerPortal) || 5000);
    const all = [...places.values()].filter(
      (point) => Number.isFinite(point.lat) && Number.isFinite(point.lon),
    );
    let points = all.slice(0, cap);
    // A portal whose packages were all examined but none had a point still has
    // a real coverage: its country. This is one aggregate anchor for the whole
    // source, never a point per package and never a new country layer.
    if (!points.length) {
      const pack = countryPack(portal.country);
      const datasets = db
        .prepare(`SELECT COUNT(*) AS count FROM census_datasets WHERE portal = ?`)
        .get(portal.id);
      if (pack && Number(datasets?.count) > 0) {
        const largest = pack.polygons.reduce((best, polygon) => {
          const area =
            (polygon.bbox[2] - polygon.bbox[0]) *
            (polygon.bbox[3] - polygon.bbox[1]);
          return !best || area > best.area ? { polygon, area } : best;
        }, null)?.polygon;
        const box = largest?.bbox || pack.bbox;
        const lat = (box[1] + box[3]) / 2;
        const lon = (box[0] + box[2]) / 2;
        points = [
          {
            id: `${sourceId}:country`,
            country: portal.country,
            name: `${portal.label} — couverture nationale`,
            lat,
            lon,
            category: 'couverture',
            granularity: 'country',
            positionBasis: 'country-coverage-centroid',
            source: portal.label,
            sourceUrl: portal.base,
            licence: 'Licences par jeu (voir chaque point)',
            datasetCount: Number(datasets.count) || 0,
            datasets: [],
            metrics: [],
          },
        ];
      }
    }
    const snapshot = {
      version: 1,
      schema: 'layer-point/1',
      layerId: sourceId,
      label: portal.label,
      indicator: 'statistical-observations',
      level: 2,
      levelLabel: 'Territoire',
      country: portal.country || null,
      area: portal.label,
      theme: 'statistique',
      icon: '▦',
      color: '#94a3b8',
      count: points.length,
      features: rows,
      stored: points.length,
      truncated: all.length > points.length,
      source: `${portal.label} — jeux CKAN localisés`,
      sourceUrl: portal.base,
      resourceUrl: portal.base,
      licence: 'Licences par jeu (voir chaque point)',
      portal: portal.base,
      generatedAt: now,
      points,
    };
    const file = path.join(target, `atlas-${sourceId}.json`);
    fs.writeFileSync(file, JSON.stringify(snapshot));
    written.push({ sourceId, portal: portal.id, file, rows, places: all.length, points: points.length });
  }
  return { ok: true, generatedAt: now, sources: written };
}

/** Counts and per-portal progress. Never reads a package body. */
export function censusStatus({ db = openCensus() } = {}) {
  const total = db.prepare(`SELECT COUNT(*) AS count FROM census_datasets`).get();
  const byStatus = db
    .prepare(`SELECT status, COUNT(*) AS count FROM census_datasets GROUP BY status ORDER BY count DESC`)
    .all();
  const byPortal = db
    .prepare(`
      SELECT portal, COUNT(*) AS datasets,
             SUM(CASE WHEN status = 'connected' THEN 1 ELSE 0 END) AS connected,
             SUM(points) AS points
      FROM census_datasets GROUP BY portal ORDER BY datasets DESC
    `)
    .all();
  const points = db.prepare(`SELECT COUNT(*) AS count FROM census_points`).get();
  const online = db
    .prepare(`
      SELECT COUNT(*) AS probed,
             SUM(CASE WHEN online_status = 'connected' THEN 1 ELSE 0 END) AS connected
      FROM census_datasets WHERE online_at IS NOT NULL
    `)
    .get();
  const onlineRemaining = db
    .prepare(
      `SELECT COUNT(*) AS count FROM census_datasets WHERE status = 'no-location' AND online_at IS NULL`,
    )
    .get();
  const portals = db.prepare(`SELECT * FROM census_portals ORDER BY id`).all();
  const recent = db
    .prepare(`SELECT kind, started_at, ended_at, detail FROM census_runs ORDER BY id DESC LIMIT 5`)
    .all();
  return {
    ok: true,
    schema: CKAN_CENSUS_SCHEMA,
    datasets: Number(total?.count) || 0,
    points: Number(points?.count) || 0,
    byStatus: Object.fromEntries(byStatus.map((row) => [row.status, Number(row.count)])),
    online: {
      probed: Number(online?.probed) || 0,
      connected: Number(online?.connected) || 0,
      remaining: Number(onlineRemaining?.count) || 0,
    },
    byPortal: byPortal.map((row) => ({
      portal: row.portal,
      datasets: Number(row.datasets) || 0,
      connected: Number(row.connected) || 0,
      points: Number(row.points) || 0,
    })),
    portals: portals.map((row) => ({
      id: row.id,
      label: row.label,
      country: row.country,
      announced: row.announced,
      scanned: row.scanned,
      nextStart: row.next_start,
      pages: row.pages,
      status: row.status,
      error: row.error,
    })),
    recent,
  };
}

/** A bounded proof sample, one row per connected package. */
export function censusSample({ db = openCensus(), limit = 20 } = {}) {
  const rows = db
    .prepare(`
      SELECT d.id, d.portal, d.title, d.country, d.licence, d.url, d.location_basis,
             d.points, p.lat, p.lon, p.name, p.properties
      FROM census_datasets d
      JOIN census_points p ON p.dataset_id = d.id
      WHERE d.status = 'connected'
      ORDER BY d.priority DESC, d.id
      LIMIT ?
    `)
    .all(Math.max(1, Math.min(Number(limit) || 20, 500)));
  return rows.map((row) => ({
    id: row.id,
    portal: row.portal,
    title: row.title,
    country: row.country,
    licence: row.licence,
    url: row.url,
    basis: row.location_basis,
    points: Number(row.points) || 0,
    lat: row.lat,
    lon: row.lon,
    name: row.name,
    properties: (() => {
      try {
        return JSON.parse(row.properties || '{}');
      } catch {
        return {};
      }
    })(),
  }));
}

export function closeCensus(db) {
  try {
    db?.close();
  } catch {
    // Already closed.
  }
}
