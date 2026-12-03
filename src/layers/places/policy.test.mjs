import assert from 'node:assert/strict';
import test from 'node:test';

import {
  PLACE_THEMES,
  placeCategoryCounts,
  placeLabel,
  placeTheme,
} from './policy.js';

test('the two themes keep their own name, icon and endpoint', () => {
  assert.equal(placeTheme('libraries').label, 'Bibliothèques');
  assert.equal(placeTheme('pharmacies').label, 'Pharmacies');
  assert.equal(placeTheme('unknown'), null);
  assert.equal(PLACE_THEMES.libraries.endpoint, '/api/pipeline/libraries/points');
  assert.equal(
    PLACE_THEMES.pharmacies.endpoint,
    '/api/pipeline/pharmacies/points',
  );
});

test('labels name the place without inventing a category', () => {
  assert.equal(
    placeLabel({
      name: 'Altrincham Library',
      locality: 'Altrincham',
      category: 'Local authority run library',
    }),
    'Altrincham Library · Altrincham · Local authority run library',
  );
  assert.equal(
    placeLabel({ name: 'Davyhulme Pharmacy', postcode: 'M41 7WJ' }),
    'Davyhulme Pharmacy · M41 7WJ',
  );
  assert.equal(placeLabel({ name: 'Sans lieu' }), 'Sans lieu');
});

test('categories count only what is published', () => {
  assert.deepEqual(
    placeCategoryCounts([
      { category: 'A' },
      { category: 'A' },
      { category: null },
    ]),
    { A: 2, 'non classé': 1 },
  );
});
