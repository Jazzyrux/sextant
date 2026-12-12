/* Le champ, sans globe : une source simulée et un viewer enregistreur.
 *
 * Le champ est lu une seule fois, avec la température. Chaque rendu pose une
 * primitive par segment d'isoligne ou par case pleine, changer de rendu ne
 * laisse aucun reste, et un champ sans variation ne boucle pas : il ne dessine
 * rien et le dit.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  PARTICLE_COUNT,
  PARTICLE_LIFE_MS,
  contourLevels,
  contourSegments,
  createWindFieldLayer,
  sampleField,
} from './index.js';

/** Un champ 4 × 3 : 90° de maille, un vent d'ouest qui croît vers l'est. */
function field({ flat = false, withTemperature = true, withPressure = true } = {}) {
  const nx = 4;
  const ny = 3;
  const u = new Float32Array(nx * ny);
  const v = new Float32Array(nx * ny);
  const scalar = new Float32Array(nx * ny);
  const pressure = new Float32Array(nx * ny);
  for (let row = 0; row < ny; row += 1) {
    for (let column = 0; column < nx; column += 1) {
      const index = row * nx + column;
      u[index] = flat ? 10 : 10 + column * 10;
      v[index] = 0;
      scalar[index] = flat ? 10 : -20 + column * 10;
      pressure[index] = flat ? 1012 : 1000 + column * 4;
    }
  }
  return {
    nx,
    ny,
    lo1: -180,
    la1: 90,
    dx: 90,
    dy: 90,
    u,
    v,
    scalar: withTemperature ? scalar : null,
    pressure: withPressure ? pressure : null,
  };
}

function sourceFor(grid) {
  const counter = { reads: 0, overlays: [], withPressure: [] };
  return {
    counter,
    async getSnapshot({ overlay, withPressure } = {}) {
      counter.reads += 1;
      counter.overlays.push(overlay || 'none');
      counter.withPressure.push(Boolean(withPressure));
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
        ...(grid.scalar
          ? { scalar: { kind: 'temperature', values: grid.scalar } }
          : {}),
        ...(grid.pressure
          ? {
              pressure: {
                kind: 'pressure',
                units: 'hPa',
                level: 'mean sea level',
                values: grid.pressure,
              },
            }
          : {}),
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
    createLines: recordingCollection,
    createAreas: recordingCollection,
    materialFor: () => ({}),
    createAreaPrimitive: (rectangle, color) => ({ rectangle, color }),
    ...options,
  });
  layer.init(viewer);
  return { layer, source, viewer, arrows: viewer.collections[0], particles: viewer.collections[1], lines: viewer.collections[2], areas: viewer.collections[3] };
}

test('les flèches posent une primitive par nœud du champ', async () => {
  const { layer, arrows, source } = await readyLayer();
  layer.enable();
  await layer.update();
  assert.equal(arrows.length, 12, '4 × 3 nœuds');
  assert.equal(layer.getRenderStats().drawn, 12);
  assert.equal(source.counter.reads, 1);
  assert.deepEqual(source.counter.overlays, ['temperature'], 'vent et température d’une seule lecture');
  assert.deepEqual(source.counter.withPressure, [true], 'la pression est demandée dans la même lecture');
});

test('le champ n’est lu qu’une fois, même après plusieurs rendus', async () => {
  const { layer, source } = await readyLayer();
  layer.enable();
  await layer.update();
  layer.setParams({ render: 'particules' });
  layer.setParams({ render: 'isolignes' });
  layer.setParams({ render: 'aires' });
  layer.setParams({ render: 'fleches' });
  await layer.update();
  assert.equal(source.counter.reads, 1, 'une seule lecture par ouverture');
});

test('les particules avancent puis se renouvellent', async () => {
  const { layer, particles } = await readyLayer();
  layer.setParams({ render: 'particules' });
  layer.enable();
  await layer.update();
  assert.equal(particles.length, PARTICLE_COUNT);
  const before = particles.get(0).position.clone();
  assert.ok(layer.step(500) > 0);
  assert.ok(!particles.get(0).position.equals(before));
  const particle = particles.get(0).id;
  particle.age = PARTICLE_LIFE_MS + 1;
  layer.step(120);
  assert.equal(particle.age, 0);
});

test('les isolignes posent un segment par croisement, à l’intervalle dit', async () => {
  const grid = field();
  const { layer, lines } = await readyLayer(grid);
  layer.setParams({ render: 'isolignes' });
  layer.enable();
  await layer.update();
  // Intervalle par défaut du vent : 5 m/s, des niveaux dans la plage lue.
  const speed = new Float32Array(grid.nx * grid.ny);
  for (let index = 0; index < speed.length; index += 1)
    speed[index] = Math.hypot(grid.u[index], grid.v[index]);
  let expected = 0;
  for (const level of contourLevels({ min: 10, max: 40, span: 30, flat: false }, 5))
    expected += contourSegments(grid, speed, level).length;
  assert.ok(expected > 0, 'le champ de test doit produire des lignes');
  assert.equal(lines.length, expected, 'une primitive par segment');
  assert.equal(lines.get(0).positions.length, 2, 'deux points par segment');
  assert.match(layer.getRenderStats().note, /isolignes toutes les 5 m\/s/);
});

