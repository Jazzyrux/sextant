import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchedAtOf, isRecord, recordsOf, usableRecords } from './records.mjs';

const GOOD = { id: 'w1', lat: -12.5, lon: 130.8 };
const BAD = [{ id: 3, lat: -12.5, lon: 130.8 }, { id: 'w2', lat: 'nord', lon: 1 }, null];

test('isRecord accepte un identifiant et deux coordonnées finies', () => {
  assert.equal(isRecord(GOOD), true);
  assert.equal(isRecord(BAD[0]), false);
  assert.equal(isRecord(BAD[1]), false);
  assert.equal(isRecord(null), false);
});

test('recordsOf rend la liste brute, jamais une invention', () => {
  assert.deepEqual(recordsOf({ records: [GOOD] }), [GOOD]);
  assert.deepEqual(recordsOf({}), []);
  assert.deepEqual(recordsOf(null), []);
  assert.deepEqual(recordsOf({ records: 'non' }), []);
});

test('usableRecords ne garde que les enregistrements utilisables', () => {
  assert.deepEqual(usableRecords({ records: [GOOD, ...BAD] }), [GOOD]);
  assert.deepEqual(usableRecords({}), []);
});

test('fetchedAtOf rend une date ISO ou null', () => {
  const iso = fetchedAtOf({ fetchedAt: Date.UTC(2026, 11, 9, 7, 47, 19) });
  assert.equal(iso, '2026-12-09T07:47:19.000Z');
  assert.equal(fetchedAtOf({}), null);
  assert.equal(fetchedAtOf({ fetchedAt: 'hier' }), null);
});
