import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACCESS_ORDER,
  WORLD_REGISTERS,
  collectionPlan,
  registerCoverage,
  registerFor,
  registerNamedInText,
  unlockPath,
} from './worldRegisters.js';

test('the directory is one entry per country, with valid access models', () => {
  const codes = WORLD_REGISTERS.map((entry) => entry.country);
  assert.equal(new Set(codes).size, codes.length);
  assert.ok(codes.length >= 60, `expected at least 60 countries, got ${codes.length}`);
  for (const entry of WORLD_REGISTERS) {
    assert.match(entry.country, /^[A-Z]{2}$/);
    assert.ok(ACCESS_ORDER.includes(entry.access), entry.country);
    assert.ok(entry.register && entry.url && entry.operator, entry.country);
    assert.ok(entry.fields.length > 0, entry.country);
    assert.ok(entry.lat >= -90 && entry.lat <= 90, entry.country);
    assert.ok(entry.lon >= -180 && entry.lon <= 180, entry.country);
    assert.ok(entry.note.length > 30, entry.country);
    if (entry.access === 'open-bulk' || entry.access === 'open-api')
      assert.ok(entry.api || entry.bulk || entry.url, entry.country);
  }
});

test('a country is looked up by code, case-insensitively', () => {
  assert.equal(registerFor('fr').register, 'SIRENE');
  assert.equal(registerFor('KE').country, 'KE');
  assert.equal(registerFor('ZZ'), null);
  assert.equal(registerFor(null), null);
});

test('unlocking names the real blocker, and nothing for an open register', () => {
  assert.equal(unlockPath('FR').blocker, null);
  assert.equal(unlockPath('DE').blocker, 'no-machine-access');
  assert.equal(unlockPath('NL').blocker, 'licence');
  assert.equal(unlockPath('US').blocker, 'fragmented');
  assert.ok(unlockPath('DE').action.includes('Handelsregister'));
  assert.ok(unlockPath('US').action.length > 20);
});

test('coverage counts every country once and lists actionable gaps', () => {
  const coverage = registerCoverage({ FR: 120, DE: 8, NL: 4 });
  const total = Object.values(coverage.byAccess).reduce(
    (sum, count) => sum + count,
    0,
  );
  assert.equal(total, WORLD_REGISTERS.length);
  assert.equal(coverage.directory, WORLD_REGISTERS.length);
  assert.equal(coverage.machineReadable, coverage.byAccess['open-bulk'] + coverage.byAccess['open-api']);
  assert.deepEqual(
    coverage.gaps.map((gap) => gap.country),
    ['DE', 'NL'],
  );
  const france = coverage.countries.find((entry) => entry.country === 'FR');
  assert.equal(france.book, 120);
  assert.equal(france.blocked, false);
});

test('the plan orders pulls before requests, and filters by country', () => {
  const plan = collectionPlan({ countries: ['FR', 'DE', 'NL', 'US'] });
  assert.deepEqual(
    plan.map((step) => step.kind),
    ['pull-api', 'request-access', 'research-only', 'fragment'],
  );
  assert.equal(plan[0].country, 'FR');
  assert.ok(plan.every((step) => ['FR', 'DE', 'NL', 'US'].includes(step.country)));
  const keyed = collectionPlan({ countries: ['GB'] });
  assert.equal(keyed[0].keyEnv, 'COMPANIES_HOUSE_API_KEY');
});

test('register names in a message resolve to their country', () => {
  assert.equal(registerNamedInText('SIRENE, c’est ouvert ?').country, 'FR');
  assert.equal(registerNamedInText('companies house api').country, 'GB');
  assert.equal(registerNamedInText('le BORME espagnol').country, 'ES');
  assert.equal(registerNamedInText('je cherche des chocolatiers'), null);
});
