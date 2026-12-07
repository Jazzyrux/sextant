/**
 * Local SQL store for everything the agents download.
 *
 * The project has no hosted database, and a dataset downloaded once must not be
 * fetched again on every run: the registers are hundreds of megabytes and the
 * portals rate-limit. This file is the local answer — a SQLite database beside
 * the business book that records what was fetched (URL, ETag, Last-Modified,
 * size, sha256, path, status) and can keep HTTP JSON bodies for a TTL.
 *
 * It stores metadata, never a second copy of the archives: the payload stays in
 * `.gev/directories/<id>/` and the row points at it. `isReusable()` checks both
 * the freshness window and the file on disk, so a deleted archive is fetched
 * again instead of being reported as present.
 */

import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const DEFAULT_FILE = resolve('.gev/downloads.sqlite');

function defaultFile(file) {
  return resolve(file || process.env.GEV_DOWNLOAD_DB || DEFAULT_FILE);
}

export function openDownloadStore(file) {
  const path = defaultFile(file);
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec(`
    CREATE TABLE IF NOT EXISTS downloads (
      id TEXT PRIMARY KEY,
      url TEXT NOT NULL,
      etag TEXT,
      last_modified TEXT,
      content_type TEXT,
      bytes INTEGER,
      sha256 TEXT,
      path TEXT,
      status TEXT NOT NULL DEFAULT 'ok',
      error TEXT,
      fetched_at INTEGER NOT NULL,
      checked_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS http_cache (
      key TEXT PRIMARY KEY,
      url TEXT NOT NULL,
      status INTEGER NOT NULL,
      content_type TEXT,
      body BLOB,
      bytes INTEGER,
      fetched_at INTEGER NOT NULL,
      expires_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS http_cache_expiry ON http_cache(expires_at);
  `);

  const readOne = db.prepare('SELECT * FROM downloads WHERE id = ?');
  const readAll = db.prepare(
    'SELECT id, url, bytes, sha256, path, status, fetched_at FROM downloads ORDER BY bytes DESC',
  );
  const writeOne = db.prepare(`
    INSERT INTO downloads (id, url, etag, last_modified, content_type, bytes, sha256, path, status, error, fetched_at, checked_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      url = excluded.url,
      etag = excluded.etag,
      last_modified = excluded.last_modified,
      content_type = excluded.content_type,
      bytes = excluded.bytes,
      sha256 = excluded.sha256,
      path = excluded.path,
      status = excluded.status,
      error = excluded.error,
      fetched_at = excluded.fetched_at,
      checked_at = excluded.checked_at
  `);
  const touchOne = db.prepare(
    'UPDATE downloads SET checked_at = ? WHERE id = ?',
  );
  const countRows = db.prepare(
    'SELECT COUNT(*) AS total, COALESCE(SUM(bytes), 0) AS bytes FROM downloads WHERE status = ?',
  );
  const readCache = db.prepare('SELECT * FROM http_cache WHERE key = ?');
  const writeCache = db.prepare(`
    INSERT INTO http_cache (key, url, status, content_type, body, bytes, fetched_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET
      url = excluded.url,
      status = excluded.status,
      content_type = excluded.content_type,
      body = excluded.body,
      bytes = excluded.bytes,
      fetched_at = excluded.fetched_at,
      expires_at = excluded.expires_at
  `);
  const dropCache = db.prepare('DELETE FROM http_cache WHERE expires_at < ?');

  return {
    path,

    get(id) {
      return readOne.get(String(id)) || null;
    },

    list() {
      return readAll.all();
    },

    record({
      id,
      url,
      etag = null,
      lastModified = null,
      contentType = null,
      bytes = null,
      sha256 = null,
      path: file = null,
      status = 'ok',
      error = null,
    }) {
      const now = Date.now();
      writeOne.run(
        String(id),
        String(url),
        etag,
        lastModified,
        contentType,
        Number.isFinite(bytes) ? bytes : null,
        sha256,
        file,
        status,
        error,
        now,
        now,
      );
      return this.get(id);
    },

    /** A 304 or a skipped download: the row is still valid, just re-checked. */
    touch(id) {
      touchOne.run(Date.now(), String(id));
      return this.get(id);
    },

    stats() {
      const ok = countRows.get('ok') || { total: 0, bytes: 0 };
      return { path, files: Number(ok.total) || 0, bytes: Number(ok.bytes) || 0 };
    },

    /**
     * A JSON GET kept for `ttlMs`. The body lives in SQLite, so an agent that
     * restarts does not hit the network again for a registry listing it already
     * has; an expired row is fetched, replaced, and pruned.
     */
    async cachedJson(key, url, { ttlMs = 6 * 3600_000, fetchImpl, timeoutMs = 20_000 } = {}) {
      const now = Date.now();
      const row = readCache.get(String(key));
      if (row?.body && row.expires_at && row.expires_at > now) {
        try {
          return { ...JSON.parse(Buffer.from(row.body).toString('utf8')), cached: true };
        } catch {
          // A corrupt row is not an answer: fall through and fetch.
        }
      }
      const response = await (fetchImpl || fetch)(url, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
      const text = await response.text();
      const body = Buffer.from(text, 'utf8');
      writeCache.run(
        String(key),
        String(url),
        response.status,
        response.headers.get('content-type'),
        body,
        body.length,
        now,
        now + Math.max(0, Number(ttlMs) || 0),
      );
      dropCache.run(now);
      return { ...JSON.parse(text), cached: false };
    },

    close() {
      db.close();
    },
  };
}

/**
 * Can this download be used without asking the network?
 *
 * The row must be healthy, recent enough, and the file it points at must still
 * exist with the recorded size: a half-deleted archive is a new download.
 */
export function isReusable(record, { maxAgeMs = 7 * 86_400_000, now = Date.now() } = {}) {
  if (!record || record.status !== 'ok' || !record.path) return false;
  if (Number(record.bytes) > 0) {
    try {
      if (statSync(record.path).size !== Number(record.bytes)) return false;
    } catch {
      return false;
    }
  }
  return now - Number(record.fetched_at || 0) < maxAgeMs;
}
