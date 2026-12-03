import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregate,
  companyKey,
  normalizeCompany,
  openBusinessStore,
} from './store.js';

function store() {
  return openBusinessStore({ file: ':memory:' });
}

test('the same source record updates in place and keeps facts it already had', () => {
  const db = store();
  db.upsert({
    source: 'osm',
    sourceId: 'node/1',
    name: 'Chocolat A',
    lat: 45.76,
    lon: 4.83,
    sector: 'food',
    phone: '+33400000000',
  });
  db.upsert({
    source: 'osm',
    sourceId: 'node/1',
    name: 'Chocolat A',
    lat: 45.76,
    lon: 4.83,
    sector: 'food',
    email: 'a@b.co',
  });
  const rows = db.search({});
  assert.equal(rows.length, 1);
  assert.equal(rows[0].phone, '+33400000000');
  assert.equal(rows[0].email, 'a@b.co');
  db.close();
});

test('a record without an id falls back to source and identity fields', () => {
  assert.equal(companyKey('gleif', { sourceId: 'ABC123' }), 'gleif:ABC123');
  assert.equal(
    companyKey('osm', { name: 'Chocolat A', lat: 1, lon: 2 }),
    'osm:chocolat-a:1:2',
  );
});

test('search filters by sector, country and a bounding box', () => {
  const db = store();
  db.upsertMany([
    {
      source: 'osm',
      sourceId: '1',
      name: 'A',
      sector: 'food',
      country: 'FR',
      lat: 48.85,
      lon: 2.35,
    },
    {
      source: 'osm',
      sourceId: '2',
      name: 'B',
      sector: 'food',
      country: 'BE',
      lat: 50.85,
      lon: 4.35,
    },
    {
      source: 'osm',
      sourceId: '3',
      name: 'C',
      sector: 'tech',
      country: 'FR',
      lat: 45.76,
      lon: 4.83,
    },
  ]);
  assert.equal(db.search({ sector: 'food' }).length, 2);
  assert.equal(db.search({ country: 'FR' }).length, 2);
  const paris = db.search({
    bbox: { south: 48.5, north: 49, west: 2, east: 2.7 },
  });
  assert.deepEqual(
    paris.map((row) => row.name),
    ['A'],
  );
  db.close();
});

test('the enrichment queue prefers records with a website and takes no blocked row', () => {
  const db = store();
  db.upsert({ source: 'osm', sourceId: 'bare', name: 'Bare', sector: 'food' });
  db.upsert({
    source: 'osm',
    sourceId: 'site',
    name: 'With site',
    sector: 'food',
    website: 'https://example.com',
  });
  db.upsert({
    source: 'osm',
    sourceId: 'blocked',
    name: 'Blocked',
    sector: 'food',
    enrichState: 'blocked',
  });
  const [first] = db.pending(2);
  assert.equal(first.name, 'With site');
  assert.equal(
    db.pending(5).some((row) => row.enrichState === 'blocked'),
    false,
  );
  db.close();
});

test('country filters keep the army queues separate', () => {
  const db = store();
  db.upsertMany([
    { source: 'osm', sourceId: 'fr-1', name: 'FR 1', sector: 'food', country: 'FR' },
    { source: 'osm', sourceId: 'no-1', name: 'NO 1', sector: 'food', country: 'NO' },
    { source: 'osm', sourceId: 'fr-2', name: 'FR 2', sector: 'food', country: 'FR' },
  ]);
  db.seedTasks([
    { id: 'task-fr', source: 'osm', params: { country: 'FR' }, priority: 1 },
    { id: 'task-no', source: 'osm', params: { country: 'NO' }, priority: 2 },
  ]);
  assert.deepEqual(
    db.pending(5, 'FR').map((row) => row.name).sort(),
    ['FR 1', 'FR 2'],
  );
  assert.equal(db.pending(5, 'NO').length, 1);
  assert.deepEqual(
    db.dueTasks(5, 'NO').map((task) => task.id),
    ['task-no'],
  );
  assert.equal(db.dueTasks(5, 'FR')[0].id, 'task-fr');
  db.close();
});

test('aggregate totals revenue and coverage from rows', () => {
  const stats = aggregate([
    {
      sector: 'food',
      country: 'FR',
      city: 'Lyon',
      employees: 10,
      revenue: 1000,
      revenueBasis: 'reported',
      phone: '1',
      website: 'w',
      enrichState: 'enriched',
      lat: 1,
    },
    {
      sector: 'food',
      country: 'FR',
      city: 'Lyon',
      employees: 5,
      revenue: 500,
      revenueBasis: 'estimated',
      lat: 2,
    },
  ]);
  assert.equal(stats.total, 2);
  assert.equal(stats.employees, 15);
  assert.equal(stats.revenue, 1500);
  assert.equal(stats.revenueKnown, 1);
  assert.equal(stats.bySector[0].key, 'food');
  assert.equal(stats.coverage.contact, 0.5);
});

