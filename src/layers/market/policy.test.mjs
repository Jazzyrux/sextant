import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cellAlpha,
  cellBounds,
  cellSizeDegrees,
  deviationColor,
  deviationLabel,
  deviationSize,
  drawableRoute,
  routeWidth,
} from './index.js';

// The pure arithmetic of the three market views, now in one file. The geometry
// is the server's, so a cell drawn on the globe covers what the API counted.

test('a cell grows in longitude as the latitude rises', () => {
  const paris = cellSizeDegrees(2, 48.85);
  const dakar = cellSizeDegrees(2, 14.7);
  assert.ok(paris.lonDeg > dakar.lonDeg);
  assert.ok(Math.abs(paris.latDeg - dakar.latDeg) < 1e-9);
});

test('the bounds are centred on the cell the server reported', () => {
  const bounds = cellBounds(48.85914, 2.36252, 2);
  assert.ok(bounds.west < 2.36252 && bounds.east > 2.36252);
  assert.ok(bounds.south < 48.85914 && bounds.north > 48.85914);
  assert.ok(Math.abs((bounds.west + bounds.east) / 2 - 2.36252) < 1e-9);
});

test('a missing coordinate has no bounds, and opacity is bounded', () => {
  assert.equal(cellBounds(null, 2), null);
  assert.equal(cellAlpha(0), 0.12);
  assert.ok(cellAlpha(1) <= 0.72);
  assert.ok(cellAlpha(0.02) < cellAlpha(0.2));
});

const stops = [
  { order: 1, name: 'Dépôt', lat: 45.76, lon: 4.83 },
  { order: 2, name: 'Client', lat: 45.77, lon: 4.84 },
];

test('a route needs two located stops and a distance', () => {
  assert.equal(drawableRoute({ stops, km: 12 }), true);
  assert.equal(drawableRoute({ stops: stops.slice(0, 1), km: 0 }), false);
  assert.equal(
    drawableRoute({ stops: [{ lat: null, lon: null }], km: 3 }),
    false,
  );
  assert.equal(drawableRoute(null), false);
});

test('a longer tour is drawn thinner but never disappears', () => {
  assert.ok(routeWidth(5) > routeWidth(500));
  assert.ok(routeWidth(5000) >= 2);
  assert.ok(routeWidth(0) <= 7);
});

test('over, under and aligned read differently', () => {
  assert.notEqual(deviationColor(1.8), deviationColor(0.5));
  assert.equal(deviationColor(1.0), deviationColor(0.95));
  assert.equal(deviationColor(null), deviationColor(1));
});

test('a bigger surprise is a bigger point', () => {
  assert.ok(deviationSize(4) > deviationSize(1.2));
  assert.ok(deviationSize(0.2) > deviationSize(1));
  assert.ok(deviationSize(1) <= 8);
});

test('the label carries points and index, or nothing', () => {
  assert.equal(
    deviationLabel({ points: 10.6, index: 21.83 }),
    '+10.6 pts · ×21.83',
  );
  assert.equal(
    deviationLabel({ points: -3.2, index: 0.5 }),
    '-3.2 pts · ×0.50',
  );
  assert.equal(deviationLabel({}), '');
});
