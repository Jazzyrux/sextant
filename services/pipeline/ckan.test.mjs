import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';

import {
  analyzeCkanPortal,
  classifyResource,
  fetchCkanGeojson,
  parseCkanTarget,
  pointFromRecord,
  readSiloPoints,
  searchAllPackages,
  searchCkanCatalog,
} from './ckan.mjs';

test('classifyResource names the real CKAN resource types', () => {
  assert.deepEqual(
    classifyResource({ format: 'CSV', datastore_active: true }),
    {
      kind: 'tabular',
      format: 'CSV',
      datastore: true,
      geo: false,
      service: false,
    },
  );
  assert.equal(
    classifyResource({ format: 'WMS', url: 'https://x.test/wms?service=WMS' })
      .kind,
    'wms',
  );
  assert.equal(
    classifyResource({ format: 'WMS', url: 'https://x.test/wfs?service=wfs' })
      .kind,
    'wfs',
  );
  assert.equal(
    classifyResource({
      format: 'ARCGIS',
      url: 'https://x.test/arcgis/rest/services/a/MapServer',
    }).kind,
    'arcgis',
  );
  assert.equal(
    classifyResource({ format: 'GEOJSON', url: 'https://x.test/a.geojson' })
      .kind,
    'geojson',
  );
  assert.equal(classifyResource({ format: 'ZIP' }).kind, 'archive');
  assert.equal(classifyResource({ format: 'PDF' }).kind, 'document');
  assert.equal(classifyResource({ format: 'CSV' }).datastore, false);
});

test('parseCkanTarget keeps the portal base for datasets and resources', () => {
  assert.equal(
    parseCkanTarget('https://data.gov.uk/dataset/companies-in-calderdale')
      .portal,
    'https://data.gov.uk',
  );
  assert.equal(
    parseCkanTarget('https://data.gov.au/data/dataset/abc').actionBase,
    'https://data.gov.au/data/api/3/action',
  );
  assert.throws(() => parseCkanTarget('http://127.0.0.1:4180'), /SSRF/);
});

test('a row without both coordinates is not a point', () => {
  assert.deepEqual(pointFromRecord({ Latitude: 53.7, Longitude: -1.8 }), {
    lat: 53.7,
    lon: -1.8,
    label: null,
  });
  assert.equal(pointFromRecord({ Latitude: 53.7 }), null);
  assert.equal(pointFromRecord({ x: 1, y: 2 }), null);
  assert.equal(pointFromRecord({ lat: 999, lon: 0 }), null);
});

test('the pipeline merges a CKAN GeoJSON resource into one collection', async () => {
  const fetchImpl = async (url) => {
    if (String(url).includes('package_search'))
      return new Response(
        JSON.stringify({
          success: true,
          result: {
            count: 1,
            results: [
              {
                id: 'd1',
                title: 'Geo dataset',
                resources: [
                  {
                    id: 'r1',
                    name: 'points',
                    format: 'GEOJSON',
                    url: 'https://x.test/a.geojson',
                  },
                ],
              },
            ],
          },
        }),
        { status: 200 },
      );
    return new Response(
      JSON.stringify({
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [2, 48] },
            properties: { name: 'A' },
          },
        ],
      }),
      { status: 200 },
    );
  };
  const result = await fetchCkanGeojson({
    target: 'https://x.test',
    fetchImpl,
    maxPages: 1,
    maxResources: 1,
  });
  assert.equal(result.ok, true);
  assert.equal(result.features, 1);
  assert.equal(result.geojson.features[0].properties.name, 'A');
  assert.equal(result.sources.length, 1);
});

