import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

function loadEngine() {
  const sandbox = { console, setTimeout, clearTimeout, AbortController };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(readFileSync('public/atlas/place-engine.js', 'utf8'), sandbox);
  return sandbox.ATLAS_PLACE;
}

test('l’index déclaré filtre par emprise et type de clé puis lit seulement les couches retenues', async () => {
  const place = loadEngine();
  const loaded = [];
  const index = {
    layers: [
      {
        id: 'test-commune', label: 'Couche clé commune', bbox: [0, 45, 10, 46],
        schema: { keys: [{ field: 'insee', type: 'commune-code' }] },
        read: ({ lat, lon }) => {
          loaded.push('commune');
          return { records: [{ insee: '69123', label: 'Commune test', lat, lon }], readAt: '2026-01-01T00:00:00Z' };
        },
      },
      {
        id: 'test-shape', label: 'Couche géométrie', bbox: [4, 45, 5, 46],
        schema: { keys: [], spatial: { kind: 'shape' }, proximityM: 1 },
        read: () => {
          loaded.push('shape');
          return { records: [{ parts: [[[4, 45], [5, 45], [5, 46], [4, 46], [4, 45]]], label: 'Zone test' }] };
        },
      },
      {
        id: 'test-hors-emprise', label: 'Hors emprise', bbox: [10, 10, 20, 20],
        schema: { keys: [] },
        read: () => { loaded.push('hors'); return { records: [] }; },
      },
      {
        id: 'test-cles-incompatibles', label: 'Clé incompatible', bbox: [0, 45, 10, 46],
        schema: { keys: [{ field: 'siren', type: 'siren' }] },
        read: () => { loaded.push('incompatible'); return { records: [] }; },
      },
    ],
  };
  const pivot = {
    lat: 45.764, lon: 4.8357,
    keys: [{ type: 'commune-code', value: '69123', norm: '69123', shape: 'digits' }],
  };
  const result = await place.loadDeclaredLayers({ index, pivot });
  assert.deepEqual(loaded.sort(), ['commune', 'shape']);
  const ids = [...result.layers.map(layer => layer.id)].sort();
  assert.deepEqual(ids, ['test-commune', 'test-shape']);
  const decisions = Object.fromEntries([...result.decisions].map(d => [String(d.id), String(d.status)]));
  assert.equal(decisions['test-hors-emprise'], 'hors-emprise');
  assert.equal(decisions['test-cles-incompatibles'], 'cles-incompatibles');
  assert.equal(decisions['test-commune'], 'lue');
  const commune = result.layers.find(layer => layer.id === 'test-commune');
  assert.equal(String(commune.schema.keys[0].type), 'commune-code');
  assert.equal(commune.declaredIndex, true);
});
