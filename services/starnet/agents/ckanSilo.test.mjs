import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

import {
  ckanSiloStatus,
  parseCkanTarget,
  pointFromRecord,
  readDatastoreAll,
  readSiloPoints,
  readSiloRows,
  runCkanExtraction,
  searchAllPackages,
} from './ckanSilo.js';
import { openBusinessStore } from './store.js';

const PORTAL = 'https://ckan.example';
const PACKAGE = {
  id: 'pkg-1',
  name: 'companies',
  title: 'Registre des entreprises',
  organization: { title: 'Office' },
  license_title: 'CC BY 4.0',
  resources: [],
};

function response(payload) {
  return {
    ok: true,
    status: 200,
    headers: { get: () => null },
    json: async () => payload,
    text: async () => JSON.stringify(payload),
  };
}

function textResponse(body) {
  return {
    ok: true,
    status: 200,
    headers: { get: () => null },
    json: async () => JSON.parse(body),
    text: async () => body,
  };
}

/** Un portail CKAN minimal : catalogue, jeu, datastore paginé et un CSV. */
function fakeCkan({ searchPageSize = 1000 } = {}) {
  const calls = [];
  const packages = Array.from({ length: 1 }, (_, index) => PACKAGE);
  const datastore = [
    { siret: '12345678900011', name: 'ACME', city: 'Paris' },
    { siret: '98765432100022', name: 'Boulangerie du Port', city: 'Lyon' },
    { foo: 'sans nom' },
  ];
  return {
    calls,
    fetchImpl: async (raw) => {
      const url = new URL(String(raw));
      calls.push(url.href);
      if (url.pathname.endsWith('/package_search')) {
        const start = Number(url.searchParams.get('start')) || 0;
        const rows = Math.min(
          searchPageSize,
          Math.max(0, packages.length - start),
        );
        return response({
          success: true,
          result: {
            count: packages.length,
            results: packages.slice(start, start + rows),
          },
        });
      }
      if (url.pathname.endsWith('/package_show')) {
        return response({
          success: true,
          result: {
            ...PACKAGE,
            resources: [
              {
                id: 'res-data',
                name: 'Lignes',
                format: 'JSON',
                datastore_active: true,
              },
              {
                id: 'res-file',
                name: 'Fichier',
                format: 'CSV',
                datastore_active: false,
                url: `${PORTAL}/files/companies.csv`,
              },
            ],
          },
        });
      }
      if (url.pathname.endsWith('/datastore_search')) {
        const offset = Number(url.searchParams.get('offset')) || 0;
        const limit = Number(url.searchParams.get('limit')) || 1000;
        return response({
          success: true,
          result: {
            total: datastore.length,
            fields: ['siret', 'name', 'city'],
            records: datastore.slice(offset, offset + limit),
          },
        });
      }
      if (url.pathname.endsWith('/companies.csv')) {
        return textResponse(
          'siret,name,city\n12345678900011,ACME,Paris\n,Café des Arts,Bordeaux\n',
        );
      }
      return { ok: false, status: 404, headers: { get: () => null } };
    },
  };
}

test('une URL CKAN garde son préfixe de portail et distingue jeu et ressource', () => {
  assert.deepEqual(parseCkanTarget('https://data.gov.au/data/dataset/abc'), {
    portal: 'https://data.gov.au/data',
    origin: 'https://data.gov.au',
    actionBase: 'https://data.gov.au/data/api/3/action',
    packageId: 'abc',
    resourceId: null,
  });
  assert.equal(
    parseCkanTarget('https://data.gov.uk/api/3/action/package_search')
      .actionBase,
    'https://data.gov.uk/api/3/action',
  );
});

test('les adresses privées sont refusées avant tout appel', () => {
  assert.throws(() => parseCkanTarget('http://127.0.0.1:8080'), /SSRF/);
  assert.throws(() => parseCkanTarget('http://localhost/ckan'), /SSRF/);
  assert.throws(() => parseCkanTarget('http://192.168.1.4/ckan'), /SSRF/);
});

test('package_search suit le count même quand le portail plafonne les pages', async () => {
  const all = Array.from({ length: 5 }, (_, index) => ({
    id: `pkg-${index}`,
    name: `companies-${index}`,
    title: `Entreprises ${index}`,
  }));
  const calls = [];
  const fetchImpl = async (raw) => {
    const url = new URL(String(raw));
    calls.push(url.href);
    const start = Number(url.searchParams.get('start')) || 0;
    return response({
      success: true,
      result: { count: all.length, results: all.slice(start, start + 2) },
    });
  };
  const search = await searchAllPackages({
    target: PORTAL,
    query: 'companies',
    rows: 1000,
    fetchImpl,
  });
  assert.equal(search.total, 5);
  assert.equal(search.packages.length, 5);
  assert.equal(search.complete, true);
  assert.equal(search.pages, 3);
  // The portal capped at 2 even though 1000 was asked: start advanced by 2,
  // not by 1000, so rows 2-4 were not skipped.
  assert.match(calls[1], /start=2/);
});

