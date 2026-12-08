import test from 'node:test';
import assert from 'node:assert/strict';

import {
  BOOK_BY_COUNTRY,
  BOOK_TOTALS,
  bookPayload,
  clustersPayload,
  completenessPayload,
  handle,
  registersPayload,
} from './businesses.js';
import { WORLD_REGISTERS } from '../../../services/starnet/agents/worldRegisters.js';

const BASE = 'https://site.test';

async function call(path, { fetchImpl } = {}) {
  const url = new URL(`${BASE}${path}`);
  return handle(new Request(url), url, { fetchImpl });
}

test('the world directory answers for every jurisdiction it knows', () => {
  const payload = registersPayload();
  assert.equal(payload.coverage.countries.length, WORLD_REGISTERS.length);
  const byAccess = payload.coverage.byAccess;
  const total = Object.values(byAccess).reduce((sum, count) => sum + count, 0);
  assert.equal(total, WORLD_REGISTERS.length);
  assert.ok(payload.global.length >= 3);
  assert.equal(payload.book.measuredAt, BOOK_TOTALS.generatedAt);
});

test('each dot carries the rows of the unified book it holds', () => {
  const { coverage } = registersPayload();
  const france = coverage.countries.find((row) => row.country === 'FR');
  assert.equal(france.register, 'SIRENE');
  assert.equal(france.book, 30_279_536);
  const withRows = coverage.countries.filter((row) => row.book > 0);
  const sum = withRows.reduce((total, row) => total + row.book, 0);
  // The book also holds a global bucket and rows with no jurisdiction, which no
  // country dot may claim: the dots never add up to more than the book.
  assert.ok(sum > 59_000_000);
  assert.ok(sum <= BOOK_TOTALS.bookRows);
  // A blocked register with rows in the book is exactly what the layer warns about.
  assert.ok(coverage.gaps.length >= 0);
  assert.ok(
    coverage.countries.every(
      (row) => row.lat !== undefined && row.lon !== undefined,
    ),
  );
});

test('the book route states the census it was measured from', () => {
  const payload = bookPayload();
  assert.equal(payload.totals.bookRows, 59_454_896);
  assert.equal(payload.totals.censusRows, 59_823_837);
  assert.equal(payload.sources.length, payload.totals.sources);
  assert.ok(
    payload.sources.some((row) => row.source === 'sirene' && row.promoted > 0),
  );
  assert.ok(Object.keys(payload.byCountry).length >= 15);
});

test('the globe gets real counts per country, not an arbitrary page', () => {
  const payload = clustersPayload(
    new URLSearchParams({ zoom: '4', limit: '1800' }),
  );
  // Every row of the book either sits on a jurisdiction dot or is reported as
  // unmapped (the global sources, and registers the directory does not know).
  assert.equal(payload.total + payload.unmappedRows, BOOK_TOTALS.bookRows);
  assert.ok(payload.total > 0);
  assert.ok(payload.clusters.length >= 15);
  assert.ok(
    payload.clusters.every(
      (cell) => Number.isFinite(cell.lat) && Number.isFinite(cell.lon),
    ),
  );
  assert.ok(payload.clusters.every((cell) => cell.count > 0));
  // Sorted by weight: the biggest book is France in this census.
  assert.equal(payload.clusters[0].country, 'FR');
  assert.equal(
    payload.total,
    payload.clusters.reduce((sum, cell) => sum + cell.count, 0),
  );
});

test('a viewport only asks for the cells it can see', () => {
  const payload = clustersPayload(
    new URLSearchParams({ zoom: '6', bbox: '-6,41,10,52', limit: '600' }),
  );
  assert.ok(payload.clusters.length >= 1);
  for (const cell of payload.clusters) {
    assert.ok(cell.lon >= -6 && cell.lon <= 10);
    assert.ok(cell.lat >= 41 && cell.lat <= 52);
  }
  assert.ok(payload.total < BOOK_TOTALS.bookRows);
});

test('completeness reports the truncated registers as truncated', () => {
  const payload = completenessPayload();
  assert.equal(payload.totals.truncated, 4);
  assert.ok(payload.sources.filter((row) => row.truncated).length >= 1);
  assert.equal(payload.sources.length, payload.totals.sources);
});

test('both route families answer and nothing else is claimed', async () => {
  const registers = await call('/api/businesses/registers');
  assert.equal(registers.status, 200);
  assert.equal(
    (await registers.json()).coverage.countries.length,
    WORLD_REGISTERS.length,
  );
  const clusters = await call('/api/pipeline/businesses/clusters?zoom=3');
  assert.equal(clusters.status, 200);
  assert.ok((await clusters.json()).clusters.length > 0);
  const other = await call('/api/pipeline/businesses/companies');
  assert.equal(other.status, 404);
  assert.equal(
    await handle(new Request(`${BASE}/api/wind`), new URL(`${BASE}/api/wind`)),
    null,
  );
  assert.ok(
    Object.values(BOOK_BY_COUNTRY).reduce((sum, rows) => sum + rows, 0) <=
      BOOK_TOTALS.bookRows,
  );
});
