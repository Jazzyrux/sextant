import test from 'node:test';
import assert from 'node:assert/strict';
import { nextFreeToken, planTokens, renderRegistryEntries } from './tokens.mjs';

const SEXTANT_TOKENS = [
  '4',
  'a',
  'p',
  'h',
  'z',
  'c',
  '8',
  '2',
  'f',
  '3',
  'd',
  'w',
  'm',
  'g',
  'i',
  'r',
  '02',
  '1',
  'x',
  '5',
  's',
  '0',
  'u',
  't',
  'y',
  'l',
  'v',
  'o',
  '9',
  'k',
];

test('les chiffres libres passent avant l’espace à deux caractères', () => {
  assert.equal(nextFreeToken(SEXTANT_TOKENS), '6');
  assert.equal(nextFreeToken([...SEXTANT_TOKENS, '6']), '7');
  assert.equal(nextFreeToken([...SEXTANT_TOKENS, '6', '7']), '00');
  assert.equal(nextFreeToken([...SEXTANT_TOKENS, '6', '7', '00', '01']), '03');
});

test('un plan réserve des jetons uniques dans l’ordre demandé', () => {
  const plan = planTokens(SEXTANT_TOKENS, [
    'sncf-gtfsrt',
    'aisstream',
    'blitzortung',
  ]);
  assert.deepEqual(plan, [
    { id: 'sncf-gtfsrt', token: '6' },
    { id: 'aisstream', token: '7' },
    { id: 'blitzortung', token: '00' },
  ]);
  assert.equal(new Set(plan.map((entry) => entry.token)).size, plan.length);
});

test('le rendu correspond au format gelé de layerState.js', () => {
  const rendered = renderRegistryEntries([{ id: 'aisstream', token: '6' }]);
  assert.equal(
    rendered,
    "  Object.freeze({ id: 'aisstream', token: '6', disposition: 'enabled-only' }),",
  );
});
