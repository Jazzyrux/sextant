/* Le dessin, sans globe : un lecteur simulé et un viewer qui enregistre.
 *
 * Le parcours est celui de la recherche : la décision de lancement choisit la
 * couche des flux, le gestionnaire pose l'entrée, la couche lit une réponse
 * simulée et ajoute ses points à la collection. On compte les primitives que
 * la collection reçoit et on relit leurs coordonnées. Une couche sans données
 * est refusée avant tout dessin : aucune primitive n'est créée.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Cartographic, Math as CesiumMath } from 'cesium';

import { createWorldFeedsLayer } from './index.js';
import { planLayerLaunch } from '../../app/layerLaunch.js';

const POINTS = [
  { name: 'Gravelines', lat: 51.0143, lon: 2.1389 },
  { name: 'Cattenom', lat: 49.4139, lon: 6.2181 },
  { name: 'Bugey', lat: 45.7981, lon: 5.2669 },
];

/** Un lecteur simulé : la route rend trois points, une autre source rien. */
function readerFor(points) {
  return async (url) => {
    assert.match(String(url), /\/api\/world\/read\?id=nuclear/);
    return {
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({ ok: true, count: points.length, unit: 'réacteurs', points }),
    };
  };
}

/** Le viewer simulé : il garde la collection et compte ce qu'elle reçoit. */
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
        remove(collection) {
          const index = collections.indexOf(collection);
          if (index >= 0) collections.splice(index, 1);
        },
      },
    },
  };
}

function degreesOf(position) {
  const cartographic = Cartographic.fromCartesian(position);
  return {
    lat: CesiumMath.toDegrees(cartographic.latitude),
    lon: CesiumMath.toDegrees(cartographic.longitude),
  };
}

test('choisir nuclear dessine un point par point publié, aux bonnes coordonnées', async () => {
  const viewer = recordingViewer();
  const layer = createWorldFeedsLayer({ fetchImpl: readerFor(POINTS) });
  layer.init(viewer);

  const manager = {
    layers: new Map([['world-feeds', { enabled: false }]]),
    params: null,
    setLayerParams(id, params) {
      assert.equal(id, 'world-feeds');
      this.params = params;
      layer.setParams(params);
    },
    setEnabled(id, on) {
      assert.equal(id, 'world-feeds');
      return layer.enable();
    },
  };

  // La ligne vient de l'index : elle dit que la couche des flux la dessine.
  const plan = planLayerLaunch(
    {
      id: 'nuclear',
      lecteur: 'flux',
      donnees: { disponible: true, points: POINTS.length },
    },
    { knownLayers: ['world-feeds'] },
  );
  assert.equal(plan.action, 'world-feed');
  manager.setLayerParams(plan.layerId, { entry: 'nuclear' });
  await manager.setEnabled(plan.layerId, true);
  await layer.update();

  const collection = viewer.collections.at(0);
  assert.ok(collection, 'la collection est ajoutée au viewer');
  assert.equal(collection.length, POINTS.length, 'un point par point publié');
  for (const [index, point] of POINTS.entries()) {
    const seen = degreesOf(collection.get(index).position);
    assert.ok(Math.abs(seen.lat - point.lat) < 1e-6, `${point.name} : latitude`);
    assert.ok(Math.abs(seen.lon - point.lon) < 1e-6, `${point.name} : longitude`);
  }
  assert.equal(layer.getRenderStats().drawn, POINTS.length);
  assert.equal(layer.getStats().count, POINTS.length);
});

test('une couche sans données ne crée aucune primitive', async () => {
  const viewer = recordingViewer();
  let read = 0;
  const layer = createWorldFeedsLayer({
    fetchImpl: async () => {
      read += 1;
      throw new Error('aucune lecture ne doit partir');
    },
  });
  layer.init(viewer);

  const manager = {
    layers: new Map([['world-feeds', { enabled: false }]]),
    enabled: 0,
    setLayerParams() {
      throw new Error('aucun paramètre ne doit être posé');
    },
    setEnabled() {
      this.enabled += 1;
    },
  };

  const plan = planLayerLaunch(
    { id: 'basel-parking', donnees: { disponible: false, points: null } },
    { knownLayers: ['world-feeds'] },
  );
  assert.equal(plan.action, 'refuse');
  assert.match(plan.message, /pas de données/);

  assert.equal(manager.enabled, 0, 'le gestionnaire n’active rien');
  assert.equal(read, 0, 'aucune lecture ne part');
  assert.equal(viewer.collections.at(0).length, 0, 'la collection reste vide');
  assert.equal(layer.getStats().count, 0);
});

test('une entrée non lisible ne dessine rien et le dit', async () => {
  const viewer = recordingViewer();
  const layer = createWorldFeedsLayer({ fetchImpl: async () => {
    throw new Error('ne doit pas être lue');
  } });
  layer.init(viewer);
  layer.setParams({ entry: 'sanctions-uk-test' });
  await layer.update();

  const collection = viewer.collections.at(0);
  assert.equal(collection.length, 0);
  assert.equal(layer.getRenderStats().drawn, 0);
});

test('désactiver la couche retire les primitives', async () => {
  const viewer = recordingViewer();
  const layer = createWorldFeedsLayer({ fetchImpl: readerFor(POINTS) });
  layer.init(viewer);
  layer.setParams({ entry: 'nuclear' });
  layer.enable();
  await layer.update();
  const collection = viewer.collections.at(0);
  assert.equal(collection.length, POINTS.length);
  layer.disable();
  assert.equal(collection.length, 0);
  assert.equal(layer.getRenderStats().visible, false);
});
