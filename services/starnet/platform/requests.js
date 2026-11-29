import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * "Demandes d'ajouts": the durable queue of capabilities someone wants next —
 * a layer, a connector, a skill, a registry or a whole commercial use case.
 *
 * It exists because the product is expected to grow by request: a customer or
 * an operator asks for a dataset, the request is triaged, planned, built and
 * marked shipped, and the same table becomes the record of what the platform
 * offers and why. Voting is one integer per request, not a user table: the
 * platform has no accounts, and pretending to measure unique demand would be
 * inventing data.
 */

export const REQUEST_STATUSES = Object.freeze([
  'new',
  'triaged',
  'planned',
  'building',
  'shipped',
  'declined',
]);

export const REQUEST_KINDS = Object.freeze([
  'layer',
  'connector',
  'agent',
  'skill',
  'use-case',
  'registry',
  'other',
]);

const TRANSITIONS = Object.freeze({
  new: ['triaged', 'planned', 'declined'],
  triaged: ['planned', 'building', 'declined'],
  planned: ['building', 'declined'],
  building: ['shipped', 'declined'],
  shipped: [],
  declined: ['triaged'],
});

const SCHEMA = `
CREATE TABLE IF NOT EXISTS extension_requests (
  id         TEXT PRIMARY KEY,
  kind       TEXT NOT NULL,
  title      TEXT NOT NULL,
  detail     TEXT,
  requester  TEXT,
  use_case   TEXT,
  status     TEXT NOT NULL DEFAULT 'new',
  votes      INTEGER NOT NULL DEFAULT 1,
  note       TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS requests_status ON extension_requests (status, votes DESC);
`;

function text(value, max) {
  if (value === null || value === undefined) return null;
  const trimmed = String(value).trim();
  return trimmed ? trimmed.slice(0, max) : null;
}

function decode(row) {
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    detail: row.detail,
    requester: row.requester,
    useCase: row.use_case,
    status: row.status,
    votes: row.votes,
    note: row.note,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * @param {{file?: string, env?: object}} [options]
 */
export function openRequestStore({ file, env = process.env } = {}) {
  const requested = file || env.GEV_PLATFORM_DB || '.gev/platform.sqlite';
  const path = requested === ':memory:' ? requested : resolve(requested);
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA busy_timeout = 4000');
  db.exec(SCHEMA);

  const insert = db.prepare(`
    INSERT INTO extension_requests
      (id, kind, title, detail, requester, use_case, status, votes, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 'new', 1, ?, ?)
  `);
  const byId = db.prepare('SELECT * FROM extension_requests WHERE id = ?');

  return {
    path,
    close() {
      db.close();
    },
    create({
      kind = 'other',
      title,
      detail = null,
      requester = null,
      useCase = null,
    } = {}) {
      const name = text(title, 200);
      if (!name)
        throw Object.assign(new Error('Un titre est nécessaire'), {
          code: 'TITLE_REQUIRED',
        });
      if (!REQUEST_KINDS.includes(kind))
        throw Object.assign(new Error(`Type de demande inconnu: ${kind}`), {
          code: 'BAD_KIND',
        });
      const id = randomUUID();
      const timestamp = Date.now();
      insert.run(
        id,
        kind,
        name,
        text(detail, 4000),
        text(requester, 120),
        text(useCase, 120),
        timestamp,
        timestamp,
      );
      return decode(byId.get(id));
    },
    list({ status = null, kind = null, limit = 50 } = {}) {
      const clauses = [];
      const params = [];
      if (status) {
        clauses.push('status = ?');
        params.push(status);
      }
      if (kind) {
        clauses.push('kind = ?');
        params.push(kind);
      }
      const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
      const rows = db
        .prepare(
          `SELECT * FROM extension_requests ${where}
           ORDER BY CASE status WHEN 'building' THEN 0 WHEN 'planned' THEN 1
             WHEN 'triaged' THEN 2 WHEN 'new' THEN 3 WHEN 'shipped' THEN 4 ELSE 5 END,
             votes DESC, created_at DESC
           LIMIT ?`,
        )
        .all(...params, Math.max(1, Math.min(Number(limit) || 50, 500)));
      return rows.map(decode);
    },
    get(id) {
      const row = byId.get(String(id));
      return row ? decode(row) : null;
    },
    vote(id) {
      const result = db
        .prepare(
          'UPDATE extension_requests SET votes = votes + 1, updated_at = ? WHERE id = ?',
        )
        .run(Date.now(), String(id));
      return result.changes ? decode(byId.get(String(id))) : null;
    },
    /** Move a request along its pipeline; an illegal jump is refused, not clamped. */
    transition(id, status, note = null) {
      const row = byId.get(String(id));
      if (!row) return null;
      if (!REQUEST_STATUSES.includes(status))
        throw Object.assign(new Error(`Statut inconnu: ${status}`), {
          code: 'BAD_STATUS',
        });
      if (status === row.status) return decode(row);
      if (!TRANSITIONS[row.status]?.includes(status))
        throw Object.assign(
          new Error(`Transition refusée: ${row.status} → ${status}`),
          {
            code: 'BAD_TRANSITION',
            from: row.status,
            to: status,
          },
        );
      db.prepare(
        'UPDATE extension_requests SET status = ?, note = COALESCE(?, note), updated_at = ? WHERE id = ?',
      ).run(status, text(note, 2000), Date.now(), String(id));
      return decode(byId.get(String(id)));
    },
    stats() {
      const rows = db
        .prepare(
          'SELECT status, COUNT(*) AS total, SUM(votes) AS votes FROM extension_requests GROUP BY status',
        )
        .all();
      return rows.map((row) => ({
        status: row.status,
        total: row.total,
        votes: row.votes || 0,
      }));
    },
  };
}
