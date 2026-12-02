import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MACRO_GRANULARITIES,
  MACRO_SOURCES,
  macroSourceById,
  macroSourceSummary,
} from './macroSources.js';

test('the macro catalog is unique and covers both countries', () => {
  const ids = MACRO_SOURCES.map((source) => source.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(MACRO_SOURCES.some((source) => source.country === 'FR'));
  assert.ok(MACRO_SOURCES.some((source) => source.country === 'CN'));
  assert.ok(MACRO_SOURCES.some((source) => source.granularity === 'postal'));
  assert.ok(MACRO_SOURCES.some((source) => source.granularity === 'iris'));
  assert.ok(MACRO_SOURCES.some((source) => source.granularity === 'county'));
});

test('every source declares a real granularity, access, licence and endpoint', () => {
  for (const source of MACRO_SOURCES) {
    assert.ok(MACRO_GRANULARITIES.includes(source.granularity), source.id);
    assert.ok(source.access, source.id);
    assert.ok(source.licence, source.id);
    assert.ok(source.endpoint, source.id);
    assert.ok(source.indicators.length, source.id);
    assert.ok(source.note, source.id);
    assert.equal(source.country, source.country.toUpperCase());
  }
});

test('postal reference is not presented as an imported statistic', () => {
  const postal = macroSourceById('fr-postal-codes');
  assert.equal(postal.status, 'reference');
  assert.equal(postal.geometry, 'none');
  assert.match(postal.note, /sans population/i);
  const geonames = macroSourceById('cn-geonames-postal');
  assert.equal(geonames.granularity, 'postal');
  assert.match(geonames.note, /pas township/i);
});

test('the summary keeps the import caveat visible', () => {
  const summary = macroSourceSummary();
  assert.equal(summary.total, MACRO_SOURCES.length);
  assert.ok(summary.byCountry.FR > 0);
  assert.ok(summary.byCountry.CN > 0);
  assert.match(summary.note, /pas importé/i);
});
