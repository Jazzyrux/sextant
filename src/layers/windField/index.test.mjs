/* Le champ de vent, sans globe : une source simulée et un viewer enregistreur.
 *
 * Le champ est lu une seule fois. Les flèches posent une primitive par nœud,
 * les particules avancent et se renouvellent, et changer de rendu ne laisse
 * aucun reste. Un champ vide ne dessine rien et le dit.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  PARTICLE_COUNT,
  PARTICLE_LIFE_MS,
  createWindFieldLayer,
  sampleField,
} from './index.js';

/** Un champ 4 × 3 : 90° de maille, un vent d'ouest de 10 m/s partout. */
function field() {
  const nx = 4;
  const ny = 3;
  const u = new Float32Array(nx * ny).fill(10);
  const v = new Float32Array(nx * ny).fill(0);
  return { nx, ny, lo1: -180, la1: 90, dx: 90, dy: 90, u, v };
}

function sourceFor(grid) {
  const counter = { reads: 0 };
  return {
    counter,
    async getSnapshot() {
      counter.reads += 1;
      if (!grid) return { cycle: { runIso: '2026-12-12T00:00:00Z' } };
      // Même forme que la vraie source : géométrie sous `grid`, u et v à plat.
      return {
        cycle: { runIso: '2026-12-12T00:00:00Z' },
        grid: {
          nx: grid.nx,
          ny: grid.ny,
          lo1: grid.lo1,
          la1: grid.la1,
          dx: grid.dx,
          dy: grid.dy,
        },
        u: grid.u,
        v: grid.v,
      };
    },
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
        remove(collection) {
          const index = collections.indexOf(collection);
          if (index >= 0) collections.splice(index, 1);
        },
      },
    },
  };
}

/** Une collection qui enregistre ce qu'on lui ajoute, sans Cesium. */
function recordingCollection() {
  const items = [];
  return {
    show: false,
    items,
    add(primitive) {
      items.push(primitive);
      return primitive;
    },
    removeAll() {
      items.length = 0;
    },
    get length() {
      return items.length;
    },
    get(index) {
      return items[index];
    },
  };
}

async function readyLayer(grid = field(), options = {}) {
  const source = sourceFor(grid);
  const viewer = recordingViewer();
  const layer = createWindFieldLayer({
    source,
    // Aucun minuteur réel : le test appelle `step` lui-même.
    setTimer: () => 1,
    clearTimer: () => {},
    createArrows: recordingCollection,
    createParticles: recordingCollection,
    materialFor: () => ({}),
    ...options,
  });
  layer.init(viewer);
  return { layer, source, viewer };
}

test('les flèches posent une primitive par nœud du champ', async () => {
  const { layer, viewer, source } = await readyLayer();
  layer.enable();
  await layer.update();
  const arrows = viewer.collections[0];
  assert.equal(arrows.length, 12, '4 × 3 nœuds');
  assert.equal(layer.getRenderStats().drawn, 12);
  assert.equal(layer.getRenderStats().mode, 'fleches');
  assert.equal(source.counter.reads, 1);
});

test('le champ n’est lu qu’une fois, même après plusieurs rendus', async () => {
  const { layer, source } = await readyLayer();
  layer.enable();
  await layer.update();
  layer.setParams({ render: 'particules' });
  layer.setParams({ render: 'fleches' });
  await layer.update();
  assert.equal(source.counter.reads, 1, 'une seule lecture par ouverture');
});

test('les particules avancent puis se renouvellent', async () => {
  const { layer, viewer } = await readyLayer();
  layer.setParams({ render: 'particules' });
  layer.enable();
  await layer.update();
  const points = viewer.collections[1];
  assert.equal(points.length, PARTICLE_COUNT);

  const before = points.get(0).position.clone();
  const moved = layer.step(500);
  assert.ok(moved > 0, 'des particules avancent');
  assert.ok(!points.get(0).position.equals(before), 'la position change');

  // Une particule plus vieille que sa durée de vie repart ailleurs.
  const particle = points.get(0).id;
  particle.age = PARTICLE_LIFE_MS + 1;
  layer.step(120);
  assert.equal(particle.age, 0, 'la particule est renouvelée');
});

test('changer de rendu ne laisse aucun reste', async () => {
  const { layer, viewer } = await readyLayer();
  layer.enable();
  await layer.update();
  const arrows = viewer.collections[0];
  const points = viewer.collections[1];
  assert.equal(arrows.length, 12);
  assert.equal(points.length, 0);

  layer.setParams({ render: 'particules' });
  assert.equal(arrows.length, 0, 'les flèches sont retirées');
  assert.equal(points.length, PARTICLE_COUNT);

  layer.setParams({ render: 'fleches' });
  assert.equal(points.length, 0, 'les particules sont retirées');
  assert.equal(arrows.length, 12);
});

test('un champ vide ne dessine rien et le dit', async () => {
  const { layer, viewer } = await readyLayer(null);
  layer.enable();
  await layer.update();
  assert.equal(viewer.collections[0].length, 0);
  assert.equal(viewer.collections[1].length, 0);
  assert.equal(layer.getRenderStats().drawn, 0);
  assert.equal(layer.getStats().statusMessage, 'Champ de vent indisponible');
  assert.equal(layer.getStats().count, 0);
});

test('l’échantillonnage lit le vent au point, entre les nœuds', () => {
  const grid = field();
  const middle = sampleField(grid, 0, 0);
  assert.ok(Math.abs(middle.u - 10) < 1e-6);
  assert.ok(Math.abs(middle.v) < 1e-6);
  assert.equal(sampleField(null, 0, 0), null);
});

test('la résolution du champ est celle du proxy, pas une invention', async () => {
  const { layer } = await readyLayer();
  layer.enable();
  await layer.update();
  assert.equal(layer.getStats().resolution, '90° × 90°');
  assert.equal(layer.getStats().cycle, '2026-12-12T00:00:00Z');
});
