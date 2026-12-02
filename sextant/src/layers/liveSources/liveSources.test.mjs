import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LIVE_LAYER_ENTRIES,
  LIVE_LAYER_IDS,
  createLiveSourceLayer,
  createLiveSourceLayers,
} from './index.js';
import { LAYER_STATE_REGISTRY, LAYER_STATE_TOKEN_RESERVATIONS } from '../../data/layerState.js';
import { confirmedLiveSources } from '../../live/registry.mjs';

const tokens = new Map(LAYER_STATE_REGISTRY.map((entry) => [entry.id, entry.token]));

test('every confirmed live source is a catalog layer with an allocated token', () => {
  assert.equal(LIVE_LAYER_IDS.length, confirmedLiveSources().length);
  assert.ok(LIVE_LAYER_IDS.length >= 40);
  for (const id of LIVE_LAYER_IDS) {
    assert.ok(tokens.has(id), `${id} has no layer-state entry`);
    assert.equal(LAYER_STATE_TOKEN_RESERVATIONS[id], tokens.get(id), id);
  }
});

test('every layer exposes the manager contract', async () => {
  for (const layer of createLiveSourceLayers()) {
    assert.equal(typeof layer.id, 'string');
    assert.equal(typeof layer.name, 'string');
    assert.ok(layer.icon.length > 0, layer.id);
    assert.equal(typeof layer.source, 'string');
    assert.ok(Number.isFinite(layer.updateInterval), layer.id);
    for (const method of ['init', 'enable', 'disable', 'update', 'getStats', 'destroy'])
      assert.equal(typeof layer[method], 'function', `${layer.id}.${method}`);
    const stats = layer.getStats();
    assert.equal(stats.count, 0);
    assert.equal(stats.source, layer.id);
  }
});

test('a disabled layer performs no request and stays enable-able', async () => {
  const layer = createLiveSourceLayer('pegelonline', {
    fetchImpl: async () => {
      throw new Error('network must not be reached while disabled');
    },
  });
  await layer.update(null, {});
  assert.equal(layer.getStats().count, 0);
  layer.init({});
  assert.equal(layer.enable(), true);
  assert.equal(layer.enabled, true);
  assert.equal(layer.disable(), true);
  assert.equal(await layer.destroy(), true);
});

test('an unconfirmed id is refused instead of producing an empty layer', () => {
  assert.throws(() => createLiveSourceLayer('openaq'), /not confirmed/);
  assert.throws(() => createLiveSourceLayer('aisstream'), /not confirmed/);
});