test('the pipeline reads the silo without asking StarNet', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sextant-pipeline-'));
  const file = path.join(dir, 'silo.sqlite');
  const db = new DatabaseSync(file);
  db.exec(`
    CREATE TABLE records (
      uid TEXT PRIMARY KEY, portal TEXT NOT NULL, dataset TEXT,
      resource TEXT, row TEXT NOT NULL, first_seen INTEGER NOT NULL
    );
  `);
  const insert = db.prepare(
    'INSERT INTO records (uid, portal, dataset, resource, row, first_seen) VALUES (?, ?, ?, ?, ?, ?)',
  );
  insert.run(
    'a',
    'https://data.gov.uk',
    'companies',
    'r1',
    JSON.stringify({ name: 'A', lat: 53.7, lon: -1.8 }),
    1,
  );
  insert.run(
    'b',
    'https://data.gov.uk',
    'companies',
    'r1',
    JSON.stringify({ name: 'B' }),
    2,
  );
  db.close();
  try {
    const result = readSiloPoints({ file, limit: 10 });
    assert.equal(result.ok, true);
    assert.equal(result.total, 2);
    assert.equal(result.scanned, 2);
    assert.equal(result.georeferenced, 1);
    assert.equal(result.withoutCoordinates, 1);
    assert.equal(result.points.length, 1);
    assert.equal(result.points[0].label, 'A');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('maxPages and maxPackages are hard caps, not suggestions', async () => {
  const fetchImpl = async (url) => {
    const start = Number(new URL(url).searchParams.get('start')) || 0;
    const rows = Array.from({ length: 3 }, (_, index) => ({
      id: `d${start + index}`,
      name: `d${start + index}`,
      title: `Dataset ${start + index}`,
      resources: [],
    }));
    return new Response(
      JSON.stringify({ success: true, result: { count: 100, results: rows } }),
      { status: 200 },
    );
  };
  const byPage = await searchAllPackages({
    target: 'https://data.gov.ie',
    fetchImpl,
    maxPages: 1,
  });
  assert.equal(byPage.packages.length, 3);
  assert.equal(byPage.pages, 1);
  assert.equal(byPage.truncated, true);
  assert.match(byPage.reason, /1 page/);

  const byPackage = await searchAllPackages({
    target: 'https://data.gov.ie',
    fetchImpl,
    maxPackages: 4,
  });
  assert.equal(byPackage.packages.length, 4);
  assert.equal(byPackage.pages, 2);
  assert.equal(byPackage.truncated, true);
  assert.match(byPackage.reason, /4 jeu/);

  const exact = await searchAllPackages({
    target: 'https://data.gov.ie',
    fetchImpl: async (url) => {
      const start = Number(new URL(url).searchParams.get('start')) || 0;
      return new Response(
        JSON.stringify({
          success: true,
          result: {
            count: 3,
            results: Array.from({ length: 3 }, (_, index) => ({
              id: `e${start + index}`,
            })),
          },
        }),
        { status: 200 },
      );
    },
    stopAfter: 3,
  });
  assert.equal(exact.packages.length, 3);
  assert.equal(exact.complete, true);
  assert.equal(exact.truncated, false);

  const cappedAtEnd = await searchAllPackages({
    target: 'https://data.gov.ie',
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          success: true,
          result: {
            count: 3,
            results: Array.from({ length: 3 }, (_, index) => ({
              id: `f${index}`,
            })),
          },
        }),
        { status: 200 },
      ),
    stopAfter: 2,
  });
  assert.equal(cappedAtEnd.packages.length, 2);
  assert.equal(cappedAtEnd.complete, false);
  assert.equal(cappedAtEnd.truncated, true);
  assert.match(cappedAtEnd.reason, /2 résultat/);
});

test('the catalog stops after its requested rows instead of scanning the portal', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return new Response(
      JSON.stringify({
        success: true,
        result: {
          count: 5000,
          results: Array.from({ length: 3 }, (_, index) => ({
            id: `c${calls}-${index}`,
            resources: [],
          })),
        },
      }),
      { status: 200 },
    );
  };
  const result = await searchCkanCatalog({
    target: 'https://data.gov.ie',
    fetchImpl,
    limit: 2,
  });
  assert.equal(calls, 1);
  assert.equal(result.returned, 2);
  assert.equal(result.truncated, true);
  assert.match(result.reason, /2 résultat/);
});

test('analyzeCkanPortal counts every resource kind it actually reads', async () => {
  const dataset = {
    id: 'd1',
    name: 'd1',
    title: 'Dataset 1',
    resources: [
      { id: 'r1', name: 'table', format: 'CSV', datastore_active: true },
      { id: 'r2', name: 'map', format: 'WMS', url: 'https://x.test/wms' },
      {
        id: 'r3',
        name: 'shape',
        format: 'GEOJSON',
        url: 'https://x.test/a.geojson',
      },
      { id: 'r4', name: 'zip', format: 'ZIP', url: 'https://x.test/a.zip' },
    ],
  };
  const fetchImpl = async () =>
    new Response(
      JSON.stringify({
        success: true,
        result: { count: 1, results: [dataset] },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  const result = await analyzeCkanPortal({
    target: 'https://data.gov.uk',
    fetchImpl,
  });
  assert.equal(result.ok, true);
  assert.equal(result.packages, 1);
  assert.equal(result.resources, 4);
  assert.equal(result.datastore, 1);
  assert.equal(result.counts.tabular, 1);
  assert.equal(result.counts.wms, 1);
  assert.equal(result.counts.geojson, 1);
  assert.equal(result.counts.archive, 1);
  assert.equal(result.services.length, 1);
  assert.equal(result.geoResources.length, 1);
  assert.equal(
    result.layers.filter((layer) => layer.id === 'ckan-points').length,
    1,
  );
});

// Opt-in network test: `GEV_CKAN_LIVE_PORTAL=https://data.gov.ie npm test`.
// It proves the real WMS and GeoJSON paths, not a fixture that happens to
// contain the words "WMS" and "GeoJSON".
test(
  'a live CKAN portal publishes both a WMS service and GeoJSON features',
  { skip: !process.env.GEV_CKAN_LIVE_PORTAL },
  async () => {
    const portal = process.env.GEV_CKAN_LIVE_PORTAL;
    const analysis = await analyzeCkanPortal({
      target: portal,
      query: 'geojson',
      maxPages: 1,
      maxPackages: 3,
    });
    assert.ok(analysis.services.length > 0, 'no WMS service found');
    const geojson = await fetchCkanGeojson({
      target: portal,
      query: 'geojson',
      maxPages: 1,
      maxPackages: 3,
      maxResources: 2,
    });
    assert.ok(geojson.features > 0, 'no GeoJSON feature found');
    assert.equal(geojson.errors.length, 0);
  },
);
