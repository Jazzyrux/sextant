import test from 'node:test';
import assert from 'node:assert/strict';
import { cellAlpha, cellBounds, cellSizeDegrees } from './policy.js';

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
