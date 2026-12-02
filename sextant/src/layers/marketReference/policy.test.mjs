import test from 'node:test';
import assert from 'node:assert/strict';
import { deviationColor, deviationLabel, deviationSize } from './policy.js';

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
