import { mkdirSync } from 'node:fs';
import { normalizeName, place, sameEntity } from './dedupe.js';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * The business graph both agents write and the map, the chat and the API read.
 *
 * SQLite through `node:sqlite`: the agents are a long-running local process, so
 * a single file next to the checkout beats requiring a database server for a
 * feature whose first useful state is "a few thousand rows I just harvested".
 * Every write goes through a prepared statement bound with parameters.
 */

const SCHEMA = `
CREATE TABLE IF NOT EXISTS companies (
  id             TEXT PRIMARY KEY,
  source         TEXT NOT NULL,
  source_id      TEXT,
  registry       TEXT,
  registry_url   TEXT,
  name           TEXT NOT NULL,
  name_key       TEXT,
  field_sources  TEXT,
  legal_name     TEXT,
  country        TEXT,
  region         TEXT,
  city           TEXT,
  postal_code    TEXT,
  address        TEXT,
  lat            REAL,
  lon            REAL,
  sector         TEXT NOT NULL DEFAULT 'other',
  subsector      TEXT,
  industry       TEXT,
  products       TEXT,
  services       TEXT,
  website        TEXT,
  phone          TEXT,
  email          TEXT,
  employees      INTEGER,
  employees_band TEXT,
  revenue        REAL,
  revenue_currency TEXT,
  revenue_basis  TEXT,
  revenue_year   INTEGER,
  founded        INTEGER,
  linkedin       TEXT,
  facebook       TEXT,
  instagram      TEXT,
  tiktok         TEXT,
  twitter        TEXT,
  description    TEXT,
  opening_hours  TEXT,
  logo           TEXT,
  director       TEXT,
  siren          TEXT,
  siret          TEXT,
  vat            TEXT,
  registration   TEXT,
  registration_kind TEXT,
  status         TEXT,
  naf            TEXT,
  legal_form     TEXT,
  legal_capital  REAL,
  legal_capital_currency TEXT,
  maps_url       TEXT,
  tripadvisor    TEXT,
  youtube        TEXT,
  people         TEXT,
  dossier        TEXT,
  dossier_at     INTEGER,
  completeness   INTEGER NOT NULL DEFAULT 0,
  confidence     TEXT NOT NULL DEFAULT 'low',
  enrich_state   TEXT NOT NULL DEFAULT 'pending',
  enrich_attempts INTEGER NOT NULL DEFAULT 0,
  enrich_error   TEXT,
  enriched_at    INTEGER,
  evidence       TEXT,
  demo           INTEGER NOT NULL DEFAULT 0,
  created_at     INTEGER NOT NULL,
  updated_at     INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS companies_sector ON companies (sector);
CREATE INDEX IF NOT EXISTS companies_country ON companies (country);
CREATE INDEX IF NOT EXISTS companies_enrich ON companies (enrich_state, created_at);
-- Only a small share of a national register is geocoded, and the globe asks
-- for that share on every pan. A partial index keeps the scan on 377 000
-- located rows instead of 29 million, without storing a 29-million-entry B-tree.
CREATE INDEX IF NOT EXISTS companies_located ON companies (lat, lon) WHERE lat IS NOT NULL;
-- The status route counts the demonstration rows on every poll. Without this
-- partial index that count scanned the whole 33 GB book; with it, 22 entries.
CREATE INDEX IF NOT EXISTS companies_demo ON companies (demo) WHERE demo = 1;
-- Homonyms are counted per source in the coverage report. Covering the three
-- columns keeps that grouping on the index instead of 31 million row lookups.
CREATE INDEX IF NOT EXISTS companies_source_name ON companies (source, name_key, country);
CREATE INDEX IF NOT EXISTS companies_name ON companies (name);

-- A merged row keeps the ids it absorbed: provenance stays readable after the
-- duplicate is gone, and a later import of the same register lands on the
-- golden record instead of recreating a second copy.
CREATE TABLE IF NOT EXISTS company_aliases (
  alias_id   TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  source     TEXT,
  source_id  TEXT,
  name       TEXT,
  merged_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS company_aliases_company ON company_aliases (company_id);

CREATE TABLE IF NOT EXISTS harvest_tasks (
  id          TEXT PRIMARY KEY,
  source      TEXT NOT NULL,
  label       TEXT,
  params      TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'pending',
  priority    INTEGER NOT NULL DEFAULT 0,
  next_run_at INTEGER NOT NULL DEFAULT 0,
  last_run_at INTEGER,
  last_error  TEXT,
  found       INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS harvest_due ON harvest_tasks (status, next_run_at);

CREATE TABLE IF NOT EXISTS register_probes (
  country     TEXT PRIMARY KEY,
  register    TEXT,
  status      TEXT NOT NULL,
  http_status INTEGER,
  checked_at  INTEGER NOT NULL,
  note        TEXT
);
CREATE INDEX IF NOT EXISTS register_probe_status ON register_probes (status);

CREATE TABLE IF NOT EXISTS agent_log (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  agent    TEXT NOT NULL,
  level    TEXT NOT NULL,
  message  TEXT NOT NULL,
  at       INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS agent_log_at ON agent_log (at);

-- One row per (source × scope) being loaded into the book: the loader view
-- reads it, the harvester increments it page after page. Same shape a hosted
-- database would hold, so the move to a cloud DB is a copy, not a redesign.
CREATE TABLE IF NOT EXISTS data_loads (
  id          TEXT PRIMARY KEY,
  source      TEXT NOT NULL,
  label       TEXT,
  scope       TEXT,
  page        INTEGER NOT NULL DEFAULT 0,
  page_size   INTEGER,
  unit        TEXT NOT NULL DEFAULT 'lignes',
  total       INTEGER,
  extracted   INTEGER NOT NULL DEFAULT 0,
  written     INTEGER NOT NULL DEFAULT 0,
  status      TEXT NOT NULL DEFAULT 'pending',
  started_at  INTEGER,
  updated_at  INTEGER NOT NULL,
  error       TEXT
);
CREATE INDEX IF NOT EXISTS data_loads_status ON data_loads (status, updated_at);
`;

