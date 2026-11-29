/**
 * The national catalogue, read as a work queue.
 *
 * "Voir les données des 75 000 jeux" cannot mean one synchronous download: the
 * portal announces 75 584 datasets, each with one or more resources, and the
 * whole thing is measured in days of polite reading. So the catalogue is
 * ingested **once, page by page**, and every dataset becomes a job:
 *
 *   scan   — the dataset's own record (title, licence, resources, coverage);
 *   read   — its resources go through the same country connector as every
 *            other source, and the rows it publishes become layer points;
 *   record — the outcome is written to `attempts.ndjson`, so a restart resumes
 *            instead of starting over.
 *
 * Nothing is promised before it is read: a dataset is `scanned` when its record
 * is stored, `integrated` when its rows reached the layer, `unreadable` when
 * its resources refused to answer. The counters are the truth of the crawl.
 *
 * Files (under `GEV_DATASET_DIR`, default `.gev/macro/datasets`):
 *   catalog.ndjson   one compact record per dataset (append-only)
 *   state.json       the page cursor and the counters
 *   attempts.ndjson  one line per dataset read (append-only)
 *   scan.lock        the lease that stops two processes scanning the same page
 */

import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { communeIndexStatus } from './communeIndex.js';
import { integrateCountryDataset, writeCountrySource } from './countryMacroIntegration.js';
import { acquireFileLock, readJsonFile, writeJsonFile } from './stateLock.js';

export const DATASET_CATALOG_VERSION = 1;
export const DATA_GOUV_DATASETS_API = 'https://www.data.gouv.fr/api/1/datasets/';
export const CATALOG_PAGE_SIZE = 100;
const USER_AGENT = 'Sextant dataset catalogue';
const PAGE_TIMEOUT_MS = 60_000;

/** The resources the country connector knows how to read. */
export const READABLE_FORMATS = new Set(['CSV', 'TSV', 'JSON', 'GEOJSON', 'JSON-STAT']);

/**
 * A resource the connector can actually open.
 *
 * The published format is not always filled in, so the URL extension counts
 * too. A WMS, a page HTML or a PDF is not read: it is screened out before the
 * download, not after a wasted minute.
 */
function isReadableResource(resource) {
  const format = String(resource?.format || '').toUpperCase();
  if (READABLE_FORMATS.has(format)) return true;
  const url = String(resource?.url || '');
  return /\.(csv|tsv|json|geojson|jsonl)(\.gz)?(\?|$)/i.test(url);
}

/**
 * The upstream screen: what is worth integrating, and what is not.
 *
 * Nothing enters the layer before its published record has been read: a
 * service endpoint is not data, an undeclared licence or a resource above 200 MB
 * is set aside for review instead of being pulled blindly. The verdict and its
 * reasons are recorded with the dataset, so the decision is visible, not
 * implied by a missing point.
 */
export function qualifyDataset(row) {
  const resources = Array.isArray(row?.resources) ? row.resources : [];
  if (!resources.length)
    return { verdict: 'skip', reasons: ['aucune ressource publiée'], formats: [] };
  const readable = resources.filter(isReadableResource);
  const formats = [...new Set(resources.map((one) => one.format).filter(Boolean))];
  if (!readable.length)
    return {
      verdict: 'skip',
      reasons: [`aucune ressource tabulaire (${formats.slice(0, 4).join(', ') || 'format inconnu'})`],
      formats,
    };
  const reasons = [];
  if (!row.licence) reasons.push('licence non déclarée');
  const biggest = Math.max(...readable.map((one) => Number(one.filesize) || 0));
  if (biggest > 200 * 1024 * 1024)
    reasons.push(`ressource de ${Math.round(biggest / (1024 * 1024))} Mo`);
  return {
    verdict: reasons.length ? 'review' : 'integrate',
    reasons,
    formats,
  };
}

function catalogDir() {
  const configured = process.env.GEV_DATASET_DIR;
  if (configured && configured.trim()) return path.resolve(process.cwd(), configured.trim());
  const base = process.env.GEV_MACRO_DIR
    ? path.resolve(process.cwd(), process.env.GEV_MACRO_DIR.trim())
    : path.resolve(process.cwd(), '.gev', 'macro');
  return path.join(base, 'datasets');
}

