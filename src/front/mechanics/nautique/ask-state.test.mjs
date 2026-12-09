import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ASK_INITIAL, askReducer } from './ask-state.mjs';
import { HINT_IDLE, HINT_TOO_SHORT } from './ask.mjs';

test('ASK_INITIAL est l’état d’ouverture de la vue', () => {
  assert.equal(ASK_INITIAL.question, '');
  assert.equal(ASK_INITIAL.hint, HINT_IDLE);
  assert.equal(ASK_INITIAL.result, null);
  assert.equal(ASK_INITIAL.error, null);
  assert.equal(ASK_INITIAL.pending, false);
});

test('« change » garde le texte tapé et rien d’autre', () => {
  const next = askReducer(ASK_INITIAL, { type: 'change', text: 'Le Batavia' });
  assert.deepEqual(next, { ...ASK_INITIAL, question: 'Le Batavia' });
});

test('« too-short » pose l’indice et ne touche à rien d’autre', () => {
  const next = askReducer({ ...ASK_INITIAL, result: { a: 1 } }, { type: 'too-short' });
  assert.equal(next.hint, HINT_TOO_SHORT);
  assert.deepEqual(next.result, { a: 1 });
});

test('« begin » allume l’attente sauf sur un rejeu silencieux', () => {
  const visible = askReducer({ ...ASK_INITIAL, hint: HINT_TOO_SHORT }, { type: 'begin' });
  assert.equal(visible.pending, true);
  assert.equal(visible.hint, HINT_IDLE);
  const quiet = askReducer({ ...ASK_INITIAL, pending: false }, { type: 'begin', quiet: true });
  assert.equal(quiet.pending, false);
});

test('« ok » pose la réponse et éteint l’attente', () => {
  const next = askReducer(
    { ...ASK_INITIAL, pending: true, error: 'boum' },
    { type: 'ok', result: { answer: 'x' } },
  );
  assert.deepEqual(next.result, { answer: 'x' });
  assert.equal(next.error, null);
  assert.equal(next.pending, false);
});

test('« fail » pose l’erreur, vide la réponse et éteint l’attente', () => {
  const next = askReducer(
    { ...ASK_INITIAL, pending: true, result: { answer: 'x' } },
    { type: 'fail', error: 'HTTP 500' },
  );
  assert.equal(next.result, null);
  assert.equal(next.error, 'HTTP 500');
  assert.equal(next.pending, false);
});

test('une action inconnue rend le même état', () => {
  assert.equal(askReducer(ASK_INITIAL, { type: 'inconnue' }), ASK_INITIAL);
  assert.equal(askReducer(ASK_INITIAL, undefined), ASK_INITIAL);
});
