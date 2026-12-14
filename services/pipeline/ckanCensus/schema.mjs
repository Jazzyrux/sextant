/**
 * Le recensement, sa base et ses constantes.
 *
 * Le fichier de base, son schema, les cartes de portails, et les petits gestes
 * de texte que les autres modules partagent.
 *
 * Decoupe de `services/pipeline/ckanCensus.mjs` ; les exports gardent leur nom.
 */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const CKAN_CENSUS_SCHEMA = 'ckan-census/1';
export const CKAN_CENSUS_DEFAULT_FILE =
  process.env.GEV_CKAN_CENSUS_DB || '.gev/pipeline/ckan/census.sqlite';
export const CKAN_CENSUS_DEFAULT_SURVEY = '.gev/pipeline/ckan/survey.json';
export const CKAN_CENSUS_ROWS = 1000;
export const CKAN_CENSUS_MAX_BYTES = 10 * 1024 * 1024;
/**
 * Le budget d'un portail pour une passe : pages demandées, jeux acceptés,
 * temps écoulé. Un portail qui l'atteint s'arrête et garde son curseur ; les
 * autres continuent. Le budget s'écrit dans la base, pas seulement en option.
 */
export const CKAN_CENSUS_PORTAL_BUDGET = Object.freeze({
  pages: 400,
  datasets: 250_000,
  ms: 20 * 60 * 1000,
});

/**
 * Le budget de la lecture réseau d'un portail, pour une passe. Il s'écrit dans
 * `census_portals` avec la date de la passe et la raison de l'arrêt.
 */
export const CKAN_CENSUS_EXAMINE_BUDGET = Object.freeze({
  datasets: 700,
  ms: 20 * 60 * 1000,
});
export const CKAN_CENSUS_MAX_POINTS_PER_DATASET = 120;

export const USER_AGENT = 'Sextant CKAN census';
export const FETCH_TIMEOUT_MS = 90_000;
export const MAX_RESOURCE_ATTEMPTS = 2;
export const CKAN_PORTAL_COUNTRY = Object.freeze({
  'data-gouv-fr': 'FR',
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
  'data-gouv-fr': 'ckan-fr',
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
export function nowIso() {
  return new Date().toISOString();
}

export function textOf(value, limit = 2000) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') {
    for (const key of ['fr', 'en', 'de', 'it', 'es', 'pt']) {
      if (typeof value[key] === 'string') return value[key].slice(0, limit);
    }
    return JSON.stringify(value).slice(0, limit);
  }
  return String(value).slice(0, limit);
}

export function titleOf(dataset) {
  return (
    textOf(dataset?.title, 300) ||
    textOf(dataset?.name, 200) ||
    textOf(dataset?.id, 200)
  );
}

export function finite(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(String(value).replace(',', '.').trim());
  return Number.isFinite(number) ? number : null;
}

export function actionBaseFor(base) {
  const clean = String(base || '').replace(/\/+$/, '');
  if (/\/api\/3\/action$/.test(clean)) return clean;
  if (/\/api$/.test(clean)) return `${clean}/3/action`;
  return `${clean}/api/3/action`;
}

export function packageUrl(base, dataset) {
  const slug = dataset?.name || dataset?.id;
  return slug ? `${String(base).replace(/\/+$/, '')}/dataset/${encodeURIComponent(slug)}` : base;
}
function ensureSchema(db) {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    -- Plusieurs passes d'examen peuvent écrire en même temps : une
    -- transaction attend son tour au lieu d'échouer en SQLITE_BUSY.
    PRAGMA busy_timeout = 15000;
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
      error_at TEXT,
      budget_pages INTEGER,
      budget_datasets INTEGER,
      budget_ms INTEGER,
      examine_budget_datasets INTEGER,
      examine_budget_ms INTEGER,
      examine_read_at TEXT,
      examine_error TEXT,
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
  const portalColumns = new Set(
    db.prepare(`PRAGMA table_info(census_portals)`).all().map((row) => row.name),
  );
  for (const [name, type] of [
    ['error_at', 'TEXT'],
    ['budget_pages', 'INTEGER'],
    ['budget_datasets', 'INTEGER'],
    ['budget_ms', 'INTEGER'],
    ['examine_budget_datasets', 'INTEGER'],
    ['examine_budget_ms', 'INTEGER'],
    ['examine_read_at', 'TEXT'],
    ['examine_error', 'TEXT'],
  ]) {
    if (!portalColumns.has(name)) db.exec(`ALTER TABLE census_portals ADD COLUMN ${name} ${type}`);
  }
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

/** Une petite attente synchrone, sans dépendance : deux voies écrivent en même temps. */
function sleepSync(ms) {
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  } catch {
    const end = Date.now() + ms;
    while (Date.now() < end) { /* attente active, cas rare */ }
  }
}

