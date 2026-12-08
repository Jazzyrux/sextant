import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildTerritories,
  paintTerritories,
  resetTerritoryUnits,
  territoryIdOf,
} from './territoryLayer.js';

const SQUARE = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
  [0, 0],
];

const UNITS = [
  { id: 'FR', iso3: 'FRA', name: 'France', polygons: [[SQUARE]] },
  { id: 'CA', iso3: 'CAN', name: 'Canada', polygons: [[SQUARE]] },
  { id: 'BR', iso3: 'BRA', name: 'Brazil', polygons: [[SQUARE]] },
];

function CesiumStub() {
  const added = [];
  return {
    added,
    Cesium: {
      Cartesian3: { fromDegreesArray: (flat) => ({ flat }) },
      PolygonHierarchy: class {
        constructor(positions, holes = []) {
          this.positions = positions;
          this.holes = holes;
        }
      },
      Color: {
        fromCssColorString: (css) => ({
          css,
          withAlpha(alpha) {
            return { css, alpha };
          },
        }),
      },
      ClassificationType: { TERRAIN: 1 },
    },
    dataSource: {
      name: 'test-territories',
      entities: {
        removeAll() {
          added.length = 0;
        },
        add(entity) {
          added.push(entity);
          return entity;
        },
      },
    },
  };
}

test('a ladder group names its territory by ISO-2 or ISO-3', () => {
  assert.equal(territoryIdOf({ key: 'country:FR' }), 'FR');
  assert.equal(territoryIdOf({ key: 'country:CA/region:quebec' }), 'CA');
  assert.equal(territoryIdOf({ key: 'country:FRA' }), 'FRA');
  assert.equal(territoryIdOf({ country: 'br' }), 'BR');
  assert.equal(territoryIdOf({ key: 'world' }), null);
});

test('an ISO-3 row still finds its country in the pack', () => {
  const built = buildTerritories({
    rows: [{ key: 'country:FRA', value: 12 }],
    units: UNITS,
  });
  assert.equal(built.fills.length, 1);
  assert.equal(built.fills[0].id, 'FR');
  assert.equal(built.unmatched.length, 0);
});

test('only measured territories are filled, the rest are reported', () => {
  const built = buildTerritories({
    rows: [
      { key: 'country:FR', value: 100, label: 'France' },
      { key: 'country:CA', value: 500, label: 'Canada' },
      { key: 'country:BR', value: null, label: 'Brésil' },
      { key: 'country:ZZ', value: 42, label: 'Inconnu' },
    ],
    units: UNITS,
  });
  assert.equal(built.measured, 2);
  assert.equal(built.fills.length, 2);
  assert.deepEqual(
    built.missing.map((row) => row.id),
    ['BR'],
  );
  assert.deepEqual(
    built.unmatched.map((row) => row.id),
    ['ZZ'],
  );
  // A blank cell is never painted at the ramp's cold end.
  const brazil = built.fills.find((fill) => fill.id === 'BR');
  assert.equal(brazil, undefined);
});

test('the legend names the classes and their colours', () => {
  const built = buildTerritories({
    rows: [
      { key: 'country:FR', value: 10 },
      { key: 'country:CA', value: 20 },
      { key: 'country:BR', value: 30 },
    ],
    units: UNITS,
    count: 3,
  });
  assert.ok(built.legend.length >= 1);
  for (const row of built.legend) {
    assert.match(row.color, /^rgba?\(/);
    assert.equal(typeof row.label, 'string');
    assert.ok(row.label.length > 0);
  }
  // Distinct values land on distinct classes of the ramp.
  const colors = new Set(built.fills.map((fill) => fill.color));
  assert.ok(colors.size >= 2);
});

test('a multipolygon paints one part per ring set', () => {
  const second = SQUARE.map(([x, y]) => [x + 10, y]);
  const built = buildTerritories({
    rows: [{ key: 'country:FR', value: 5 }],
    units: [{ id: 'FR', name: 'France', polygons: [[SQUARE], [second]] }],
  });
  const stub = CesiumStub();
  const parts = paintTerritories({
    Cesium: stub.Cesium,
    dataSource: stub.dataSource,
    fills: built.fills,
  });
  assert.equal(parts, 2);
  // One polygon per part, carrying both its fill and its border. Draping every
  // territory (TERRAIN classification + clamped outline) froze the published
  // globe, so the contract is one flat polygon, never a ground primitive.
  assert.equal(stub.added.length, 2);
  assert.equal(stub.added[0].properties.territory, 'FR');
  assert.equal(stub.added[0].polygon.height, 0);
  assert.equal(stub.added[0].polygon.outline, true);
  assert.equal(stub.added[0].polygon.classificationType, undefined);
});

test('the layer fade multiplies into the fill alpha', () => {
  const built = buildTerritories({
    rows: [{ key: 'country:FR', value: 5 }],
    units: UNITS,
  });
  const stub = CesiumStub();
  paintTerritories({
    Cesium: stub.Cesium,
    dataSource: stub.dataSource,
    fills: built.fills,
    alpha: 0.5,
  });
  const material = stub.added[0].polygon.material;
  const expected = built.fills[0].alpha * 0.5;
  assert.ok(Math.abs(material.alpha - expected) < 1e-9);
});

test('a pack whose decode fails is not cached as empty', async () => {
  resetTerritoryUnits();
  let calls = 0;
  const loader = async () => {
    calls += 1;
    if (calls === 1) throw new Error('offline');
    return {
      meta: { decimals: 0 },
      features: [
        {
          iso2: 'FR',
          iso: 'FRA',
          name: 'France',
          polygons: [[[0, 0, 1, 0, 0, 1, -1, 0, 0, -1]]],
        },
      ],
    };
  };
  const { loadTerritoryUnits } = await import('./territoryLayer.js');
  await assert.rejects(() => loadTerritoryUnits({ loader }));
  const units = await loadTerritoryUnits({ loader });
  assert.equal(units.length, 1);
  assert.equal(units[0].id, 'FR');
  assert.equal(units[0].polygons[0][0].length, 5);
  resetTerritoryUnits();
});