const fileOf = (name) => path.join(catalogDir(), name);

function ensureDir() {
  fs.mkdirSync(catalogDir(), { recursive: true });
}

function emptyState() {
  return {
    version: DATASET_CATALOG_VERSION,
    total: 0,
    scanned: 0,
    nextPage: 1,
    pages: 0,
    complete: false,
    byFormat: {},
    withResources: 0,
    withCoverage: 0,
    updatedAt: null,
    error: null,
  };
}

export function readCatalogState() {
  const state = readJsonFile(fileOf('state.json'));
  if (!state || state.version !== DATASET_CATALOG_VERSION) return emptyState();
  return { ...emptyState(), ...state };
}

/** One dataset, reduced to what a layer and a connector need. */
export function compactDataset(dataset) {
  const resources = (Array.isArray(dataset?.resources) ? dataset.resources : [])
    .map((resource) => ({
      id: resource?.id || null,
      title: resource?.title || null,
      format: String(resource?.format || '').toUpperCase() || null,
      url: resource?.url || null,
      filesize: Number(resource?.filesize) || null,
    }))
    .filter((resource) => resource.url || resource.id);
  const spatial = dataset?.spatial
    ? {
        granularity: dataset.spatial.granularity || null,
        zones: Array.isArray(dataset.spatial.zones) ? dataset.spatial.zones.slice(0, 8) : [],
        geom: dataset.spatial.geom || null,
      }
    : null;
  return {
    id: String(dataset?.id || ''),
    slug: dataset?.slug || null,
    title: dataset?.title || null,
    org: dataset?.organization?.name || dataset?.owner?.name || null,
    licence: dataset?.license || null,
    updated: dataset?.last_update || dataset?.last_modified || null,
    url:
      dataset?.page ||
      `https://www.data.gouv.fr/fr/datasets/${dataset?.slug || dataset?.id || ''}/`,
    // The connector asks this endpoint for the dataset's own resources.
    api: `${DATA_GOUV_DATASETS_API}${dataset?.id || ''}/`,
    formats: [...new Set(resources.map((resource) => resource.format).filter(Boolean))],
    resources: resources.slice(0, 12),
    spatial,
  };
}

