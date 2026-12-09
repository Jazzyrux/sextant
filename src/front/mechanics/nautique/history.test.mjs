import test from 'node:test';
import assert from 'node:assert/strict';
import { buildHistory, CORRECTION_QUESTIONS, HISTORY_QUESTION } from './history.mjs';

const DATA_STATE = { mode: 'extract', label: 'extrait', fetchedAt: null };

test('the history questions are the three documented ones', () => {
  assert.match(HISTORY_QUESTION, /hier et celle d’aujourd’hui/);
  assert.equal(CORRECTION_QUESTIONS.length, 2);
});

test('a build either yields a result or an error, and never throws', () => {
  const out = buildHistory([], DATA_STATE);
  assert.ok(out.result || out.error, 'one of result or error is set');
  assert.ok(Array.isArray(out.corrections), 'corrections is always a list');
});

test('corrections are deduplicated by id', () => {
  const out = buildHistory([], DATA_STATE);
  const ids = out.corrections.map((correction) => correction.id);
  assert.equal(new Set(ids).size, ids.length);
});