test('l’intervalle des isolignes se règle', async () => {
  const { layer, lines } = await readyLayer();
  layer.setParams({ render: 'isolignes', interval: 2.5 });
  layer.enable();
  await layer.update();
  assert.equal(layer.getRenderStats().interval, 2.5);
  assert.match(layer.getRenderStats().note, /toutes les 2.5 m\/s/);
  assert.ok(lines.length > 0);
});

test('les aires posent une case pleine par case du champ', async () => {
  const { layer, areas } = await readyLayer();
  layer.setParams({ render: 'aires' });
  layer.enable();
  await layer.update();
  assert.equal(areas.length, 6, '3 × 2 cases');
  assert.match(layer.getRenderStats().note, /bandes de 5 m\/s · 6 cases de 90°/);
  const scale = layer.getRenderStats().scale;
  assert.ok(scale.max > scale.min, 'l’échelle est là, pas cachée');
});

test('changer de rendu ne laisse aucun reste', async () => {
  const { layer, arrows, particles, lines, areas } = await readyLayer();
  layer.enable();
  await layer.update();
  assert.equal(arrows.length, 12);
  layer.setParams({ render: 'particules' });
  assert.equal(arrows.length, 0);
  assert.equal(particles.length, PARTICLE_COUNT);
  layer.setParams({ render: 'isolignes' });
  assert.equal(particles.length, 0);
  assert.ok(lines.length > 0);
  layer.setParams({ render: 'aires' });
  assert.equal(lines.length, 0);
  assert.equal(areas.length, 6);
  layer.setParams({ render: 'fleches' });
  assert.equal(areas.length, 0);
  assert.equal(arrows.length, 12);
});

test('un champ sans variation ne boucle pas et le dit', async () => {
  const { layer, lines, areas } = await readyLayer(field({ flat: true }));
  layer.setParams({ render: 'isolignes' });
  layer.enable();
  await layer.update();
  assert.equal(lines.length, 0, 'aucune isoligne');
  assert.match(layer.getRenderStats().note, /sans variation/);

  layer.setParams({ render: 'aires' });
  assert.equal(areas.length, 6, 'une seule couleur, une case par cellule');
  assert.match(layer.getRenderStats().note, /une seule couleur/);
});

test('la température arrive avec le vent et ne propose pas de flèches', async () => {
  const { layer } = await readyLayer();
  layer.enable();
  await layer.update();
  const stats = layer.getRenderStats();
  assert.deepEqual(
    stats.variables.map((entry) => entry.id),
    ['vent', 'temperature', 'pressure'],
  );
  assert.deepEqual(
    stats.variables[1].renders,
    ['isolignes', 'aires'],
    'un scalaire n’a pas de direction',
  );
  assert.equal(stats.variables[2].interval, 4, 'isobares tous les 4 hPa');
  assert.equal(stats.variables[2].defaultRender, 'isolignes');
  layer.setParams({ render: 'fleches', variable: 'temperature' });
  assert.equal(layer.getRenderStats().variable, 'temperature');
  assert.equal(layer.getRenderStats().mode, 'isolignes', 'repli sur un rendu possible');
  assert.equal(layer.getRenderStats().unit, '°C');
});

test('sans température servie, la variable n’est pas offerte', async () => {
  const { layer } = await readyLayer(field({ withTemperature: false }));
  layer.enable();
  await layer.update();
  assert.deepEqual(
    layer.getRenderStats().variables.map((entry) => entry.id),
    ['vent', 'pressure'],
  );
});

test('la pression s’ouvre en isolignes, tous les 4 hPa', async () => {
  const { layer, lines } = await readyLayer();
  layer.enable();
  await layer.update();
  layer.setParams({ variable: 'pressure' });
  const stats = layer.getRenderStats();
  assert.equal(stats.variable, 'pressure');
  assert.equal(stats.mode, 'isolignes', 'une dépression se lit par ses lignes');
  assert.equal(stats.interval, 4);
  assert.equal(stats.unit, 'hPa');
  assert.ok(lines.length > 0);
  assert.match(stats.note, /toutes les 4 hPa/);
});

test('sans pression lue, la variable n’est pas offerte et le vent reste', async () => {
  const { layer } = await readyLayer(field({ withPressure: false }));
  layer.enable();
  await layer.update();
  assert.deepEqual(
    layer.getRenderStats().variables.map((entry) => entry.id),
    ['vent', 'temperature'],
  );
  assert.equal(layer.getRenderStats().mode, 'fleches');
});

test('un champ vide ne dessine rien et le dit', async () => {
  const { layer, arrows, particles, lines, areas } = await readyLayer(null);
  layer.enable();
  await layer.update();
  for (const collection of [arrows, particles, lines, areas])
    assert.equal(collection.length, 0);
  assert.equal(layer.getRenderStats().drawn, 0);
  assert.equal(layer.getStats().statusMessage, 'Champ indisponible');
});

test('l’échantillonnage lit le vent au point, entre les nœuds', () => {
  const grid = field();
  const middle = sampleField(grid, -45, 0);
  assert.ok(middle.u > 0 && middle.u < 30);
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
