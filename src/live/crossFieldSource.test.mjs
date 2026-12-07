import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createCrossFieldSource,
  normalizeCrossFieldRows,
} from './crossFieldSource.mjs';

const fields = {
  a: { key: 'gdp', label: 'PIB', unit: '€' },
  b: { key: 'businesses', label: 'Entreprises', unit: '' },
};

test('joined rows become live features with both readings', () => {
  const features = normalizeCrossFieldRows(
    [
      { id: '75001', lat: '48.862', lon: '2.336', gdp: '84213', businesses: 1240 },
      { id: '75002', lat: 48.868, lon: 2.341, gdp: 51000, businesses: 0 },
      // No businesses reading: the zone has no cell in a crossing.
      { id: '75003', lat: 48.863, lon: 2.361, gdp: 40000 },
      // No coordinate: nothing to place.
      { id: '75004', lon: 2.35, gdp: 12000, businesses: 30 },
    ],
    fields,
  );
  assert.equal(features.length, 2);
  assert.deepEqual(features[0], {
    id: '75001',
    lat: 48.862,
    lon: 2.336,
    props: { gdp: 84213, businesses: 1240 },
  });
  assert.equal(features[1].props.businesses, 0);
});

test('the source adapter keeps the loader as the only upstream seam', async () => {
  const source = createCrossFieldSource({
    id: 'gdp-businesses-postal',
    name: 'PIB × entreprises',
    family: 'Économie et échanges',
    fields,
    load: async () => [
      { id: 'A', lat: 1, lon: 2, gdp: 10, businesses: 4 },
    ],
  });
  const features = await source.features();
  assert.equal(features.length, 1);
  assert.equal(features[0].props.gdp, 10);
  assert.equal(source.id, 'gdp-businesses-postal');
  assert.throws(
    () => createCrossFieldSource({ fields, load: async () => [] }),
    /id/,
  );
  assert.throws(
    () => createCrossFieldSource({ id: 'x', fields: { a: fields.a, b: fields.a }, load: async () => [] }),
    /distinct/,
  );
});
