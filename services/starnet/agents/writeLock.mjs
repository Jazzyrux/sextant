/**
 * One writer per SQLite file.
 *
 * SQLite allows a single writer: two importers on the same file do not go
 * faster, one of them loses every row it cannot lock (a full SIRENE run lost
 * 950 000 lines without a single error). WAL lets the hub and the agents keep
 * *reading* during an import; this lock serialises the *writing*.
 *
 * The lock is a JSON file next to the database with the owner's pid, host and
 * heartbeat. It is released in a `finally`, refreshed while a long import runs,
 * and can be stolen when its owner is dead or its heartbeat is older than the
 * TTL — a crashed import must not block the next one forever.
 */

import {
  closeSync,
  mkdirSync,
  openSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import { hostname } from 'node:os';
import { dirname } from 'node:path';

export const DEFAULT_LOCK_TTL_MS = 6 * 3600_000;

/** Thrown when somebody else holds the lock: callers surface it, never retry silently. */
export class ImportLockedError extends Error {
  constructor(holder, { path = null, ageMs = null } = {}) {
    const who = holder?.pid ? `pid ${holder.pid}` : 'un import inconnu';
    const minutes = Number.isFinite(ageMs) ? `, ${Math.round(ageMs / 60000)} min` : '';
    super(
      `Un import tient déjà le verrou (${who}${minutes}, ${holder?.label || 'sans libellé'}). ` +
        'Un seul écrivain par base SQLite : relance quand il aura fini, ou supprime le verrou s’il est mort.'
    );
    this.name = 'ImportLockedError';
    this.holder = holder;
    this.lockPath = path;
  }
}

export const writeLockPath = (dbFile) => `${dbFile}.import.lock`;

/** Is a pid still running? EPERM means it exists but belongs to another user. */
function pidAlive(pid) {
  const value = Number(pid);
  if (!Number.isFinite(value) || value <= 0) return false;
  try {
    process.kill(value, 0);
    return true;
  } catch (error) {
    return error?.code === 'EPERM';
  }
}

/** The current holder as written on disk, or `null` when nothing parses. */
export function readWriteLock(path) {
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function writeHolder(path, info) {
  const fd = openSync(path, 'wx');
  try {
    writeSync(fd, `${JSON.stringify(info, null, 2)}\n`);
  } finally {
    closeSync(fd);
  }
}

/**
 * Take the write lock for `dbFile`.
 *
 * @param {{dbFile?: string, path?: string, label?: string, ttlMs?: number,
 *   now?: () => number, pid?: number, host?: string, force?: boolean}} [options]
 * @returns {{path: string, info: object, refresh: () => boolean,
 *   release: () => boolean, ageMs: () => number}}
 */
export function acquireWriteLock({
  dbFile = null,
  path = dbFile ? writeLockPath(dbFile) : null,
  label = 'import',
  ttlMs = DEFAULT_LOCK_TTL_MS,
  now = Date.now,
  pid = process.pid,
  host = hostname(),
  force = false,
} = {}) {
  if (!path) throw new Error('acquireWriteLock: un fichier de base ou un chemin est requis.');
  mkdirSync(dirname(path), { recursive: true });
  const info = { pid, host, at: now(), label, db: dbFile };

  const handle = {
    path,
    info,
    refresh() {
      const holder = readWriteLock(path);
      if (!holder || Number(holder.pid) !== pid || holder.host !== host) return false;
      handle.info = { ...holder, at: now() };
      // The file is ours, so a plain rewrite cannot race a `wx` create.
      writeFileSync(path, `${JSON.stringify(handle.info, null, 2)}\n`);
      return true;
    },
    release() {
      const holder = readWriteLock(path);
      if (holder && Number(holder.pid) === pid && holder.host === host) {
        try {
          unlinkSync(path);
        } catch {
          return false;
        }
        return true;
      }
      return false;
    },
    ageMs() {
      const holder = readWriteLock(path) || handle.info;
      return Math.max(0, now() - Number(holder.at || 0));
    },
  };

  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      writeHolder(path, info);
      return handle;
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error;
      const holder = readWriteLock(path);
      const age = now() - Number(holder?.at || 0);
      const ours = holder && Number(holder.pid) === pid && holder.host === host;
      if (ours) {
        // Same pid and host: the file is ours, refresh its label and heartbeat.
        writeFileSync(path, `${JSON.stringify(info, null, 2)}\n`);
        return handle;
      }
      if (!force && holder && pidAlive(holder.pid) && age < ttlMs)
        throw new ImportLockedError(holder, { path, ageMs: age });
      // Dead owner, expired heartbeat or an unreadable file: take it over.
      try {
        unlinkSync(path);
      } catch {
        /* another process stole it between the read and the unlink */
      }
    }
  }
  throw new ImportLockedError(readWriteLock(path), { path });
}

/**
 * The same "one writer" rule when the book lives in PostgreSQL.
 * A session advisory lock is held for the whole import: a second process gets
 * `false` immediately instead of interleaving its batches.
 *
 * @param {{url: string, label?: string, key?: number}} options
 * @param {() => Promise<any>} task
 */
export async function acquirePostgresWriteLock({ url, label = 'import', key } = {}) {
  if (!url) throw new Error('acquirePostgresWriteLock: une URL PostgreSQL est requise.');
  const { createHash } = await import('node:crypto');
  const lockKey =
    Number(key) || createHash('sha256').update(`sextant:${label}`).digest().readInt32BE(0);
  const { default: pg } = await import('pg');
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const acquired = await client.query('SELECT pg_try_advisory_lock($1) AS ok', [lockKey]);
    if (!acquired.rows?.[0]?.ok)
      throw new ImportLockedError(
        { label: 'un autre import PostgreSQL', pid: null },
        { path: 'pg_advisory_lock' },
      );
  } catch (error) {
    await client.end().catch(() => {});
    throw error;
  }
  return async function release() {
    await client.query('SELECT pg_advisory_unlock($1)', [lockKey]).catch(() => {});
    await client.end().catch(() => {});
  };
}

export async function withPostgresWriteLock({ url, label = 'import', key }, task) {
  const release = await acquirePostgresWriteLock({ url, label, key });
  try {
    return await task();
  } finally {
    await release();
  }
}

/**
 * Run `task` while holding the lock, refreshing the heartbeat so a long import
 * never looks abandoned. The lock is released even when the task throws.
 */
export async function withWriteLock(options, task) {
  const lock = acquireWriteLock(options);
  const ttl = options?.ttlMs ?? DEFAULT_LOCK_TTL_MS;
  const timer = setInterval(() => lock.refresh(), Math.max(1000, ttl / 4));
  timer.unref?.();
  try {
    return await task(lock);
  } finally {
    clearInterval(timer);
    lock.release();
  }
}