const COLUMNS = Object.freeze([
  'source',
  'source_id',
  'registry',
  'registry_url',
  'name',
  'legal_name',
  'country',
  'region',
  'city',
  'postal_code',
  'address',
  'lat',
  'lon',
  'sector',
  'subsector',
  'industry',
  'products',
  'services',
  'website',
  'phone',
  'email',
  'employees',
  'employees_band',
  'revenue',
  'revenue_currency',
  'revenue_basis',
  'revenue_year',
  'founded',
  'linkedin',
  'facebook',
  'instagram',
  'tiktok',
  'twitter',
  'description',
  'opening_hours',
  'logo',
  'director',
  'siren',
  'siret',
  'vat',
  'registration',
  'registration_kind',
  'status',
  'naf',
  'legal_form',
  'legal_capital',
  'legal_capital_currency',
  'maps_url',
  'tripadvisor',
  'youtube',
  'people',
  'dossier',
  'dossier_at',
  'completeness',
  'confidence',
  'enrich_state',
  'enrich_attempts',
  'enrich_error',
  'enriched_at',
  'evidence',
  'demo',
]);

const now = () => Date.now();

/**
 * Field-level merge.
 *
 * Two sources can describe the same company with different phones, towns or
 * coordinates. The first writer no longer wins blindly: each field records the
 * source that supplied it, and a better-ranked source may replace it while a
 * weaker one cannot. What a source never gets to do is erase a field it does
 * not have.
 */
const MERGE_META = new Set([
  'source',
  'source_id',
  'registry',
  'registry_url',
  'demo',
  'enrich_state',
  'enrich_attempts',
  'enrich_error',
  'enriched_at',
  'evidence',
  'people',
  'dossier',
  'dossier_at',
  'completeness',
  'confidence',
]);
const MERGE_COLUMNS = COLUMNS.filter((column) => !MERGE_META.has(column));
/** The fields a golden record resolves; the merge engine reads this same list. */
export const MERGE_FIELDS = Object.freeze([...MERGE_COLUMNS]);

const SOURCE_RANK = Object.freeze({
  gleif: 6,
  brreg: 6,
  handelsregister: 6,
  sirene: 6,
  annuaire: 5,
  prh: 5,
  ares: 5,
  manual: 4,
  mcp: 3,
  file: 3,
  bulk: 3,
  demo: 0,
});
export const sourceRank = (source) =>
  SOURCE_RANK[String(source || '').toLowerCase()] ?? 3;

function parseFieldSources(value) {
  if (!value) return {};
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function asText(value, max = 2000) {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  if (!text) return null;
  return text.length > max ? text.slice(0, max) : text;
}

function asNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

function asInteger(value) {
  const numeric = asNumber(value);
  return numeric === null ? null : Math.round(numeric);
}

/** Structured facts (officers, a full dossier) live in TEXT columns as JSON. */
function asJson(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed ? trimmed.slice(0, 60_000) : null;
  }
  try {
    return JSON.stringify(value).slice(0, 60_000);
  } catch {
    return null;
  }
}

function asLatLon(value, limit) {
  const numeric = asNumber(value);
  if (numeric === null || Math.abs(numeric) > limit) return null;
  return numeric;
}

/** A row key: never a name, so the same business from two sources stays two rows. */
/** null/undefined/'' mean "unchanged", not zero: Number(null) is 0. */
function optionalNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

export function companyKey(source, company) {
  const sourceId =
    asText(
      company.sourceId || company.lei || company.siret || company.id,
      120,
    ) ||
    `${(company.name || '').toLowerCase().replace(/\s+/g, '-')}:${company.lat || ''}:${company.lon || ''}`;
  return `${source}:${sourceId}`;
}

/** Normalize anything an adapter returned into the column shape. */
export function normalizeCompany(raw) {
  if (!raw || typeof raw !== 'object' || !asText(raw.name, 400))
    throw new TypeError('A company needs a name');
  const lat = asLatLon(raw.lat, 90);
  const lon = asLatLon(raw.lon, 180);
  return {
    source: asText(raw.source, 40) || 'manual',
    source_id: asText(raw.sourceId ?? raw.lei ?? raw.siret, 120),
    registry: asText(raw.registry, 120),
    registry_url: asText(raw.registryUrl, 600),
    name: asText(raw.name, 400),
    legal_name: asText(raw.legalName, 400),
    country: asText(raw.country, 3)?.toUpperCase() || null,
    region: asText(raw.region, 160),
    city: asText(raw.city, 160),
    postal_code: asText(raw.postalCode, 24),
    address: asText(raw.address, 500),
    lat,
    lon,
    sector: asText(raw.sector, 40) || 'other',
    subsector: asText(raw.subsector, 40),
    industry: asText(raw.industry, 160),
    products: asText(raw.products, 1200),
    services: asText(raw.services, 1200),
    website: asText(raw.website, 600),
    phone: asText(raw.phone, 80),
    email: asText(raw.email, 200),
    employees: asInteger(raw.employees),
    employees_band: asText(raw.employeesBand, 60),
    revenue: asNumber(raw.revenue),
    revenue_currency: asText(raw.revenueCurrency, 8),
    revenue_basis: asText(raw.revenueBasis, 40),
    revenue_year: asInteger(raw.revenueYear),
    founded: asInteger(raw.founded),
    linkedin: asText(raw.linkedin, 600),
    facebook: asText(raw.facebook, 600),
    instagram: asText(raw.instagram, 600),
    tiktok: asText(raw.tiktok, 600),
    twitter: asText(raw.twitter, 600),
    description: asText(raw.description, 1500),
    opening_hours: asText(raw.openingHours, 300),
    logo: asText(raw.logo, 600),
    director: asText(raw.director, 300),
    siren: asText(raw.siren, 20),
    siret: asText(raw.siret, 20),
    vat: asText(raw.vat, 20),
    registration: asText(raw.registration, 40),
    registration_kind: asText(raw.registrationKind, 60),
    status: asText(raw.status, 120),
    naf: asText(raw.naf, 20),
    legal_form: asText(raw.legalForm, 160),
    legal_capital: asNumber(raw.legalCapital),
    legal_capital_currency: asText(raw.legalCapitalCurrency, 8),
    maps_url: asText(raw.mapsUrl, 600),
    tripadvisor: asText(raw.tripadvisor, 600),
    youtube: asText(raw.youtube, 600),
    people: asJson(raw.people),
    dossier: asJson(raw.dossier),
    dossier_at: asInteger(raw.dossierAt),
    completeness: asInteger(raw.completeness) ?? 0,
    confidence: asText(raw.confidence, 20) || 'low',
    enrich_state: asText(raw.enrichState, 20) || 'pending',
    enrich_attempts: asInteger(raw.enrichAttempts) ?? 0,
    enrich_error: asText(raw.enrichError, 600),
    enriched_at: asInteger(raw.enrichedAt),
    evidence: raw.evidence ? JSON.stringify(raw.evidence).slice(0, 8000) : null,
    demo: raw.demo ? 1 : 0,
  };
}

