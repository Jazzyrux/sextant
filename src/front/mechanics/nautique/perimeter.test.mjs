import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stripItems } from './perimeter.mjs';

const DOMAIN = {
  handles: ['navire nommé', 'question de position', 'troisième exemple'],
  rejects: ['bourse', 'météo marine', 'troisième refus'],
};

test('stripItems garde les deux premiers exemples de chaque côté', () => {
  assert.deepEqual(stripItems(DOMAIN), {
    handles: ['navire nommé', 'question de position'],
    rejects: ['bourse', 'météo marine'],
  });
});

test('stripItems rend deux listes vides sur un domaine absent', () => {
  assert.deepEqual(stripItems(null), { handles: [], rejects: [] });
  assert.deepEqual(stripItems({}), { handles: [], rejects: [] });
});
