/* La lecture pagine, le stock est entier, le dessin va jusqu'au dernier point.
 *
 * Le lecteur simulé répond comme la route : `count` (ce que la source publie),
 * `stored` (ce qui est gardé), une page de `points`, `hasMore` et
 * `nextOffset`. Rien n'est coupé : la couche boucle jusqu'à la dernière page,
 * puis dessine tout ce qu'elle a stocké.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createCatalogueEntriesLayer } from './entries.js';

const PAGE_SIZE = 5000;
const TOTAL = 12_000;

const POINTS = Array.from({ length: TOTAL }, (_, index) => ({
  lat: -60 + (index % 120),
  lon: ((index * 7) % 360) - 180,
  title: `point ${index}`,
}));

/** La route paginée : une réponse par page, la dernière dit `hasMore: false`. */
function pagedReader(points, { gate = null } = {}) {
  const calls = [];
  const fetchImpl = async (url) => {
    const parsed = new URL(String(url), 'http://localhost');
    const offset = Number(parsed.searchParams.get('offset') || 0);
    const limit = Number(parsed.searchParams.get('limit') || PAGE_SIZE);
    calls.push({ offset, limit });
    // La deuxième page attend le signal du test « dessin progressif ».
    if (gate && offset > 0) await gate.promise;
    const page = points.slice(offset, offset + limit);
    const nextOffset = offset + page.length;
    const hasMore = nextOffset < points.length;
    const body = {
      ok: true,
      id: 'renewable-installations',
      count: points.length,
      stored: points.length,
      drawn: page.length,
      points: page,
      offset,
      total: points.length,
      hasMore,
      nextOffset: hasMore ? nextOffset : null,
    };
    return {
      ok: true,
      status: 200,
      json: async () => body,
      text: async () => JSON.stringify(body),
    };
  };
  return { fetchImpl, calls };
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

async function loaded(fetchImpl) {
  const viewer = recordingViewer();
  const layer = createCatalogueEntriesLayer({
    id: 'energie',
    name: 'Énergie',
    entries: ['renewable-installations'],
    fetchImpl,
  });
  layer.init(viewer);
  layer.enable();
  await layer.update();
  return { layer, collection: viewer.collections.at(0) };
}

test('12 000 points en trois pages : tous stockés, tous dessinés', async () => {
  const reader = pagedReader(POINTS);
  const { layer, collection } = await loaded(reader.fetchImpl);

  assert.deepEqual(
    reader.calls.map((call) => call.offset),
    [0, PAGE_SIZE, 2 * PAGE_SIZE],
    'la lecture va jusqu’à la dernière page',
  );
  assert.equal(collection.length, TOTAL, 'une primitive par point stocké');
  const stats = layer.getStats();
  assert.equal(stats.count, TOTAL, 'compte lu');
  assert.equal(stats.stored, TOTAL, 'points stockés');
  assert.equal(stats.drawn, TOTAL, 'primitives dessinées');
  assert.equal(layer.getRenderStats().drawn, TOTAL);

  // Le dessin porte les points de la première ET de la dernière page.
  const ids = new Set();
  for (let index = 0; index < collection.length; index += 1)
    ids.add(collection.get(index).id?.title);
  assert.ok(ids.has('point 0'), 'premier point dessiné');
  assert.ok(ids.has(`point ${TOTAL - 1}`), 'dernier point dessiné');
});

test('le garde échoue si un point stocké n’est pas dessiné', async () => {
  const reader = pagedReader(POINTS);
  const { layer, collection } = await loaded(reader.fetchImpl);
  const stats = layer.getStats();

  // Le garde que Jules demande : ce qui est stocké est TOUT dessiné.
  assert.equal(stats.drawn, stats.stored);
  assert.equal(collection.length, stats.points);
  // Une coupe — même plus haute que l’ancien plafond de 2 000 — se voit.
  assert.notEqual(collection.length, 2000);
  assert.notEqual(collection.length, 5000);
});

test('la première page est dessinée avant la dernière', async () => {
  let release;
  const gate = {
    promise: new Promise((resolve) => {
      release = resolve;
    }),
  };
  const reader = pagedReader(POINTS, { gate });
  const viewer = recordingViewer();
  const layer = createCatalogueEntriesLayer({
    id: 'energie',
    name: 'Énergie',
    entries: ['renewable-installations'],
    fetchImpl: reader.fetchImpl,
  });
  layer.init(viewer);
  layer.enable();
  const loading = layer.update();

  // Le lecteur attend la page 2 : la page 1 est déjà dessinée.
  await new Promise((resolve) => setTimeout(resolve, 50));
  const collection = viewer.collections.at(0);
  assert.equal(collection.length, PAGE_SIZE, 'la première page est visible');
  assert.equal(layer.getRenderStats().drawn, PAGE_SIZE);

  release();
  await loading;
  assert.equal(collection.length, TOTAL);
});

test('une réponse sans pagination est lue en entier', async () => {
  const reader = pagedReader(POINTS.slice(0, 3000));
  const { layer, collection } = await loaded(reader.fetchImpl);
  assert.equal(reader.calls.length, 1, 'aucune page demandée sans hasMore');
  assert.equal(collection.length, 3000);
  assert.equal(layer.getStats().drawn, 3000);
});
