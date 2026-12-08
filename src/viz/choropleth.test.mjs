import test from 'node:test';
import assert from 'node:assert/strict';

import {
  NO_DATA_FILL,
  buildChoropleth,
  choroplethOutline,
  normalizePolygons,
  normalizeRing,
  polygonHoleCount,
  polygonsAnchor,
  polygonsBbox,
} from './choropleth.js';
import { createRampScale } from './colorRamp.js';

/** A closed square, in [lon, lat] order, as Natural Earth packs decode to. */
const square = (lon, lat, size = 1) => [
  [lon, lat],
  [lon + size, lat],
  [lon + size, lat + size],
  [lon, lat + size],
  [lon, lat],
];

test('a ring needs four valid points inside the world', () => {
  assert.equal(
    normalizeRing([
      [0, 0],
      [1, 0],
      [1, 1],
    ]),
    null,
  );
  assert.equal(
    normalizeRing([
      [0, 0],
      [1, 0],
      [1, 1],
      [400, 1],
    ]),
    null,
  );
  const ring = normalizeRing(square(2, 46));
  assert.equal(ring.length, 5);
});

test('one polygon and a multipolygon are both readable', () => {
  const single = normalizePolygons([square(0, 0), square(0.2, 0.2, 0.1)]);
  assert.equal(single.length, 1);
  assert.equal(single[0].length, 2, 'the second ring is a hole');

  const multi = normalizePolygons([[square(0, 0)], [square(5, 5)]]);
  assert.equal(multi.length, 2);
  assert.equal(polygonHoleCount(multi), 0);
  assert.equal(normalizePolygons([]).length, 0);
  assert.equal(normalizePolygons(null).length, 0);
});

test('the bbox and the anchor the card uses come from the outer ring', () => {
  const polygons = normalizePolygons([
    [square(10, 40), square(10.2, 40.2, 0.1)],
  ]);
  const bbox = polygonsBbox(polygons);
  assert.deepEqual(bbox, { west: 10, south: 40, east: 11, north: 41 });
  const anchor = polygonsAnchor(polygons);
  assert.ok(anchor.lon > 10 && anchor.lon < 11);
  assert.ok(anchor.lat > 40 && anchor.lat < 41);
  assert.equal(polygonsBbox(normalizePolygons([])), null);
  assert.equal(polygonsAnchor(normalizePolygons([])), null);
});

test('a value becomes a territory fill, and a blank becomes no-data', () => {
  const scale = createRampScale({
    values: [10, 100],
    breaks: [50, 100],
  });
  const result = buildChoropleth({
    units: [
      { id: 'FR', value: 100, polygons: [square(2, 46)] },
      { id: 'NO', value: 10, polygons: [square(10, 62)] },
      { id: 'AQ', value: null, polygons: [square(0, -80)] },
      { id: 'XX', polygons: [square(0, 0)] },
      { id: 'BAD', value: 5, polygons: [] },
    ],
    scale,
  });
  assert.equal(result.fills.length, 4, 'the unit with no ring is dropped');
  assert.equal(result.measured, 2);
  assert.deepEqual(
    result.missing.map((row) => row.id),
    ['AQ', 'XX'],
  );
  const antarctica = result.fills.find((fill) => fill.id === 'AQ');
  assert.equal(antarctica.color, NO_DATA_FILL);
  assert.equal(antarctica.value, null);
  const france = result.fills.find((fill) => fill.id === 'FR');
  assert.notEqual(france.color, NO_DATA_FILL);
  assert.equal(france.value, 100);
  assert.ok(france.alpha >= 0.18 && france.alpha <= 0.62);
  assert.ok(result.bbox.west <= 0 && result.bbox.east >= 11);
});

test('a fill keeps an outline of its own hue', () => {
  const outline = choroplethOutline({
    color: 'rgba(13, 33, 55, 0.4)',
    alpha: 0.4,
  });
  assert.equal(outline, 'rgba(13, 33, 55, 0.92)');
  assert.equal(choroplethOutline({ color: '#0d2137' }), '#0d2137');
});

test('the builder refuses to run without a scale', () => {
  assert.throws(() => buildChoropleth({ units: [] }), TypeError);
});
