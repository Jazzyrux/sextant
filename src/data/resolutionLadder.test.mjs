import test from 'node:test';
import assert from 'node:assert/strict';

import {
  LADDER_LEVELS,
  aggregateAtLevel,
  availableLevels,
  bboxOf,
  cameraZoom,
  declaredLevel,
  filterByBbox,
  heatCells,
  levelForZoom,
  normalizeLevel,
  pickLevel,
  rollUp,
  rowKey,
  rowsAtLevel,
  shouldRedraw,
  viewRectangleDegrees,
  zoomFromSpan,
} from './resolutionLadder.mjs';

const country = (country, name, value, extra = {}) => ({
  level: 'country',
  country,
  name,
  value,
  lat: extra.lat ?? 48,
  lon: extra.lon ?? 2,
  ...extra,
});

const city = (country, name, value, extra = {}) => ({
  level: 'city',
  country,
  city: name,
  name,
  value,
  lat: extra.lat ?? 45,
  lon: extra.lon ?? 4,
  ...extra,
});

test('the four levels are the contract, in order', () => {
  assert.deepEqual([...LADDER_LEVELS], ['world', 'country', 'region', 'city']);
});

test('published dialects are normalized, unknown ones stay unknown', () => {
  assert.equal(normalizeLevel('commune'), 'city');
  assert.equal(normalizeLevel('PROVINCE'), 'region');
  assert.equal(normalizeLevel('nuts'), 'region');
  assert.equal(normalizeLevel('national'), 'country');
  assert.equal(normalizeLevel('galaxy'), 'unknown');
  assert.equal(declaredLevel({ granularity: 'town' }), 'city');
  assert.equal(declaredLevel({ scale: 'planet' }), 'world');
  assert.equal(declaredLevel({}), 'unknown');
});

test('the zoom thresholds are the ones the layer reads on the globe', () => {
  assert.equal(levelForZoom(0), 'world');
  assert.equal(levelForZoom(3), 'world');
  assert.equal(levelForZoom(3.5), 'country');
  assert.equal(levelForZoom(5), 'country');
  assert.equal(levelForZoom(6), 'region');
  assert.equal(levelForZoom(8), 'region');
  assert.equal(levelForZoom(8.6), 'city');
  assert.equal(levelForZoom(14), 'city');
  assert.equal(levelForZoom(null), 'world');
});

test('the picked level is the finest the zoom allows and the data holds', () => {
  const available = new Set(['country', 'region', 'city']);
  assert.equal(pickLevel(1, available), 'country');
  assert.equal(pickLevel(6, available), 'region');
  assert.equal(pickLevel(12, available), 'city');
  // Only countries published: a city-level zoom must not invent provinces.
  assert.equal(pickLevel(12, new Set(['country'])), 'country');
  // Only cities published: no coarser level is fabricated, the finest speaks.
  assert.equal(pickLevel(1, new Set(['city'])), 'city');
  assert.equal(pickLevel(4, availableLevels([])), null);
});

test('a row only belongs to a level whose keys it carries', () => {
  assert.equal(rowKey({ country: 'FR' }, 'country'), 'country:FR');
  assert.equal(
    rowKey({ country: 'FR', regionCode: 'IDF' }, 'region'),
    'country:FR/region:idf',
  );
  assert.equal(
    rowKey({ country: 'FR', regionCode: 'IDF' }, 'region'),
    rowKey({ country: 'fr', region: 'IDF' }, 'region'),
  );
  // A city without a country is not a city: it is left out, never re-homed.
  assert.equal(rowKey({ city: 'Lyon' }, 'city'), null);
  assert.equal(rowKey({ country: 'FR' }, 'city'), null);
  // A city does not need its region to be placed.
  assert.equal(
    rowKey({ country: 'FR', city: 'Lyon' }, 'city'),
    'country:FR/city:lyon',
  );
  assert.equal(rowKey({ country: 'FR' }, 'region'), null);
});