test('an agent update writes camelCase fields to their columns', () => {
  const db = store();
  const id = db.upsert({ source: 'osm', sourceId: 'x', name: 'X' });
  db.update(id, {
    enrichState: 'enriched',
    enrichAttempts: 2,
    completeness: 61,
    enrichedAt: 1234,
    phone: '+331',
  });
  const row = db.get(id);
  assert.equal(row.enrichState, 'enriched');
  assert.equal(row.enrichAttempts, 2);
  assert.equal(row.completeness, 61);
  assert.equal(row.enrichedAt, 1234);
  assert.equal(row.phone, '+331');
  db.close();
});

test('a company without a name is refused instead of stored as a blank pin', () => {
  assert.throws(() => normalizeCompany({ source: 'osm' }), /name/);
});

test('iterate walks the whole book in bounded pages for the exporter', () => {
  const db = store();
  db.upsertMany(
    Array.from({ length: 7 }, (_, index) => ({
      source: 'osm',
      sourceId: `page-${index}`,
      name: `Company ${index}`,
      sector: 'services',
      country: 'FR',
    })),
  );
  const pages = [...db.iterate({ batchSize: 2 })];
  assert.equal(pages.length, 4);
  assert.equal(pages.flat().length, 7);
  assert.deepEqual(
    pages.flat().map((row) => row.sourceId),
    ['page-0', 'page-1', 'page-2', 'page-3', 'page-4', 'page-5', 'page-6'],
  );
  db.close();
});

test('stats and summary count the whole book, not a 5,000-row page', () => {
  const db = store();
  db.upsertMany([
    {
      source: 'osm',
      sourceId: 'agg-1',
      name: 'A',
      sector: 'food',
      country: 'FR',
      employees: 10,
      phone: '+331',
      revenue: 1000,
      revenueBasis: 'reported',
    },
    {
      source: 'osm',
      sourceId: 'agg-2',
      name: 'B',
      sector: 'food',
      country: 'FR',
      employees: 5,
      revenue: 500,
      revenueBasis: 'estimated',
    },
    {
      source: 'osm',
      sourceId: 'agg-3',
      name: 'C',
      sector: 'tech',
      country: 'BE',
      employees: 2,
      website: 'https://example.test',
    },
  ]);
  const stats = db.stats();
  assert.equal(stats.total, 3);
  assert.equal(stats.employees, 17);
  assert.equal(stats.revenue, 1500);
  assert.equal(stats.revenueKnown, 1);
  assert.deepEqual(
    stats.bySector.map((entry) => entry.key),
    ['food', 'tech'],
  );
  const food = db.stats({ sector: 'food' });
  assert.equal(food.total, 2);
  assert.equal(food.bySector.length, 1);

  const summary = db.summary({ country: 'FR' });
  assert.equal(summary.total, 2);
  assert.equal(summary.revenueReported, 1);
  assert.equal(summary.withContact, 1);
  assert.equal(summary.bySector[0].sector, 'food');
  assert.equal(summary.bySector[0].count, 2);
  db.close();
});

test('a batch where every row is rejected aborts instead of reporting success', () => {
  const db = store();
  // `name` is NOT NULL: every row below is refused by SQLite. One malformed
  // record may be skipped, but a whole batch failing means the book is locked,
  // full or broken — the import must fail instead of claiming 0 written.
  const rows = Array.from({ length: 10 }, (_, index) => ({
    id: `broken:${index}`,
    source: 'broken',
    sourceId: String(index),
    name: null,
  }));
  assert.throws(() => db.upsertMany(rows), /lignes rejetées/);
  assert.equal(db.count(), 0);
  db.close();
});

test('a batch with one bad row still writes the others', () => {
  const db = store();
  const rows = [
    { id: 'ok:1', source: 'ok', sourceId: '1', name: 'Bonne SA' },
    { id: 'ok:2', source: 'ok', sourceId: '2', name: 'Autre SA' },
    { id: 'broken:3', source: 'broken', sourceId: '3', name: null },
  ];
  assert.equal(db.upsertMany(rows), 2);
  assert.equal(db.count(), 2);
  db.close();
});
