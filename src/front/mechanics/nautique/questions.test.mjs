import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countOut, filterQuestions } from './questions.mjs';

const QUESTIONS = [
  { id: 'q1', scope: 'in' },
  { id: 'q2', scope: 'out' },
  { id: 'q3', scope: 'out' },
  { id: 'q4' },
];

test('countOut compte seulement le périmètre hors domaine', () => {
  assert.equal(countOut(QUESTIONS), 2);
  assert.equal(countOut([]), 0);
  assert.equal(countOut(null), 0);
});

test('filterQuestions rend les mêmes questions que la vue', () => {
  assert.deepEqual(
    filterQuestions(QUESTIONS, 'all').map((q) => q.id),
    ['q1', 'q2', 'q3', 'q4'],
  );
  assert.deepEqual(
    filterQuestions(QUESTIONS, 'out').map((q) => q.id),
    ['q2', 'q3'],
  );
  assert.deepEqual(
    filterQuestions(QUESTIONS, 'in').map((q) => q.id),
    ['q1', 'q4'],
  );
});