test('datastore_search lit tous les offsets jusqu au total annoncé', async () => {
  const rows = Array.from({ length: 5 }, (_, index) => ({
    id: index,
    name: `Ligne ${index}`,
  }));
  const fetchImpl = async (raw) => {
    const url = new URL(String(raw));
    const offset = Number(url.searchParams.get('offset')) || 0;
    const limit = Number(url.searchParams.get('limit')) || 1000;
    return response({
      success: true,
      result: {
        total: rows.length,
        records: rows.slice(offset, offset + limit),
      },
    });
  };
  const read = await readDatastoreAll({
    target: PORTAL,
    resourceId: 'res-data',
    pageSize: 2,
    fetchImpl,
  });
  assert.equal(read.total, 5);
  assert.equal(read.records.length, 5);
  assert.equal(read.pages, 3);
  assert.equal(read.complete, true);
});

test('un jeu et une ressource ensemble ne lisent que cette ressource', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ckan-one-'));
  const { fetchImpl, calls } = fakeCkan();
  const db = openBusinessStore({ file: ':memory:' });
  const run = await runCkanExtraction({
    target: PORTAL,
    packageId: 'pkg-1',
    resourceId: 'res-data',
    fetchImpl,
    store: db,
    siloFile: join(dir, 'silo.sqlite'),
    country: 'FR',
  });
  assert.equal(run.ok, true, run.reason);
  assert.equal(run.resources, 1);
  assert.equal(run.resourcesRead, 1);
  assert.equal(run.rowsRead, 3);
  assert.ok(
    !calls.some((href) => href.includes('datastore_search?id=res-file')),
  );
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

test('extraction complète : datastore paginé, fichier entier, silo et rapprochement', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ckan-silo-'));
  const siloFile = join(dir, 'silo.sqlite');
  const businessFile = join(dir, 'business.sqlite');
  const db = openBusinessStore({ file: businessFile });
  db.upsert({
    source: 'manual',
    sourceId: 'existing-acme',
    name: 'ACME',
    city: 'Paris',
    country: 'FR',
    siret: '12345678900011',
  });
  const { fetchImpl } = fakeCkan();
  const run = await runCkanExtraction({
    target: PORTAL,
    query: 'companies',
    fetchImpl,
    store: db,
    siloFile,
    country: 'FR',
  });
  assert.equal(run.ok, true, run.reason);
  assert.equal(run.datasets, 1);
  assert.equal(run.resourcesRead, 2);
  assert.equal(run.rowsRead, 5);
  assert.equal(run.rowsNew, 4);
  assert.equal(run.rowsDuplicate, 1);
  assert.equal(run.total, 5);
  assert.equal(run.complete, true);
  assert.equal(run.companies, 3);
  assert.equal(run.matched, 1);
  assert.equal(run.inserted, 2);
  assert.equal(run.unmapped, 1);
  assert.equal(run.written, 3);
  assert.equal(run.silo.records, 4);
  assert.equal(
    db.count(),
    3,
    'ACME, la boulangerie et le café — pas de doublon',
  );
  const acme = db.search({ q: 'ACME' });
  assert.equal(acme.length, 1);
  assert.equal(
    db.search({ q: 'Boulangerie' })[0].evidence.ckan.license,
    'CC BY 4.0',
    'la licence du jeu accompagne la provenance',
  );
  assert.equal(
    acme[0].source,
    'manual',
    'la fiche existante garde sa provenance',
  );
  db.close();

  const silo = readSiloRows({ file: siloFile, limit: 20 });
  assert.equal(silo.total, 4);
  const second = openBusinessStore({ file: businessFile });
  const again = await runCkanExtraction({
    target: PORTAL,
    query: 'companies',
    fetchImpl,
    store: second,
    siloFile,
    country: 'FR',
  });
  assert.equal(again.rowsNew, 0);
  assert.equal(again.rowsDuplicate, 5);
  assert.equal(again.companies, 0);
  assert.equal(again.silo.records, 4);
  second.close();

  const reconciled = openBusinessStore({ file: businessFile });
  const retry = await runCkanExtraction({
    target: PORTAL,
    query: 'companies',
    fetchImpl,
    store: reconciled,
    siloFile,
    country: 'FR',
    reconcile: true,
  });
  assert.equal(retry.rowsNew, 0);
  assert.equal(retry.companies, 3);
  assert.equal(retry.matched, 3);
  assert.equal(retry.inserted, 0);
  assert.equal(reconciled.count(), 3);
  assert.equal(retry.silo.records, 4);
  reconciled.close();

  const status = ckanSiloStatus({ file: siloFile });
  assert.equal(status.available, true);
  assert.equal(status.records, 4);
  assert.equal(status.runs.length, 3);
  assert.equal(status.runs[0].rowsRead, 5);
  rmSync(dir, { recursive: true, force: true });
});

