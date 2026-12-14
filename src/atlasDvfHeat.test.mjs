import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// live-layers.js est un script classique servi au navigateur. On l'installe
// dans un contexte sans DOM monté : `boot()` attend DOMContentLoaded, donc le
// chargement des données ne part pas et seule l'API nous intéresse.
function loadLiveLayers() {
  const sandbox = {
    document: {
      readyState: 'loading',
      addEventListener() {},
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: () => ({ style: {}, getContext: () => ({}) }),
    },
    devicePixelRatio: 3,
    performance,
    setTimeout: () => 0,
    clearTimeout: () => {},
    console,
    toast: () => {},
  };
  sandbox.window = sandbox;
  sandbox.innerWidth = 390;
  sandbox.innerHeight = 844;
  sandbox.fetch = () => Promise.reject(new Error('réseau coupé dans ce test'));
  vm.runInNewContext(readFileSync('public/atlas/live-layers.js', 'utf8'), sandbox);
  return sandbox.window.ATLAS_LIVE;
}

test('la chaleur DVF garde son rendu sur le globe et sur la France', () => {
  const live = loadLiveLayers();
  assert.equal(live.heatOpacity(1), 1);
  assert.equal(live.heatOpacity(25), 1);
  assert.equal(live.heatOpacity(90), 1);
});

test('la chaleur DVF s’efface sous le niveau ville et disparaît au zoom rue', () => {
  const live = loadLiveLayers();
  const ville = live.heatOpacity(264);
  const quartier = live.heatOpacity(200);
  assert.ok(ville > 0 && ville < 0.2, `opacité ville ${ville}`);
  assert.ok(quartier > ville, 'la chaleur diminue quand on descend');
  assert.equal(live.heatOpacity(300), 0);
  assert.equal(live.heatOpacity(2767), 0);
});

test('les points cadastraux gardent leur rendu sur le globe et sur la France', () => {
  const live = loadLiveLayers();
  assert.equal(live.cadastreOpacity(1), 1);
  assert.equal(live.cadastreOpacity(25), 1);
  assert.equal(live.cadastreOpacity(60), 1);
});

test('les points cadastraux s’effacent en continu et disparaissent au zoom rue', () => {
  const live = loadLiveLayers();
  const ville = live.cadastreOpacity(264);
  assert.ok(ville > 0 && ville < 0.3, `opacité ville ${ville}`);
  assert.equal(live.cadastreOpacity(1000), 0);
  assert.equal(live.cadastreOpacity(2767), 0);
  // Pas de marche brutale : deux zooms voisins donnent presque la même opacité.
  for (const z of [120, 264, 500, 900]) {
    const ecart = Math.abs(live.cadastreOpacity(z) - live.cadastreOpacity(z + 1));
    assert.ok(ecart < 0.01, `saut de ${ecart} au zoom ${z}`);
  }
  // Le fondu descend quand on descend.
  assert.ok(live.cadastreOpacity(150) > live.cadastreOpacity(300));
  assert.ok(live.cadastreOpacity(300) > live.cadastreOpacity(600));
});

test('une activation automatique ne compte pas comme une demande', () => {
  const live = loadLiveLayers();
  live.toggle('fr-cadastre-parcels'); // app.js au zoom rue
  assert.equal(live.isOn('fr-cadastre-parcels'), true);
  assert.equal(live.cadastreAsked(), false);
  live.toggle('fr-cadastre-parcels', true); // la case la retire
  live.toggle('fr-cadastre-parcels', true); // la case la rallume
  assert.equal(live.isOn('fr-cadastre-parcels'), true);
  assert.equal(live.cadastreAsked(), true);
  // La couche des adresses suit la même règle.
  live.toggle('fr-ban-adresses'); // automatique
  assert.equal(live.pointsAsked('fr-ban-adresses'), false);
  live.toggle('fr-ban-adresses', true);
  live.toggle('fr-ban-adresses', true);
  assert.equal(live.pointsAsked('fr-ban-adresses'), true);
});

test('la chaleur retirée ne revient pas, et la case la rallume', () => {
  const live = loadLiveLayers();
  // Au départ : allumée, non demandée par l'utilisateur.
  assert.equal(live.isOn('fr-dvf-sales'), true);
  assert.equal(live.heatAsked(), false);
  assert.equal(live.heatRetired(), false);
  // L'utilisateur la rallume : l'état est retenu (elle reste, même au zoom rue).
  live.toggle('fr-dvf-sales', true); // la retire
  assert.equal(live.isOn('fr-dvf-sales'), false);
  live.toggle('fr-dvf-sales', true); // la rallume à la main (chargement réseau coupé)
  assert.equal(live.heatAsked(), true);
  assert.equal(live.isOn('fr-dvf-sales'), true);
});