export function openCensus({ file = CKAN_CENSUS_DEFAULT_FILE } = {}) {
  const target = censusFile(file);
  if (target !== ':memory:') fs.mkdirSync(path.dirname(target), { recursive: true });
  const db = new DatabaseSync(target);
  // L'attente doit être posée avant la première écriture : sinon deux tranches
  // qui démarrent ensemble se disputent le verrou de schéma.
  try { db.exec('PRAGMA busy_timeout = 30000'); } catch { /* base neuve */ }
  for (let attempt = 0; ; attempt += 1) {
    try {
      ensureSchema(db);
      break;
    } catch (error) {
      const busy = /locked|busy/i.test(String(error?.message || error));
      if (!busy || attempt >= 8) throw error;
      sleepSync(500 + attempt * 500);
    }
  }
  return db;
}

export function readSurvey(file = CKAN_CENSUS_DEFAULT_SURVEY) {
  const target = path.resolve(file);
  let survey = null;
  try {
    survey = JSON.parse(fs.readFileSync(target, 'utf8'));
  } catch {
    // Sans inventaire local, la liste des portails connus reste la seule
    // vérité : un portail absent d'un fichier ne disparaît pas du census.
    survey = null;
  }
  const rows = (Array.isArray(survey?.portals) ? survey.portals : []).map(
    (portal) => ({
      id: String(portal.id),
      label: portal.label || portal.id,
      base: String(portal.base || ''),
      country: CKAN_PORTAL_COUNTRY[portal.id] || null,
      dialect: CKAN_PORTAL_DIALECT[portal.id] || null,
      ok: portal.ok === true,
      count: Number(portal.count) || null,
      error: portal.error || null,
    }),
  );
  const known = new Set(rows.map((portal) => portal.id));
  for (const portal of CKAN_EXTRA_PORTALS) {
    if (!known.has(portal.id))
      rows.push({ ...portal, country: CKAN_PORTAL_COUNTRY[portal.id] || portal.country });
  }
  return rows;
}

/**
 * Le dialecte d'un portail. Un portail absent d'ici parle CKAN ; le portail
 * national français parle sa propre API v1 (voir `datagouv.mjs`).
 */
export const CKAN_PORTAL_DIALECT = Object.freeze({
  'data-gouv-fr': 'datagouv',
});

/**
 * Les portails connus sans inventaire réseau. data.gouv.fr n'est pas dans
 * DataPortals ; sans cette entrée, le recensement ne saurait pas que la France
 * existe. Elle n'invente aucun chiffre : `count` reste inconnu jusqu'à la
 * première page lue.
 */
export const CKAN_EXTRA_PORTALS = Object.freeze([
  Object.freeze({
    id: 'data-gouv-fr',
    label: 'data.gouv.fr',
    base: 'https://www.data.gouv.fr',
    country: 'FR',
    dialect: 'datagouv',
    ok: true,
    count: null,
    error: null,
  }),
]);

/**
 * The page URL is explicit: CKAN's `start` is the only cursor we trust.
 * data.gouv.fr paginates by page number instead; the row offset is converted
 * there, so the census keeps one cursor everywhere.
 */
export function packageSearchUrl(portal, start = 0, rows = CKAN_CENSUS_ROWS) {
  if ((portal?.dialect || CKAN_PORTAL_DIALECT[portal?.id]) === 'datagouv') {
    const size = Math.max(1, Number(rows) || CKAN_CENSUS_ROWS);
    const page = Math.floor(Math.max(0, Number(start) || 0) / size) + 1;
    const url = new URL(
      `${String(portal.base || '').replace(/\/+$/, '')}/api/1/datasets/`,
    );
    url.searchParams.set('page_size', String(size));
    url.searchParams.set('page', String(page));
    return url.href;
  }
  const url = new URL(`${actionBaseFor(portal.base)}/package_search`);
  url.searchParams.set('rows', String(Math.max(1, Number(rows) || CKAN_CENSUS_ROWS)));
  url.searchParams.set('start', String(Math.max(0, Number(start) || 0)));
  return url.href;
}
export function closeCensus(db) {
  try {
    db?.close();
  } catch {
    // Already closed.
  }
}
