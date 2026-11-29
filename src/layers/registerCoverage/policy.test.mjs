import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACCESS_ORDER,
  accessColor,
  accessSize,
  accessLegend,
  priorityGaps,
} from './policy.js';

test('each access model has its own colour', () => {
  const colors = new Set(ACCESS_ORDER.map((access) => accessColor(access)));
  assert.equal(colors.size, ACCESS_ORDER.length);
  assert.equal(accessColor('unknown'), '#9ca6b0');
});

test('open registers are drawn bigger, and the book adds weight', () => {
  assert.ok(accessSize('open-bulk') > accessSize('search'));
  assert.ok(accessSize('open-api', 200) > accessSize('open-api', 0));
  assert.ok(accessSize('paid', 100000) <= 20);
});

test('the legend follows the order a collector cares about', () => {
  const legend = accessLegend({ 'open-bulk': 4, paid: 9 });
  assert.deepEqual(
    legend.map((row) => row.access),
    ACCESS_ORDER,
  );
  assert.equal(legend[0].count, 4);
  assert.equal(legend[2].count, 0);
});

test('gaps are the countries with records but no machine access', () => {
  const gaps = priorityGaps([
    { country: 'FR', book: 120, blocked: false },
    { country: 'DE', book: 8, blocked: true },
    { country: 'NL', book: 15, blocked: true },
    { country: 'ES', book: 0, blocked: true },
  ]);
  assert.deepEqual(
    gaps.map((gap) => gap.country),
    ['NL', 'DE'],
  );
});
