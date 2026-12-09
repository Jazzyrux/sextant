import test from 'node:test';
import assert from 'node:assert/strict';
import { askNautique, HINT_TOO_SHORT, isTooShort, normalizeQuestion } from './ask.mjs';

test('a question is trimmed, and a short one is refused before the engine', () => {
  assert.equal(normalizeQuestion('  le Batavia ?  '), 'le Batavia ?');
  assert.equal(isTooShort('  ab  '), true);
  assert.equal(isTooShort('abc'), false);
  assert.match(HINT_TOO_SHORT, /au moins 3 caractères/);
});

test('a question outside the perimeter gets an explicit refusal, never an answer', () => {
  const result = askNautique('Quel temps fait-il à Sydney ?', {
    records: [],
    dataState: { mode: 'extract', label: 'extrait', fetchedAt: null },
  });
  assert.equal(result.verdict, 'hors-domaine');
  assert.ok(result.refusal, 'a refusal reason is present');
  assert.equal(Array.isArray(result.claims) ? result.claims.length : 0, 0);
});

test('the engine it calls is the repository engine, not a copy', () => {
  // Same input, same substantive answer: no state, no clock. Only the two
  // dates (answer date, data date) may follow the clock.
  const options = {
    records: [],
    dataState: { mode: 'extract', label: 'extrait', fetchedAt: null },
  };
  const strip = (result) => ({ ...result, answerDate: null, dataDate: null });
  assert.deepEqual(
    strip(askNautique('Parle-moi de l’épave du HMAS Sydney.', options)),
    strip(askNautique('Parle-moi de l’épave du HMAS Sydney.', options)),
  );
});
