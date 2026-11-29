import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';

export const STUDY_KINDS = Object.freeze(['quantitative', 'qualitative']);

/**
 * Persistence for the intelligence layer, separate from the company book.
 *
 * Four things live here:
 *  - `graphs`: one context per studied subject, versioned, so re-running a study
 *    after new facts arrive keeps the previous revision instead of overwriting it;
 *  - `studies`: dedicated quantitative and qualitative models, with their own
 *    revision and counters (`study_counters`);
 *  - `sources`: the owner's own APIs and databases (HR, logistics, finance,
 *    product, mobility…), declared once;
 *  - `facts`: what those sources said about an entity, per metric, with the run
 *    that produced it and the raw payload.
 *
 * Deliberately not here: any credential. A source stores the *name* of the env
 * variable that holds its token (`config.tokenEnv`), never the token itself.
 */

const SCHEMA = `
CREATE TABLE IF NOT EXISTS graphs (
  subject_key TEXT PRIMARY KEY,
  subject TEXT NOT NULL,
  graph TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sources (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  label TEXT NOT NULL,
  dimension TEXT NOT NULL DEFAULT 'custom',
  config TEXT NOT NULL,
  mapping TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_run_at INTEGER,
  last_run_ok INTEGER,
  last_error TEXT,
  rows INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS facts (
  source_id TEXT NOT NULL,
  entity_key TEXT NOT NULL,
  entity_name TEXT,
  city TEXT,
  metric TEXT NOT NULL,
  value REAL,
  unit TEXT,
  at INTEGER NOT NULL,
  raw TEXT,
  PRIMARY KEY (source_id, entity_key, metric)
);
CREATE INDEX IF NOT EXISTS facts_entity ON facts (entity_key);
CREATE TABLE IF NOT EXISTS studies (
  id            TEXT PRIMARY KEY,
  kind          TEXT NOT NULL CHECK (kind IN ('quantitative', 'qualitative')),
  subject_key   TEXT NOT NULL,
  subject       TEXT NOT NULL,
  title         TEXT NOT NULL,
  study         TEXT NOT NULL,
  revision      INTEGER NOT NULL DEFAULT 1,
  graph_revision INTEGER,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS studies_kind ON studies (kind, created_at);
CREATE INDEX IF NOT EXISTS studies_subject ON studies (subject_key, kind);
CREATE TABLE IF NOT EXISTS study_counters (
  kind          TEXT PRIMARY KEY CHECK (kind IN ('quantitative', 'qualitative')),
  count         INTEGER NOT NULL DEFAULT 0,
  last_study_id TEXT,
  last_at       INTEGER
);
`;

export const SOURCE_KINDS = Object.freeze(['sqlite', 'http']);
export const DIMENSIONS = Object.freeze([
  'hr',
  'logistics',
  'finance',
  'product',
  'commercial',
  'mobility',
  'custom',
]);

export function normalizeEntityKey(name) {
  return String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .slice(0, 200);
}

const now = () => Date.now();
const clampText = (value, limit) =>
  value === null || value === undefined ? null : String(value).slice(0, limit);

/**
 * @param {{file?: string}} [options] `file` defaults to GEV_INTEL_DB, then
 *   `.gev/intel.sqlite`.
 */
