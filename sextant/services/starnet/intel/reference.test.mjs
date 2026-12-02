import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CITY_REFERENCE,
  compareDistribution,
  referenceWeights,
} from './reference.js';

test('population weights sum to one and carry their basis', () => {
  const weights = referenceWeights([
    { name: 'Paris', country: 'FR' },
    { name: 'Lyon', country: 'FR' },
    { name: 'Atlantide', country: 'FR' },
  ]);
  assert.equal(weights.length, 3);
  assert.equal(weights[2].population, null);
  assert.equal(weights[2].share, null);
  assert.equal(weights[0].basis, 'reported');
  const sum = weights.reduce((total, row) => total + (row.share || 0), 0);
  assert.ok(Math.abs(sum - 1) < 1e-9);
});

test('GDP weighting is labelled estimated and stays proportional', () => {
  const [paris, lyon] = referenceWeights(
    [
      { name: 'Paris', country: 'FR' },
      { name: 'Lyon', country: 'FR' },
    ],
    { weight: 'gdp' },
  );
  assert.equal(paris.basis, 'estimated');
  const expected =
    CITY_REFERENCE.Paris.population / CITY_REFERENCE.Lyon.population;
  assert.ok(Math.abs(paris.value / lyon.value - expected) < 1e-6);
});

test('the comparison reports the gap in points and an index', () => {
  const result = compareDistribution({
    places: [
      { name: 'Paris', country: 'FR' },
      { name: 'Lyon', country: 'FR' },
    ],
    observed: new Map([
      ['Paris', 100],
      ['Lyon', 5],
    ]),
  });
  assert.equal(result.total, 105);
  const paris = result.rows.find((row) => row.name === 'Paris');
  assert.ok(paris.index > 1);
  assert.ok(paris.points > 0);
  assert.equal(result.rows[0].name, 'Paris');
  assert.ok(result.under.some((row) => row.name === 'Lyon'));
});

test('a city without a reference series is never ranked', () => {
  const result = compareDistribution({
    places: [{ name: 'Ville inconnue', country: 'FR' }],
    observed: { 'Ville inconnue': 5 },
  });
  assert.deepEqual(result.rows, []);
  assert.equal(result.label.includes('Population'), true);
});
