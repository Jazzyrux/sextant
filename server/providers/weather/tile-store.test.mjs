import test from 'node:test';
import assert from 'node:assert/strict';

import { createTileStore } from './tile-store.js';

const bytesOf = (length) => Buffer.alloc(length, 1);

test('la réserve rend l’entrée reçue, avec son horodatage', () => {
  let clock = 1_000;
  const store = createTileStore({ now: () => clock });
  const bytes = bytesOf(8);
  store.remember('a', bytes);
  assert.deepEqual(store.peek('a'), { bytes, at: 1_000 });
  assert.equal(store.peek('missing'), null);
  clock = 2_000;
  store.remember('b', bytesOf(4));
  assert.equal(store.peek('b').at, 2_000);
});

test('une clé réécrite remplace son entrée et son poids', () => {
  let clock = 0;
  const store = createTileStore({ now: () => clock });
  store.remember('a', bytesOf(1_000));
  store.remember('a', bytesOf(10));
  assert.equal(store.peek('a').bytes.length, 10);
  // Le poids de l'ancienne entrée ne doit pas rester : 129 clés de 10 octets
  // doivent encore tenir sous le plafond d'octets.
  for (let index = 0; index < 128; index += 1)
    store.remember(`k${index}`, bytesOf(10));
  assert.equal(store.peek('a'), null);
});

test('au-delà de 128 entrées, la plus ancienne part', () => {
  const store = createTileStore({ now: () => 0 });
  for (let index = 0; index < 128; index += 1)
    store.remember(`k${index}`, bytesOf(1));
  store.remember('k128', bytesOf(1));
  assert.equal(store.peek('k0'), null);
  assert.equal(store.peek('k1').bytes.length, 1);
  assert.equal(store.peek('k128').bytes.length, 1);
});

test('au-delà de 16 Mo, les plus anciennes partent', () => {
  const store = createTileStore({ now: () => 0 });
  const mo = 1024 * 1024;
  for (let index = 0; index < 4; index += 1)
    store.remember(`k${index}`, bytesOf(4 * mo));
  store.remember('k4', bytesOf(4 * mo));
  assert.equal(store.peek('k0'), null);
  assert.equal(store.peek('k4').bytes.length, 4 * mo);
});

test('touch remet une clé en tête sans changer son contenu', () => {
  const store = createTileStore({ now: () => 7 });
  for (let index = 0; index < 128; index += 1)
    store.remember(`k${index}`, bytesOf(1));
  store.touch('k0');
  store.remember('k128', bytesOf(1));
  assert.notEqual(store.peek('k0'), null);
  assert.equal(store.peek('k0').at, 7);
  assert.equal(store.peek('k1'), null);
  store.touch('missing');
  assert.equal(store.peek('missing'), null);
});
