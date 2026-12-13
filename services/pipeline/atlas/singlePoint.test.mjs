import assert from 'node:assert/strict';
import test from 'node:test';

import { singleCountryPointRefusal } from './singlePoint.mjs';

test('un relevé à un seul point pour le pays entier est refusé', () => {
  const refusal = singleCountryPointRefusal({
    id: 'ckan-xx',
    label: 'Portail XX',
    census: { fallback: false, examined: 416 },
    points: [
      {
        title: 'Portail XX — couverture nationale',
        granularity: 'country',
        positionBasis: 'country-coverage-centroid',
        lat: 0,
        lon: 0,
      },
    ],
  });
  assert.match(String(refusal), /un seul point pour le pays entier/);
});

test('le repli déclaré, avec sa raison chiffrée, reste publié', () => {
  const refusal = singleCountryPointRefusal({
    id: 'ckan-rs',
    census: { fallback: true, examined: 416 },
    points: [
      {
        title: 'Dados RS — couverture nationale',
        granularity: 'country',
        positionBasis: 'country-coverage-centroid',
        coverage: { reason: 'aucun point localisé après un recensement complet', examined: 416 },
      },
    ],
  });
  assert.equal(refusal, null);
});

test('deux points localisés ne sont jamais une couverture de pays', () => {
  const refusal = singleCountryPointRefusal({
    points: [
      { title: 'Porto Alegre', granularity: 'city', positionBasis: 'title-gazetteer:city' },
      { title: 'Canoas', granularity: 'city', positionBasis: 'title-gazetteer:city' },
    ],
  });
  assert.equal(refusal, null);
});

test('un point unique localisé, hors couverture de pays, reste publié', () => {
  const refusal = singleCountryPointRefusal({
    points: [{ title: 'Une seule commune', granularity: 'city', lat: 48.85, lon: 2.35 }],
  });
  assert.equal(refusal, null);
});