async function fetchPage(page, fetchImpl) {
  const url = `${DATA_GOUV_DATASETS_API}?page_size=${CATALOG_PAGE_SIZE}&page=${page}`;
  const response = await fetchImpl(url, {
    headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(PAGE_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} sur la page ${page}`);
  const payload = await response.json();
  if (!Array.isArray(payload?.data)) throw new Error(`Page ${page} sans données`);
  return payload;
}

/**
 * Read `pages` catalogue pages and store their records.
 *
 * The page cursor is reserved under a lease and advanced after the rows are
 * appended: two processes never read the same page, and a killed scan loses at
 * most the page it was holding.
 */
export async function scanDatasetCatalog({
  pages = 1,
  fetchImpl = globalThis.fetch,
  now = Date.now(),
} = {}) {
  ensureDir();
  const wanted = Math.max(1, Math.min(Number(pages) || 1, 40));
  const scanned = [];
  let error = null;
  for (let index = 0; index < wanted; index += 1) {
    const lease = acquireFileLock(fileOf('scan.lock'), { staleMs: 120_000 });
    if (!lease) return { skipped: 'busy', scanned: scanned.length, state: readCatalogState() };
    let page = 0;
    try {
      const state = readCatalogState();
      if (state.complete) return { done: true, scanned: scanned.length, state };
      page = state.nextPage;
      let payload = null;
      try {
        payload = await fetchPage(page, fetchImpl);
      } catch (fetchError) {
        error = String(fetchError?.message || fetchError).slice(0, 200);
        writeJsonFile(fileOf('state.json'), {
          ...state,
          error,
          updatedAt: new Date(now).toISOString(),
        });
        return { error, scanned: scanned.length, state: readCatalogState() };
      }
      const rows = payload.data.map(compactDataset).filter((row) => row.id);
      const byFormat = { ...(state.byFormat || {}) };
      for (const row of rows) {
        for (const format of row.formats) byFormat[format] = (byFormat[format] || 0) + 1;
      }
      ensureDir();
      if (rows.length)
        fs.appendFileSync(
          fileOf('catalog.ndjson'),
          `${rows.map((row) => JSON.stringify(row)).join('\n')}\n`,
        );
      const total = Number(payload.total) || state.total;
      const pagesTotal = Math.max(1, Math.ceil(total / Math.max(1, rows.length || CATALOG_PAGE_SIZE)));
      const nextPage = page + 1;
      const nextState = {
        ...state,
        version: DATASET_CATALOG_VERSION,
        total,
        scanned: state.scanned + rows.length,
        nextPage,
        pages: pagesTotal,
        complete: nextPage > pagesTotal || rows.length === 0,
        byFormat,
        withResources: state.withResources + rows.filter((row) => row.resources.length).length,
        withCoverage: state.withCoverage + rows.filter((row) => row.spatial).length,
        updatedAt: new Date(now).toISOString(),
        error: null,
      };
      writeJsonFile(fileOf('state.json'), nextState);
      scanned.push(...rows);
    } finally {
      lease.release();
    }
  }
  return { scanned: scanned.length, state: readCatalogState(), error };
}

/** Every stored dataset, streamed: the catalogue is too big to hold twice. */
async function* streamCatalog() {
  const file = fileOf('catalog.ndjson');
  if (!fs.existsSync(file)) return;
  const lines = readline.createInterface({
    input: fs.createReadStream(file, 'utf8'),
    crlfDelay: Infinity,
  });
  for await (const line of lines) {
    if (!line.trim()) continue;
    try {
      yield JSON.parse(line);
    } catch {
      // A half-written last line is the only thing a crash can leave: skip it.
    }
  }
}

/* ------------------------------------------------------------------ *
 * Published coverage: a dataset that names its territory is on the map
 * ------------------------------------------------------------------ */

const ZONE_ROUTES = {
  commune: 'communes',
  epci: 'epcis',
  departement: 'departements',
  region: 'regions',
  departement_region: 'departements',
};

let zoneCache = null;

function zones() {
  zoneCache ??= readJsonFile(fileOf('zones.json')) || {};
  return zoneCache;
}

/**
 * The official centre of a published coverage zone, once per zone.
 *
 * data.gouv datasets carry `spatial.zones` such as `fr:commune:75056`; the geo
 * API answers with the commune's own centre. A dataset is therefore placed on
 * the territory its publisher declared — never at a guessed address.
 */
export async function resolveDatasetZone(zone, { fetchImpl = globalThis.fetch } = {}) {
  const key = String(zone || '').trim();
  const cache = zones();
  if (Object.hasOwn(cache, key)) return cache[key];
  const match = /^fr:(commune|epci|departement|region|departement_region):([A-Za-z0-9]+)$/i.exec(key);
  if (!match) return null;
  const kind = match[1].toLowerCase();
  const code = match[2];
  const route = ZONE_ROUTES[kind];
  let value = null;
  try {
    const response = await fetchImpl(
      `https://geo.api.gouv.fr/${route}/${encodeURIComponent(code)}?fields=nom,centre,code`,
      { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(15_000) },
    );
    if (response.ok) {
      const payload = await response.json();
      const centre = payload?.centre?.coordinates;
      if (Array.isArray(centre) && centre.length >= 2) {
        const lat = Number(centre[1]);
        const lon = Number(centre[0]);
        if (Number.isFinite(lat) && Number.isFinite(lon))
          value = { name: payload.nom || code, code: payload.code || code, kind, lat, lon };
      }
    }
  } catch {
    // An unreachable zone stays unknown; the dataset keeps its licence and URL.
    return null;
  }
  cache[key] = value;
  ensureDir();
  writeJsonFile(fileOf('zones.json'), cache);
  return value;
}

/**
 * One point per declared zone, carrying the number of rows actually read.
 * A dataset whose resources could not be read is still a published territory:
 * it appears with `value: null`, never with a fabricated count.
 */
