import test from 'node:test';
import assert from 'node:assert/strict';
import { ALTITUDE_M, lienGlobe } from './globe.mjs';

test('une couche avec un point voler : le lien porte la caméra et la couche', () => {
  const lien = lienGlobe({ token: '03', lat: 48.8566, lon: 2.3522 });
  assert.equal(lien.effet, 'voler');
  assert.equal(
    lien.href,
    `/#v=2&lat=48.8566&lon=2.3522&alt=${ALTITUDE_M}&l=03`,
  );
});

test('une couche sans point allume la couche sans déplacer la caméra', () => {
  const lien = lienGlobe({ token: 'a', lat: null, lon: undefined });
  assert.equal(lien.effet, 'allumer');
  assert.equal(lien.href, '/#v=2&l=a');
});

test('sans jeton, aucune action : on ne promet pas une couche sans adresse', () => {
  assert.equal(lienGlobe({ token: '', lat: 1, lon: 2 }), null);
  assert.equal(lienGlobe({}), null);
});
