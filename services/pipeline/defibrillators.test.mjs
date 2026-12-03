import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildDefibrillatorSnapshot,
  defibrillatorAccessOf,
  defibrillatorStatus,
  filterDefibrillatorPoints,
  pointFromFeature,
} from './defibrillators.mjs';

const sources = [
  {
    id: 'alpha',
    label: 'Alpha Council',
    country: 'GB',
    area: 'Alpha',
    dataset: 'Defibrillators',
    datasetUrl: 'https://example.org/dataset/alpha',
    resourceUrl: 'https://example.org/alpha.geojson',
    licence: 'OGL',
    fields: {
      name: ['Location'],
      street: ['Address'],
      locality: ['Town'],
      postcode: ['Postcode'],
      notes: ['Notes'],
    },
  },
  {
    id: 'beta',
    label: 'Beta Stadt',
    country: 'CH',
    area: 'Beta',
    dataset: 'Defibrillatoren',
    datasetUrl: 'https://example.org/dataset/beta',
    resourceUrl: 'https://example.org/beta.geojson',
    licence: null,
    fields: {
      name: ['standort'],
      street: ['strasse'],
      houseNumber: ['hausnummer'],
      locality: ['ort'],
      postcode: ['plz'],
      availability: ['verfuegbarkeit'],
      notes: ['bemerkungen'],
    },
  },
];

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

const collections = {
  'https://example.org/alpha.geojson': {
    type: 'FeatureCollection',
    features: [
      feature(
        {
          Location: 'Town Hall',
          Address: '1 Main Street',
          Town: 'Alpha',
          Postcode: 'A1 1AA',
          Notes: 'Available 24/7',
        },
        [-2.1, 53.7],
      ),
      feature(
        {
          Location: 'Library',
          Address: '2 High Street',
          Town: 'Alpha',
          Postcode: 'A1 2BB',
          Notes: 'Staff only',
        },
        [-2.2, 53.8],
      ),
      // A polygon is not turned into a point.
      feature({ Location: 'Park' }, null, 'Polygon'),
      // A point without coordinates is counted, never placed at (0, 0).
      { type: 'Feature', properties: { Location: 'Nowhere' }, geometry: null },
    ],
  },
  'https://example.org/beta.geojson': {
    type: 'FeatureCollection',
    features: [
      feature(
        {
          id: 7,
          standort: 'Bahnhof',
          strasse: 'Centralweg',
          hausnummer: '3',
          ort: 'Beta',
          plz: '4001',
          verfuegbarkeit: '08:00-17:00 (Mo-Fr)',
          bemerkungen: 'Im Eingangsbereich',
        },
        [7.59, 47.55],
      ),
    ],
  },
};

test('consolidates real CKAN point collections with provenance and access', async () => {
  const snapshot = await buildDefibrillatorSnapshot({
    fetchImpl: async (url) => response(collections[url]),
    cacheFile: null,
    now: new Date('2026-11-26T10:00:00.000Z'),
    sources,
  });
  assert.equal(snapshot.count, 3);
  assert.deepEqual(snapshot.countries, { CH: 1, GB: 2 });
  assert.deepEqual(snapshot.sources, { alpha: 2, beta: 1 });
  assert.deepEqual(snapshot.access, { public: 1, restricted: 2 });
  assert.equal(snapshot.skipped.length, 2);
  assert.equal(snapshot.withoutCoordinates, 1);
  assert.deepEqual(snapshot.errors, []);
  assert.equal(snapshot.sourceCatalog.length, 2);

  const townHall = snapshot.points.find((point) => point.name === 'Town Hall');
  assert.equal(townHall.access, 'public');
  assert.equal(townHall.address, '1 Main Street');
  assert.equal(townHall.postcode, 'A1 1AA');
  assert.equal(townHall.sourceId, 'alpha');
  assert.equal(townHall.dataset, 'Defibrillators');
  assert.equal(townHall.sourceUrl, 'https://example.org/dataset/alpha');
  assert.equal(townHall.lat, 53.7);
  assert.equal(townHall.lon, -2.1);

  const station = snapshot.points.find((point) => point.name === 'Bahnhof');
  assert.equal(station.access, 'restricted');
  assert.equal(station.id, 'defib:beta:7');
  assert.equal(station.address, 'Centralweg 3');
});

test('a failing source is recorded without erasing the others', async () => {
  const fetchImpl = async (url) => {
    if (url.endsWith('beta.geojson')) return { ok: false, status: 503 };
    return response(collections[url]);
  };
  const snapshot = await buildDefibrillatorSnapshot({
    fetchImpl,
    cacheFile: null,
    sources,
  });
  assert.equal(snapshot.count, 2);
  assert.equal(snapshot.errors.length, 1);
  assert.equal(snapshot.errors[0].source, 'beta');
  assert.match(snapshot.errors[0].error, /503/);
  const status = defibrillatorStatus(snapshot);
  assert.equal(status.ok, true);
  assert.equal(status.count, 2);
  assert.equal(status.errors.length, 1);
});

test('bbox and source filters never invent points', async () => {
  const snapshot = await buildDefibrillatorSnapshot({
    fetchImpl: async (url) => response(collections[url]),
    cacheFile: null,
    sources,
  });
  assert.equal(
    filterDefibrillatorPoints(snapshot, { bbox: [-3, 53, -2, 54] }).length,
    2,
  );
  assert.equal(
    filterDefibrillatorPoints(snapshot, { source: 'beta' }).length,
    1,
  );
  assert.equal(
    filterDefibrillatorPoints(snapshot, { country: 'CH' })[0].name,
    'Bahnhof',
  );
  assert.equal(
    filterDefibrillatorPoints(snapshot, { bbox: [10, 10, 11, 11] }).length,
    0,
  );
});

test('point extraction rejects non-point geometry and invalid coordinates', () => {
  const source = sources[0];
  assert.equal(
    pointFromFeature(feature({ Location: 'X' }, null, 'Polygon'), source)
      .reason,
    'géométrie non ponctuelle',
  );
  assert.equal(
    pointFromFeature(feature({ Location: 'X' }, [200, 10]), source).reason,
    'coordonnée invalide',
  );
  assert.equal(
    pointFromFeature(
      { type: 'Feature', properties: {}, geometry: null },
      source,
    ).reason,
    'géométrie absente',
  );
});

test('access is public only when the publication says so', () => {
  assert.equal(defibrillatorAccessOf({}), 'unknown');
  assert.equal(
    defibrillatorAccessOf({ availability: 'Available 24/7' }),
    'public',
  );
  assert.equal(
    defibrillatorAccessOf({ notes: 'Scheme: Via 999 offer' }),
    'restricted',
  );
  assert.equal(
    defibrillatorAccessOf({ availability: '08:00-17:00 (Mo-Fr)' }),
    'restricted',
  );
});
