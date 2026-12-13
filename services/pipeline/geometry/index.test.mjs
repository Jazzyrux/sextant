/**
 * Le lecteur de géométrie : une seule version, celle que le serveur et le
 * pipeline utilisent. Les cas couvrent les trois formes d'entrée et l'arc
 * dérivé, sans simplification ni coupe.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  readGeometryObject,
  deriveArc,
  partsFromGeoJson,
  partLengthKm,
  vertexCount,
  boundsOfParts,
  layerPayload,
} from './index.mjs';

test('LineString : tous les sommets sont gardés', () => {
  const feature = {
    type: 'Feature',
    properties: { NAME: 'Test' },
    geometry: {
      type: 'LineString',
      coordinates: [
        [2.1, 48.9],
        [2.2, 48.95],
        [2.3, 49.0],
      ],
    },
  };
  const object = readGeometryObject({ kind: 'river', source: 'test', feature });
  assert.equal(object.geometry, 'line');
  assert.equal(object.parts.length, 1);
  assert.equal(object.vertices, 3);
  assert.deepEqual(object.parts[0][0], [2.1, 48.9]);
  assert.equal(object.title, 'Test');
  assert.ok(object.lengthKm > 0);
});

test('MultiLineString : chaque tronçon reste un tronçon', () => {
  const geometry = {
    type: 'MultiLineString',
    coordinates: [
      [
        [0, 0],
        [0, 1],
      ],
      [
        [1, 1],
        [1, 2],
        [1, 3],
      ],
    ],
  };
  const { parts, geometry: shape } = partsFromGeoJson(geometry);
  assert.equal(shape, 'line');
  assert.equal(parts.length, 2);
  assert.equal(vertexCount(parts), 5);
});

test('Polygon : l’anneau est fermé et le trou reste distinct', () => {
  const geometry = {
    type: 'Polygon',
    coordinates: [
      [
        [6.1, 46.2],
        [6.9, 46.2],
        [6.9, 46.5],
        [6.1, 46.5],
      ],
      [
        [6.3, 46.3],
        [6.4, 46.3],
        [6.4, 46.4],
      ],
    ],
  };
  const { parts, geometry: shape } = partsFromGeoJson(geometry);
  assert.equal(shape, 'polygon');
  assert.equal(parts.length, 2);
  assert.deepEqual(parts[0][0], parts[0][parts[0].length - 1]);
  assert.deepEqual(parts[1][0], parts[1][parts[1].length - 1]);
});

test('MultiPolygon : tous les contours sont lus', () => {
  const geometry = {
    type: 'MultiPolygon',
    coordinates: [
      [
        [
          [0, 0],
          [1, 0],
          [1, 1],
        ],
      ],
      [
        [
          [2, 2],
          [3, 2],
          [3, 3],
        ],
      ],
    ],
  };
  const { parts } = partsFromGeoJson(geometry);
  assert.equal(parts.length, 2);
});

test('Overpass : une relation rend un tronçon par membre', () => {
  const element = {
    type: 'relation',
    id: 42,
    tags: { name: 'Canal', waterway: 'canal' },
    members: [
      {
        type: 'way',
        geometry: [
          { lat: 30.1, lon: 32.3 },
          { lat: 30.2, lon: 32.4 },
        ],
      },
      {
        type: 'way',
        geometry: [
          { lat: 30.2, lon: 32.4 },
          { lat: 30.3, lon: 32.5 },
        ],
      },
    ],
  };
  const object = readGeometryObject({ kind: 'canal', source: 'OSM', element });
  assert.equal(object.parts.length, 2);
  assert.equal(object.vertices, 4);
  assert.equal(object.title, 'Canal');
});

test('Un objet normalisé reprend sa géométrie entière', () => {
  const parts = [
    [
      [0, 0],
      [0, 1],
    ],
    [
      [1, 1],
      [1, 2],
    ],
  ];
  const object = readGeometryObject({
    kind: 'route',
    source: 'test',
    record: { id: 'r', title: 'R', parts, geometry: 'line' },
  });
  assert.equal(object.parts.length, 2);
  assert.equal(object.vertices, 4);
  assert.deepEqual(object.bounds, [0, 0, 1, 2]);
});

test('L’arc dérivé est déclaré dérivé et garde ses deux extrémités', () => {
  const arc = deriveArc({ lon: 32.3, lat: 29.9 }, { lon: 32.6, lat: 31.3 }, {
    steps: 16,
    kind: 'route',
    title: 'Suez',
    source: 'test',
  });
  assert.equal(arc.derived, true);
  assert.equal(arc.vertices, 17);
  assert.deepEqual(arc.derivedFrom, [
    [32.3, 29.9],
    [32.6, 31.3],
  ]);
  const bounds = boundsOfParts(arc.parts);
  assert.ok(Math.abs(bounds[3] - bounds[1]) > 1);
});

test('La longueur additionne tous les tronçons', () => {
  const km = partLengthKm([
    [0, 0],
    [0, 1],
  ]);
  assert.ok(km > 110 && km < 112, `1° de latitude = ${km} km`);
});

test('Le relevé de couche garde chaque objet et son compte', () => {
  const features = [
    readGeometryObject({
      kind: 'river',
      source: 'test',
      record: {
        id: 'a',
        title: 'A',
        geometry: 'line',
        parts: [
          [
            [0, 0],
            [0, 1],
          ],
        ],
      },
    }),
  ];
  const payload = layerPayload({
    id: 'test',
    label: 'Test',
    family: 'river',
    provider: 'test',
    attribution: 'test',
    license: 'test',
    features,
  });
  assert.equal(payload.count, 1);
  assert.equal(payload.vertices, 2);
  assert.equal(payload.geometry, 'line');
  assert.ok(payload.bounds);
});
