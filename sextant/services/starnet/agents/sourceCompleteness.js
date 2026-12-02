/**
 * Completeness per source, measured — never assumed.
 *
 * The book (`.gev/business.sqlite`) used to hold a 50 000-row slice of eight
 * registers whose complete files sat in the census (`.gev/census.sqlite`)
 * beside it. Nothing in the product said so: a truncated source was
 * indistinguishable from a complete one. This module is the single place that
 * compares the two databases and records the verdict, so the API, the panel and
 * the coverage report all read the same numbers.
 *
 * `refreshCoverage` does the expensive counting once and writes the result to
 * `source_coverage`; `readCoverage` is the cheap read the HTTP route and the
 * panel use. The acquisition state (attempts, last error) comes from the army's
 * JSON, because a source that was never imported has no row in either database.
 */

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { BULK_DIRECTORIES } from './bulkDirectories.js';

const LABEL_BY_SOURCE = new Map(
  BULK_DIRECTORIES.map((entry) => [entry.id, entry.label]),
);
const COUNTRY_BY_SOURCE = new Map(
  BULK_DIRECTORIES.map((entry) => [entry.id, entry.country]),
);

const DEFAULT_BUSINESS = () =>
  process.env.GEV_BUSINESS_DB || '.gev/business.sqlite';
const DEFAULT_CENSUS = () => process.env.GEV_CENSUS_DB || '.gev/census.sqlite';
const DEFAULT_ACQUISITION = () =>
  process.env.GEV_ACQUISITION_STATE || '.gev/agents/country-acquisition.json';
const DEFAULT_CORPS = () =>
  process.env.GEV_CENSUS_CORPS_STATE || '.gev/agents/census-corps.json';

const COVERAGE_SCHEMA = `
CREATE TABLE IF NOT EXISTS source_coverage (
  source            TEXT PRIMARY KEY,
  total_in_census   INTEGER NOT NULL DEFAULT 0,
  promoted          INTEGER NOT NULL DEFAULT 0,
  located           INTEGER NOT NULL DEFAULT 0,
  first_seen        INTEGER,
  last_updated      INTEGER,
  computed_at       INTEGER NOT NULL
);
`;

function openReadOnly(file) {
  if (!existsSync(file)) return null;
  try {
    return new DatabaseSync(resolve(file), { readOnly: true });
  } catch {
    return null;
  }
}

/** The army's per-country state, flattened to product → attempts/error. */
export function readAcquisitionState({
  file = DEFAULT_ACQUISITION(),
  corpsFile = DEFAULT_CORPS(),
} = {}) {
  const path = resolve(file);
  if (!existsSync(path)) return {};
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return {};
  }
  const byProduct = {};
  for (const unit of Object.values(parsed?.countries || {})) {
    const census = unit?.census;
    const product = census?.productId;
    if (!product) continue;
    const previous = byProduct[product] || {
      attempts: 0,
      countries: [],
      lastError: null,
      status: null,
      lastAttemptAt: null,
    };
    byProduct[product] = {
      attempts: previous.attempts + (Number(census.attempts) || 0),
      countries: [...new Set([...previous.countries, unit.country])],
      // The most recent failure is the useful one; an older success does not
      // erase it, and a newer success clears it.
      lastError:
        Number(census.attempts) && census.lastError
          ? census.lastError
          : previous.lastError,
      status: census.status || previous.status,
      lastAttemptAt: Math.max(
        previous.lastAttemptAt || 0,
        Number(census.lastAttemptAt) || 0,
      ),
      // An import stopped at its cap reads the same as a complete register in
      // the counts. The cap is the only thing that tells them apart, so it is
      // carried here and never dropped.
      truncated: Boolean(census.truncated) || Boolean(previous.truncated),
      limit: Number(census.limit) || previous.limit || null,
    };
  }

  // The census corps records what each import actually read, and whether a cap
  // stopped it. That is the only place a capped import is written down; without
  // merging it, a 2-million-row slice counts as a complete register.
  const corpsPath = resolve(corpsFile);
  if (existsSync(corpsPath)) {
    try {
      const corps = JSON.parse(readFileSync(corpsPath, 'utf8'));
      for (const unit of Object.values(corps?.countries || {})) {
        for (const [product, state] of Object.entries(unit?.products || {})) {
          if (!state || typeof state !== 'object') continue;
          const entry = byProduct[product] || {
            attempts: 0,
            countries: [],
            lastError: null,
            status: null,
            lastAttemptAt: null,
          };
          byProduct[product] = {
            ...entry,
            countries: [...new Set([...entry.countries, unit.country])],
            truncated: Boolean(entry.truncated) || Boolean(state.truncated),
            limit: Number(state.limit) || entry.limit || null,
          };
        }
      }
    } catch {
      // A torn state file must not hide the counts that did parse.
    }
  }
  return byProduct;
}

