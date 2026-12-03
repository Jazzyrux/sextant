import assert from 'node:assert/strict';
import test from 'node:test';
import { layerMetrics, metricOf, normalizeLayerPoint } from './layerItems.js';

/**
 * The layer must read one shape whatever produced the point. These tests hold
 * the two properties that matter: a census point keeps its population, and a
 * register point carries its own metric instead of being read as a point
 * without inhabitants.
 */

test('un point de recensement garde sa population', () => {
  const point = normalizeLayerPoint({ name: 'Paris', lat: 48.85, lon: 2.35, population: 2145906 });
  assert.equal(point.metric, 'population');
  assert.equal(point.value, 2145906);
  assert.equal(point.population, 2145906);
  assert.equal(point.metricLabel, 'habitants');
});

test('un point de registre porte ses entreprises, pas une population nulle', () => {
  const point = normalizeLayerPoint({
    name: 'Issy-les-Moulineaux',
    lat: 48.82,
    lon: 2.26,
    metric: 'companies',
    value: 12,
  });
  assert.equal(point.metric, 'companies');
  assert.equal(point.value, 12);
  // Missing population stays missing: it is not 0.
  assert.equal(point.population, null);
  assert.equal(point.metricLabel, 'entreprises');
  assert.equal(metricOf(point).value, 12);
});

test('un point sans mesure reste sans valeur', () => {
  const point = normalizeLayerPoint({ name: 'Unknown', lat: 1, lon: 2 });
  assert.equal(point.metric, 'none');
  assert.equal(point.value, null);
  assert.equal(metricOf(point).value, null);
});

test('le résumé compte chaque mesure séparément', () => {
  const summary = layerMetrics([
    { metric: 'companies', value: 3 },
    { metric: 'companies', value: 4 },
    { population: 1000 },
    { metric: 'companies', value: null },
  ]);
  assert.equal(summary.total, 4);
  assert.equal(summary.metrics.companies.points, 3);
  assert.equal(summary.metrics.companies.measured, 2);
  assert.equal(summary.metrics.companies.sum, 7);
  assert.equal(summary.metrics.population.sum, 1000);
});
