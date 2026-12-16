import assert from 'node:assert/strict';
import test from 'node:test';

import { mapPoints, polygonCentroid } from './mapPoints.js';

test('polygonCentroid calcule le centre d’un carré sans coordonnée saisie', () => {
  const centroid = polygonCentroid({
    type: 'Polygon',
    coordinates: [
      [
        [0, 0],
        [10, 0],
        [10, 4],
        [0, 4],
      ],
    ],
  });
  assert.deepEqual(centroid, { lat: 2, lon: 5 });
});

test('mapPoints expose les bureaux, armées, entités et villes de référence', () => {
  const map = mapPoints({ root: process.cwd() });
  assert.equal(map.version, 1);
  assert.equal(map.categories.offices.total, 6);
  assert.equal(map.categories.offices.located, 6);
  assert.equal(map.categories.armies.total, 85);
  assert.equal(map.categories.armies.located, 85);
  assert.equal(map.categories.entities.total, 1);
  assert.equal(map.categories.entities.located, 1);
  assert.equal(map.categories.intel.total, 33);
  assert.equal(map.categories.intel.located, 33);
  assert.equal(map.totals.points, 125);
  assert.equal(map.totals.located, 125);
  assert.equal(map.totals.unlocated, 0);
  assert.equal(map.points.length, 125);
  for (const point of map.points) {
    assert.ok(Number.isFinite(point.lat) && Number.isFinite(point.lon));
    assert.ok(point.positionBasis);
    assert.equal(typeof point.positionEstimated, 'boolean');
    assert.ok(point.source);
    assert.ok(point.entityId);
  }
  const offices = map.points.filter((point) => point.category === 'office');
  assert.ok(offices.every((point) => point.positionEstimated === true));
  assert.ok(offices.some((point) => point.officeId === 'acquisition'));
  const entity = map.points.find((point) => point.entityId === 'AO-ENT-01');
  assert.equal(entity.positionBasis, 'polygon-centroid');
  assert.equal(entity.positionEstimated, true);
  assert.match(entity.positionNote, /Natural Earth/);
  assert.ok(entity.lat < -4 && entity.lat > -18);
  assert.ok(entity.lon > 11 && entity.lon < 24);
  const paris = map.points.find((point) => point.entityId === 'intel:city:Paris');
  assert.equal(paris.positionBasis, 'city-gazetteer');
  assert.equal(paris.positionEstimated, false);
  const coverageBlocker = map.blockers.find(
    (blocker) => blocker.category === 'coverage' && blocker.count === 17,
  );
  assert.ok(coverageBlocker);
  assert.equal(coverageBlocker.source, 'docs/dataset-coverage.json');
  const armyBlocker = map.blockers.find(
    (blocker) =>
      blocker.category === 'army' &&
      blocker.source === '.gev/agents/country-army.json',
  );
  assert.ok(armyBlocker);
  assert.match(armyBlocker.reason, /85 registres/);
});