/**
 * Count both databases once and persist the comparison. Slow (two full scans on
 * 28 M rows) and therefore never called by an HTTP request.
 */
export function refreshCoverage({
  businessPath = DEFAULT_BUSINESS(),
  censusPath = DEFAULT_CENSUS(),
  acquisitionPath = DEFAULT_ACQUISITION(),
} = {}) {
  const business = new DatabaseSync(resolve(businessPath));
  business.exec('PRAGMA busy_timeout = 30000');
  business.exec(COVERAGE_SCHEMA);
  const census = openReadOnly(censusPath);
  const now = Date.now();

  // Count on the covering `companies_source` index. The old aggregate carried
  // twelve conditional columns and MIN/MAX, which forced a 59 M-row table scan
  // and held a read lock for tens of minutes. Located rows use the partial
  // `companies_located` index (a few hundred thousand rows), not the table.
  const promoted = new Map(
    business
      .prepare('SELECT source, COUNT(*) AS promoted FROM companies GROUP BY source')
      .all()
      .map((row) => [row.source, row]),
  );
  const located = new Map(
    business
      .prepare(
        `SELECT source, COUNT(*) AS located FROM companies INDEXED BY companies_located
         WHERE lat IS NOT NULL AND lon IS NOT NULL GROUP BY source`,
      )
      .all()
      .map((row) => [row.source, row]),
  );
  // first_seen/last_updated are not used for a verdict and would force another
  // full scan. Preserve the values measured by the last full report instead of
  // inventing a new date; a source absent there keeps null.
  const previous = new Map();
  try {
    for (const row of business
      .prepare('SELECT source, first_seen, last_updated FROM source_coverage')
      .all())
      previous.set(row.source, row);
  } catch {
    // First refresh: the table was just created and is empty.
  }
  const censusTotals = new Map();
  if (census) {
    for (const row of census
      .prepare('SELECT source, COUNT(*) AS total FROM companies GROUP BY source')
      .all())
      censusTotals.set(row.source, row);
    census.close();
  }

  const write = business.prepare(`
    INSERT INTO source_coverage
      (source, total_in_census, promoted, located, first_seen, last_updated, computed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(source) DO UPDATE SET
      total_in_census = excluded.total_in_census,
      promoted = excluded.promoted,
      located = excluded.located,
      first_seen = excluded.first_seen,
      last_updated = excluded.last_updated,
      computed_at = excluded.computed_at
  `);
  const sources = new Set([...promoted.keys(), ...censusTotals.keys()]);
  business.exec('BEGIN');
  try {
    for (const source of sources) {
      const censusRow = censusTotals.get(source) || {};
      const bookRow = promoted.get(source) || {};
      const old = previous.get(source) || {};
      write.run(
        source,
        Number(censusRow.total) || 0,
        Number(bookRow.promoted) || 0,
        Number(located.get(source)?.located) || 0,
        old.first_seen ?? null,
        old.last_updated ?? null,
        now,
      );
    }
    business.exec('COMMIT');
  } catch (error) {
    business.exec('ROLLBACK');
    business.close();
    throw error;
  }
  business.close();
  return readCoverage({ businessPath, acquisitionPath, fresh: true });
}

/**
 * The fast read: persisted counts plus the army's attempts and last error.
 * A source with no row in the census and no row in the book is still listed
 * when the army tried it — that is how SIRENE becomes visible instead of
 * silently absent.
 */
