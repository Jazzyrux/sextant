import assert from 'node:assert/strict';
import test from 'node:test';

import { countryCentre, countryCentrePoint, iso3For } from './countryCentre.mjs';

test('un code ISO2 donne son code ISO3', () => {
  assert.equal(iso3For('CH'), 'CHE');
  assert.equal(iso3For('fr'), 'FRA');
  assert.equal(iso3For('us'), 'USA');
});

test('un code ISO3 reste un code ISO3', () => {
  assert.equal(iso3For('CHE'), 'CHE');
  assert.equal(iso3For('FRA'), 'FRA');
});

test('un code inconnu ne rend rien', () => {
  assert.equal(iso3For('ZZ'), null);
  assert.equal(iso3For(''), null);
  assert.equal(iso3For(null), null);
  assert.equal(iso3For('Suisse'), null);
});

test('le centre d’un pays est dans sa forme et porte son nom', () => {
  const suisse = countryCentre('CH');
  assert.equal(suisse.code3, 'CHE');
  assert.equal(suisse.code2, 'CH');
  assert.equal(suisse.basis, 'country-centre');
  assert.match(suisse.name, /Switzerland/);
  assert.ok(suisse.lat > 45 && suisse.lat < 48, `latitude ${suisse.lat}`);
  assert.ok(suisse.lon > 5 && suisse.lon < 11, `longitude ${suisse.lon}`);

  const france = countryCentre('FR');
  assert.equal(france.code3, 'FRA');
  assert.ok(france.lat > 41 && france.lat < 52);
  assert.ok(france.lon > -6 && france.lon < 10);
});

test('les deux codes donnent le même point', () => {
  const parCode2 = countryCentre('DE');
  const parCode3 = countryCentre('DEU');
  assert.deepEqual(parCode2, parCode3);
});

test('aucun point n’est inventé : jamais (0, 0), jamais hors du monde', () => {
  for (const code of ['CH', 'FR', 'US', 'BR', 'AU', 'ZA', 'JP', 'NP']) {
    const point = countryCentre(code);
    assert.ok(point, code);
    assert.ok(Math.abs(point.lat) <= 90, `${code} latitude ${point.lat}`);
    assert.ok(Math.abs(point.lon) <= 180, `${code} longitude ${point.lon}`);
    assert.ok(!(point.lat === 0 && point.lon === 0), `${code} posé à (0, 0)`);
  }
});

test('le point d’une source posée au centre du pays nomme le pays et sa base', () => {
  const point = countryCentrePoint('Observations · data.gov.ie', countryCentre('IE'));
  assert.equal(point.lat, countryCentre('IE').lat);
  assert.equal(point.lon, countryCentre('IE').lon);
  assert.match(point.title, /Ireland/);
  assert.match(point.meta, /country-centre/);
  assert.match(point.meta, /IRL/);
  assert.equal(countryCentrePoint('x', null), null);
});

test('le centre rendu est une copie : le modifier ne change pas la table', () => {
  const point = countryCentre('CH');
  point.lat = 0;
  assert.notEqual(countryCentre('CH').lat, 0);
});
