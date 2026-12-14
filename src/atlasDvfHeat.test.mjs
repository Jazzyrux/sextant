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

test('la chaleur retirée ne revient pas, et la case la rallume', () => {
  const live = loadLiveLayers();
  // Au départ : allumée, non demandée par l'utilisateur.
  assert.equal(live.isOn('fr-dvf-sales'), true);
  assert.equal(live.heatAsked(), false);
  assert.equal(live.heatRetired(), false);
  // L'utilisateur la rallume : l'état est retenu (elle reste, même au zoom rue).
  live.toggle('fr-dvf-sales'); // la retire
  assert.equal(live.isOn('fr-dvf-sales'), false);
  live.toggle('fr-dvf-sales'); // la rallume à la main (chargement réseau coupé)
  assert.equal(live.heatAsked(), true);
  assert.equal(live.isOn('fr-dvf-sales'), true);
});
