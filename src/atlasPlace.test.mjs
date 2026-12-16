import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

function load() {
  let payload = null;
  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    atlasInfoCard: (p) => { payload = p; return true; },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(readFileSync('public/atlas/place-engine.js', 'utf8'), sandbox);
  vm.runInNewContext(readFileSync('public/atlas/place-card.js', 'utf8'), sandbox);
  return { place: sandbox.ATLAS_PLACE, payload: () => payload };
}

test('le moteur fusionne des clés fournies par l’appelant sans les nommer', async () => {
  const { place } = load();
  const pivot = await place.resolvePivot(45.76, 4.83, {
    keys: [
      { type: 'identifiant', value: 'BAT-42', label: 'Clé ABS' },
      { type: 'mesure', value: '12,5 m', label: 'Hauteur' },
      { type: 'vide', value: '   ' },
    ],
    keysLabel: 'Données du point',
  });
  assert.equal(pivot.keys.length, 2);
  assert.equal(pivot.keys[0].value, 'BAT-42');
  assert.equal(pivot.keys[0].service, 'Données du point');
  assert.equal(pivot.services.length, 1);
  assert.equal(pivot.services[0].count, 2);
});

test('la fiche de lieu transporte attributs et clés vers la carte 2D', () => {
  const { place, payload } = load();
  const ok = place.open({
    lat: 45.76, lon: 4.83, name: 'Lieu',
    attributes: { 'Hauteur': '12,5 m', 'Usage': 'résidentiel' },
    keys: [{ type: 'identifiant', value: 'BAT-42', label: 'Clé ABS' }],
    source: 'Source du point', keysLabel: 'Attributs du point',
  });
  assert.equal(ok, true);
  const p = payload();
  assert.equal(p.kind, 'place');
  assert.deepEqual(JSON.parse(JSON.stringify(p.attributes)), { 'Hauteur': '12,5 m', 'Usage': 'résidentiel' });
  assert.equal(p.placeKeys[0].value, 'BAT-42');
  assert.equal(p.placeKeysLabel, 'Attributs du point');
  assert.equal(p.source, 'Source du point');
});

test('le moteur et la fiche de lieu ne nomment aucune donnée de bâtiment', () => {
  for (const file of ['public/atlas/place-engine.js', 'public/atlas/place-card.js']) {
    const src = readFileSync(file, 'utf8');
    assert.doesNotMatch(src, /bâtiment|batiment|building|cleabs|hauteur|niveaux|usage/i, file);
  }
});