/**
 * Shared WHERE builder for search and the SQL aggregates. Duplicating the
 * filters would let the map and the counters disagree about a scope.
 */
function filtersFor({
  q = '',
  sector = null,
  country = null,
  city = null,
  ids = null,
  bbox = null,
} = {}) {
  const clauses = [];
  const params = [];
  const text = String(q || '').trim();
  if (text) {
    clauses.push(
      '(name LIKE ? OR legal_name LIKE ? OR products LIKE ? OR services LIKE ? OR description LIKE ? OR industry LIKE ? OR city LIKE ?)',
    );
    const like = `%${text}%`;
    for (let index = 0; index < 7; index++) params.push(like);
  }
  if (sector) {
    clauses.push('sector = ?');
    params.push(sector);
  }
  if (country) {
    clauses.push('country = ?');
    params.push(country);
  }
  if (city) {
    clauses.push('(city LIKE ? OR address LIKE ?)');
    params.push(`%${city}%`, `%${city}%`);
  }
  if (Array.isArray(ids) && ids.length) {
    clauses.push(`id IN (${ids.map(() => '?').join(',')})`);
    params.push(...ids);
  }
  if (bbox) {
    clauses.push('lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?');
    params.push(bbox.south, bbox.north, bbox.west, bbox.east);
  }
  return {
    where: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '',
    params,
  };
}

/** Absolute path of the company book: GEV_BUSINESS_DB, else `.gev/business.sqlite`. */
export function businessDbFile() {
  return resolve(process.env.GEV_BUSINESS_DB || '.gev/business.sqlite');
}

/**
 * @param {{file?: string}} [options] `file` defaults to GEV_BUSINESS_DB, then
 *   `.gev/business.sqlite` under the working directory.
 */