test('a numeric atlas level falls through to the declared granularity', () => {
  // CKAN atlas points carry `level: 1..3` (a rank, not a name) next to
  // `granularity`: reading the rank as a level would leave the row unreadable.
  assert.equal(declaredLevel({ level: 2, granularity: 'commune' }), 'city');
  assert.equal(declaredLevel({ level: 1 }), 'unknown');
  assert.equal(normalizeLevel('dataset'), 'region');
  assert.equal(normalizeLevel('subnational'), 'region');
  assert.equal(normalizeLevel('site'), 'city');
});

test('the published dialects keep their place keys', () => {
  // INSEE commune: no `city` field, its name is the place.
  assert.equal(
    rowKey({ country: 'FR', granularity: 'commune', name: 'Lyon' }, 'city'),
    'country:FR/city:lyon',
  );
  // A province point names itself.
  assert.equal(
    rowKey({ country: 'CA', level: 'province', name: 'Ontario' }, 'region'),
    'country:CA/region:ontario',
  );
});

test('rows at a level exclude the ones that cannot be placed there', () => {
  const rows = [
    country('FR', 'France', 100),
    city('FR', 'Lyon', 10),
    city(null, 'Atlantide', 5),
    { level: 'unknown', country: 'FR', value: 3 },
  ];
  assert.equal(rowsAtLevel(rows, 'city').length, 1);
  assert.equal(rowsAtLevel(rows, 'country').length, 1);
  assert.deepEqual([...availableLevels(rows)].sort(), ['city', 'country']);
});

test('a country total is not recomputed from a partial city list', () => {
  const cities = [city('FR', 'Lyon', 10), city('FR', 'Paris', 30)];
  assert.equal(rollUp(cities, { level: 'country' }).value, null);
  assert.equal(
    rollUp(cities, { level: 'country' }).reason,
    'partition_incomplete',
  );
  const complete = rollUp(cities, { level: 'country', complete: true });
  assert.equal(complete.value, 40);
  assert.equal(complete.rows, 2);
  const mixed = rollUp(
    [
      city('FR', 'Lyon', 10, { source: 'insee' }),
      city('FR', 'Paris', 30, { source: 'eurostat' }),
    ],
    { level: 'country', complete: true },
  );
  assert.equal(mixed.value, null);
  assert.equal(mixed.reason, 'mixed_series');
});

test('aggregation sums one series, reports several, and never misses a value', () => {
  const rows = [
    city('FR', 'Lyon', 10, { lat: 45.76, lon: 4.83 }),
    city('FR', 'Lyon', 15, { lat: 45.7, lon: 4.8 }),
    city('FR', 'Villeurbanne', 5, { lat: 45.77, lon: 4.88 }),
    // No measurement: not a data point at this level.
    { level: 'city', country: 'FR', city: 'Vide', lat: 45, lon: 4 },
  ];
  const aggregated = aggregateAtLevel(rows, 'city');
  assert.equal(aggregated.available, true);
  assert.equal(aggregated.rows, 2);
  const lyon = aggregated.groups.find((group) => group.city === 'Lyon');
  assert.equal(lyon.value, 25);
  assert.equal(lyon.count, 2);
  // The position is a published one — the largest contributor — not a centroid.
  assert.equal(lyon.lat, 45.7);
  assert.equal(lyon.mixedSeries, false);

  const twoSources = aggregateAtLevel(
    [
      city('FR', 'Lyon', 10, { source: 'insee' }),
      city('FR', 'Lyon', 5, { source: 'insee' }),
      city('FR', 'Lyon', 99, { source: 'eurostat' }),
    ],
    'city',
  );
  assert.equal(twoSources.groups[0].series, 2);
  assert.equal(twoSources.groups[0].mixedSeries, true);
  // The widest series wins; providers are never added together (10+5+99 is
  // not a number any source published).
  assert.equal(twoSources.groups[0].value, 15);
  assert.equal(twoSources.groups[0].source, 'insee');
  const tied = aggregateAtLevel(
    [
      city('FR', 'Lyon', 10, { source: 'insee' }),
      city('FR', 'Lyon', 99, { source: 'eurostat' }),
    ],
    'city',
  );
  assert.equal(tied.groups[0].series, 2);
  assert.equal(tied.groups[0].value, 99);
});

