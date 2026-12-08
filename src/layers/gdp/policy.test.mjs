import assert from 'node:assert/strict';
import test from 'node:test';

import {
  GDP_LEVEL_COLORS,
  gdpColor,
  gdpGroupLabel,
  gdpLabel,
  gdpLevels,
  gdpSize,
  gdpSources,
  gdpValue,
} from './policy.js';

test('GDP point size follows the converted value and stays neutral when absent', () => {
  assert.ok(gdpSize({ valueUsd: 1e13 }) > gdpSize({ valueUsd: 1e9 }));
  assert.equal(gdpSize({ value: null }), 5);
  assert.equal(gdpValue({ value: 10, valueUsd: 20 }), 20);
  assert.equal(gdpValue({ value: 10 }), 10);
  assert.equal(gdpValue({ value: 0 }), 0);
});

test('GDP labels keep the year, currency and source-derived measure', () => {
  assert.equal(
    gdpLabel({ name: 'France', valueUsd: 3_000_000_000_000, year: 2024 }),
    'France · 3 T USD (2024)',
  );
  assert.equal(
    gdpLabel({
      name: 'Toronto',
      value: 1_500_000_000,
      currency: 'CAD',
      year: 2022,
    }),
    'Toronto · 1,5 Md CAD (2022)',
  );
  assert.equal(gdpLabel({ name: 'Sans valeur' }), 'Sans valeur');
});

test('an aggregated cell names its value and year', () => {
  assert.equal(
    gdpGroupLabel({
      label: 'Ontario',
      value: 860_000_000_000,
      unit: 'USD',
      year: 2022,
    }),
    'Ontario · 860 Md USD (2022)',
  );
  assert.equal(gdpGroupLabel({ key: 'country:FR', value: null }), 'country:FR');
});

test('GDP colours and counts expose the geographic level', () => {
  assert.equal(gdpColor({ level: 'country' }), GDP_LEVEL_COLORS.country);
  assert.equal(gdpColor({ level: 'province' }), GDP_LEVEL_COLORS.province);
  assert.equal(gdpColor({ level: 'city' }), GDP_LEVEL_COLORS.city);
  assert.equal(gdpColor({ level: 'other' }), GDP_LEVEL_COLORS.unknown);
  assert.deepEqual(
    gdpLevels([{ level: 'country' }, { level: 'city' }, { level: 'city' }]),
    { country: 1, city: 2 },
  );
  assert.deepEqual(
    gdpSources([{ source: 'A' }, { source: 'A' }, { source: 'B' }]),
    { A: 2, B: 1 },
  );
});
