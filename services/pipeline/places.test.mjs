import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  buildPlaceSnapshot,
  filterPlacePoints,
  loadPlaceSnapshot,
  placeFromFeature,
  placeSource,
  placeStatus,
} from './places.mjs';

const source = {
  id: 'libraries',
  label: 'Bibliothèques',
  theme: 'services',
  country: 'GB',
  area: 'Trafford',
  dataset: 'Libraries',
  datasetUrl: 'https://example.org/libraries',
  resourceUrl: 'https://example.org/libraries.geojson',
  licence: 'OGL',
  fields: {
    name: ['name'],
    street: ['address'],
    locality: ['town'],
    postcode: ['postcode'],
    category: ['type'],
    notes: ['website'],
  },
};

function response(payload) {
  return {
    ok: true,
    status: 200,
    headers: { get: () => null },
    text: async () => JSON.stringify(payload),
  };
}

function feature(properties, coordinates, type = 'Point') {
  return {
    type: 'Feature',
    properties,
    geometry:
      type === 'Point'
        ? { type, coordinates }
        : { type, coordinates: [[[0, 0]]] },
  };
}

const payload = {
  type: 'FeatureCollection',
  features: [
    feature(
      {
        name: 'Altrincham Library',
        address: '2 Pott Street',
        town: 'Altrincham',
        postcode: 'WA14 1AH',
        type: 'Local authority run library',
        website: 'https://example.org/altrincham',
      },
      [-2.35, 53.38],
    ),
    feature({ name: 'Park' }, null, 'Polygon'),
    { type: 'Feature', properties: { name: 'Nowhere' }, geometry: null },
  ],
};

test('builds a themed point snapshot with provenance and categories', async () => {
  const snapshot = await buildPlaceSnapshot('libraries', {
    source,
    fetchImpl: async () => response(payload),
    cacheFile: null,
    now: new Date('2026-11-26T10:00:00.000Z'),
  });
  assert.equal(snapshot.count, 1);
  assert.equal(snapshot.layerId, 'libraries');
  assert.equal(snapshot.label, 'Bibliothèques');
  assert.equal(snapshot.schema, 'layer-point/1');
  assert.deepEqual(snapshot.countries, { GB: 1 });
  assert.deepEqual(snapshot.categories, {
    'Local authority run library': 1,
  });
  assert.equal(snapshot.skipped.length, 2);
  assert.equal(snapshot.withoutCoordinates, 1);
  assert.deepEqual(snapshot.errors, []);
  const point = snapshot.points[0];
  assert.equal(point.name, 'Altrincham Library');
  assert.equal(point.postcode, 'WA14 1AH');
  assert.equal(point.category, 'Local authority run library');
  assert.equal(point.sourceId, 'libraries');
  assert.equal(point.lat, 53.38);
  assert.equal(point.lon, -2.35);
  assert.equal(placeStatus(snapshot).count, 1);
});

test('a source failure is recorded without inventing points', async () => {
  const snapshot = await buildPlaceSnapshot('libraries', {
    source,
    fetchImpl: async () => ({ ok: false, status: 503 }),
    cacheFile: null,
  });
  assert.equal(snapshot.count, 0);
  assert.equal(snapshot.errors.length, 1);
  assert.match(snapshot.errors[0].error, /503/);
});

test('bbox and category filters never move points', async () => {
  const snapshot = await buildPlaceSnapshot('libraries', {
    source,
    fetchImpl: async () => response(payload),
    cacheFile: null,
  });
  assert.equal(
    filterPlacePoints(snapshot, { bbox: [-3, 53, -2, 54] }).length,
    1,
  );
  assert.equal(
    filterPlacePoints(snapshot, { bbox: [10, 10, 11, 11] }).length,
    0,
  );
  assert.equal(
    filterPlacePoints(snapshot, { category: 'Local authority run library' })
      .length,
    1,
  );
});

test('a failed refresh keeps the last valid snapshot', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sextant-places-'));
  const cacheFile = path.join(dir, 'libraries.json');
  const first = await buildPlaceSnapshot('libraries', {
    source,
    fetchImpl: async () => response(payload),
    cacheFile,
    now: new Date('2026-11-26T10:00:00.000Z'),
  });
  assert.equal(first.count, 1);

  const refreshed = await loadPlaceSnapshot('libraries', {
    source,
    cacheFile,
    now: new Date('2026-11-27T12:00:00.000Z'),
    fetchImpl: async () => {
      throw new Error('network down');
    },
  });
  assert.equal(refreshed.count, 1);
  assert.equal(refreshed.cached, true);
  assert.equal(refreshed.stale, true);
  assert.match(refreshed.error, /network down/);

  const persisted = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
  assert.equal(persisted.count, 1);
  assert.equal(persisted.errors.length, 0);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('only published points are accepted', () => {
  assert.equal(
    placeFromFeature(feature({ name: 'X' }, null, 'Polygon'), source).reason,
    'géométrie non ponctuelle',
  );
  assert.equal(
    placeFromFeature(feature({ name: 'X' }, [200, 10]), source).reason,
    'coordonnée invalide',
  );
  assert.equal(
    placeFromFeature(
      { type: 'Feature', properties: {}, geometry: null },
      source,
    ).reason,
    'géométrie absente',
  );
  assert.equal(placeSource('pharmacies').label, 'Pharmacies');
  assert.equal(placeSource('unknown'), null);
});