test('pointFromRecord reads explicit latitude/longitude names only', () => {
  assert.deepEqual(
    pointFromRecord({
      CompanyName: 'ACME',
      Latitude: '53.70838',
      Longitude: '-1.91594',
    }),
    { lat: 53.70838, lon: -1.91594, label: 'ACME' },
  );
  assert.deepEqual(
    pointFromRecord({ nom: 'Boulangerie', lat: '53,70', lng: '-1,90' }),
    { lat: 53.7, lon: -1.9, label: 'Boulangerie' },
  );
  // `x`/`y` are projection metres, not degrees: never read as lon/lat.
  assert.equal(
    pointFromRecord({ name: 'Projected', x: '500000', y: '400000' }),
    null,
  );
  assert.equal(pointFromRecord({ name: 'Only latitude', lat: '53.7' }), null);
  assert.equal(
    pointFromRecord({ name: 'Out of range', lat: '153.7', lon: '-1.9' }),
    null,
  );
  assert.equal(pointFromRecord(null), null);
});

test('readSiloPoints counts rows without coordinates instead of placing them', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ckan-points-'));
  const file = join(directory, 'silo.sqlite');
  const db = new DatabaseSync(file);
  try {
    db.exec(`
      CREATE TABLE records (
        uid TEXT PRIMARY KEY,
        portal TEXT NOT NULL,
        dataset TEXT,
        resource TEXT,
        row TEXT NOT NULL,
        first_seen INTEGER NOT NULL
      );
    `);
    const insert = db.prepare(
      'INSERT INTO records (uid, portal, dataset, resource, row, first_seen) VALUES (?, ?, ?, ?, ?, ?)',
    );
    const add = (uid, record, seen) =>
      insert.run(
        uid,
        'https://data.gov.uk',
        'Companies in Calderdale',
        'res-1',
        JSON.stringify(record),
        seen,
      );
    add(
      'a',
      { CompanyName: 'ACME', Latitude: '53.70838', Longitude: '-1.91594' },
      1,
    );
    add('b', { name: 'Sans coordonnées', postcode: 'HX1 1EB' }, 2);
    add('c', { label: 'Hors plage', lat: '153.7', lon: '-1.9' }, 3);
    add('d', { nom: 'Décimal français', lat: '53,70', lng: '-1,90' }, 4);
    db.close();

    const all = readSiloPoints({ file });
    assert.equal(all.ok, true);
    assert.equal(all.total, 4);
    assert.equal(all.scanned, 4);
    assert.equal(all.georeferenced, 2);
    assert.equal(all.matching, 2);
    assert.equal(all.withoutCoordinates, 2);
    assert.equal(all.plotted, 2);
    assert.equal(all.truncated, false);
    assert.deepEqual(all.portals, ['https://data.gov.uk']);
    assert.deepEqual(all.datasets, ['Companies in Calderdale']);
    assert.deepEqual(all.points.map((point) => point.label).sort(), [
      'ACME',
      'Décimal français',
    ]);

    const boxed = readSiloPoints({
      file,
      bbox: [-2, 53.5, -1.7, 53.8],
    });
    assert.equal(boxed.georeferenced, 2);
    assert.equal(boxed.matching, 2);
    assert.equal(boxed.plotted, 2);
    assert.equal(boxed.withoutCoordinates, 2);

    const outside = readSiloPoints({ file, bbox: [2, 48, 3, 49] });
    assert.equal(outside.georeferenced, 2);
    assert.equal(outside.matching, 0);
    assert.equal(outside.plotted, 0);
    assert.equal(
      outside.truncated,
      false,
      'a viewport filter is not a truncation',
    );
  } finally {
    try {
      db.close();
    } catch {
      // already closed
    }
    rmSync(directory, { recursive: true, force: true });
  }
});
