import { test } from 'node:test';
import assert from 'node:assert/strict';
import { heure, pastille, quand, tailleKo } from './format.mjs';

test('tailleKo garde le format de la carte des chaînes', () => {
  assert.equal(tailleKo(401_762_684), '392346.4 Ko');
  assert.equal(tailleKo(1024), '1 Ko');
  assert.equal(tailleKo(0), '0 Ko');
});

test('tailleKo ne rend rien sur une taille absente ou illisible', () => {
  assert.equal(tailleKo(null), null);
  assert.equal(tailleKo(undefined), null);
  assert.equal(tailleKo(''), null);
  assert.equal(tailleKo('douze'), null);
});

test('quand écrit une date lisible ou « date inconnue »', () => {
  assert.equal(quand(null), 'date inconnue');
  assert.equal(quand('pas une date'), 'date inconnue');
  assert.match(quand('2026-12-09T07:47:19.000Z'), /\d{2}\/\d{2}\/\d{4}/);
});

test('heure écrit une heure à deux chiffres', () => {
  assert.match(heure(new Date('2026-12-09T07:47:19Z')), /^\d{2}:\d{2}:\d{2}$/);
});

test('pastille suit la conclusion du workflow', () => {
  assert.equal(pastille('success').variant, 'default');
  assert.equal(pastille('failure').variant, 'destructive');
  assert.equal(pastille('inconnu').variant, 'secondary');
  assert.deepEqual(pastille(null), { variant: 'secondary', label: 'inconnu' });
});
