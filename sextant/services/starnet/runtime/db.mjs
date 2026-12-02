/**
 * The control plane.
 *
 * One SQLite file holds the scheduler's truth: harnesses, teams, their shift
 * windows, queued jobs, leases and run receipts. The data plane (the business
 * book, the atlas layers) stays where it already is; putting a 13 M-row table
 * and a 176 MB spatial database into the scheduler file would make every
 * startup slower and every backup wider without buying a single scheduling
 * guarantee.
 *
 * The store exposes only parameterized statements. A job is claimed inside a
 * `BEGIN IMMEDIATE` transaction, so two workers cannot both own the same row.
 */

import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { normalizeShift } from './shift.mjs';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS harnesses (
  id              TEXT PRIMARY KEY,
  label           TEXT NOT NULL,
  kind            TEXT NOT NULL DEFAULT 'command',
  config          TEXT NOT NULL DEFAULT '{}',
  max_concurrency INTEGER NOT NULL DEFAULT 1,
  enabled         INTEGER NOT NULL DEFAULT 1,
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS teams (
  id              TEXT PRIMARY KEY,
  label           TEXT NOT NULL,
  harness_id      TEXT NOT NULL REFERENCES harnesses (id),
  max_concurrency INTEGER NOT NULL DEFAULT 1,
  paused          INTEGER NOT NULL DEFAULT 0,
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS teams_harness ON teams (harness_id);

CREATE TABLE IF NOT EXISTS shifts (
  id         TEXT PRIMARY KEY,
  team_id    TEXT NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
  days       TEXT NOT NULL,
  start_at   INTEGER NOT NULL,
  end_at     INTEGER NOT NULL,
  time_zone  TEXT NOT NULL DEFAULT 'UTC'
);
CREATE INDEX IF NOT EXISTS shifts_team ON shifts (team_id);

CREATE TABLE IF NOT EXISTS jobs (
  id           TEXT PRIMARY KEY,
  team_id      TEXT NOT NULL REFERENCES teams (id),
  kind         TEXT NOT NULL DEFAULT 'run',
  payload      TEXT NOT NULL DEFAULT '{}',
  priority     INTEGER NOT NULL DEFAULT 0,
  status       TEXT NOT NULL DEFAULT 'queued',
  run_at       INTEGER NOT NULL,
  attempts     INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 1,
  lease_owner  TEXT,
  lease_until  INTEGER,
  last_error   TEXT,
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS jobs_due ON jobs (status, run_at, priority DESC);
CREATE INDEX IF NOT EXISTS jobs_team ON jobs (team_id, status);

CREATE TABLE IF NOT EXISTS runs (
  id          TEXT PRIMARY KEY,
  job_id      TEXT NOT NULL REFERENCES jobs (id),
  team_id     TEXT NOT NULL,
  harness_id  TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'running',
  started_at  INTEGER NOT NULL,
  ended_at    INTEGER,
  lease_until INTEGER NOT NULL,
  exit_code   INTEGER,
  output      TEXT,
  error       TEXT
);
CREATE INDEX IF NOT EXISTS runs_live ON runs (status, lease_until);
CREATE INDEX IF NOT EXISTS runs_started ON runs (started_at DESC);

CREATE TABLE IF NOT EXISTS events (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  at     INTEGER NOT NULL,
  kind   TEXT NOT NULL,
  entity TEXT,
  detail TEXT
);
CREATE INDEX IF NOT EXISTS events_at ON events (at DESC);
`;

const JOB_STATUSES = new Set(['queued', 'running', 'done', 'failed', 'cancelled']);

function parseJson(value, fallback) {
  if (value === null || value === undefined || value === '') return fallback;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(String(value));
  } catch {
    return fallback;
  }
}

function asText(value, max = 200) {
  if (value === null || value === undefined) return '';
  return String(value).trim().slice(0, max);
}

function asInteger(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.round(number) : fallback;
}

function rowShift(row) {
  return {
    id: row.id,
    days: parseJson(row.days, [1, 2, 3, 4, 5, 6, 7]),
    start: row.start_at,
    end: row.end_at,
    timeZone: row.time_zone,
  };
}

function rowJob(row) {
  return {
    ...row,
    payload: parseJson(row.payload, {}),
  };
}

export class RuntimeStore {
  constructor(db, file) {
    this.db = db;
    this.file = file;
  }

  close() {
    this.db.close();
  }

  /** Insert or update one harness definition. */
  upsertHarness({
    id,
    label = id,
    kind = 'command',
    config = {},
    maxConcurrency = 1,
    enabled = true,
  } = {}) {
    if (!asText(id)) throw new TypeError('A harness needs an id');
    if (!['command', 'http', 'builtin'].includes(kind))
      throw new TypeError(`Unknown harness kind: ${kind}`);
    const at = Date.now();
    this.db
      .prepare(
        `INSERT INTO harnesses (id, label, kind, config, max_concurrency, enabled, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET
           label = excluded.label,
           kind = excluded.kind,
           config = excluded.config,
           max_concurrency = excluded.max_concurrency,
           enabled = excluded.enabled,
           updated_at = excluded.updated_at`,
      )
      .run(
        asText(id, 120),
        asText(label, 200) || asText(id, 120),
        kind,
        JSON.stringify(config || {}),
        Math.max(1, asInteger(maxConcurrency, 1)),
        enabled ? 1 : 0,
        at,
        at,
      );
  }

  /** Insert or update one team and replace its shift windows. */
  upsertTeam({
    id,
    label = id,
    harnessId,
    maxConcurrency = 1,
    paused = null,
    shifts = [],
  } = {}) {
    if (!asText(id)) throw new TypeError('A team needs an id');
    if (!asText(harnessId)) throw new TypeError('A team needs a harnessId');
    const at = Date.now();
    // Seeding definitions must not silently resume a team the owner paused.
    const existing = this.db.prepare('SELECT paused FROM teams WHERE id = ?').get(asText(id, 120));
    const pausedValue = paused === null || paused === undefined ? (existing?.paused ?? 0) : paused ? 1 : 0;
    this.db
      .prepare(
        `INSERT INTO teams (id, label, harness_id, max_concurrency, paused, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET
           label = excluded.label,
           harness_id = excluded.harness_id,
           max_concurrency = excluded.max_concurrency,
           paused = excluded.paused,
           updated_at = excluded.updated_at`,
      )
      .run(
        asText(id, 120),
        asText(label, 200) || asText(id, 120),
        asText(harnessId, 120),
        Math.max(1, asInteger(maxConcurrency, 1)),
        pausedValue,
        at,
        at,
      );
    this.db.prepare('DELETE FROM shifts WHERE team_id = ?').run(asText(id, 120));
    const insert = this.db.prepare(
      `INSERT INTO shifts (id, team_id, days, start_at, end_at, time_zone)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    for (const raw of Array.isArray(shifts) ? shifts : []) {
      const shift = normalizeShift(raw);
      insert.run(
        `shift_${randomUUID()}`,
        asText(id, 120),
        JSON.stringify(shift.days),
        shift.start,
        shift.end,
        shift.timeZone,
      );
    }
  }

  harnesses() {
    return this.db
      .prepare('SELECT * FROM harnesses ORDER BY id')
      .all()
      .map((row) => ({ ...row, config: parseJson(row.config, {}), enabled: row.enabled === 1 }));
  }

  teams() {
    const shiftStatement = this.db.prepare(
      'SELECT * FROM shifts WHERE team_id = ? ORDER BY start_at, id',
    );
    return this.db
      .prepare('SELECT * FROM teams ORDER BY id')
      .all()
      .map((row) => ({
        ...row,
        paused: row.paused === 1,
        shifts: shiftStatement.all(row.id).map(rowShift),
      }));
  }

  /** Queue one unit of work. `runAt` is an epoch millisecond. */
  enqueue({
    teamId,
    kind = 'run',
    payload = {},
    priority = 0,
    runAt = Date.now(),
    maxAttempts = 1,
    id = null,
  } = {}) {
    if (!asText(teamId)) throw new TypeError('A job needs a teamId');
    const team = this.db.prepare('SELECT id FROM teams WHERE id = ?').get(asText(teamId, 120));
    if (!team) throw new Error(`Unknown team: ${teamId}`);
    const jobId = asText(id, 120) || `job_${randomUUID()}`;
    const at = Date.now();
    this.db
      .prepare(
        `INSERT INTO jobs (
           id, team_id, kind, payload, priority, status, run_at,
           attempts, max_attempts, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, 'queued', ?, 0, ?, ?, ?)`,
      )
      .run(
        jobId,
        asText(teamId, 120),
        asText(kind, 80) || 'run',
        JSON.stringify(payload || {}),
        asInteger(priority, 0),
        Math.max(0, asInteger(runAt, Date.now())),
        Math.max(1, asInteger(maxAttempts, 1)),
        at,
        at,
      );
    this.event('enqueue', jobId, `${teamId} · ${kind}`);
    return jobId;
  }

  job(id) {
    const row = this.db.prepare('SELECT * FROM jobs WHERE id = ?').get(String(id));
    return row ? rowJob(row) : null;
  }

  /**
   * Recover jobs whose worker disappeared before finishing.
   *
   * A stale lease is not a failure of the work: the job goes back to the queue
   * while it has attempts left, and the orphaned run keeps the evidence.
   */
  recoverExpired(now = Date.now()) {
    const expired = this.db
      .prepare(
        `SELECT r.id AS run_id, r.job_id, j.attempts, j.max_attempts
         FROM runs r
         JOIN jobs j ON j.id = r.job_id
         WHERE r.status = 'running' AND r.lease_until < ?`,
      )
      .all(now);
    if (!expired.length) return 0;
    const failRun = this.db.prepare(
      "UPDATE runs SET status = 'failed', ended_at = ?, error = COALESCE(error, 'lease expirée') WHERE id = ?",
    );
    const requeue = this.db.prepare(
      `UPDATE jobs SET status = 'queued', lease_owner = NULL, lease_until = NULL,
         last_error = COALESCE(last_error, 'lease expirée'), updated_at = ?
       WHERE id = ?`,
    );
    const terminal = this.db.prepare(
      `UPDATE jobs SET status = 'failed', lease_owner = NULL, lease_until = NULL,
         last_error = COALESCE(last_error, 'lease expirée'), updated_at = ?
       WHERE id = ?`,
    );
    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const row of expired) {
        failRun.run(now, row.run_id);
        if (Number(row.attempts) < Number(row.max_attempts)) requeue.run(now, row.job_id);
        else terminal.run(now, row.job_id);
      }
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
    this.event('lease-expired', null, `${expired.length} run(s) repris`);
    return expired.length;
  }

  /**
   * Claim up to `limit` due jobs.
   *
   * `eligible(teamId, at)` is where shift windows live: the store never guesses
   * whether a team is on duty. Concurrency is counted from live run rows, not
   * process memory, so a second worker respects the same cap.
   */
  claim({
    owner = `runtime_${process.pid}`,
    now = Date.now(),
    leaseMs = 60_000,
    limit = 1,
    eligible = () => true,
  } = {}) {
    this.recoverExpired(now);
    const wanted = Math.max(1, asInteger(limit, 1));
    // Filter by team before ordering. Otherwise a closed shift with a large
    // backlog can fill the whole candidate window and starve an open team.
    const dueTeams = this.db
      .prepare("SELECT DISTINCT team_id FROM jobs WHERE status = 'queued' AND run_at <= ?")
      .all(now)
      .map((row) => row.team_id)
      .filter((teamId) => eligible(teamId, now));
    if (!dueTeams.length) return [];
    const placeholders = dueTeams.map(() => '?').join(',');
    const rows = this.db
      .prepare(
        `SELECT j.*, t.harness_id, t.max_concurrency AS team_max, t.paused,
                h.kind AS harness_kind, h.config AS harness_config,
                h.max_concurrency AS harness_max, h.enabled AS harness_enabled
         FROM jobs j
         JOIN teams t ON t.id = j.team_id
         JOIN harnesses h ON h.id = t.harness_id
         WHERE j.status = 'queued'
           AND j.run_at <= ?
           AND t.paused = 0
           AND h.enabled = 1
           AND j.team_id IN (${placeholders})
         ORDER BY j.priority DESC, j.run_at ASC, j.created_at ASC
         LIMIT ?`,
      )
      .all(now, ...dueTeams, Math.max(wanted * 20, 50));

    if (!rows.length) return [];

    const teamCounts = new Map(
      this.db
        .prepare(
          "SELECT team_id, COUNT(*) AS total FROM runs WHERE status = 'running' AND lease_until > ? GROUP BY team_id",
        )
        .all(now)
        .map((row) => [row.team_id, Number(row.total) || 0]),
    );
    const harnessCounts = new Map(
      this.db
        .prepare(
          "SELECT harness_id, COUNT(*) AS total FROM runs WHERE status = 'running' AND lease_until > ? GROUP BY harness_id",
        )
        .all(now)
        .map((row) => [row.harness_id, Number(row.total) || 0]),
    );

    const chosen = [];
    const claimJob = this.db.prepare(
      `UPDATE jobs SET status = 'running', lease_owner = ?, lease_until = ?,
         attempts = attempts + 1, updated_at = ?
       WHERE id = ? AND status = 'queued'`,
    );
    const insertRun = this.db.prepare(
      `INSERT INTO runs (id, job_id, team_id, harness_id, status, started_at, lease_until)
       VALUES (?, ?, ?, ?, 'running', ?, ?)`,
    );

    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const row of rows) {
        if (chosen.length >= wanted) break;
        if (!eligible(row.team_id, now)) continue;
        if ((teamCounts.get(row.team_id) || 0) >= Number(row.team_max || 1)) continue;
        if ((harnessCounts.get(row.harness_id) || 0) >= Number(row.harness_max || 1)) continue;
        const runId = `run_${randomUUID()}`;
        const updated = claimJob.run(owner, now + leaseMs, now, row.id);
        if (!updated.changes) continue;
        insertRun.run(runId, row.id, row.team_id, row.harness_id, now, now + leaseMs);
        teamCounts.set(row.team_id, (teamCounts.get(row.team_id) || 0) + 1);
        harnessCounts.set(row.harness_id, (harnessCounts.get(row.harness_id) || 0) + 1);
        chosen.push({
          ...rowJob(row),
          runId,
          leaseUntil: now + leaseMs,
          harness: {
            id: row.harness_id,
            kind: row.harness_kind,
            config: parseJson(row.harness_config, {}),
            maxConcurrency: Number(row.harness_max) || 1,
          },
        });
      }
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
    return chosen;
  }

  /**
   * Close one run. A transient failure is requeued with exponential backoff;
   * only an exhausted job becomes `failed`.
   */
  finish({
    jobId,
    runId,
    ok = true,
    output = null,
    error = null,
    exitCode = null,
    retryBaseMs = 30_000,
    retryMaxMs = 15 * 60_000,
  } = {}) {
    const job = this.job(jobId);
    if (!job) throw new Error(`Unknown job: ${jobId}`);
    const at = Date.now();
    const retryable = !ok && Number(job.attempts) < Number(job.max_attempts);
    const delay = Math.min(
      Math.max(1000, asInteger(retryBaseMs, 30_000)) * 2 ** Math.max(0, Number(job.attempts) - 1),
      Math.max(1000, asInteger(retryMaxMs, 900_000)),
    );

    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .prepare(
          `UPDATE runs SET status = ?, ended_at = ?, exit_code = ?, output = ?, error = ?
           WHERE id = ?`,
        )
        .run(
          ok ? 'succeeded' : 'failed',
          at,
          exitCode === null || exitCode === undefined ? null : asInteger(exitCode),
          output === null || output === undefined ? null : String(output).slice(-12_000),
          error === null || error === undefined ? null : String(error).slice(0, 2000),
          String(runId),
        );
      if (ok) {
        this.db
          .prepare(
            `UPDATE jobs SET status = 'done', lease_owner = NULL, lease_until = NULL,
               last_error = NULL, updated_at = ? WHERE id = ?`,
          )
          .run(at, String(jobId));
      } else if (retryable) {
        this.db
          .prepare(
            `UPDATE jobs SET status = 'queued', lease_owner = NULL, lease_until = NULL,
               run_at = ?, last_error = ?, updated_at = ? WHERE id = ?`,
          )
          .run(
            at + delay,
            String(error || 'run échoué').slice(0, 2000),
            at,
            String(jobId),
          );
      } else {
        this.db
          .prepare(
            `UPDATE jobs SET status = 'failed', lease_owner = NULL, lease_until = NULL,
               last_error = ?, updated_at = ? WHERE id = ?`,
          )
          .run(String(error || 'run échoué').slice(0, 2000), at, String(jobId));
      }
      this.db.exec('COMMIT');
    } catch (failure) {
      this.db.exec('ROLLBACK');
      throw failure;
    }

    this.event(
      ok ? 'run-done' : retryable ? 'run-retry' : 'run-failed',
      jobId,
      `${job.team_id} · ${String(error || 'ok').slice(0, 300)}`,
    );
    return { job: this.job(jobId), retryInMs: retryable ? delay : null };
  }

  pauseTeam(teamId, paused = true) {
    const result = this.db
      .prepare('UPDATE teams SET paused = ?, updated_at = ? WHERE id = ?')
      .run(paused ? 1 : 0, Date.now(), String(teamId));
    if (!result.changes) throw new Error(`Unknown team: ${teamId}`);
    this.event(paused ? 'team-pause' : 'team-resume', String(teamId), null);
  }

  event(kind, entity, detail) {
    this.db
      .prepare('INSERT INTO events (at, kind, entity, detail) VALUES (?, ?, ?, ?)')
      .run(Date.now(), String(kind), entity ? String(entity) : null, detail ? String(detail) : null);
  }

  events(limit = 20) {
    return this.db
      .prepare('SELECT * FROM events ORDER BY id DESC LIMIT ?')
      .all(Math.max(1, Math.min(asInteger(limit, 20), 200)));
  }

  runs(limit = 20) {
    return this.db
      .prepare(
        `SELECT r.*, j.kind AS job_kind
         FROM runs r JOIN jobs j ON j.id = r.job_id
         ORDER BY r.started_at DESC LIMIT ?`,
      )
      .all(Math.max(1, Math.min(asInteger(limit, 20), 200)));
  }

  /** Compact operational read model; every count is indexed, no table scan. */
  status() {
    const jobCounts = Object.fromEntries(
      this.db
        .prepare('SELECT status, COUNT(*) AS total FROM jobs GROUP BY status')
        .all()
        .map((row) => [row.status, Number(row.total) || 0]),
    );
    const running = this.db
      .prepare(
        `SELECT r.id AS run_id, r.job_id, r.team_id, r.harness_id, r.started_at,
                j.kind AS job_kind
         FROM runs r JOIN jobs j ON j.id = r.job_id
         WHERE r.status = 'running' ORDER BY r.started_at ASC`,
      )
      .all();
    const next = this.db
      .prepare(
        `SELECT j.id, j.team_id, j.kind, j.run_at, j.priority, j.attempts, j.max_attempts
         FROM jobs j WHERE j.status = 'queued' ORDER BY j.run_at ASC, j.priority DESC LIMIT 1`,
      )
      .get();
    return {
      jobs: jobCounts,
      queued: jobCounts.queued || 0,
      running: running.length,
      runningRuns: running,
      nextQueuedAt: next?.run_at ? new Date(next.run_at).toISOString() : null,
      nextJob: next || null,
      teams: this.teams().map((team) => ({
        id: team.id,
        label: team.label,
        harnessId: team.harness_id,
        maxConcurrency: team.max_concurrency,
        paused: team.paused,
        running: running.filter((run) => run.team_id === team.id).length,
        shifts: team.shifts,
      })),
      harnesses: this.harnesses().map((harness) => ({
        id: harness.id,
        label: harness.label,
        kind: harness.kind,
        maxConcurrency: harness.max_concurrency,
        enabled: harness.enabled,
        running: running.filter((run) => run.harness_id === harness.id).length,
      })),
      recentRuns: this.runs(8),
      events: this.events(8),
    };
  }
}

/**
 * @param {{file?: string, readOnly?: boolean}} [options]
 */
export function openRuntimeDb({ file = process.env.GEV_RUNTIME_DB || '.gev/runtime/runtime.sqlite', readOnly = false } = {}) {
  const target = file === ':memory:' ? file : resolve(file);
  if (target !== ':memory:' && !readOnly) mkdirSync(dirname(target), { recursive: true });
  const db = new DatabaseSync(target, readOnly ? { readOnly: true } : {});
  db.exec('PRAGMA busy_timeout = 5000');
  if (!readOnly) {
    db.exec('PRAGMA journal_mode = WAL');
    db.exec('PRAGMA foreign_keys = ON');
    db.exec(SCHEMA);
  }
  return new RuntimeStore(db, target);
}

export { JOB_STATUSES };
