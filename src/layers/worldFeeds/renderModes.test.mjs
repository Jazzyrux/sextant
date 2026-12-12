/* Les quatre rendus, sans globe : le lecteur simulé et le viewer enregistreur.
 *
 * Chaque rendu est calculé depuis les points déjà lus : aucun nouvel appel au
 * lecteur. Changer de rendu retire l'ancien dessin avant de poser le nouveau.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Cartographic, Math as CesiumMath } from 'cesium';

import { createWorldFeedsLayer } from './index.js';

const POINTS = [
  { name: 'A', lat: 48.85, lon: 2.35, capacity: 900 },
  { name: 'B', lat: 48.86, lon: 2.36, capacity: 100 },
  { name: 'C', lat: 48.9, lon: 2.4, capacity: 400 },
  { name: 'D', lat: 43.3, lon: 5.4, capacity: 200 },
];

function readerFor(points, counter) {
  return async () => {
    counter.reads += 1;
    return {
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({ ok: true, count: points.length, unit: 'points', points }),
    };
  };
}

function recordingViewer() {
  const collections = [];
  return {
    collections,
    scene: {
      primitives: {
        add(collection) {
          collections.push(collection);
          return collection;
        },
        remove() {},
      },
    },
  };
}

function degrees(position) {
  const cartographic = Cartographic.fromCartesian(position);
  return {
    lat: CesiumMath.toDegrees(cartographic.latitude),
    lon: CesiumMath.toDegrees(cartographic.longitude),
  };
}

async function loadedLayer(points = POINTS) {
  const counter = { reads: 0 };
  const viewer = recordingViewer();
  const layer = createWorldFeedsLayer({ fetchImpl: readerFor(points, counter) });
  layer.init(viewer);
  layer.setParams({ entry: 'nuclear' });
  layer.enable();
  await layer.update();
  return { layer, viewer, counter, collection: viewer.collections.at(0) };
}

test('points : une primitive par point, aux coordonnées publiées', async () => {
  const { layer, collection } = await loadedLayer();
  assert.equal(collection.length, POINTS.length);
  for (const [index, point] of POINTS.entries()) {
    const seen = degrees(collection.get(index).position);
    assert.ok(Math.abs(seen.lat - point.lat) < 1e-6);
    assert.ok(Math.abs(seen.lon - point.lon) < 1e-6);
  }
  assert.equal(layer.getRenderStats().mode, 'points');
});

test('taille : même nombre de primitives, tailles différentes', async () => {
  const { layer, collection } = await loadedLayer();
  layer.setParams({ render: 'taille' });
  assert.equal(collection.length, POINTS.length);
  const sizes = POINTS.map((_, index) => collection.get(index).pixelSize);
  assert.ok(sizes[0] > sizes[1], 'la plus grande capacité fait le plus gros point');
  assert.equal(layer.getRenderStats().mode, 'taille');
});

test('maille : une primitive par case, au centre de la case', async () => {
  const { layer, collection } = await loadedLayer();
  layer.setParams({ render: 'maille', cellKm: 10 });
  // Deux points dans une case parisienne, les deux autres seuls dans la leur.
  assert.equal(collection.length, 3);
  const counts = [0, 1, 2].map((index) => collection.get(index).id?.count).sort();
  assert.deepEqual(counts, [1, 1, 2]);
  const seen = degrees(collection.get(0).position);
  assert.ok(Number.isFinite(seen.lat) && Number.isFinite(seen.lon));
  assert.equal(layer.getRenderStats().mode, 'maille');
});

test('chaleur : une primitive par point, plus grosse là où les points s’accumulent', async () => {
  const { layer, collection } = await loadedLayer();
  layer.setParams({ render: 'chaleur', cellKm: 10 });
  assert.equal(collection.length, POINTS.length);
  const sizes = [0, 1, 2, 3].map((index) => collection.get(index).pixelSize);
  assert.ok(sizes[0] > sizes[3], 'le groupe dense est plus gros que le point isolé');
  assert.equal(layer.getRenderStats().mode, 'chaleur');
});

test('changer de rendu ne laisse aucun reste et ne relit pas la source', async () => {
  const { layer, collection, counter } = await loadedLayer();
  const reads = counter.reads;
  layer.setParams({ render: 'maille', cellKm: 10 });
  assert.equal(collection.length, 3);
  layer.setParams({ render: 'points' });
  assert.equal(collection.length, POINTS.length, 'le dessin précédent est retiré');
  layer.setParams({ render: 'chaleur', cellKm: 10 });
  assert.equal(collection.length, POINTS.length);
  assert.equal(counter.reads, reads, 'aucune nouvelle lecture');
});

test('sans points, un rendu ne dessine rien', async () => {
  const { layer, collection } = await loadedLayer([]);
  layer.setParams({ render: 'maille', cellKm: 10 });
  assert.equal(collection.length, 0);
  layer.setParams({ render: 'chaleur' });
  assert.equal(collection.length, 0);
  assert.equal(layer.getRenderStats().drawn, 0);
});
