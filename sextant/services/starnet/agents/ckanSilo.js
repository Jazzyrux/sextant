/**
 * CKAN — le silo d'extraction complet.
 *
 * Un portail CKAN n'expose pas « un fichier » : il expose un catalogue
 * (`package_search`), des jeux (`package_show`), des ressources et, quand le
 * producteur l'a activé, un entrepôt de lignes (`datastore_search`). Lire une
 * page de résultats et l'appeler « les données » est exactement ce que ce
 * module refuse.
 *
 * Trois garanties, mesurées :
 *
 *   1. TOUT — `package_search` est paginé jusqu'au `count` annoncé, chaque
 *      ressource est lue jusqu'à son dernier offset, un fichier CSV/JSON est
 *      téléchargé en entier. Aucun plafond implicite : une limite explicite
 *      (`maxRecords`) est la seule façon de s'arrêter avant la fin, et elle
 *      est rapportée (`truncated: true`).
 *   2. DÉDOUBLONNÉ — chaque ligne brute reçoit une empreinte stable et entre
 *      dans le silo SQLite une seule fois (`uid`). Deux passages sur la même
 *      ressource n'ajoutent aucune ligne.
 *   3. RAPPROCHÉ — une ligne qui décrit une entreprise est confrontée au livre
 *      existant : identifiant officiel (SIRET/SIREN/TVA/immatriculation) puis
 *      nom + lieu. Une correspondance écrit dans la fiche existante au lieu de
 *      créer un doublon à côté.
 *
 * Ce que le module ne fait pas : inventer un pays, un identifiant, une
 * coordonnée ou un total. Une ressource illisible est nommée avec sa raison ;
 * un total non annoncé reste `null` ; une ligne sans nom exploitable est
 * comptée `unmapped`, pas transformée en entreprise.
 */

import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { companiesFromRows } from './companyRows.js';
import { parseCsv } from './countryMacroIntegration.js';
import { sameEntity, place, normalizeName } from './dedupe.js';
import { openBusinessStore } from './store.js';

const USER_AGENT = 'Sextant CKAN silo';
const ACTION_TIMEOUT_MS = 45_000;
const FILE_TIMEOUT_MS = 120_000;
const MAX_FILE_BYTES = 256 * 1024 * 1024;
const SEARCH_ROWS = 1000;
const DATASTORE_ROWS = 1000;
const MAX_REDIRECTS = 4;
const READABLE = new Set(['CSV', 'TSV', 'JSON', 'GEOJSON', 'JSONL', 'NDJSON']);

/* ------------------------------------------------------------------ */
/* URLs publiques                                                      */
/* ------------------------------------------------------------------ */

function isPrivateHost(hostname) {
  const host = String(hostname || '')
    .toLowerCase()
    .replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host.endsWith('.localhost')) return true;
  if (host.endsWith('.local') || host.endsWith('.internal')) return true;
  if (/^\d+$/.test(host)) return true; // decimal-encoded IPv4 (2130706433)
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (
    host === '::1' ||
    host === '::' ||
    host.startsWith('fc') ||
    host.startsWith('fd')
  )
    return true;
  if (/^fe[89ab]/.test(host)) return true;
  if (host.startsWith('::ffff:')) return isPrivateHost(host.slice(7));
  return false;
}

/** A public http(s) URL, without credentials and without a private host. */
export function assertPublicUrl(value) {
  let url;
  try {
    url = new URL(String(value || ''));
  } catch {
    throw new Error('URL CKAN illisible');
  }
  if (!/^https?:$/.test(url.protocol))
    throw new Error('Seul http(s) est accepté');
  if (url.username || url.password)
    throw new Error('URL avec identifiants refusée');
  if (isPrivateHost(url.hostname))
    throw new Error('Adresse non publique refusée (SSRF)');
  return url;
}