async function writeCoverage(row, { rows = 0, fetchImpl, now }) {
  const declared = row.spatial?.zones || [];
  if (!declared.length) return { points: 0, zones: 0 };
  const resolved = [];
  for (const zone of declared.slice(0, 8)) {
    const centre = await resolveDatasetZone(zone, { fetchImpl });
    if (centre) resolved.push(centre);
  }
  if (!resolved.length) return { points: 0, zones: 0 };
  const points = resolved.map((centre, index) => ({
    id: `datagouv:${row.id}:zone:${index}`,
    country: 'FR',
    name: String(centre.name).slice(0, 160),
    lat: centre.lat,
    lon: centre.lon,
    metric: 'records',
    value: rows > 0 ? rows : null,
    population: null,
    granularity: centre.kind,
    positionBasis: `data.gouv:spatial:${centre.kind}`,
    source: 'datagouv-catalogue',
    licence: row.licence || null,
    dataset: row.title || row.id,
    kind: 'coverage',
  }));
  writeCountrySource('FR', {
    id: `datagouv:${row.id}`,
    country: 'FR',
    title: row.title || row.id,
    source: 'datagouv-catalogue',
    kind: 'coverage',
    url: row.url,
    licence: row.licence || null,
    metric: 'records',
    placed: 0,
    unplaced: 0,
    fields: { zone: 'data.gouv:spatial' },
    points,
    importedAt: new Date(now).toISOString(),
  });
  return { points: points.length, zones: declared.length };
}

let attemptCache = null;
// One pass at a time, across the crawl agent and the manual route.
let passInFlight = false;

/** Outcomes worth reading again after a placement fix. */
export const REPLAYABLE_OUTCOMES = new Set(['no-position', 'unreadable', 'coverage']);

/**
 * The append-only ledger, read only where it grew.
 *
 * The crawl appends a line per read and the file ends up above 75 000 lines;
 * re-parsing it on every status call would be another way to block the server.
 * Only the bytes written since the last read are parsed, and a trailing partial
 * line waits in `carry` for the rest of itself.
 */
function readAttempts() {
  const file = fileOf('attempts.ndjson');
  attemptCache ??= { offset: 0, carry: '', latest: new Map(), lines: 0 };
  let stat = null;
  try {
    stat = fs.statSync(file);
  } catch {
    attemptCache = { offset: 0, carry: '', latest: new Map(), lines: 0 };
    return attemptCache;
  }
  if (stat.size < attemptCache.offset) {
    // A rewritten file is not an appended one: start over rather than trust it.
    attemptCache = { offset: 0, carry: '', latest: new Map(), lines: 0 };
  }
  if (stat.size > attemptCache.offset) {
    const length = stat.size - attemptCache.offset;
    const buffer = Buffer.alloc(length);
    const handle = fs.openSync(file, 'r');
    try {
      fs.readSync(handle, buffer, 0, length, attemptCache.offset);
    } finally {
      fs.closeSync(handle);
    }
    attemptCache.offset = stat.size;
    const text = `${attemptCache.carry}${buffer.toString('utf8')}`;
    const parts = text.split('\n');
    attemptCache.carry = parts.pop() ?? '';
    for (const line of parts) {
      if (!line.trim()) continue;
      let row = null;
      try {
        row = JSON.parse(line);
      } catch {
        continue;
      }
      if (!row?.id) continue;
      // A dataset can be attempted twice — a placement fix makes an earlier
      // failure worth re-reading — so the last line of an id is its state.
      attemptCache.latest.set(String(row.id), row);
      attemptCache.lines += 1;
    }
  }
  return attemptCache;
}