test('a level with no data says so instead of drawing an empty map', () => {
  const aggregated = aggregateAtLevel([country('FR', 'France', 100)], 'city');
  assert.equal(aggregated.level, 'city');
  assert.equal(aggregated.available, false);
  assert.deepEqual(aggregated.groups, []);
});

test('the heat weights are normalized on the densest cell', () => {
  const cells = heatCells([
    city('FR', 'Paris', 100, { lat: 48.85, lon: 2.35 }),
    city('FR', 'Lyon', 40, { lat: 45.76, lon: 4.83 }),
    city('FR', 'Vide', 0),
    city('FR', 'Sans position', 20, { lat: null, lon: null }),
  ]);
  assert.equal(cells.length, 2);
  assert.equal(cells[0].key, 'country:FR/city:paris');
  assert.equal(cells[0].weight, 1);
  assert.equal(cells[1].weight, 0.4);
  assert.ok(cells.every((cell) => cell.weight >= 0 && cell.weight <= 1));
});

test('a window filters what the camera can see', () => {
  const rows = [
    city('FR', 'Paris', 100, { lat: 48.85, lon: 2.35 }),
    city('FR', 'Marseille', 40, { lat: 43.3, lon: 5.4 }),
    city('ES', 'Madrid', 30, { lat: 40.4, lon: -3.7 }),
  ];
  const france = { west: -5, south: 42, east: 8, north: 51 };
  assert.deepEqual(
    filterByBbox(rows, france).map((row) => row.city),
    ['Paris', 'Marseille'],
  );
  assert.equal(filterByBbox(rows, null).length, 3);
  assert.equal(bboxOf(rows).north, 48.85);
  assert.equal(bboxOf([]), null);
});

test('a camera rectangle becomes a window in degrees, or nothing', () => {
  const radians = (degrees) => (degrees * Math.PI) / 180;
  const window = viewRectangleDegrees({
    west: radians(-5),
    south: radians(42),
    east: radians(8),
    north: radians(51),
  });
  assert.ok(Math.abs(window.west - -5) < 1e-9);
  assert.ok(Math.abs(window.north - 51) < 1e-9);
  // A window that wraps the whole globe is not a view: it describes nothing.
  assert.equal(
    viewRectangleDegrees({
      west: radians(170),
      south: 0,
      east: radians(-170),
      north: radians(10),
    }),
    null,
  );
  assert.equal(viewRectangleDegrees(null), null);
  assert.equal(viewRectangleDegrees({ west: NaN }), null);
});

test('a camera that trembles does not repaint forty thousand points', () => {
  const bbox = { west: -5, south: 42, east: 8, north: 51 };
  assert.equal(
    shouldRedraw({ level: 'city', bbox }, { level: 'city', bbox: { ...bbox } }),
    false,
  );
  assert.equal(
    shouldRedraw(
      { level: 'city', bbox },
      { level: 'region', bbox: { ...bbox } },
    ),
    true,
  );
  const moved = { west: 0, south: 44, east: 13, north: 53 };
  assert.equal(
    shouldRedraw({ level: 'city', bbox }, { level: 'city', bbox: moved }),
    true,
  );
});

test('the camera zoom is the width it sees, in degrees', () => {
  assert.equal(zoomFromSpan(360), 0);
  assert.equal(zoomFromSpan(1), Math.log2(360));
  assert.equal(zoomFromSpan(0), 18);
  const world = cameraZoom({ height: 20_000_000, pixelHeight: 900 });
  assert.ok(world <= 3, `world zoom was ${world}`);
  const country = cameraZoom({ height: 800_000, pixelHeight: 900 });
  assert.ok(country > 5 && country < 6, `country zoom was ${country}`);
  const street = cameraZoom({ height: 60_000, pixelHeight: 900 });
  assert.ok(street >= 8.5, `street zoom was ${street}`);
  assert.equal(cameraZoom({ height: null }), null);
});
