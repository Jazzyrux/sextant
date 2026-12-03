import test from 'node:test';
import assert from 'node:assert/strict';
import { duplicateGroups, normalizeName } from './dedupe.js';

test('legal form, accents and punctuation do not make a new company', () => {
  assert.equal(
    normalizeName('SARL Chocolaterie Les Trois Fèves'),
    normalizeName('chocolaterie les trois feves'),
  );
  assert.equal(normalizeName('Müller & Söhne GmbH'), 'muller et sohne');
  assert.equal(normalizeName('ACME, Inc.'), 'acme');
  assert.equal(normalizeName(''), '');
});

test('two records with the same normalized name and country are a group', () => {
  const report = duplicateGroups([
    {
      id: 'a',
      name: 'SARL Boulangerie Martin',
      country: 'FR',
      city: 'Lyon',
      source: 'osm',
      completeness: 40,
    },
    {
      id: 'b',
      name: 'Boulangerie Martin',
      country: 'fr',
      city: 'Lyon',
      source: 'sirene',
      completeness: 75,
    },
    {
      id: 'c',
      name: 'Boulangerie Martin',
      country: 'BE',
      city: 'Liège',
      source: 'kbo',
    },
  ]);
  assert.equal(report.groups_count, 1);
  assert.equal(report.duplicate_rows, 1);
  assert.equal(report.groups[0].best, 'b');
  assert.deepEqual(report.groups[0].sources, ['osm', 'sirene']);
});

test('a different country or a different name is never grouped', () => {
  const report = duplicateGroups([
    { id: 'a', name: 'Café de la Gare', country: 'FR' },
    { id: 'b', name: 'Café de la Gare', country: 'CH' },
    { id: 'c', name: 'Café de la Poste', country: 'FR' },
  ]);
  assert.equal(report.groups_count, 0);
  assert.equal(report.duplicate_rows, 0);
});

test('the same name in different towns is not a duplicate', () => {
  const report = duplicateGroups([
    { id: '1', name: 'CONSEIL', country: 'FR', city: 'Saint-Chamond' },
    { id: '2', name: 'CONSEIL', country: 'FR', city: 'Brest' },
    { id: '3', name: 'CONSEIL', country: 'FR', city: 'Béziers' },
    {
      id: '4',
      name: 'CONSEIL',
      country: 'FR',
      city: 'Brest',
      postalCode: '29200',
    },
  ]);
  assert.equal(report.groups_count, 1);
  assert.deepEqual(report.groups[0].ids.sort(), ['2', '4']);
});

test('a shared website or postal code is enough to link two towns', () => {
  const report = duplicateGroups([
    {
      id: 'a',
      name: 'Atelier Nord',
      country: 'FR',
      city: 'Lille',
      website: 'https://atelier-nord.fr/',
    },
    {
      id: 'b',
      name: 'Atelier Nord',
      country: 'FR',
      city: 'Roubaix',
      website: 'http://www.atelier-nord.fr',
    },
    {
      id: 'c',
      name: 'Atelier Sud',
      country: 'FR',
      city: 'Nice',
      postalCode: '06000',
    },
    {
      id: 'd',
      name: 'Atelier Sud',
      country: 'FR',
      city: 'NICE',
      postalCode: '06000',
    },
  ]);
  assert.equal(report.groups_count, 2);
  assert.equal(report.duplicate_rows, 2);
});

test('groups are ordered by how many rows they would save', () => {
  const report = duplicateGroups([
    { id: '1', name: 'Alpha', country: 'FR', city: 'Lyon' },
    { id: '2', name: 'Alpha', country: 'FR', city: 'Lyon' },
    { id: '3', name: 'Beta', country: 'FR', city: 'Lyon' },
    { id: '4', name: 'Beta ', country: 'FR', city: 'Lyon' },
    { id: '5', name: 'Beta', country: 'FR', city: 'Lyon' },
  ]);
  assert.deepEqual(
    report.groups.map((group) => group.count),
    [3, 2],
  );
  assert.equal(report.duplicate_rows, 3);
});