export function readCoverage({
  businessPath = DEFAULT_BUSINESS(),
  acquisitionPath = DEFAULT_ACQUISITION(),
} = {}) {
  const db = openReadOnly(businessPath);
  const rows = [];
  const loads = new Map();
  if (db) {
    try {
      rows.push(...db.prepare('SELECT * FROM source_coverage').all());
    } catch {
      // The table appears with the first refresh; an old file has none.
    }
    for (const row of db
      .prepare(
        `SELECT source, status, error, updated_at, extracted, written, total
         FROM data_loads ORDER BY updated_at DESC`,
      )
      .all()) {
      if (!loads.has(row.source)) loads.set(row.source, row);
    }
    db.close();
  }

  const acquisition = readAcquisitionState({ file: acquisitionPath });
  const bySource = new Map(rows.map((row) => [row.source, row]));

  // A source with a load record but no counted row still exists: it was tried
  // and failed before writing anything. Dropping it would hide the failure.
  for (const [source, load] of loads) {
    if (!bySource.has(source))
      bySource.set(source, {
        source,
        total_in_census: 0,
        promoted: 0,
        located: 0,
        computed_at: null,
      });
    const target = bySource.get(source);
    target.last_load_status = load.status;
    target.last_load_error = load.error;
    target.last_load_at = load.updated_at;
  }

  // Products the army tried but that never reached either database: SIRENE was
  // exactly this for months, with fifteen timeouts and no visible trace.
  for (const [product, state] of Object.entries(acquisition)) {
    if (!bySource.has(product)) {
      bySource.set(product, {
        source: product,
        total_in_census: 0,
        promoted: 0,
        located: 0,
        computed_at: null,
      });
    }
  }

  const sources = [...bySource.values()]
    .map((row) => {
      const totalInCensus = Number(row.total_in_census) || 0;
      const promoted = Number(row.promoted) || 0;
      const army = acquisition[row.source] || null;
      const cappedImport = Boolean(army?.truncated);
      const truncated = totalInCensus > promoted || cappedImport;
      const missing = Math.max(0, totalInCensus - promoted);
      let status;
      if (totalInCensus === 0 && promoted === 0) status = 'absent';
      else if (truncated) status = 'truncated';
      else if (promoted > totalInCensus) status = 'ahead';
      else status = 'complete';
      // A blocked army state explains an absence; it does not override a
      // promoted count that actually exists.
      if (status === 'absent' && army?.lastError) status = 'blocked';
      return {
        source: row.source,
        label: LABEL_BY_SOURCE.get(row.source) || row.source,
        country: COUNTRY_BY_SOURCE.get(row.source) || null,
        totalInCensus,
        promoted,
        located: Number(row.located) || 0,
        missing,
        truncated,
        cappedImport,
        importLimit: army?.limit || null,
        share: totalInCensus > 0 ? promoted / totalInCensus : promoted > 0 ? 1 : 0,
        status,
        attempts: army?.attempts || 0,
        lastError: army?.lastError || row.last_load_error || null,
        lastAttemptAt: army?.lastAttemptAt || null,
        lastLoadStatus: row.last_load_status || null,
        lastLoadAt: row.last_load_at || null,
        lastUpdated: row.last_updated || null,
        computedAt: row.computed_at || null,
      };
    })
    .sort(
      (left, right) =>
        right.totalInCensus - left.totalInCensus ||
        left.source.localeCompare(right.source),
    );

  return {
    generatedAt: new Date().toISOString(),
    totals: {
      sources: sources.length,
      complete: sources.filter((row) => row.status === 'complete').length,
      truncated: sources.filter((row) => row.status === 'truncated').length,
      absent: sources.filter((row) => row.status === 'absent').length,
      blocked: sources.filter((row) => row.status === 'blocked').length,
      totalInCensus: sources.reduce((sum, row) => sum + row.totalInCensus, 0),
      promoted: sources.reduce((sum, row) => sum + row.promoted, 0),
    },
    sources,
  };
}

/** One source's verdict, for the layer and the chat. */
export function completenessFor(source, options = {}) {
  return (
    readCoverage(options).sources.find(
      (row) => row.source === String(source || ''),
    ) || null
  );
}
