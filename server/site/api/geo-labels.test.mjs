import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { buildGeoLabels } from '../../../scripts/build-geo-labels.mjs';

const table = JSON.parse(
  readFileSync(new URL('./geo-labels.json', import.meta.url), 'utf8'),
);

test('the shipped label table is exactly what the generator builds', () => {
  assert.deepEqual(table, buildGeoLabels());
});

test('every label is a finite position inside the world', () => {
  assert.ok(table.countries.length > 200);
  for (const row of table.countries) {
    assert.match(row.iso2, /^[A-Z]{2}$/);
    assert.match(row.iso3, /^[A-Z]{3}$/);
    assert.ok(Number.isFinite(row.lat) && Math.abs(row.lat) <= 90, row.iso3);
    assert.ok(Number.isFinite(row.lon) && Math.abs(row.lon) <= 180, row.iso3);
  }
});

test('a country keeps its mainland label, not a dependency', () => {
  const france = table.countries.find((row) => row.iso2 === 'FR');
  assert.equal(france.iso3, 'FRA');
  assert.equal(france.name, 'France');
  const canada = table.countries.find((row) => row.iso2 === 'CA');
  assert.equal(canada.iso3, 'CAN');
});

test('the province table exists only for the countries it promises', () => {
  assert.deepEqual(Object.keys(table.admin1), ['CA']);
  const names = table.admin1.CA.map((row) => row.name);
  assert.equal(names.length, 13);
  assert.ok(names.includes('Ontario'));
  assert.ok(names.includes('Québec'));
  for (const row of table.admin1.CA) {
    assert.ok(Number.isFinite(row.lat) && Number.isFinite(row.lon));
  }
});
