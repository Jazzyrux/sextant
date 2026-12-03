import assert from 'node:assert/strict';
import test from 'node:test';
import { LAYER_METRICS as SERVER_METRICS } from '../../../services/starnet/agents/layerItems.js';
import {
  LAYER_METRICS,
  macroColor,
  macroLabel,
  macroMetric,
  macroMetrics,
  macroSize,
} from './policy.js';

/**
 * The layer and the server must name the same measurements, otherwise a point
 * written by a connector reaches the globe unlabelled.
 */

test('la couche et le serveur partagent le même vocabulaire de mesures', () => {
  assert.deepEqual(Object.keys(LAYER_METRICS).sort(), Object.keys(SERVER_METRICS).sort());
});

test('un point de registre se lit comme une mesure, pas comme une population', () => {
  const point = { name: 'Issy-les-Moulineaux', metric: 'companies', value: 12 };
  assert.equal(macroMetric(point).value, 12);
  assert.equal(macroLabel(point), 'Issy-les-Moulineaux · 12 entreprises');
  // A census point keeps its own wording (Intl uses a narrow no-break space).
  const paris = new Intl.NumberFormat('fr-FR').format(2145906);
  assert.equal(macroLabel({ name: 'Paris', population: 2145906 }), `Paris · ${paris} hab.`);
});

test('la taille suit la valeur mesurée et reste neutre sans mesure', () => {
  assert.equal(macroSize({ metric: 'companies', value: 0 }), 5);
  assert.equal(macroSize({ name: 'Sans mesure' }), 5);
  assert.ok(macroSize({ metric: 'companies', value: 5000 }) > macroSize({ metric: 'companies', value: 5 }));
});

test('les entreprises ne prennent pas la couleur d’un point de population', () => {
  const companies = macroColor('FR', null, 'companies');
  const population = macroColor('FR', null, 'population');
  assert.notEqual(companies, population);
  assert.equal(macroColor('FR', null, 'population'), '#7fe3ff');
});

test('le statut compte chaque mesure', () => {
  const totals = macroMetrics([
    { metric: 'companies', value: 2 },
    { metric: 'companies', value: 3 },
    { population: 10 },
  ]);
  assert.deepEqual(totals, { companies: 2, population: 1 });
});
