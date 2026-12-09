import test from 'node:test';
import assert from 'node:assert/strict';
import { formatDate, isFixtureClaim, safeHref, stateVariant } from './format.mjs';

test('a date without time prints without time', () => {
  assert.equal(formatDate('2026-12-09'), '9 décembre 2026');
});

test('a date with time prints the time, in UTC', () => {
  assert.equal(formatDate('2026-12-09T07:47:00Z'), '9 décembre 2026 à 07:47');
});

test('an absent or unreadable date is null, never invented', () => {
  assert.equal(formatDate(null), null);
  assert.equal(formatDate(''), null);
  assert.equal(formatDate('pas une date'), null);
});

test('only http and https links are kept', () => {
  assert.equal(safeHref('https://example.org/a'), 'https://example.org/a');
  assert.equal(safeHref('javascript:alert(1)'), null);
  assert.equal(safeHref('pas une url'), null);
});

test('a fixture is recognised by its source name or licence, not by its state', () => {
  assert.equal(isFixtureClaim({ source: { name: 'Fixture registre AU' } }), true);
  assert.equal(isFixtureClaim({ source: { name: 'Wikidata' } }), false);
  assert.equal(isFixtureClaim(null), false);
});

test('state words map to badge variants', () => {
  assert.equal(stateVariant('terminee'), 'default');
  assert.equal(stateVariant('a_revoir'), 'outline');
  assert.equal(stateVariant('bloquee'), 'destructive');
  assert.equal(stateVariant('inconnu'), 'secondary');
});
