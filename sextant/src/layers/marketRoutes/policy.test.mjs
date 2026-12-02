import test from 'node:test';
import assert from 'node:assert/strict';
import { drawableRoute, routeWidth } from './policy.js';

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