export function openBusinessStore({ file } = {}) {
  const requested =
    file || process.env.GEV_BUSINESS_DB || '.gev/business.sqlite';
  // `:memory:` is a database, not a filename: resolving it would create one
  // file per test run that every in-memory test then shares.
  const path = requested === ':memory:' ? requested : resolve(requested);
  // PostgreSQL is the living book: writing this file while it is the target is
  // exactly the silent divergence the migration removes. Explicit per-book
  // scripts can still opt out with GEV_ALLOW_SQLITE_WRITES=1.
  if (
    path !== ':memory:' &&
    process.env.GEV_ALLOW_SQLITE_WRITES !== '1' &&
    path === resolve(process.env.GEV_BUSINESS_DB || '.gev/business.sqlite') &&
    (process.env.GEV_WRITE_STORE === 'postgres' ||
      Boolean(process.env.HUB_POSTGRES_URL || process.env.GEV_WRITE_DB_URL))
  )
    throw new Error(
      'Écritures SQLite refusées : le carnet vit dans PostgreSQL (GEV_WRITE_STORE=postgres). ' +
        'Utilise openWriteStore(), ou GEV_ALLOW_SQLITE_WRITES=1 pour une base de travail distincte.',
    );
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL');
  // A bulk load into a fresh table does not need an fsync per batch; the
  // indexes are rebuilt afterwards, which is the durable step that matters.
  if (process.env.GEV_STORE_SKIP_INDEXES === '1')
    db.exec('PRAGMA synchronous = OFF');
  // A census promotion writes in 50 000-row transactions. A probe or a log line
  // that arrives during one must wait for it, not fail: a four-second timeout
  // let the API process die with `database is locked` mid-promotion.
  db.exec('PRAGMA busy_timeout = 120000');
  // A bulk import of tens of millions of rows pays for every secondary index on
  // each INSERT. `GEV_STORE_SKIP_INDEXES=1` creates the tables without them; the
  // caller rebuilds the indexes once the load is done (see the census importer).
  db.exec(
    process.env.GEV_STORE_SKIP_INDEXES === '1'
      ? SCHEMA.replace(/CREATE INDEX[^;]+;/g, '')
      : SCHEMA,
  );
  // Matching key of the name: the import looks a row up by it before writing.
  for (const [column, definition] of [
    ['name_key', 'TEXT'],
    ['field_sources', 'TEXT'],
    // The dossier columns arrived after the first local file existed.
    ['siren', 'TEXT'],
    ['siret', 'TEXT'],
    ['vat', 'TEXT'],
    // The national identifier any learned connector returns (CNPJ, orgnr,
    // company number), which is not a SIREN and must not be stored as one.
    ['registration', 'TEXT'],
    ['registration_kind', 'TEXT'],
    ['status', 'TEXT'],
    ['naf', 'TEXT'],
    ['legal_form', 'TEXT'],
    ['legal_capital', 'REAL'],
    ['legal_capital_currency', 'TEXT'],
    ['maps_url', 'TEXT'],
    ['tripadvisor', 'TEXT'],
    ['youtube', 'TEXT'],
    ['people', 'TEXT'],
    ['dossier', 'TEXT'],
    ['dossier_at', 'INTEGER'],
  ]) {
    try {
      db.exec(`ALTER TABLE companies ADD COLUMN ${column} ${definition}`);
    } catch {
      // already present
    }
  }
  db.exec(
    'CREATE INDEX IF NOT EXISTS companies_name_key ON companies (name_key, country)',
  );
  // Identity lookups: a CKAN row that publishes a SIRET, a VAT number or a
  // national registration must find the row that already describes the same
  // company, not create a second one next to it.
  for (const [index, column] of [
    ['companies_siret', 'siret'],
    ['companies_siren', 'siren'],
    ['companies_vat', 'vat'],
    ['companies_registration', 'registration'],
  ]) {
    try {
      db.exec(`CREATE INDEX IF NOT EXISTS ${index} ON companies (${column})`);
    } catch {
      // An older SQLite file may refuse an index while it is being written;
      // the lookup below still works, only slower.
    }
  }
  // `WHERE name_key IS NULL` without `companies_name_key` scans the whole book.
  // During a bulk load the importer writes the key itself; the backfill runs on
  // the next normal open, once the indexes are rebuilt.
  const stale =
    process.env.GEV_STORE_SKIP_INDEXES === '1'
      ? []
      : db.prepare('SELECT id, name FROM companies WHERE name_key IS NULL').all();
  if (stale.length) {
    const setKey = db.prepare('UPDATE companies SET name_key = ? WHERE id = ?');
    db.exec('BEGIN');
    try {
      for (const row of stale) setKey.run(normalizeName(row.name), row.id);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  // Columns added after the first release: an existing local file predates them.
  for (const [column, definition] of [
    ['page_size', 'INTEGER'],
    ['unit', "TEXT NOT NULL DEFAULT 'lignes'"],
  ]) {
    try {
      db.exec(`ALTER TABLE data_loads ADD COLUMN ${column} ${definition}`);
    } catch {
      // already present
    }
  }

  const insert = db.prepare(`
    INSERT INTO companies (id, name_key, field_sources, ${COLUMNS.join(', ')}, created_at, updated_at)
    VALUES (?${', ?'.repeat(COLUMNS.length + 4)})
    ON CONFLICT (id) DO UPDATE SET
      name_key = excluded.name_key,
      field_sources = COALESCE(excluded.field_sources, companies.field_sources),
      ${COLUMNS.filter(
        (column) => column !== 'source' && column !== 'source_id',
      )
        .map(
          (column) =>
            `${column} = COALESCE(excluded.${column}, companies.${column})`,
        )
        .join(',\n      ')},
      updated_at = excluded.updated_at
  `);
  // The CNPJ register is published in multi-gigabyte files that are often
  // re-read after an interruption. Re-running the conflict update on 12 M rows
  // already in the book spends hours rewriting unchanged indexes; an insert-only
  // pass still records every new id and never creates a second row for an old
  // one. It is opt-in so ordinary imports keep field arbitration.
  const insertIgnore = db.prepare(`
    INSERT OR IGNORE INTO companies (id, name_key, field_sources, ${COLUMNS.join(', ')}, created_at, updated_at)
    VALUES (?${', ?'.repeat(COLUMNS.length + 4)})
  `);

  const byId = db.prepare('SELECT * FROM companies WHERE id = ?');
  const byNameKey = db.prepare(
    'SELECT * FROM companies WHERE name_key = ? AND (country = ? OR ? IS NULL) LIMIT 25',
  );
  const bySiret = db.prepare('SELECT * FROM companies WHERE siret = ? LIMIT 1');
  const bySiren = db.prepare('SELECT * FROM companies WHERE siren = ? LIMIT 1');
  const byVat = db.prepare('SELECT * FROM companies WHERE vat = ? LIMIT 1');
  const byRegistration = db.prepare(
    'SELECT * FROM companies WHERE registration = ? LIMIT 1',
  );
  const pending = db.prepare(`
    SELECT * FROM companies
    WHERE enrich_state = 'pending'
    ORDER BY (website IS NOT NULL) DESC, (phone IS NOT NULL OR email IS NOT NULL) DESC, created_at ASC
    LIMIT ?
  `);
  const pendingCountry = db.prepare(`
    SELECT * FROM companies
    WHERE enrich_state = 'pending' AND country = ?
    ORDER BY (website IS NOT NULL) DESC, (phone IS NOT NULL OR email IS NOT NULL) DESC, created_at ASC
    LIMIT ?
  `);
  const dueTask = db.prepare(`
    SELECT * FROM harvest_tasks
    WHERE status = 'pending' AND next_run_at <= ?
    ORDER BY priority DESC, next_run_at ASC
    LIMIT ?
  `);
  const dueTaskCountry = db.prepare(`
    SELECT * FROM harvest_tasks
    WHERE status = 'pending' AND next_run_at <= ?
      AND json_extract(params, '$.country') = ?
    ORDER BY priority DESC, next_run_at ASC
    LIMIT ?
  `);
  const saveTask = db.prepare(`
    INSERT INTO harvest_tasks (id, source, label, params, status, priority, next_run_at, created_at)
    VALUES (?, ?, ?, ?, 'pending', ?, ?, ?)
    ON CONFLICT (id) DO NOTHING
  `);
  const loadById = db.prepare('SELECT * FROM data_loads WHERE id = ?');
  const insertLoad = db.prepare(`
    INSERT INTO data_loads (
      id, source, label, scope, page, page_size, unit, total,
      extracted, written, status, started_at, updated_at, error
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  // Absolute values, computed from the row so a resumed load keeps its totals
  // and its page counter never goes backwards.
  const writeLoad = db.prepare(`
    UPDATE data_loads SET
      extracted = ?, written = ?, page = ?, page_size = ?, total = ?, unit = ?,
      status = ?, error = ?, updated_at = ?
    WHERE id = ?
  `);
  const settleLoad = db.prepare(`
    UPDATE data_loads SET status = ?, error = ?, updated_at = ? WHERE id = ?
  `);

  /** One write path for loads: the patch wins, the row supplies the rest. */
  function saveLoad(row, patch, timestamp) {
    writeLoad.run(
      patch.extracted ?? row.extracted,
      patch.written ?? row.written,
      patch.page ?? row.page,
      patch.pageSize ?? row.page_size,
      patch.total ?? row.total,
      patch.unit ?? row.unit ?? 'lignes',
      patch.status ?? row.status,
      patch.error === undefined ? row.error : patch.error,
      timestamp,
      row.id,
    );
  }
  const loadRows = db.prepare(
    'SELECT * FROM data_loads ORDER BY updated_at DESC LIMIT ?',
  );
  const markTask = db.prepare(`
    UPDATE harvest_tasks
    SET status = ?, last_run_at = ?, next_run_at = ?, last_error = ?, found = COALESCE(?, found)
    WHERE id = ?
  `);
  const saveProbe = db.prepare(`
    INSERT INTO register_probes (country, register, status, http_status, checked_at, note)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT (country) DO UPDATE SET
      register = excluded.register,
      status = excluded.status,
      http_status = excluded.http_status,
      checked_at = excluded.checked_at,
      note = excluded.note
  `);
  const logStatement = db.prepare(
    'INSERT INTO agent_log (agent, level, message, at) VALUES (?, ?, ?, ?)',
  );
  const writeGolden = db.prepare(`
    UPDATE companies SET name_key = ?, field_sources = ?,
      ${COLUMNS.map((column) => `${column} = ?`).join(', ')},
      updated_at = ?
    WHERE id = ?
  `);
  const insertAlias = db.prepare(`
    INSERT INTO company_aliases (alias_id, company_id, source, source_id, name, merged_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT (alias_id) DO UPDATE SET
      company_id = excluded.company_id,
      merged_at = excluded.merged_at
  `);
  const deleteCompany = db.prepare('DELETE FROM companies WHERE id = ?');
  const aliasesOf = db.prepare(
    'SELECT * FROM company_aliases WHERE company_id = ? ORDER BY merged_at DESC',
  );
  const aliasOf = db.prepare(
    'SELECT * FROM company_aliases WHERE alias_id = ?',
  );
  const aliasCounter = db.prepare(
    'SELECT COUNT(*) AS total FROM company_aliases',
  );
  // The agents speak camelCase (`enrichState`); the table speaks snake_case.
  // Mapping here, once, keeps every caller on the record shape it reads back.
  const columnFor = (key) =>
    String(key).replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
  const updateFields = (patch, id) => {
    const normalized = normalizeCompany({ name: 'x', ...patch });
    const keys = Object.keys(patch)
      .map((key) => [key, columnFor(key)])
      .filter(([, column]) => COLUMNS.includes(column));
    if (!keys.length) return;
    const statement = db.prepare(
      `UPDATE companies SET ${keys
        .map(([, column]) => `${column} = ?`)
        .join(', ')}, updated_at = ? WHERE id = ?`,
    );
    statement.run(...keys.map(([, column]) => normalized[column]), now(), id);
  };
  const statementCache = new Map();
  const select = (sql) => {
    let statement = statementCache.get(sql);
    if (!statement) {
      statement = db.prepare(sql);
      statementCache.set(sql, statement);
    }
    return statement;
  };

  return {
    path,
    close() {
      statementCache.clear();
      db.close();
    },
    /** Write one company; returns the stored id. */
    upsert(company) {
      const id = company.id || companyKey(company.source, company);
      const normalized = normalizeCompany(company);
      const timestamp = now();
      const existing = byId.get(id);
      let fieldSources;
      if (existing) {
        const sources = parseFieldSources(existing.field_sources);
        for (const column of MERGE_COLUMNS) {
          const incoming = normalized[column];
          const current = existing[column] ?? null;
          if (incoming === null || incoming === undefined) {
            // A source without this field must not erase what another wrote.
            normalized[column] = current;
            continue;
          }
          if (current === null) {
            sources[column] = normalized.source;
            continue;
          }
          if (String(incoming) === String(current)) continue;
          if (
            sourceRank(normalized.source) >
            sourceRank(sources[column] || existing.source)
          ) {
            sources[column] = normalized.source;
            continue;
          }
          normalized[column] = current;
        }
        fieldSources = JSON.stringify(sources);
      } else {
        fieldSources = JSON.stringify(
          Object.fromEntries(
            MERGE_COLUMNS.filter(
              (column) =>
                normalized[column] !== null && normalized[column] !== undefined,
            ).map((column) => [column, normalized.source]),
          ),
        );
      }
      insert.run(
        id,
        normalizeName(normalized.name) || null,
        fieldSources,
        ...COLUMNS.map((column) => normalized[column] ?? null),
        timestamp,
        timestamp,
      );
      return id;
    },
    /**
     * Write a golden record over one of its own rows and absorb the others.
     *
     * Unlike `upsert`, this is not a field-level arbitration between sources:
     * the caller already resolved every field and sends the whole record, so
     * each column is written as given. The absorbed ids persist as aliases and
     * their rows are removed in the same transaction — a half-merge is never
     * visible.
     */
    consolidate({ golden, aliases = [] } = {}) {
      if (!golden?.id) throw new TypeError('A golden record needs an id');
      const normalized = normalizeCompany(golden);
      const timestamp = now();
      const fieldSources = JSON.stringify(golden.fieldSources || {});
      db.exec('BEGIN');
      try {
        writeGolden.run(
          normalizeName(normalized.name) || null,
          fieldSources,
          ...COLUMNS.map((column) => normalized[column] ?? null),
          timestamp,
          golden.id,
        );
        for (const alias of aliases) {
          if (!alias?.id || alias.id === golden.id) continue;
          insertAlias.run(
            String(alias.id),
            golden.id,
            alias.source ?? null,
            alias.sourceId ?? null,
            alias.name ?? null,
            timestamp,
          );
          deleteCompany.run(String(alias.id));
        }
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
      return golden.id;
    },
    /** The ids a golden row absorbed, most recent first. */
    aliases(id) {
      return aliasesOf.all(id).map((row) => ({
        id: row.alias_id,
        companyId: row.company_id,
        source: row.source,
        sourceId: row.source_id,
        name: row.name,
        mergedAt: row.merged_at,
      }));
    },
    /** Which golden row an absorbed id now belongs to, or null. */
    alias(id) {
      const row = aliasOf.get(id);
      return row
        ? {
            id: row.alias_id,
            companyId: row.company_id,
            source: row.source,
            sourceId: row.source_id,
            name: row.name,
            mergedAt: row.merged_at,
          }
        : null;
    },
    mergeStats() {
      return { aliases: aliasCounter.get()?.total || 0 };
    },
    /**
     * The existing row that describes the same company, if any. Same
     * conservative rule as the duplicate report: the name key must match and
     * the two rows must share a place or a contact point.
     */
    findMatch(company) {
      const key = normalizeName(company?.name);
      if (!key) return null;
      const country =
        String(company.country || '')
          .toUpperCase()
          .slice(0, 2) || null;
      const view = place(company);
      const rows = byNameKey.all(key, country, country).map(decode);
      return rows.find((row) => sameEntity(place(row), view)) || null;
    },
    /**
     * The existing row that carries the same official identifier, if any.
     *
     * Only identifiers strong enough to identify the legal entity are used:
     * a SIRET/SIREN, a VAT number or a national registration number. A shared
     * phone or a generic name is not an identity and is left to `findMatch`.
     */
    findByIdentity(company) {
      const siret = String(company?.siret || '').replace(/\D/g, '');
      if (siret.length >= 9) {
        const row = bySiret.get(siret);
        if (row) return decode(row);
      }
      const siren = String(company?.siren || '').replace(/\D/g, '');
      if (siren.length === 9) {
        const row = bySiren.get(siren);
        if (row) return decode(row);
      }
      const vat = String(company?.vat || '')
        .replace(/[^0-9A-Z]/gi, '')
        .toUpperCase();
      if (vat.length >= 6) {
        const row = byVat.get(vat);
        if (row) return decode(row);
      }
      const registration = String(company?.registration || '')
        .replace(/\s+/g, '')
        .toUpperCase();
      if (registration.length >= 4) {
        const row = byRegistration.get(registration);
        if (row) return decode(row);
      }
      return null;
    },
    /** Insert rows that are not already present, without field arbitration. */
    insertMany(companies) {
      let written = 0;
      let inserted = 0;
      let failed = 0;
      let firstError = null;
      db.exec('BEGIN');
      try {
        for (const company of companies) {
          try {
            const id = company.id || companyKey(company.source, company);
            const normalized = normalizeCompany(company);
            const timestamp = now();
            const fieldSources = JSON.stringify(
              Object.fromEntries(
                MERGE_COLUMNS.filter(
                  (column) =>
                    normalized[column] !== null && normalized[column] !== undefined,
                ).map((column) => [column, normalized.source]),
              ),
            );
            const result = insertIgnore.run(
              id,
              normalizeName(normalized.name) || null,
              fieldSources,
              ...COLUMNS.map((column) => normalized[column] ?? null),
              timestamp,
              timestamp,
            );
            written += 1;
            // `INSERT OR IGNORE` returns changes=0 for an already-present
            // source:id. The worker uses this real count for its checkpoint
            // instead of running a COUNT(*) over the whole CNPJ table after
            // every lot.
            if (result.changes > 0) inserted += 1;
          } catch (error) {
            failed += 1;
            firstError ??= error;
          }
        }
        if (failed === companies.length && firstError) throw firstError;
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
      return { written, inserted, failed, firstError: firstError?.message || null };
    },
    upsertMany(companies, { insertOnly = false } = {}) {
      if (insertOnly) {
        const result = this.insertMany(companies);
        return result.written;
      }
      let written = 0;
      let failed = 0;
      let firstError = null;
      db.exec('BEGIN');
      try {
        for (const company of companies) {
          try {
            this.upsert(company);
            written++;
          } catch (error) {
            // One malformed record must not discard the batch.
            failed++;
            firstError ??= error;
            if (process.env.GEV_STORE_DEBUG_UPSERT === '1')
              console.error(`[upsert] ${company?.id}: ${error.message}`);
          }
        }
        // "One bad row" is rare; a whole batch failing means the book is
        // locked, full or broken. Swallowing that made an import report a clean
        // run while dropping every row, so it aborts here instead.
        const tolerated = Math.max(5, Math.floor(companies.length * 0.05));
        if (failed > tolerated)
          throw new Error(
            `${failed}/${companies.length} lignes rejetées (première cause : ${firstError?.message || 'inconnue'})`,
          );
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
      return written;
    },
    update(id, patch) {
      updateFields(patch, id);
    },
    /** Mark a source as being loaded right now (opens or resumes its row). */
    startLoad({
      id,
      source,
      label = null,
      scope = null,
      page = 0,
      pageSize = null,
      unit = null,
      total = null,
      reset = false,
    }) {
      const row = loadById.get(id);
      const timestamp = now();
      const startPage = Math.max(0, Number(page) || 0);
      if (!row) {
        insertLoad.run(
          id,
          source,
          label,
          scope,
          startPage,
          optionalNumber(pageSize),
          unit || 'lignes',
          optionalNumber(total),
          0,
          0,
          'running',
          timestamp,
          timestamp,
          null,
        );
        return;
      }
      saveLoad(
        row,
        {
          // A fresh pass restarts its counters: a re-import must not read as
          // "205 413 / 68 471 lignes" because it ran twice.
          extracted: reset ? 0 : undefined,
          written: reset ? 0 : undefined,
          page: reset ? startPage : Math.max(row.page || 0, startPage),
          pageSize: optionalNumber(pageSize),
          total: optionalNumber(total),
          unit,
          status: 'running',
          error: null,
        },
        timestamp,
      );
    },
    /**
     * Increment a load: rows read, rows written, announced total. The page is
     * derived from the rows read and the page size, so two pages of 200 rows
     * can never be reported as "page 1".
     */
    addLoad(
      id,
      {
        extracted = 0,
        written = 0,
        page = null,
        pageSize = null,
        total = null,
        status = null,
        error = null,
        unit = null,
      } = {},
    ) {
      const row = loadById.get(id);
      const timestamp = now();
      const rowsRead = (row?.extracted || 0) + (Number(extracted) || 0);
      const size = optionalNumber(pageSize) ?? row?.page_size ?? null;
      const nextPage = Math.max(
        row?.page || 0,
        optionalNumber(page) ?? 0,
        size > 0 ? Math.ceil(rowsRead / size) : 0,
      );
      if (!row) {
        insertLoad.run(
          id,
          'unknown',
          null,
          null,
          nextPage,
          size,
          unit || 'lignes',
          optionalNumber(total),
          rowsRead,
          Number(written) || 0,
          status || 'idle',
          timestamp,
          timestamp,
          error,
        );
        return;
      }
      saveLoad(
        row,
        {
          extracted: rowsRead,
          written: (row.written || 0) + (Number(written) || 0),
          page: nextPage,
          pageSize: size,
          total: optionalNumber(total),
          unit,
          status,
          error,
        },
        timestamp,
      );
    },
    settleLoad(id, status, error = null) {
      settleLoad.run(status, error, now(), id);
    },
    /**
     * A failed item only marks the load blocked when nothing was integrated:
     * one unreadable dataset must not erase nine that landed.
     */
    failLoad(id, reason) {
      const row = loadById.get(id);
      settleLoad.run(
        (row?.extracted || 0) > 0 ? 'idle' : 'blocked',
        reason,
        now(),
        id,
      );
    },
    loads(limit = 60) {
      return loadRows.all(Math.max(1, Math.min(Number(limit) || 60, 200)));
    },
    get(id) {
      const row = byId.get(id);
      return row ? decode(row) : null;
    },
    pending(limit = 5, country = null) {
      return (
        country
          ? pendingCountry.all(String(country).toUpperCase(), limit)
          : pending.all(limit)
      ).map(decode);
    },
    count(where = '', params = []) {
      const row = db
        .prepare(`SELECT COUNT(*) AS total FROM companies ${where}`)
        .get(...params);
      return row?.total ?? 0;
    },
    search(options = {}) {
      const { limit = 500 } = options;
      const { where, params } = filtersFor(options);
      const rows = db
        .prepare(
          `SELECT * FROM companies ${where}
           ORDER BY (lat IS NOT NULL) DESC, completeness DESC, revenue DESC, name ASC
           LIMIT ?`,
        )
        .all(...params, Math.max(1, Math.min(Number(limit) || 500, 20_000)));
      return rows.map(decode);
    },
    /**
     * Located companies aggregated on a lat/lon grid.
     *
     * The map cannot draw 140 000 points one by one, and a fixed 5 000-row cap
     * would draw an arbitrary slice of the book. A grid cell carries its count,
     * so the globe shows where the density is at any zoom, and the country scope
     * switches back to individual rows.
     */
    clusters(options = {}) {
      const { zoom = 4, limit = 600 } = options;
      const { where, params } = filtersFor(options);
      const step = Math.max(0.02, Math.min(180, 180 / 2 ** Math.max(0, zoom)));
      const located = `${where ? `${where} AND` : 'WHERE'} lat IS NOT NULL AND lon IS NOT NULL`;
      const total =
        db
          .prepare(`SELECT COUNT(*) AS total FROM companies ${located}`)
          .get(...params)?.total || 0;
      const rows = db
        .prepare(
          `SELECT CAST(ROUND(lat / ?) AS INTEGER) AS cell_row,
                  CAST(ROUND(lon / ?) AS INTEGER) AS cell_col,
                  COUNT(*) AS count,
                  AVG(lat) AS lat,
                  AVG(lon) AS lon,
                  MAX(completeness) AS completeness
           FROM companies ${located}
           GROUP BY cell_row, cell_col
           ORDER BY count DESC
           LIMIT ?`,
        )
        .all(
          step,
          step,
          ...params,
          Math.max(1, Math.min(Number(limit) || 600, 4000)),
        );
      return {
        total,
        step,
        clusters: rows.map((row) => ({
          lat: row.lat,
          lon: row.lon,
          count: row.count,
          completeness: row.completeness ?? 0,
          cell: `${row.cell_row}:${row.cell_col}`,
        })),
      };
    },
    /**
     * Walk the book in bounded pages. The export uses this instead of `search`,
     * whose 5,000-row ceiling is right for a map and wrong for a dataset.
     */
    *iterate({ batchSize = 5000 } = {}) {
      const size = Math.max(1, Math.min(Number(batchSize) || 5000, 20_000));
      const statement = db.prepare(
        'SELECT * FROM companies ORDER BY rowid LIMIT ? OFFSET ?',
      );
      let offset = 0;
      for (;;) {
        const rows = statement.all(size, offset);
        if (!rows.length) return;
        offset += rows.length;
        yield rows.map(decode);
      }
    },

    /** Aggregate figures for the chat and the panel, over the whole book. */
    stats(options = {}) {
      const { where, params } = filtersFor(options);
      const row = db
        .prepare(
          `SELECT COUNT(*) AS total,
                  COALESCE(SUM(employees), 0) AS employees,
                  COALESCE(SUM(revenue), 0) AS revenue,
                  COALESCE(SUM(CASE WHEN revenue IS NOT NULL AND (revenue_basis IS NULL OR revenue_basis <> 'estimated') THEN 1 ELSE 0 END), 0) AS revenueKnown,
                  COALESCE(SUM(CASE WHEN phone <> '' OR email <> '' OR linkedin <> '' THEN 1 ELSE 0 END), 0) AS contacts,
                  COALESCE(SUM(CASE WHEN website <> '' THEN 1 ELSE 0 END), 0) AS websites,
                  COALESCE(SUM(CASE WHEN enrich_state = 'enriched' THEN 1 ELSE 0 END), 0) AS enriched,
                  COALESCE(SUM(CASE WHEN lat IS NOT NULL THEN 1 ELSE 0 END), 0) AS located
           FROM companies ${where}`,
        )
        .get(...params);
      const grouped = (column, limit = 6) => {
        const prefix = where ? `${where} AND` : 'WHERE';
        return db
          .prepare(
            `SELECT ${column} AS key, COUNT(*) AS count
             FROM companies ${prefix} ${column} IS NOT NULL AND ${column} <> ''
             GROUP BY ${column} ORDER BY count DESC LIMIT ?`,
          )
          .all(...params, limit);
      };
      const total = row?.total || 0;
      return {
        total,
        employees: row?.employees || 0,
        revenue: row?.revenue || 0,
        revenueKnown: row?.revenueKnown || 0,
        coverage: {
          contact: total ? (row?.contacts || 0) / total : 0,
          website: total ? (row?.websites || 0) / total : 0,
          enriched: total ? (row?.enriched || 0) / total : 0,
          coordinates: total ? (row?.located || 0) / total : 0,
        },
        bySector: grouped('sector'),
        byCountry: grouped('country'),
        byCity: grouped('city'),
      };
    },
    /** Counters used by the chat answer, over the whole book. */
    summary(options = {}) {
      const { where, params } = filtersFor(options);
      const row = db
        .prepare(
          `SELECT COUNT(*) AS total,
                  COALESCE(SUM(revenue), 0) AS revenue,
                  COALESCE(SUM(CASE WHEN revenue_basis = 'reported' THEN 1 ELSE 0 END), 0) AS revenueReported,
                  COALESCE(SUM(employees), 0) AS employees,
                  COALESCE(SUM(CASE WHEN phone <> '' OR email <> '' OR linkedin <> '' THEN 1 ELSE 0 END), 0) AS withContact,
                  COALESCE(SUM(CASE WHEN enrich_state = 'enriched' THEN 1 ELSE 0 END), 0) AS enriched
           FROM companies ${where}`,
        )
        .get(...params);
      const bySector = db
        .prepare(
          `SELECT COALESCE(sector, 'other') AS sector, COUNT(*) AS count,
                  COALESCE(SUM(revenue), 0) AS revenue
           FROM companies ${where}
           GROUP BY COALESCE(sector, 'other') ORDER BY count DESC`,
        )
        .all(...params);
      return {
        total: row?.total || 0,
        revenue: row?.revenue || 0,
        revenueReported: row?.revenueReported || 0,
        employees: row?.employees || 0,
        withContact: row?.withContact || 0,
        enriched: row?.enriched || 0,
        bySector,
      };
    },
    /** Raw SQL helper for the agents' own counters. */
    query(sql, params = []) {
      return select(sql).all(...params);
    },
    /** Apply a sector to every row of one source sharing an activity label. */
    classifyIndustry(source, industry, sector) {
      return db
        .prepare(
          'UPDATE companies SET sector = ?, updated_at = ? WHERE source = ? AND industry = ?',
        )
        .run(sector, now(), source, industry).changes;
    },
    seedTasks(tasks) {
      let added = 0;
      for (const task of tasks) {
        const result = saveTask.run(
          task.id,
          task.source,
          task.label ?? null,
          JSON.stringify(task.params ?? {}),
          task.priority ?? 0,
          task.nextRunAt ?? 0,
          now(),
        );
        added += result.changes || 0;
      }
      return added;
    },
    dueTasks(limit = 1, country = null) {
      const normalized = country ? String(country).toUpperCase() : null;
      return (
        normalized
          ? dueTaskCountry.all(now(), normalized, limit)
          : dueTask.all(now(), limit)
      ).map((row) => ({
        ...row,
        params: safeParse(row.params),
      }));
    },
    finishTask(
      id,
      {
        status = 'pending',
        nextRunAt = now() + 86_400_000,
        error = null,
        found = null,
      } = {},
    ) {
      markTask.run(status, now(), nextRunAt, error, found, id);
    },
    log(agent, level, message) {
      // A journal line is never worth stopping the process for. A lock held by
      // an import drops the line; the next one lands.
      try {
        logStatement.run(agent, level, String(message).slice(0, 1000), now());
        db.prepare(
          'DELETE FROM agent_log WHERE id <= (SELECT MAX(id) - 500 FROM agent_log)',
        ).run();
      } catch {
        return false;
      }
      return true;
    },
    logs(limit = 40) {
      return db
        .prepare(
          'SELECT agent, level, message, at FROM agent_log ORDER BY id DESC LIMIT ?',
        )
        .all(Math.max(1, Math.min(Number(limit) || 40, 200)));
    },
    /**
     * Push every pending task of one registry into the future. A registry that
     * is refusing this host must not be retried once per task: the cycle moves
     * to the registries that answer, and this one is tried again later.
     */
    deferSource(source, nextRunAt) {
      const result = db
        .prepare(
          "UPDATE harvest_tasks SET next_run_at = ? WHERE source = ? AND status = 'pending'",
        )
        .run(nextRunAt, source);
      return result.changes || 0;
    },
    taskStats() {
      return db
        .prepare(
          'SELECT status, COUNT(*) AS total FROM harvest_tasks GROUP BY status',
        )
        .all();
    },
    /** The register scout's verdict for a country, overwritten on every probe. */
    recordRegisterProbe(probe) {
      if (!probe?.country || !probe?.status) return 0;
      try {
        const result = saveProbe.run(
          probe.country,
          probe.register || null,
          probe.status,
          Number.isFinite(probe.httpStatus) ? probe.httpStatus : null,
          probe.checkedAt || now(),
          probe.note ? String(probe.note).slice(0, 400) : null,
        );
        return result.changes || 0;
      } catch {
        // The scout re-probes on its next pass; a busy book must not kill the API.
        return 0;
      }
    },
    registerProbes() {
      return select('SELECT * FROM register_probes ORDER BY checked_at DESC')
        .all()
        .map((row) => ({
          country: row.country,
          register: row.register,
          status: row.status,
          httpStatus: row.http_status,
          checkedAt: row.checked_at,
          note: row.note,
        }));
    },
  };
}

function decode(row) {
  let evidence = null;
  if (row.evidence) evidence = safeParse(row.evidence);
  return {
    id: row.id,
    source: row.source,
    sourceId: row.source_id,
    registry: row.registry,
    registryUrl: row.registry_url,
    name: row.name,
    legalName: row.legal_name,
    country: row.country,
    region: row.region,
    city: row.city,
    postalCode: row.postal_code,
    address: row.address,
    lat: row.lat,
    lon: row.lon,
    sector: row.sector,
    subsector: row.subsector,
    industry: row.industry,
    products: row.products,
    services: row.services,
    website: row.website,
    phone: row.phone,
    email: row.email,
    employees: row.employees,
    employeesBand: row.employees_band,
    revenue: row.revenue,
    revenueCurrency: row.revenue_currency,
    revenueBasis: row.revenue_basis,
    revenueYear: row.revenue_year,
    founded: row.founded,
    linkedin: row.linkedin,
    facebook: row.facebook,
    instagram: row.instagram,
    tiktok: row.tiktok,
    twitter: row.twitter,
    description: row.description,
    openingHours: row.opening_hours,
    logo: row.logo,
    director: row.director,
    siren: row.siren,
    siret: row.siret,
    vat: row.vat,
    // The national identifier a learned connector returned, distinct from a
    // SIREN: a CNPJ or an organisasjonsnummer is not a French number.
    registration: row.registration,
    registrationKind: row.registration_kind,
    status: row.status,
    naf: row.naf,
    legalForm: row.legal_form,
    legalCapital: row.legal_capital,
    legalCapitalCurrency: row.legal_capital_currency,
    mapsUrl: row.maps_url,
    tripadvisor: row.tripadvisor,
    youtube: row.youtube,
    people: safeList(row.people),
    dossier: row.dossier ? safeParse(row.dossier) : null,
    dossierAt: row.dossier_at,
    completeness: row.completeness,
    confidence: row.confidence,
    enrichState: row.enrich_state,
    enrichAttempts: row.enrich_attempts,
    enrichError: row.enrich_error,
    enrichedAt: row.enriched_at,
    evidence: evidence ?? {},
    demo: Boolean(row.demo),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function safeParse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function safeList(text) {
  const parsed = text ? safeParse(text) : null;
  return Array.isArray(parsed) ? parsed : [];
}

/** Counts, revenue proxy and data coverage for a set of companies. */
export function aggregate(rows) {
  const bySector = {};
  const byCountry = {};
  const byCity = {};
  let employees = 0;
  let revenue = 0;
  let revenueKnown = 0;
  let withContact = 0;
  let withWebsite = 0;
  let enriched = 0;
  for (const row of rows) {
    bySector[row.sector] = (bySector[row.sector] || 0) + 1;
    if (row.country) byCountry[row.country] = (byCountry[row.country] || 0) + 1;
    if (row.city) byCity[row.city] = (byCity[row.city] || 0) + 1;
    if (Number.isFinite(row.employees)) employees += row.employees;
    if (Number.isFinite(row.revenue)) {
      revenue += row.revenue;
      if (row.revenueBasis !== 'estimated') revenueKnown++;
    }
    if (row.phone || row.email || row.linkedin) withContact++;
    if (row.website) withWebsite++;
    if (row.enrichState === 'enriched') enriched++;
  }
  const total = rows.length;
  const topEntries = (record, count = 6) =>
    Object.entries(record)
      .sort((left, right) => right[1] - left[1])
      .slice(0, count)
      .map(([key, value]) => ({ key, count: value }));
  return {
    total,
    employees,
    revenue,
    revenueKnown,
    coverage: {
      contact: total ? withContact / total : 0,
      website: total ? withWebsite / total : 0,
      enriched: total ? enriched / total : 0,
      coordinates: total
        ? rows.filter((row) => row.lat != null).length / total
        : 0,
    },
    bySector: topEntries(bySector),
    byCountry: topEntries(byCountry),
    byCity: topEntries(byCity),
  };
}
