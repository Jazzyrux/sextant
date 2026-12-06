import assert from 'node:assert/strict';
import test from 'node:test';

import { FIXTURE_GEOMETRY } from '../../../scripts/revit-mcp-fixture.mjs';
import { GEOMETRIE_DEMO, demonstrationDemandee } from './fixture.js';

/**
 * La copie navigateur n'a le droit de diverger en rien : mêmes niveaux, mêmes
 * éléments, mêmes unités. Si le fixture Node change, ce test échoue et la
 * maquette de démonstration ne peut pas raconter autre chose que le pont.
 */
test('la maquette navigateur est le miroir exact du fixture Node', () => {
  assert.equal(GEOMETRIE_DEMO.units, FIXTURE_GEOMETRY.units);
  assert.equal(GEOMETRIE_DEMO.origin, FIXTURE_GEOMETRY.origin);
  assert.equal(GEOMETRIE_DEMO.fixture, true);
  assert.deepEqual(
    GEOMETRIE_DEMO.levels.map((niveau) => ({ ...niveau })),
    FIXTURE_GEOMETRY.levels.map((niveau) => ({ ...niveau })),
  );
  assert.deepEqual(
    GEOMETRIE_DEMO.elements.map((element) => ({ ...element })),
    FIXTURE_GEOMETRY.elements.map((element) => ({ ...element })),
  );
});

test('la démonstration se déclare comme telle', () => {
  assert.deepEqual([...GEOMETRIE_DEMO.sources], ['fixture']);
});

test('seule la requête `?revit=fixture` demande la démonstration', () => {
  assert.equal(demonstrationDemandee('?revit=fixture'), true);
  assert.equal(demonstrationDemandee('?revit=fixture&x=1'), true);
  assert.equal(demonstrationDemandee('?revit=pont'), false);
  assert.equal(demonstrationDemandee(''), false);
  assert.equal(demonstrationDemandee(null), false);
});
