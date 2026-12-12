import { test } from 'node:test';
import assert from 'node:assert/strict';

import { indicatorMap, placedLayer, planLayerLaunch } from './layerLaunch.js';

const ready = { id: 'nuclear', donnees: { disponible: true, points: 195 } };
const empty = { id: 'basel-parking', donnees: { disponible: false, points: null } };

test('une couche sans données est refusée, avec une phrase', () => {
  const plan = planLayerLaunch(empty);
  assert.equal(plan.action, 'refuse');
  assert.match(plan.message, /pas de données/);
  assert.equal(plan.layerId, undefined);
});

test('une couche connue du gestionnaire s’active sous son identifiant', () => {
  const plan = planLayerLaunch(ready, { knownLayers: ['nuclear'] });
  assert.equal(plan.action, 'layer');
  assert.equal(plan.layerId, 'nuclear');
});

test('une source de l’atlas active l’indicateur qui la contient', () => {
  const plan = planLayerLaunch(
    { id: 'trafford-hospitals', donnees: { disponible: true, points: 12 } },
    { indicatorBySource: { 'trafford-hospitals': 'hospitals' } },
  );
  assert.equal(plan.action, 'indicator');
  assert.equal(plan.layerId, 'hospitals');
});

test('sinon la couche des flux lit l’entrée choisie', () => {
  const plan = planLayerLaunch({ ...ready, lecteur: 'flux' }, { knownLayers: [] });
  assert.equal(plan.action, 'world-feed');
  assert.equal(plan.layerId, 'world-feeds');
});

test('une couche sans lecteur déclaré n’est jamais promise à la carte', () => {
  const plan = planLayerLaunch(ready, { knownLayers: [] });
  assert.equal(plan.action, 'missing');
  assert.match(plan.message, /pas de lecteur/);
});

test('une couche déjà posée le dit, et ne se repose pas', () => {
  const plan = planLayerLaunch(ready, { knownLayers: ['nuclear'] });
  assert.equal(
    placedLayer(ready, plan, { enabledLayers: ['nuclear'] }),
    'nuclear',
  );
  assert.equal(placedLayer(ready, plan, { enabledLayers: [] }), null);
});

test('la couche des flux ne porte qu’une entrée : une autre entrée n’est pas « déjà posée »', () => {
  const plan = planLayerLaunch({ ...ready, lecteur: 'flux' }, { knownLayers: [] });
  assert.equal(
    placedLayer(ready, plan, {
      enabledLayers: ['world-feeds'],
      layerParams: { 'world-feeds': { entry: 'nuclear' } },
    }),
    'world-feeds',
  );
  assert.equal(
    placedLayer(ready, plan, {
      enabledLayers: ['world-feeds'],
      layerParams: { 'world-feeds': { entry: 'world-ports' } },
    }),
    null,
  );
});

test('une couche sans données n’est jamais « déjà posée »', () => {
  const plan = planLayerLaunch(empty);
  assert.equal(placedLayer(empty, plan, { enabledLayers: ['basel-parking'] }), null);
});

test('la table source → indicateur se lit dans les indicateurs', () => {
  const map = indicatorMap([
    { id: 'hospitals', members: ['trafford-hospitals'] },
    { id: 'schools', members: [{ layerId: 'trafford-schools' }] },
  ]);
  assert.equal(map['trafford-hospitals'], 'hospitals');
  assert.equal(map['trafford-schools'], 'schools');
});