/** The state of every dataset, counted once per dataset and not once per line. */
async function attemptSummary() {
  const ledger = readAttempts();
  const value = {
    ids: new Set(ledger.latest.keys()),
    latest: ledger.latest,
    total: 0,
    lines: ledger.lines,
    // A dataset read again after a fix: never counted as a new dataset.
    replayed: Math.max(0, ledger.lines - ledger.latest.size),
    points: 0,
    registry: 0,
    unreadable: 0,
    noPosition: 0,
    coverage: 0,
    // Screened out before any download, and set aside for a human decision.
    skipped: 0,
    staged: 0,
    // Rows actually written to the layer, not the number of datasets.
    layerPoints: 0,
    // Points per position basis, and the datasets that only exist on the map
    // because the official commune index placed them (they gave nothing before).
    positions: {},
    officialDatasets: 0,
    officialPoints: 0,
  };
  for (const row of ledger.latest.values()) {
    value.total += 1;
    const bases = Object.entries(row.basis || {});
    for (const [family, count] of bases)
      value.positions[family] = (value.positions[family] || 0) + Number(count || 0);
    if (bases.length && bases.every(([family]) => family.startsWith('geo.api.gouv.fr'))) {
      value.officialDatasets += 1;
      value.officialPoints += Number(row.points) || 0;
    }
    if (row.outcome === 'points') {
      value.points += 1;
      value.layerPoints += Number(row.points) || 0;
    } else if (row.outcome === 'registry') value.registry += 1;
    else if (row.outcome === 'coverage') {
      value.coverage += 1;
      value.layerPoints += Number(row.points) || 0;
    } else if (row.outcome === 'no-position') value.noPosition += 1;
    else if (row.outcome === 'skipped') value.skipped += 1;
    else if (row.outcome === 'staged') value.staged += 1;
    else if (row.outcome === 'unreadable') value.unreadable += 1;
  }
  return value;
}

function recordAttempt(entry) {
  ensureDir();
  fs.appendFileSync(fileOf('attempts.ndjson'), `${JSON.stringify(entry)}\n`);
}

/**
 * The datasets that became a layer of their own, and those waiting for a
 * review decision. Each carries its measured size, never an estimate.
 */
function layerList(latest, outcomes) {
  const rows = [];
  for (const row of latest.values()) {
    if (!outcomes.includes(row.outcome)) continue;
    rows.push({
      layer: `datagouv:${row.id}`,
      datasetId: row.id,
      title: row.title || null,
      outcome: row.outcome,
      points: Number(row.points) || 0,
      basis: row.basis || null,
      licence: row.licence || null,
      url: row.url || null,
      formats: row.formats || [],
      reason: row.reason || null,
      at: row.at || null,
    });
  }
  return rows.sort((left, right) => right.points - left.points).slice(0, 200);
}

/** What the layer and the panel can say about the crawl, exactly. */
export async function datasetCatalogStatus() {
  const state = readCatalogState();
  const attempts = await attemptSummary();
  return {
    available: true,
    version: DATASET_CATALOG_VERSION,
    source: DATA_GOUV_DATASETS_API,
    total: state.total,
    scanned: state.scanned,
    pages: state.pages,
    nextPage: state.nextPage,
    complete: Boolean(state.complete),
    // A catalogue is not data: these are the datasets whose resources were
    // actually read, and those that could not be placed.
    read: attempts.total,
    attemptLines: attempts.lines,
    replayed: attempts.replayed,
    integrated: attempts.points + attempts.registry + attempts.coverage,
    // The index that places a commune code on the map, and whether it is there.
    officialIndex: communeIndexStatus(),
    withPoints: attempts.points,
    layerPoints: attempts.layerPoints,
    withRegistry: attempts.registry,
    withCoveragePoints: attempts.coverage,
    withoutPosition: attempts.noPosition,
    unreadable: attempts.unreadable,
    // Screened out upstream (service endpoint, no tabular resource) and set
    // aside for review (licence, oversized resource) before integration.
    skipped: attempts.skipped,
    staged: attempts.staged,
    // What is on the map as its own layer, and what waits for a decision.
    layers: layerList(attempts.latest, ['points', 'coverage']),
    stagedLayers: layerList(attempts.latest, ['staged']),
    byPositionBasis: attempts.positions,
    officialIndexDatasets: attempts.officialDatasets,
    officialIndexPoints: attempts.officialPoints,
    byFormat: state.byFormat,
    withResources: state.withResources,
    withCoverage: state.withCoverage,
    updatedAt: state.updatedAt,
    error: state.error || null,
    readiness: state.complete
      ? `Catalogue complet (${state.scanned} jeux), ${attempts.total} lus`
      : `Catalogue ${state.nextPage}/${state.pages} pages (${state.scanned}/${state.total} jeux)`,
  };
}

