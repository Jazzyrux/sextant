import test from 'node:test';
import assert from 'node:assert/strict';
import { paysServis } from './parse-etat.mjs';
import { pastille, quand } from './format.mjs';

test('a complete state yields one row per chain, with its declared ceiling', () => {
  const etat = {
    sources: { pays: [{ iso2: 'AU', nom: 'Australie', plafond: 'affirmations locales' }] },
    chaines: [{ iso: 'AU', nom: 'Australie', atteint: 'chaîne complète' }],
  };
  // `autorite` voyage avec la ligne : le panneau fusionné la montre au lieu
  // de la perdre quand les deux anciens onglets sont devenus une table.
  assert.deepEqual(paysServis(etat), [
    {
      iso2: 'AU',
      nom: 'Australie',
      atteint: 'chaîne complète',
      autorite: null,
      plafond: 'affirmations locales',
    },
  ]);
});

test('a chain without a declared ceiling keeps "non tranché", never a guess', () => {
  const etat = { chaines: [{ iso: 'NZ', nom: 'Nouvelle-Zélande' }] };
  assert.deepEqual(paysServis(etat), [
    {
      iso2: 'NZ',
      nom: 'Nouvelle-Zélande',
      atteint: null,
      autorite: null,
      plafond: 'non tranché',
    },
  ]);
});

test('the name of the chain wins over the source declaration', () => {
  const etat = {
    sources: { pays: [{ iso2: 'AU', nom: 'nom court' }] },
    chaines: [{ iso: 'AU', nom: 'nom de la chaîne', atteint: null }],
  };
  assert.equal(paysServis(etat)[0].nom, 'nom de la chaîne');
});

test('the declared authority reaches the merged row, and is null when absent', () => {
  const etat = {
    sources: { pays: [{ iso2: 'AU', nom: 'Australie', autorite: 'ACMA' }] },
    chaines: [{ iso: 'AU', nom: 'Australie' }],
  };
  assert.equal(paysServis(etat)[0].autorite, 'ACMA');
  assert.equal(paysServis({ chaines: [{ iso: 'AU', nom: 'Australie' }] })[0].autorite, null);
});

test('an empty or malformed state yields no row instead of a crash', () => {
  assert.deepEqual(paysServis(null), []);
  assert.deepEqual(paysServis({}), []);
  assert.deepEqual(paysServis({ chaines: [null, undefined] }), []);
});

test('a pastille is green on success, red on a failure, neutral on the rest', () => {
  assert.equal(pastille('success').variant, 'default');
  assert.equal(pastille('failure').variant, 'destructive');
  assert.equal(pastille('timed_out').variant, 'destructive');
  assert.equal(pastille('in_progress').variant, 'secondary');
  assert.equal(pastille(undefined).label, 'inconnu');
});

test('an unreadable date is written "date inconnue", never today', () => {
  assert.equal(quand(null), 'date inconnue');
  assert.equal(quand('pas une date'), 'date inconnue');
  assert.match(quand('2026-12-09T07:47:00Z'), /2026/);
});