export function openIntelStore({ file } = {}) {
  const requested = file || process.env.GEV_INTEL_DB || '.gev/intel.sqlite';
  const path = requested === ':memory:' ? requested : resolve(requested);
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA busy_timeout = 4000');
  db.exec(SCHEMA);

  const saveGraphStatement = db.prepare(`
    INSERT INTO graphs (subject_key, subject, graph, revision, created_at, updated_at)
    VALUES (?, ?, ?, 1, ?, ?)
    ON CONFLICT (subject_key) DO UPDATE SET
      graph = excluded.graph,
      subject = excluded.subject,
      revision = graphs.revision + 1,
      updated_at = excluded.updated_at
  `);
  const getGraphStatement = db.prepare(
    'SELECT * FROM graphs WHERE subject_key = ?',
  );
  const listGraphsStatement = db.prepare(
    'SELECT subject_key, subject, revision, created_at, updated_at FROM graphs ORDER BY updated_at DESC LIMIT ?',
  );
  const insertStudy = db.prepare(`
    INSERT INTO studies
      (id, kind, subject_key, subject, title, study, revision, graph_revision, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const getStudyStatement = db.prepare('SELECT * FROM studies WHERE id = ?');
  const listStudiesAll = db.prepare(
    'SELECT * FROM studies ORDER BY created_at DESC LIMIT ?',
  );
  const listStudiesKind = db.prepare(
    'SELECT * FROM studies WHERE kind = ? ORDER BY created_at DESC LIMIT ?',
  );
  const countSubjectStudies = db.prepare(
    'SELECT COUNT(*) AS total FROM studies WHERE subject_key = ? AND kind = ?',
  );
  const bumpStudyCounter = db.prepare(`
    INSERT INTO study_counters (kind, count, last_study_id, last_at)
    VALUES (?, 1, ?, ?)
    ON CONFLICT (kind) DO UPDATE SET
      count = study_counters.count + 1,
      last_study_id = excluded.last_study_id,
      last_at = excluded.last_at
  `);
  const readStudyCounters = db.prepare(
    'SELECT kind, count, last_study_id, last_at FROM study_counters',
  );
  const insertSource = db.prepare(`
    INSERT INTO sources (id, kind, label, dimension, config, mapping, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const getSource = db.prepare('SELECT * FROM sources WHERE id = ?');
  const listSourcesStatement = db.prepare(
    'SELECT * FROM sources ORDER BY created_at DESC',
  );
  const markSource = db.prepare(
    'UPDATE sources SET last_run_at = ?, last_run_ok = ?, last_error = ?, rows = ? WHERE id = ?',
  );
  const deleteSource = db.prepare('DELETE FROM sources WHERE id = ?');
  const deleteFacts = db.prepare('DELETE FROM facts WHERE source_id = ?');
  const insertFact = db.prepare(`
    INSERT INTO facts (source_id, entity_key, entity_name, city, metric, value, unit, at, raw)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (source_id, entity_key, metric) DO UPDATE SET
      value = excluded.value, unit = excluded.unit, at = excluded.at, raw = excluded.raw
  `);
  const factsForEntity = db.prepare('SELECT * FROM facts WHERE entity_key = ?');
  const factsForSource = db.prepare(
    'SELECT * FROM facts WHERE source_id = ? LIMIT ?',
  );
  const factsSummary = db.prepare(
    'SELECT s.dimension, s.id AS source_id, s.label, COUNT(f.metric) AS metrics, COUNT(DISTINCT f.entity_key) AS entities FROM facts f JOIN sources s ON s.id = f.source_id GROUP BY s.id ORDER BY metrics DESC',
  );

  const sourceRow = (row) =>
    row && {
      id: row.id,
      kind: row.kind,
      label: row.label,
      dimension: row.dimension,
      config: JSON.parse(row.config),
      mapping: JSON.parse(row.mapping),
      createdAt: row.created_at,
      lastRunAt: row.last_run_at,
      lastRunOk: row.last_run_ok === null ? null : Boolean(row.last_run_ok),
      lastError: row.last_error,
      rows: row.rows,
    };

  const studyRow = (row) =>
    row && {
      id: row.id,
      kind: row.kind,
      subjectKey: row.subject_key,
      subject: JSON.parse(row.subject),
      title: row.title,
      study: JSON.parse(row.study),
      revision: row.revision,
      graphRevision: row.graph_revision,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };

  return {
    path,
    close() {
      db.close();
    },
    saveGraph(subjectKey, subject, graph) {
      saveGraphStatement.run(
        subjectKey,
        JSON.stringify(subject),
        JSON.stringify(graph),
        now(),
        now(),
      );
      return this.getGraph(subjectKey);
    },
    getGraph(subjectKey) {
      const row = getGraphStatement.get(subjectKey);
      if (!row) return null;
      return {
        subjectKey: row.subject_key,
        subject: JSON.parse(row.subject),
        graph: JSON.parse(row.graph),
        revision: row.revision,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      };
    },
    /** A dedicated quantitative or qualitative study, separate from a graph. */
    saveStudy({
      kind,
      subjectKey,
      subject,
      title,
      study,
      graphRevision = null,
    }) {
      if (!STUDY_KINDS.includes(kind))
        throw Object.assign(new Error(`Type d’étude inconnu: ${kind}`), {
          code: 'BAD_STUDY_KIND',
        });
      if (!subjectKey || !title || !study)
        throw Object.assign(
          new Error('subjectKey, title et study sont requis'),
          { code: 'BAD_STUDY' },
        );
      const revision =
        Number(countSubjectStudies.get(subjectKey, kind)?.total || 0) + 1;
      const id = `study_${randomUUID()}`;
      const at = now();
      db.exec('BEGIN');
      try {
        insertStudy.run(
          id,
          kind,
          subjectKey,
          JSON.stringify(subject || {}),
          String(title).slice(0, 240),
          JSON.stringify(study),
          revision,
          Number.isFinite(graphRevision) ? graphRevision : null,
          at,
          at,
        );
        bumpStudyCounter.run(kind, id, at);
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
      return this.getStudy(id);
    },
    getStudy(id) {
      return studyRow(getStudyStatement.get(String(id || '')));
    },
    listStudies({ kind = null, limit = 50 } = {}) {
      const size = Math.max(1, Math.min(Number(limit) || 50, 200));
      const rows = kind
        ? listStudiesKind.all(String(kind), size)
        : listStudiesAll.all(size);
      return rows.map(studyRow);
    },
    /** Counters live beside the studies, not in a derived UI-only total. */
    studyCounters() {
      const counters = {
        quantitative: 0,
        qualitative: 0,
        total: 0,
        lastStudyId: null,
        lastAt: null,
      };
      for (const row of readStudyCounters.all()) {
        counters[row.kind] = Number(row.count) || 0;
        if (!counters.lastAt || (row.last_at || 0) > counters.lastAt) {
          counters.lastStudyId = row.last_study_id || null;
          counters.lastAt = row.last_at || null;
        }
        counters.total += Number(row.count) || 0;
      }
      return counters;
    },
    listGraphs(limit = 50) {
      return listGraphsStatement
        .all(Math.max(1, Math.min(200, limit)))
        .map((row) => ({
          subjectKey: row.subject_key,
          subject: JSON.parse(row.subject),
          revision: row.revision,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        }));
    },
    declareSource({
      id,
      kind,
      label,
      dimension = 'custom',
      config = {},
      mapping = {},
    }) {
      if (!SOURCE_KINDS.includes(kind))
        throw Object.assign(new Error(`Type de source inconnu: ${kind}`), {
          code: 'BAD_KIND',
        });
      if (!DIMENSIONS.includes(dimension))
        throw Object.assign(new Error(`Dimension inconnue: ${dimension}`), {
          code: 'BAD_DIMENSION',
        });
      if (!clampText(label, 160))
        throw Object.assign(new Error('Un libellé est requis'), {
          code: 'BAD_LABEL',
        });
      if (!mapping.name)
        throw Object.assign(
          new Error('Le mapping doit nommer la colonne du nom'),
          {
            code: 'BAD_MAPPING',
          },
        );
      const sourceId =
        clampText(id, 80) ||
        `${kind}.${normalizeEntityKey(label).replace(/\s+/g, '-') || 'source'}`;
      if (getSource.get(sourceId))
        throw Object.assign(new Error(`Source déjà déclarée: ${sourceId}`), {
          code: 'DUPLICATE',
        });
      insertSource.run(
        sourceId,
        kind,
        clampText(label, 160),
        dimension,
        JSON.stringify(config),
        JSON.stringify(mapping),
        now(),
      );
      return sourceRow(getSource.get(sourceId));
    },
    getSource(id) {
      return sourceRow(getSource.get(id));
    },
    listSources() {
      return listSourcesStatement.all().map(sourceRow);
    },
    removeSource(id) {
      deleteFacts.run(id);
      return deleteSource.run(id).changes > 0;
    },
    markRun(id, { ok, error = null, rows = 0 }) {
      markSource.run(now(), ok ? 1 : 0, clampText(error, 300), rows, id);
    },
    writeFacts(sourceId, facts) {
      let written = 0;
      db.exec('BEGIN');
      try {
        deleteFacts.run(sourceId);
        for (const fact of facts) {
          insertFact.run(
            sourceId,
            fact.entityKey,
            clampText(fact.entityName, 300),
            clampText(fact.city, 160),
            fact.metric,
            Number.isFinite(fact.value) ? fact.value : null,
            clampText(fact.unit, 40),
            fact.at || now(),
            fact.raw ? JSON.stringify(fact.raw).slice(0, 2000) : null,
          );
          written += 1;
        }
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
      return written;
    },
    factsFor(entityKey) {
      return factsForEntity.all(normalizeEntityKey(entityKey)).map((row) => ({
        sourceId: row.source_id,
        metric: row.metric,
        value: row.value,
        unit: row.unit,
        at: row.at,
      }));
    },
    factsPage(sourceId, limit = 20) {
      return factsForSource.all(sourceId, Math.max(1, Math.min(200, limit)));
    },
    summary() {
      return factsSummary.all();
    },
  };
}

/**
 * Read a declared source once. Read-only by construction: a SQLite source is
 * opened read-only and its statement must be a single SELECT; an HTTP source is
 * a GET whose token comes from an environment variable, never from the row.
 *
 * @param {{kind: string, config: object}} source
 * @param {{env?: Record<string, string|undefined>}} [options]
 */
export async function readSource(source, { env = process.env } = {}) {
  if (source.kind === 'sqlite') {
    const file = String(source.config.path || '');
    if (!file) throw new Error('config.path est requis');
    const absolute = isAbsolute(file) ? file : resolve(file);
    const query = String(source.config.query || '');
    if (!/^\s*select\b/i.test(query))
      throw Object.assign(new Error('La requête doit être un SELECT'), {
        code: 'BAD_QUERY',
      });
    if (query.includes(';') && query.replace(/;\s*$/, '').includes(';'))
      throw Object.assign(new Error('Une seule instruction est autorisée'), {
        code: 'BAD_QUERY',
      });
    let db;
    try {
      db = new DatabaseSync(absolute, { readOnly: true });
    } catch {
      db = new DatabaseSync(absolute);
    }
    try {
      return db.prepare(query.replace(/;\s*$/, '')).all().slice(0, 20_000);
    } finally {
      db.close();
    }
  }
  if (source.kind === 'http') {
    const url = String(source.config.url || '');
    if (!/^https?:\/\//i.test(url))
      throw Object.assign(new Error('config.url doit être une URL http(s)'), {
        code: 'BAD_URL',
      });
    const headers = { Accept: 'application/json' };
    const tokenEnv = source.config.tokenEnv;
    const token = tokenEnv ? env[tokenEnv] : null;
    if (token) headers.Authorization = `Bearer ${token}`;
    const response = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const payload = await response.json();
    const rows = Array.isArray(payload)
      ? payload
      : Array.isArray(payload?.rows)
        ? payload.rows
        : Array.isArray(payload?.data)
          ? payload.data
          : null;
    if (!rows)
      throw new Error(
        'La réponse doit être un tableau JSON (ou {rows|data: []})',
      );
    return rows.slice(0, 20_000);
  }
  throw Object.assign(new Error(`Type de source inconnu: ${source.kind}`), {
    code: 'BAD_KIND',
  });
}

/**
 * Turn raw rows into per-entity facts using the declared mapping.
 * `{ name: 'raison_sociale', city: 'ville', metrics: { headcount: 'effectif' } }`
 */
export function factsFromRows(rows, mapping) {
  const facts = [];
  const unmatched = [];
  for (const row of Array.isArray(rows) ? rows : []) {
    const name = row?.[mapping.name];
    if (!name) {
      unmatched.push(row);
      continue;
    }
    const entityKey = normalizeEntityKey(mapping.key ? row[mapping.key] : name);
    const metrics = mapping.metrics || {};
    let produced = 0;
    for (const [metric, column] of Object.entries(metrics)) {
      const rawValue =
        typeof column === 'string' ? row[column] : row[column?.field];
      const value = Number(rawValue);
      if (!Number.isFinite(value)) continue;
      facts.push({
        entityKey,
        entityName: String(name),
        city: mapping.city ? row[mapping.city] || null : null,
        metric,
        value,
        unit: typeof column === 'object' ? column.unit || null : null,
        raw: row,
      });
      produced += 1;
    }
    if (!produced) unmatched.push(row);
  }
  return { facts, unmatched };
}