async function fetchFollowing(
  url,
  { fetchImpl, timeoutMs, accept, signal } = {},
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
        headers: {
          Accept: accept || 'application/json',
          'User-Agent': USER_AGENT,
        },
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

async function fetchJson(url, { fetchImpl, timeoutMs, signal } = {}) {
  const response = await fetchFollowing(url, {
    fetchImpl,
    timeoutMs,
    accept: 'application/json',
    signal,
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const body = await response.json().catch(() => null);
  if (!body || typeof body !== 'object') throw new Error('réponse non JSON');
  if (body.success === false)
    throw new Error(
      String(body?.error?.message || 'requête CKAN refusée').slice(0, 200),
    );
  return body;
}

async function fetchTextUrl(
  url,
  { fetchImpl, timeoutMs, signal, maxBytes = MAX_FILE_BYTES } = {},
) {
  const response = await fetchFollowing(url, {
    fetchImpl,
    timeoutMs: timeoutMs || FILE_TIMEOUT_MS,
    accept: '*/*',
    signal,
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const declared = Number(response.headers?.get?.('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes)
    throw new Error(
      `fichier de ${Math.round(declared / (1024 * 1024))} Mo (plafond ${Math.round(maxBytes / (1024 * 1024))} Mo)`,
    );
  const text = await response.text();
  if (text.length > maxBytes) throw new Error('fichier au-delà du plafond');
  return text;
}

/* ------------------------------------------------------------------ */
/* Portail et catalogue                                                */
/* ------------------------------------------------------------------ */

/**
 * Ce qu'une URL CKAN désigne : un portail, un jeu ou une ressource.
 * `https://data.gov.au/data/dataset/abc` garde `/data` dans la base d'API ;
 * un portail à la racine garde `/api/3/action` sur l'origine.
 */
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
  const actionBase = `${url.origin}${basePath}/api/3/action`;
  return {
    portal: `${url.origin}${basePath}`,
    origin: url.origin,
    actionBase,
    packageId: packageMatch ? decodeURIComponent(packageMatch[1]) : null,
    resourceId: resourceMatch ? decodeURIComponent(resourceMatch[1]) : null,
  };
}

function ckanUrl(target, action, params = {}) {
  const url = new URL(`${target.actionBase}/${action}`);
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    url.searchParams.set(key, String(value));
  }
  return url.href;
}

async function ckanAction(target, action, params, options) {
  const body = await fetchJson(ckanUrl(target, action, params), options);
  if (body.success === false)
    throw new Error(
      String(body?.error?.message || `${action} refusé`).slice(0, 200),
    );
  return body.result ?? null;
}

/** Toutes les pages de `package_search`, jusqu'au `count` du portail. */
export async function searchAllPackages({
  target,
  query = '',
  rows = SEARCH_ROWS,
  maxPages = 0,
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
  let start = 0;
  for (;;) {
    if (pageLimit && pages >= pageLimit) {
      reason = `plafond de ${pageLimit} page(s) atteint`;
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
    }
    if (!batch.length) {
      complete = true;
      break;
    }
    if (announced !== null && start + batch.length >= announced) {
      complete = true;
      break;
    }
    // A portal that ignores `start` returns the same page forever: stop and
    // say so instead of looping or pretending the catalogue is complete.
    if (packages.length === before) {
      reason = 'le portail a rendu la même page (start ignoré)';
      break;
    }
    // Advance by what the portal actually returned: a server-side cap of 100
    // rows must not skip the next 900 rows of a 1 000-row request.
    start += batch.length;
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
export async function packageWithResources({
  target,
  packageId,
  fetchImpl = globalThis.fetch,
  signal = null,
} = {}) {
  const parsed = typeof target === 'string' ? parseCkanTarget(target) : target;
  const id = packageId || parsed.packageId;
  if (!id) throw new Error('Aucun identifiant de jeu CKAN');
  const dataset = await ckanAction(
    parsed,
    'package_show',
    { id },
    { fetchImpl, signal },
  );
  return { target: parsed, dataset };
}

function packageUrl(portal, dataset) {
  const slug = dataset?.name || dataset?.id;
  return slug ? `${portal}/dataset/${encodeURIComponent(slug)}` : portal;
}

function resourceUrl(portal, dataset, resource) {
  const slug = dataset?.name || dataset?.id;
  if (!slug || !resource?.id) return resource?.url || null;
  return `${portal}/dataset/${encodeURIComponent(slug)}/resource/${encodeURIComponent(resource.id)}`;
}

function readableResource(resource) {
  const format = String(resource?.format || '').toUpperCase();
  if (resource?.datastore_active) return true;
  if (READABLE.has(format)) return true;
  return /\.(csv|tsv|json|geojson|jsonl|ndjson)(\.gz)?(\?|$)/i.test(
    String(resource?.url || ''),
  );
}

/* ------------------------------------------------------------------ */
/* Lecture des ressources                                              */
/* ------------------------------------------------------------------ */

/** Toutes les lignes d'un datastore, offset après offset. */
export async function readDatastoreAll({
  target,
  resourceId,
  pageSize = DATASTORE_ROWS,
  maxRecords = 0,
  fetchImpl = globalThis.fetch,
  signal = null,
  onPage = null,
  // A caller that consumes each page must not also receive every row: a
  // million-row datastore would be held twice in memory for nothing.
  collect = true,
} = {}) {
  const parsed = typeof target === 'string' ? parseCkanTarget(target) : target;
  if (!resourceId) throw new Error('Aucun identifiant de ressource CKAN');
  const limit = Math.max(
    1,
    Math.min(Number(pageSize) || DATASTORE_ROWS, 32_000),
  );
  const cap = Math.max(0, Number(maxRecords) || 0);
  const records = [];
  let total = null;
  let pages = 0;
  let offset = 0;
  let count = 0;
  let complete = false;
  let fields = [];
  for (;;) {
    if (cap && records.length >= cap) break;
    const wanted = cap ? Math.min(limit, cap - records.length) : limit;
    const result = await ckanAction(
      parsed,
      'datastore_search',
      { resource_id: resourceId, limit: wanted, offset },
      { fetchImpl, signal },
    );
    const batch = Array.isArray(result?.records) ? result.records : [];
    if (pages === 0) {
      const announced = Number(result?.total);
      total = Number.isFinite(announced) ? announced : null;
      fields = Array.isArray(result?.fields) ? result.fields : [];
    }
    pages += 1;
    if (!batch.length) {
      complete = true;
      break;
    }
    if (collect) records.push(...batch);
    count += batch.length;
    offset += batch.length;
    if (onPage) await onPage({ records: batch, offset, total, pages });
    if (total !== null && offset >= total) {
      complete = true;
      break;
    }
    // A portal may cap a page below the requested size. With a known total,
    // keep going at the new offset; with no total, a short page is the only
    // end signal we have.
    if (batch.length < wanted && total === null) {
      complete = true;
      break;
    }
  }
  return {
    records,
    count,
    total,
    pages,
    fields,
    complete,
    truncated: Boolean(cap && (total === null || count < total)),
  };
}

function sniffDelimiter(text) {
  const header =
    String(text || '')
      .slice(0, 4000)
      .split(/\r?\n/)[0] || '';
  const counts = [',', ';', '\t', '|'].map((delimiter) => [
    delimiter,
    header.split(delimiter).length - 1,
  ]);
  counts.sort((left, right) => right[1] - left[1]);
  return counts[0][1] > 0 ? counts[0][0] : ',';
}

function jsonRows(payload) {
  if (Array.isArray(payload)) return payload;
  for (const key of ['results', 'records', 'rows', 'data', 'items']) {
    if (Array.isArray(payload?.[key])) return payload[key];
  }
  if (Array.isArray(payload?.features)) {
    return payload.features
      .map((feature) => {
        const coordinates = feature?.geometry?.coordinates;
        if (!Array.isArray(coordinates)) return feature?.properties || null;
        const [lon, lat] = Array.isArray(coordinates[0])
          ? coordinates[0]
          : coordinates;
        return { ...(feature.properties || {}), lon, lat };
      })
      .filter(Boolean);
  }
  return [];
}

/** Toutes les lignes d'un fichier publié (CSV/TSV/JSON/GeoJSON/JSONL). */
export async function readFileRows({
  url,
  format = '',
  fetchImpl = globalThis.fetch,
  signal = null,
  maxBytes = MAX_FILE_BYTES,
} = {}) {
  if (!url) throw new Error('Ressource sans URL');
  const text = await fetchTextUrl(url, { fetchImpl, signal, maxBytes });
  const kind = String(format || '').toUpperCase();
  if (
    kind === 'JSONL' ||
    kind === 'NDJSON' ||
    /\.(jsonl|ndjson)(\?|$)/i.test(url)
  ) {
    return text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        try {
          return JSON.parse(line);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  }
  if (
    kind === 'JSON' ||
    kind === 'GEOJSON' ||
    /\.(json|geojson)(\?|$)/i.test(url)
  ) {
    let payload;
    try {
      payload = JSON.parse(text);
    } catch {
      throw new Error('fichier JSON illisible');
    }
    const rows = jsonRows(payload);
    if (rows.length) return rows;
    throw new Error('JSON sans liste de lignes');
  }
  const delimiter = kind === 'TSV' ? '\t' : sniffDelimiter(text);
  const table = parseCsv(text, delimiter);
  if (table.length < 2) return [];
  const header = table[0].map((cell) => String(cell || '').trim());
  return table.slice(1).map((row) => {
    const record = {};
    for (let index = 0; index < header.length; index += 1)
      record[header[index] || `column_${index + 1}`] = row[index] ?? null;
    return record;
  });
}

async function readResource({
  target,
  dataset,
  resource,
  fetchImpl,
  signal,
  maxRecords,
  onPage,
}) {
  const reasons = [];
  let datastoreError = null;
  if (resource?.datastore_active !== false) {
    try {
      const read = await readDatastoreAll({
        target,
        resourceId: resource.id,
        maxRecords,
        fetchImpl,
        signal,
        onPage,
        collect: !onPage,
      });
      if (read.records.length || read.count > 0 || read.total === 0)
        return { ...read, mode: 'datastore' };
      reasons.push('datastore vide');
    } catch (error) {
      datastoreError = String(error?.message || error).slice(0, 180);
      reasons.push(`datastore : ${datastoreError}`);
    }
  }
  if (resource?.url && readableResource(resource)) {
    try {
      const rows = await readFileRows({
        url: resource.url,
        format: resource.format,
        fetchImpl,
        signal,
      });
      const capped = maxRecords ? rows.slice(0, maxRecords) : rows;
      return {
        records: capped,
        total: rows.length,
        pages: 1,
        fields: [],
        mode: 'file',
        complete: capped.length === rows.length,
        truncated: capped.length < rows.length,
      };
    } catch (error) {
      reasons.push(
        `fichier : ${String(error?.message || error).slice(0, 180)}`,
      );
    }
  } else if (!resource?.datastore_active) {
    reasons.push(`format ${String(resource?.format || 'inconnu')} non lisible`);
  }
  throw new Error(reasons.join(' · ') || 'ressource illisible');
}

/* ------------------------------------------------------------------ */
/* Silo SQLite                                                        */
/* ------------------------------------------------------------------ */

export function siloPath() {
  const file = process.env.GEV_CKAN_SILO;
  if (file && file.trim()) return path.resolve(process.cwd(), file.trim());
  const dir = process.env.GEV_CKAN_DIR
    ? path.resolve(process.cwd(), process.env.GEV_CKAN_DIR.trim())
    : path.resolve(process.cwd(), '.gev', 'pipeline', 'ckan');
  return path.join(dir, 'silo.sqlite');
}

function openSilo({ file = siloPath() } = {}) {
  if (file !== ':memory:')
    fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA busy_timeout = 4000');
  db.exec(`
    CREATE TABLE IF NOT EXISTS records (
      uid        TEXT PRIMARY KEY,
      portal     TEXT NOT NULL,
      dataset    TEXT,
      resource   TEXT,
      row        TEXT NOT NULL,
      first_seen INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS records_resource ON records (resource);
    CREATE INDEX IF NOT EXISTS records_portal ON records (portal);
    CREATE TABLE IF NOT EXISTS runs (
      id         TEXT PRIMARY KEY,
      started_at INTEGER NOT NULL,
      finished_at INTEGER,
      status     TEXT NOT NULL,
      portal     TEXT,
      target     TEXT,
      query      TEXT,
      rows_read  INTEGER NOT NULL DEFAULT 0,
      rows_new   INTEGER NOT NULL DEFAULT 0,
      rows_dup   INTEGER NOT NULL DEFAULT 0,
      companies  INTEGER NOT NULL DEFAULT 0,
      inserted   INTEGER NOT NULL DEFAULT 0,
      matched    INTEGER NOT NULL DEFAULT 0,
      unmapped   INTEGER NOT NULL DEFAULT 0,
      error      TEXT
    );
  `);
  return db;
}

function canonical(value) {
  if (value === null || value === undefined) return 'null';
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (typeof value === 'object')
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`)
      .join(',')}}`;
  return JSON.stringify(value);
}

function rowUid(row) {
  return createHash('sha256').update(canonical(row)).digest('hex');
}

/* ------------------------------------------------------------------ */
/* Rapprochement avec le livre                                        */
/* ------------------------------------------------------------------ */

function sourceIdFor(portal, resourceId, record, uid) {
  const id = record?._id ?? record?.id ?? null;
  const tail =
    id === null || id === undefined
      ? uid.slice(0, 24)
      : String(id).slice(0, 60);
  return `ckan:${new URL(portal).hostname}/${String(resourceId || 'resource').slice(0, 40)}/${tail}`.slice(
    0,
    120,
  );
}

function strongKey(company) {
  const siret = String(company?.siret || '').replace(/\D/g, '');
  if (siret.length >= 9) return `siret:${siret.slice(0, 9)}`;
  const siren = String(company?.siren || '').replace(/\D/g, '');
  if (siren.length === 9) return `siren:${siren}`;
  const vat = String(company?.vat || '')
    .replace(/[^0-9A-Z]/gi, '')
    .toUpperCase();
  if (vat.length >= 6) return `vat:${vat}`;
  const registration = String(company?.registration || '')
    .replace(/\s+/g, '')
    .toUpperCase();
  if (registration.length >= 4) return `reg:${registration}`;
  return null;
}

function sameBatchCompany(left, right) {
  if (!left || !right) return false;
  const a = normalizeName(left.name);
  const b = normalizeName(right.name);
  if (!a || a !== b) return false;
  return sameEntity(place(left), place(right));
}

/* ------------------------------------------------------------------ */
/* Extraction                                                         */
/* ------------------------------------------------------------------ */

function resourceKeyFor(portal, resource) {
  return `${portal}|${resource?.id || resource?.url || resource?.name || 'ressource'}`;
}

/**
 * Le point d'entrée du silo. `target` est un portail, un jeu ou une ressource.
 * Sans `query`, `packageId` ni `resourceId`, `all: true` doit être explicite :
 * avaler un catalogue entier par accident n'est pas un comportement par défaut.
 */
export async function runCkanExtraction({
  target,
  query = '',
  packageId = null,
  resourceId = null,
  country = null,
  maxRecords = 0,
  maxPackages = 0,
  all = false,
  reconcile = false,
  fetchImpl = globalThis.fetch,
  signal = null,
  store = null,
  siloFile = siloPath(),
  now = Date.now(),
  onProgress = null,
} = {}) {
  const parsed = typeof target === 'string' ? parseCkanTarget(target) : target;
  if (!parsed?.actionBase) throw new Error('Portail CKAN invalide');
  const chosenPackage = packageId || parsed.packageId;
  const chosenResource = resourceId || parsed.resourceId;
  const chosenQuery = String(query || '').trim();
  if (!chosenPackage && !chosenResource && !chosenQuery && !all)
    throw new Error(
      'Précisez q, package ou resource — ou all=true pour tout le catalogue',
    );

  const runId = `${new Date(now).toISOString()}-${randomUUID().slice(0, 8)}`;
  const silo = openSilo({ file: siloFile });
  const business = store || openBusinessStore();
  const ownsBusiness = !store;
  const stats = {
    ok: true,
    runId,
    portal: parsed.portal,
    query: chosenQuery || null,
    country: country ? String(country).toUpperCase().slice(0, 2) : null,
    datasets: 0,
    datasetsTotal: null,
    resources: 0,
    resourcesRead: 0,
    resourcesSkipped: 0,
    skipped: [],
    pages: 0,
    rowsRead: 0,
    // Sum of the totals the portal announced, resource by resource. It stays
    // null when no resource announced one: an unknown total is not zero.
    total: null,
    complete: true,
    truncated: false,
    rowsNew: 0,
    rowsDuplicate: 0,
    companyDuplicates: 0,
    companies: 0,
    inserted: 0,
    matched: 0,
    unmapped: 0,
    failed: 0,
    written: 0,
    silo: { path: siloFile, records: 0 },
    reconcile: Boolean(reconcile),
  };
  const insertRecord = silo.prepare(
    'INSERT OR IGNORE INTO records (uid, portal, dataset, resource, row, first_seen) VALUES (?, ?, ?, ?, ?, ?)',
  );
  const insertRun = silo.prepare(`
    INSERT INTO runs (
      id, started_at, finished_at, status, portal, target, query,
      rows_read, rows_new, rows_dup, companies, inserted, matched, unmapped, error
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  let batch = [];
  let batchSeen = new Map();
  let processed = 0;

  async function flush() {
    if (!batch.length) return;
    const written = business.upsertMany(batch);
    stats.written += written;
    stats.failed += batch.length - written;
    batch = [];
    batchSeen = new Map();
  }

  async function consume(record, provenance) {
    stats.rowsRead += 1;
    const uid = rowUid(record);
    const inserted = insertRecord.run(
      uid,
      parsed.portal,
      provenance.dataset ?? null,
      provenance.resource ?? null,
      JSON.stringify(record),
      now,
    );
    if (inserted.changes > 0) stats.rowsNew += 1;
    else stats.rowsDuplicate += 1;

    // A row already in the silo is not re-written into the book unless a
    // reconciliation pass was explicitly asked for.
    if (!inserted.changes && !reconcile) return;

    const [company] = companiesFromRows([record], {
      source: 'ckan',
      country: stats.country,
      requireEvidence: true,
      limit: 1,
    });
    if (!company) {
      stats.unmapped += 1;
      return;
    }
    company.sourceId = sourceIdFor(
      parsed.portal,
      provenance.resource,
      record,
      uid,
    );
    company.registry = new URL(parsed.portal).hostname;
    company.registryUrl = provenance.datasetUrl || parsed.portal;
    company.country = company.country || stats.country;
    company.evidence = {
      ckan: {
        portal: parsed.portal,
        dataset: provenance.datasetId || null,
        resource: provenance.resource || null,
        license: provenance.license || null,
        recordId: record?._id ?? record?.id ?? null,
        url: provenance.resourceUrl || null,
      },
      silo: { uid },
    };

    const key = strongKey(company);
    if (key) {
      const known = batchSeen.get(key);
      if (known) {
        // Same legal entity on two rows: complete the first, count the second
        // as a duplicate rather than creating two companies.
        for (const [field, value] of Object.entries(company))
          if (known[field] === null || known[field] === undefined)
            known[field] = value;
        stats.companyDuplicates += 1;
        return;
      }
      batchSeen.set(key, company);
    } else {
      const nameKey = normalizeName(company.name);
      if (nameKey) {
        const peers = batchSeen.get(`name:${nameKey}`) || [];
        const peer = peers.find((candidate) =>
          sameBatchCompany(candidate, company),
        );
        if (peer) {
          for (const [field, value] of Object.entries(company))
            if (peer[field] === null || peer[field] === undefined)
              peer[field] = value;
          stats.companyDuplicates += 1;
          return;
        }
        peers.push(company);
        batchSeen.set(`name:${nameKey}`, peers);
      }
    }
    stats.companies += 1;

    const existing =
      business.findByIdentity(company) || business.findMatch(company);
    if (existing) {
      stats.matched += 1;
      company.id = existing.id;
      company.source = existing.source;
      company.sourceId = existing.sourceId;
      company.registry = existing.registry || company.registry;
      company.registryUrl = existing.registryUrl || company.registryUrl;
      company.evidence = {
        ...(existing.evidence && typeof existing.evidence === 'object'
          ? { existing: existing.evidence }
          : {}),
        ...company.evidence,
      };
    } else {
      stats.inserted += 1;
    }
    batch.push(company);
    processed += 1;
    if (batch.length >= 250) await flush();
    if (processed % 500 === 0) {
      await new Promise((resolve) => setImmediate(resolve));
      if (onProgress) onProgress(stats);
    }
  }

  async function readOne(dataset, resource) {
    stats.resources += 1;
    const label = resource?.name || resource?.id || 'ressource';
    try {
      const read = await readResource({
        target: parsed,
        dataset,
        resource,
        fetchImpl,
        signal,
        maxRecords,
        onPage: async ({ records: page }) => {
          for (const record of page)
            await consume(record, {
              datasetId: dataset?.id || null,
              dataset: dataset?.title || dataset?.name || dataset?.id || null,
              datasetUrl: packageUrl(parsed.portal, dataset),
              resource: resource?.id || resource?.url || label,
              resourceUrl: resourceUrl(parsed.portal, dataset, resource),
              license: dataset?.license_title || dataset?.license_id || null,
            });
        },
      });
      stats.pages += read.pages || 0;
      stats.resourcesRead += 1;
      if (read.total !== null && read.total !== undefined) {
        const total = Number(read.total);
        if (Number.isFinite(total)) stats.total = (stats.total || 0) + total;
      }
      if (read.complete === false) stats.complete = false;
      if (read.truncated) {
        stats.truncated = true;
        stats.complete = false;
      }
      // `onPage` consumed datastore rows; a file is read at once.
      if (!read.pages || read.mode === 'file') {
        for (const record of read.records || [])
          await consume(record, {
            datasetId: dataset?.id || null,
            dataset: dataset?.title || dataset?.name || dataset?.id || null,
            datasetUrl: packageUrl(parsed.portal, dataset),
            resource: resource?.id || resource?.url || label,
            resourceUrl: resourceUrl(parsed.portal, dataset, resource),
            license: dataset?.license_title || dataset?.license_id || null,
          });
      }
    } catch (error) {
      stats.resourcesSkipped += 1;
      stats.skipped.push({
        resource: resource?.id || resource?.url || label,
        dataset: dataset?.title || dataset?.name || dataset?.id || null,
        reason: String(error?.message || error).slice(0, 220),
      });
      stats.complete = false;
    }
  }

  try {
    if (chosenResource && !chosenPackage) {
      const resource = await ckanAction(
        parsed,
        'resource_show',
        { id: chosenResource },
        { fetchImpl, signal },
      );
      let dataset = null;
      if (resource?.package_id) {
        try {
          dataset = await ckanAction(
            parsed,
            'package_show',
            { id: resource.package_id },
            { fetchImpl, signal },
          );
        } catch {
          dataset = {
            id: resource.package_id,
            name: resource.package_id,
            title: null,
          };
        }
      }
      stats.datasets = 1;
      await readOne(dataset || { id: null, title: null }, resource);
    } else if (chosenPackage) {
      const { dataset } = await packageWithResources({
        target: parsed,
        packageId: chosenPackage,
        fetchImpl,
        signal,
      });
      stats.datasets = 1;
      const resources = (
        Array.isArray(dataset?.resources) ? dataset.resources : []
      ).filter(
        (resource) => !chosenResource || resource?.id === chosenResource,
      );
      if (chosenResource && !resources.length)
        throw new Error(
          `Ressource ${chosenResource} absente du jeu ${chosenPackage}`,
        );
      stats.resources = 0;
      for (const resource of resources) await readOne(dataset, resource);
    } else {
      const search = await searchAllPackages({
        target: parsed,
        query: chosenQuery,
        maxPages: maxPackages,
        fetchImpl,
        signal,
      });
      stats.pages += search.pages;
      stats.datasets = search.packages.length;
      stats.datasetsTotal = search.total;
      if (!search.complete) {
        stats.complete = false;
        stats.truncated = true;
      }
      for (const item of search.packages) {
        let dataset = item;
        // `package_search` often returns an empty resources array even when
        // the package has resources: fetch the package before believing it.
        if (
          !Array.isArray(dataset.resources) ||
          dataset.resources.length === 0
        ) {
          try {
            dataset = await ckanAction(
              parsed,
              'package_show',
              { id: item.id || item.name },
              { fetchImpl, signal },
            );
          } catch (error) {
            stats.skipped.push({
              dataset: item.title || item.name || item.id,
              reason: String(error?.message || error).slice(0, 220),
            });
            continue;
          }
        }
        for (const resource of dataset.resources || [])
          await readOne(dataset, resource);
      }
    }
    await flush();
    const recordCount = silo
      .prepare('SELECT COUNT(*) AS total FROM records')
      .get()?.total;
    stats.silo.records = Number(recordCount) || 0;
    insertRun.run(
      runId,
      now,
      Date.now(),
      stats.failed ? 'partial' : 'done',
      parsed.portal,
      chosenResource || chosenPackage || chosenQuery || '*',
      chosenQuery || null,
      stats.rowsRead,
      stats.rowsNew,
      stats.rowsDuplicate,
      stats.companies,
      stats.inserted,
      stats.matched,
      stats.unmapped,
      stats.failed ? `${stats.failed} écriture(s) refusée(s)` : null,
    );
    return stats;
  } catch (error) {
    await flush().catch(() => {});
    const reason = String(error?.message || error).slice(0, 300);
    try {
      insertRun.run(
        runId,
        now,
        Date.now(),
        'failed',
        parsed.portal,
        chosenResource || chosenPackage || chosenQuery || '*',
        chosenQuery || null,
        stats.rowsRead,
        stats.rowsNew,
        stats.rowsDuplicate,
        stats.companies,
        stats.inserted,
        stats.matched,
        stats.unmapped,
        reason,
      );
    } catch {
      // The run log is an audit trail, not a reason to hide the real error.
    }
    return { ...stats, ok: false, reason };
  } finally {
    silo.close();
    if (ownsBusiness) business.close();
  }
}

/** Le catalogue CKAN, sans télécharger les ressources. */
export async function searchCkanCatalog({
  target,
  query = '',
  maxPages = 0,
  limit = 50,
  fetchImpl = globalThis.fetch,
  signal = null,
} = {}) {
  const parsed = parseCkanTarget(target);
  const search = await searchAllPackages({
    target: parsed,
    query,
    maxPages,
    fetchImpl,
    signal,
  });
  const rows = search.packages
    .slice(0, Math.max(1, Math.min(Number(limit) || 50, 500)))
    .map((dataset) => ({
      id: dataset.id || dataset.name || null,
      name: dataset.name || null,
      title: dataset.title || dataset.name || dataset.id || null,
      organisation:
        dataset.organization?.title || dataset.organization?.name || null,
      licence: dataset.license_title || dataset.license_id || null,
      resources: Array.isArray(dataset.resources)
        ? dataset.resources.length
        : 0,
      formats: [
        ...new Set(
          (Array.isArray(dataset.resources) ? dataset.resources : [])
            .map((resource) => String(resource?.format || '').toUpperCase())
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

/** L'état du silo, sans en créer un s'il n'existe pas encore. */
export function ckanSiloStatus({ file = siloPath() } = {}) {
  if (file !== ':memory:' && !fs.existsSync(file))
    return { available: false, path: file, records: 0, portals: [], runs: [] };
  let db;
  try {
    db = openSilo({ file });
    const total = db
      .prepare('SELECT COUNT(*) AS total FROM records')
      .get()?.total;
    const portals = db
      .prepare(
        'SELECT portal, COUNT(*) AS records, MAX(first_seen) AS lastSeen FROM records GROUP BY portal ORDER BY records DESC',
      )
      .all();
    const runs = db
      .prepare('SELECT * FROM runs ORDER BY started_at DESC LIMIT 10')
      .all();
    const byResource = db
      .prepare(
        'SELECT resource, dataset, COUNT(*) AS records FROM records GROUP BY resource ORDER BY records DESC LIMIT 20',
      )
      .all();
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
  resource = null,
  offset = 0,
  limit = 100,
} = {}) {
  if (!fs.existsSync(file))
    return { ok: false, reason: 'silo absent', total: 0, rows: [] };
  const db = new DatabaseSync(file);
  try {
    const clauses = [];
    const params = [];
    if (portal) {
      clauses.push('portal = ?');
      params.push(portal);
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

/* ------------------------------------------------------------------ */
/* Couche géographique : les lignes qui portent des coordonnées        */
/* ------------------------------------------------------------------ */

// Only explicit latitude/longitude names are accepted. `x`/`y` are left out on
// purpose: in a projected dataset they are metres, not degrees, and drawing
// them as lon/lat would put the whole layer in the wrong place.
const LATITUDE_KEYS = new Set([
  'lat',
  'latitude',
  'latitudedeg',
  'latitudedd',
  'latitudedecimal',
  'latitudewgs84',
  'latwgs84',
]);
const LONGITUDE_KEYS = new Set([
  'lon',
  'lng',
  'long',
  'longitude',
  'longitudedeg',
  'longitudedd',
  'longitudedecimal',
  'longitudewgs84',
  'lonwgs84',
]);
const LABEL_KEYS = [
  'companyname',
  'name',
  'title',
  'label',
  'nom',
  'libelle',
  'designation',
  'station',
  'site',
];

function normalizePointKey(key) {
  return String(key || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function coordinateNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (!text) return null;
  // A French CSV writes 53,70838; JSON writes 53.70838. Only the unambiguous
  // decimal-comma form is rewritten, never a thousands separator.
  const normalized = /^-?\d+,\d+$/.test(text) ? text.replace(',', '.') : text;
  const numeric = Number(normalized);
  return Number.isFinite(numeric) ? numeric : null;
}

/**
 * The point a raw CKAN row carries, or null. EPSG:4326 is assumed: only
 * latitude/longitude names are read, the ranges are checked, and a row with a
 * missing coordinate is dropped rather than placed at (0, 0).
 */
export function pointFromRecord(record) {
  if (!record || typeof record !== 'object' || Array.isArray(record))
    return null;
  let lat = null;
  let lon = null;
  let label = null;
  for (const [key, value] of Object.entries(record)) {
    const normalized = normalizePointKey(key);
    if (lat === null && LATITUDE_KEYS.has(normalized))
      lat = coordinateNumber(value);
    else if (lon === null && LONGITUDE_KEYS.has(normalized))
      lon = coordinateNumber(value);
    if (label === null && LABEL_KEYS.includes(normalized)) {
      const text =
        value === null || value === undefined ? '' : String(value).trim();
      if (text) label = text.slice(0, 120);
    }
  }
  if (lat === null || lon === null) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  return { lat, lon, label };
}

function insideBbox(lat, lon, bbox) {
  if (!Array.isArray(bbox) || bbox.length !== 4) return true;
  const [west, south, east, north] = bbox.map(Number);
  if (![west, south, east, north].every(Number.isFinite)) return true;
  if (lat < south || lat > north) return false;
  // A box that crosses the antimeridian has west > east.
  return west <= east ? lon >= west && lon <= east : lon >= west || lon <= east;
}

/**
 * The georeferenced rows already in the silo, in the same point shape every
 * layer uses. The counters are measured on the rows actually read: `total` is
 * what the filters hold, `scanned` is what this call opened, and
 * `withoutCoordinates` is the difference — never an estimate.
 */
export function readSiloPoints({
  file = siloPath(),
  portal = null,
  dataset = null,
  resource = null,
  limit = 20_000,
  scanLimit = 50_000,
  bbox = null,
} = {}) {
  if (file !== ':memory:' && !fs.existsSync(file))
    return {
      ok: false,
      reason: 'silo absent',
      schema: 'layer-point/1',
      total: 0,
      scanned: 0,
      georeferenced: 0,
      matching: 0,
      withoutCoordinates: 0,
      plotted: 0,
      truncated: false,
      points: [],
      portals: [],
      datasets: [],
    };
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
    const total =
      Number(
        db
          .prepare(`SELECT COUNT(*) AS total FROM records ${where}`)
          .get(...params)?.total,
      ) || 0;
    const scan = Math.max(1, Math.min(Number(scanLimit) || 50_000, 200_000));
    const cap = Math.max(1, Math.min(Number(limit) || 20_000, 50_000));
    const rows = db
      .prepare(
        `SELECT uid, portal, dataset, resource, row FROM records ${where} ORDER BY first_seen ASC LIMIT ?`,
      )
      .all(...params, scan);
    const points = [];
    const portals = new Set();
    const datasets = new Set();
    let scanned = 0;
    let georeferenced = 0;
    let matching = 0;
    for (const row of rows) {
      scanned += 1;
      let record;
      try {
        record = JSON.parse(row.row);
      } catch {
        continue;
      }
      const point = pointFromRecord(record);
      if (!point) continue;
      georeferenced += 1;
      if (row.portal) portals.add(row.portal);
      if (row.dataset) datasets.add(row.dataset);
      if (!insideBbox(point.lat, point.lon, bbox)) continue;
      matching += 1;
      if (points.length >= cap) continue;
      points.push({
        id: `ckan:${String(row.uid).slice(0, 24)}`,
        uid: row.uid,
        portal: row.portal,
        dataset: row.dataset,
        resource: row.resource,
        label: point.label,
        lat: point.lat,
        lon: point.lon,
      });
    }
    return {
      ok: true,
      schema: 'layer-point/1',
      total,
      scanned,
      georeferenced,
      matching,
      withoutCoordinates: scanned - georeferenced,
      plotted: points.length,
      truncated: scanned < total || matching > points.length,
      points,
      portals: [...portals],
      datasets: [...datasets],
    };
  } finally {
    db.close();
  }
}

const READ_ONLY_ACTIONS = new Set([
  'datastore_search',
  'group_list',
  'group_show',
  'organization_list',
  'organization_show',
  'package_search',
  'package_show',
  'resource_search',
  'resource_show',
  'tag_list',
]);

/** One read-only CKAN Action API call, behind an explicit action allowlist. */
export async function readCkanAction({
  target,
  action,
  params = {},
  fetchImpl = globalThis.fetch,
  signal = null,
} = {}) {
  if (!READ_ONLY_ACTIONS.has(action))
    throw new Error(`Action CKAN non autorisée : ${action}`);
  const parsed = typeof target === 'string' ? parseCkanTarget(target) : target;
  return ckanAction(parsed, action, params, { fetchImpl, signal });
}
