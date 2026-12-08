import assert from 'node:assert/strict';
import test from 'node:test';

import {
  MAP_VIEW_MIN_ALTITUDE_M,
  MAP_VIEW_REQUEST_EVENT,
  parseMapView,
  registerMapViewListener,
  requestMapView,
} from './mapView.js';

test('a complete view request is accepted as numbers', () => {
  assert.deepEqual(
    parseMapView({ longitude: -95, latitude: 33, altitude: 3e7 }),
    {
      longitude: -95,
      latitude: 33,
      altitude: 3e7,
    },
  );
  assert.deepEqual(
    parseMapView({ longitude: '-95.5', latitude: '33.5', altitude: '9000' }),
    { longitude: -95.5, latitude: 33.5, altitude: 9000 },
  );
});

test('a request below the minimum altitude is refused, not clamped', () => {
  assert.equal(parseMapView({ longitude: 0, latitude: 0, altitude: 10 }), null);
  assert.ok(MAP_VIEW_MIN_ALTITUDE_M > 0);
});

test('a request off the globe or without numbers is refused', () => {
  assert.equal(parseMapView(), null);
  assert.equal(parseMapView({ latitude: 0, altitude: 1e6 }), null);
  assert.equal(parseMapView({ longitude: 0, altitude: 1e6 }), null);
  assert.equal(
    parseMapView({ longitude: 0, latitude: 91, altitude: 1e6 }),
    null,
  );
  assert.equal(
    parseMapView({ longitude: 0, latitude: 0, altitude: Number.NaN }),
    null,
  );
});

test('an invalid request never reaches the camera listener', () => {
  const seen = [];
  const target = {
    handlers: new Set(),
    addEventListener(type, fn) {
      if (type === MAP_VIEW_REQUEST_EVENT) this.handlers.add(fn);
    },
    removeEventListener(type, fn) {
      if (type === MAP_VIEW_REQUEST_EVENT) this.handlers.delete(fn);
    },
    dispatchEvent(event) {
      for (const fn of this.handlers) fn(event);
      return true;
    },
  };
  const stop = registerMapViewListener(target, (detail) => seen.push(detail));
  assert.equal(requestMapView({ longitude: 0 }, target), false);
  assert.equal(
    requestMapView({ longitude: -95, latitude: 33, altitude: 3e7 }, target),
    true,
  );
  assert.deepEqual(seen, [{ longitude: -95, latitude: 33, altitude: 3e7 }]);
  stop();
  assert.equal(
    requestMapView({ longitude: -95, latitude: 33, altitude: 3e7 }, target),
    true,
  );
  assert.equal(seen.length, 1);
});
