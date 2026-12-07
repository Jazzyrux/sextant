/**
 * Per-country counts of the book, computed once and kept on disk.
 *
 * `GROUP BY country` over 29 million rows takes about fifty seconds on the
 * machine the book grew on. The status routes asked for it at every start,
 * which left the API mute for two minutes after a promotion. A panel does not
 * need the count to the second: the query runs once, is written to
 * `.gev/country-rollup.json`, and is reused for ten minutes.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

export const ROLLUP_FILE = '.gev/country-rollup.json';
const TTL_MS = 10 * 60_000;

let memory = null;

function sameStore(payload, storePath) {
  if (!storePath) return false;
  return !payload?.store || payload.store === storePath;
}

export function readCountryRollup({
  storePath = null,
  file = ROLLUP_FILE,
  ttlMs = TTL_MS,
  now = Date.now(),
} = {}) {
  if (!storePath) return null;
  if (
    memory &&
    memory.file === file &&
    sameStore(memory, storePath) &&
    now - memory.at < ttlMs
  )
    return memory.rows;
  if (!existsSync(file)) return null;
  try {
    const payload = JSON.parse(readFileSync(file, 'utf8'));
    if (!payload?.at || !Array.isArray(payload.rows)) return null;
    if (!sameStore(payload, storePath)) return null;
    if (now - payload.at > ttlMs) return null;
    memory = {
      at: payload.at,
      rows: payload.rows,
      file,
      store: payload.store,
    };
    return payload.rows;
  } catch {
    return null;
  }
}

export function writeCountryRollup(
  rows,
  { storePath = null, file = ROLLUP_FILE, now = Date.now() } = {},
) {
  if (!storePath) return rows;
  memory = { at: now, rows, file, store: storePath };
  try {
    mkdirSync(dirname(resolve(file)), { recursive: true });
    writeFileSync(
      file,
      `${JSON.stringify({ at: now, store: storePath, rows })}\n`,
      'utf8',
    );
  } catch {
    // A read-only workspace still serves the in-memory copy.
  }
  return rows;
}

/** Rows: `{ country, book, located, enriched, pending, quantitative, qualitative }`. */
export function countryRollup(store, options = {}) {
  const storePath = store?.path || null;
  const cached = readCountryRollup({ ...options, storePath });
  if (cached) return cached;
  if (!store?.query) return [];
  const rows = store.query(
    `SELECT country,
            COUNT(*) AS book,
            SUM(CASE WHEN lat IS NOT NULL AND lon IS NOT NULL THEN 1 ELSE 0 END) AS located,
            SUM(CASE WHEN enrich_state = 'enriched' THEN 1 ELSE 0 END) AS enriched,
            SUM(CASE WHEN enrich_state = 'pending' THEN 1 ELSE 0 END) AS pending,
            SUM(CASE WHEN employees IS NOT NULL OR revenue IS NOT NULL THEN 1 ELSE 0 END) AS quantitative,
            SUM(CASE WHEN description IS NOT NULL OR products IS NOT NULL OR services IS NOT NULL OR director IS NOT NULL THEN 1 ELSE 0 END) AS qualitative
     FROM companies
     WHERE country IS NOT NULL AND country <> ''
     GROUP BY country`,
  );
  return writeCountryRollup(rows, { ...options, storePath });
}