/** A page of the catalogue, for the layers panel and for a bounded read. */
export async function queryDatasetCatalog({ limit = 50, offset = 0, q = '', status = null } = {}) {
  const cap = Math.max(1, Math.min(Number(limit) || 50, 500));
  const start = Math.max(0, Number(offset) || 0);
  const needle = String(q || '').trim().toLowerCase();
  const attempts = await attemptSummary();
  const rows = [];
  for await (const row of streamCatalog()) {
    const outcome = attempts.ids.has(row.id) ? 'read' : 'queued';
    if (status && outcome !== status) continue;
    if (
      needle &&
      !`${row.title || ''} ${row.org || ''} ${row.formats.join(' ')}`.toLowerCase().includes(needle)
    )
      continue;
    rows.push({ ...row, status: outcome });
  }
  return {
    total: rows.length,
    count: Math.min(cap, Math.max(0, rows.length - start)),
    offset: start,
    datasets: rows.slice(start, start + cap),
  };
}

/**
 * Read the resources of the next datasets, bounded.
 *
 * Each dataset goes through the same country connector as a portal: the rows it
 * publishes become layer points carrying their own provenance, and a dataset
 * that cannot be placed is recorded as such instead of being pinned somewhere.
 */
export async function runDatasetPass({
  limit = 5,
  replay = false,
  // Only these ids (a reviewed dataset promoted by hand).
  ids = null,
  // `force` skips the review gate: the caller has looked at the record already.
  force = false,
  // A pass that overruns its window holds the whole server: the datasets left
  // over wait for the next pass instead of blocking status and layer reads.
  budgetMs = 60_000,
  fetchImpl = globalThis.fetch,
  now = Date.now(),
} = {}) {
  // One pass at a time: the crawl agent and a manual call must not read the
  // same datasets twice and double the work.
  if (passInFlight)
    return { attempted: 0, skipped: 'busy', replay, budgetMs, stopped: null, integrated: 0, points: 0, results: [] };
  passInFlight = true;
  try {
    return await runPass({ limit, replay, ids, force, budgetMs, fetchImpl, now });
  } finally {
    passInFlight = false;
  }
}

