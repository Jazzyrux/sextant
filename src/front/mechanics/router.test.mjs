import test from 'node:test';
import assert from 'node:assert/strict';
import { parseView } from './router.mjs';

const VIEWS = ['parcours', 'historique', 'perimetre', 'catalogue', 'questions'];

test('a known hash selects its view', () => {
  assert.equal(parseView('#historique', VIEWS, 'parcours'), 'historique');
  assert.equal(parseView('#/catalogue', VIEWS, 'parcours'), 'catalogue');
});

test('an empty or unknown hash falls back to the default view', () => {
  assert.equal(parseView('', VIEWS, 'parcours'), 'parcours');
  assert.equal(parseView('#inconnue', VIEWS, 'parcours'), 'parcours');
  assert.equal(parseView(undefined, VIEWS, 'parcours'), 'parcours');
});

test('only an exact view name is accepted', () => {
  assert.equal(parseView('#perimetre/x', VIEWS, 'parcours'), 'parcours');
});
