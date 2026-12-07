import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { openBusinessStore } from './store.js';
import { readCoverage, refreshCoverage } from './sourceCompleteness.js';

function company(store, { source, sourceId, name, country = null, lat = null }) {
  store.upsert({
    source,
    sourceId,
    name,
    country,
    lat,
    lon: lat === null ? null : 2,
  });
}

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'sextant-coverage-'));
  const businessPath = join(dir, 'business.sqlite');
  const censusPath = join(dir, 'census.sqlite');
  const acquisitionPath = join(dir, 'acquisition.json');

  const book = openBusinessStore({ file: businessPath });
  company(book, { source: 'japan-nta', sourceId: 'j1', name: 'Alpha' });
  company(book, { source: 'japan-nta', sourceId: 'j2', name: 'Beta' });
  company(book, { source: 'osm', sourceId: 'o1', name: 'Gamma', country: 'FR', lat: 48.8 });
  book.close();

  const census = openBusinessStore({ file: censusPath });
  for (let index = 0; index < 5; index += 1)
    company(census, {
      source: 'japan-nta',
      sourceId: `j${index}`,
      name: `Japan ${index}`,
    });
  company(census, { source: 'osm', sourceId: 'o1', name: 'Gamma', country: 'FR', lat: 48.8 });
  census.close();

  writeFileSync(
    acquisitionPath,
    JSON.stringify({
      countries: {
        FR: {
          country: 'FR',
          census: {
            status: 'blocked',
            productId: 'sirene',
            attempts: 15,
            lastError: 'The operation was aborted due to timeout',
            imported: 0,
          },
        },
      },
    }),
  );

  return {
    dir,
    businessPath,
    censusPath,
    acquisitionPath,
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}

test('a source below its census count is reported truncated, never complete', () => {
  const f = fixture();
  try {
    refreshCoverage({ ...f });
    const coverage = readCoverage(f);
    const japan = coverage.sources.find((row) => row.source === 'japan-nta');
    assert.equal(japan.totalInCensus, 5);
    assert.equal(japan.promoted, 2);
    assert.equal(japan.missing, 3);
    assert.equal(japan.truncated, true);
    assert.equal(japan.status, 'truncated');
    assert.equal(coverage.totals.truncated >= 1, true);
  } finally {
    f.cleanup();
  }
});

test('a source with the same count on both sides is complete', () => {
  const f = fixture();
  try {
    refreshCoverage({ ...f });
    const coverage = readCoverage(f);
    const osm = coverage.sources.find((row) => row.source === 'osm');
    assert.equal(osm.totalInCensus, 1);
    assert.equal(osm.promoted, 1);
    assert.equal(osm.truncated, false);
    assert.equal(osm.status, 'complete');
    assert.equal(osm.located, 1);
  } finally {
    f.cleanup();
  }
});

test('a product the army tried but never imported is visible with its real error', () => {
  const f = fixture();
  try {
    refreshCoverage({ ...f });
    const sirene = readCoverage(f).sources.find((row) => row.source === 'sirene');
    assert.ok(sirene, 'sirene must be listed even with no row in either database');
    assert.equal(sirene.promoted, 0);
    assert.equal(sirene.totalInCensus, 0);
    assert.equal(sirene.attempts, 15);
    assert.equal(sirene.status, 'blocked');
    assert.match(sirene.lastError, /timeout/);
  } finally {
    f.cleanup();
  }
});

test('the persisted coverage survives a missing census file', () => {
  const f = fixture();
  try {
    refreshCoverage({ ...f });
    rmSync(f.censusPath, { force: true });
    const coverage = readCoverage(f);
    const japan = coverage.sources.find((row) => row.source === 'japan-nta');
    assert.equal(japan.promoted, 2);
    assert.equal(japan.totalInCensus, 5);
  } finally {
    f.cleanup();
  }
});

test('data_loads supplies the last load error when the army has no state', () => {
  const f = fixture();
  try {
    const book = new DatabaseSync(f.businessPath);
    book
      .prepare(
        `INSERT INTO data_loads (id, source, label, scope, total, extracted, written, status, started_at, updated_at, error, unit)
         VALUES ('file:x:import', 'x-source', 'X', null, null, 0, 0, 'blocked', 1, 2, 'archive illisible', 'lignes')`,
      )
      .run();
    book.close();
    refreshCoverage({ ...f });
    const row = readCoverage(f).sources.find((entry) => entry.source === 'x-source');
    assert.equal(row.status, 'absent');
    assert.equal(row.lastError, 'archive illisible');
  } finally {
    f.cleanup();
  }
});