async function runPass({ limit, replay, ids, force, budgetMs, fetchImpl, now }) {
  const wanted = Math.max(1, Math.min(Number(limit) || 5, 25));
  const only = Array.isArray(ids) && ids.length ? new Set(ids.map(String)) : null;
  const attempts = await attemptSummary();
  const picked = [];
  for await (const row of streamCatalog()) {
    if (picked.length >= wanted) break;
    if (only && !only.has(String(row.id))) continue;
    const previous = attempts.latest.get(String(row.id));
    if (replay) {
      // A placement fix cannot change a dataset that already gave its points:
      // only a failure to place them is worth reading again.
      if (!previous) continue;
      if (!REPLAYABLE_OUTCOMES.has(previous.outcome)) continue;
      if (/aucune ressource/i.test(String(previous.reason || ''))) continue;
    } else if (previous) continue;
    if (!row.resources.length) {
      recordAttempt({ id: row.id, at: new Date(now).toISOString(), outcome: 'skipped', reason: 'aucune ressource publiée' });
      continue;
    }
    picked.push(row);
  }
  const results = [];
  const startedAt = Date.now();
  let stoppedForBudget = false;
  for (const row of picked) {
    if (Date.now() - startedAt > budgetMs) {
      stoppedForBudget = true;
      break;
    }
    // Hand the event loop back between datasets so the rest of the server keeps
    // answering while the pass is running.
    await new Promise((resolve) => setImmediate(resolve));
    const verdict = qualifyDataset(row);
    if (!force && verdict.verdict === 'skip') {
      recordAttempt({
        id: row.id,
        at: new Date(now).toISOString(),
        outcome: 'skipped',
        replayed: Boolean(attempts.latest.get(String(row.id))),
        qualification: verdict.verdict,
        formats: verdict.formats.slice(0, 6),
        reason: verdict.reasons.join(', ').slice(0, 200),
        title: row.title || null,
      });
      results.push({ id: row.id, title: row.title, outcome: 'skipped', points: 0, reason: verdict.reasons.join(', ') });
      continue;
    }
    if (!force && verdict.verdict === 'review') {
      recordAttempt({
        id: row.id,
        at: new Date(now).toISOString(),
        outcome: 'staged',
        replayed: Boolean(attempts.latest.get(String(row.id))),
        qualification: verdict.verdict,
        formats: verdict.formats.slice(0, 6),
        licence: row.licence || null,
        url: row.url || null,
        reason: verdict.reasons.join(', ').slice(0, 200),
        title: row.title || null,
      });
      results.push({ id: row.id, title: row.title, outcome: 'staged', points: 0, reason: verdict.reasons.join(', ') });
      continue;
    }
    const candidate = {
      id: `datagouv:${row.id}`,
      kind: 'dataset',
      country: 'FR',
      title: row.title || row.id,
      source: 'datagouv-catalogue',
      licence: row.licence || null,
      endpoint: row.api,
      granularity: row.spatial?.granularity || 'subnational',
    };
    let result = null;
    try {
      result = await integrateCountryDataset({ candidate, fetchImpl, now });
    } catch (error) {
      result = { ok: false, reason: String(error?.message || error).slice(0, 200) };
    }
    const failure = result.ok ? '' : String(result.reason || '');
    // "No position" is not "unreadable": the rows were read, they simply
    // name no place. The two counters must not be confused.
    const noPosition = !result.ok && /coordonn|géolocalis|gazetteer|nom de r[ée]gion/i.test(failure);
    let outcome = result.ok
      ? result.points
        ? 'points'
        : 'registry'
      : noPosition
        ? 'no-position'
        : 'unreadable';
    let points = Number(result.points) || 0;
    let coveragePoints = 0;
    // A dataset whose rows cannot be placed still declares a territory: it is
    // drawn on that published coverage, with the count it really gave.
    if (!points && row.spatial?.zones?.length) {
      const coverage = await writeCoverage(row, {
        rows: Number(result.rows) || 0,
        fetchImpl,
        now,
      });
      if (coverage.points) {
        outcome = 'coverage';
        points = coverage.points;
        coveragePoints = coverage.points;
      }
    }
    recordAttempt({
      id: row.id,
      at: new Date(now).toISOString(),
      outcome,
      replay: Boolean(attempts.latest.get(String(row.id))),
      points,
      coveragePoints,
      rows: Number(result.rows) || 0,
      located: Number(result.located) || 0,
      unplaced: Number(result.unplaced) || 0,
      basis: result.basis || null,
      reason: result.ok ? null : failure.slice(0, 200),
      title: row.title || null,
    });
    results.push({
      id: row.id,
      title: row.title,
      outcome,
      points,
      rows: Number(result.rows) || 0,
      reason: result.ok ? null : failure.slice(0, 160),
    });
  }
  return {
    attempted: results.length,
    replay,
    budgetMs,
    // `budget` means the pass stopped on its own; the rest is still pending.
    stopped: stoppedForBudget ? 'budget' : null,
    integrated: results.filter((row) => row.outcome === 'points' || row.outcome === 'registry').length,
    points: results.reduce((total, row) => total + row.points, 0),
    results,
  };
}

let agentTimer = null;
let agentRunning = false;

/**
 * The crawl runs with the server, not with a page: it reads one catalogue page
 * or a few datasets per pass, and stops on its own when the catalogue is done
 * and every dataset has been attempted.
 */
export function startDatasetCatalogAgent({ intervalMs = 20_000 } = {}) {
  // Off unless asked for: the crawl now runs in `scripts/crawl.mjs`, supervised
  // like the server. Parsing datasets inside the serving process held the event
  // loop for tens of seconds, and the globe stopped answering.
  if (process.env.STARNET_LEGACY_LOOPS !== '1') return null;
  if (process.env.GEV_DATASET_CATALOG !== '1') return null;
  if (agentTimer) return agentTimer;
  agentTimer = setInterval(() => {
    if (agentRunning) return;
    agentRunning = true;
    void (async () => {
      try {
        const state = readCatalogState();
        if (!state.complete) {
          await scanDatasetCatalog({ pages: 2 });
        } else {
          await runDatasetPass({ limit: 6 });
        }
      } catch {
        // A transport failure is recorded by the scan itself; the crawl retries.
      } finally {
        agentRunning = false;
      }
    })();
  }, intervalMs);
  agentTimer.unref?.();
  return agentTimer;
}

export function stopDatasetCatalogAgent() {
  if (agentTimer) clearInterval(agentTimer);
  agentTimer = null;
}
