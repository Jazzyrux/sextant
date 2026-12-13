/* La couche dessine des pays, pas des points, et le prouve.
 *
 * Le lecteur simulé pagine comme la route réelle (deux pages). La couche lit
 * tout, construit le choroplèthe sur le vrai paquet Natural Earth, puis pose
 * une entité polygone par partie de pays. Le mode ponctuel reste disponible.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createAtlasLayer } from './index.js';

const POINTS = [
  { id: 'ch:1', lat: 47, lon: 8, country: 'CH', title: 'Berne', level: 2 },
  { id: 'ch:2', lat: 46, lon: 7, country: 'CH', title: 'Sion', level: 2 },
  { id: 'ch:3', lat: 47.4, lon: 9, country: 'CH', title: 'Saint-Gall', level: 2 },
  { id: 'fr:1', lat: 48, lon: 2, country: 'FR', title: 'Paris', level: 2 },
  { id: 'fr:2', lat: 45, lon: 4, country: 'FR', title: 'Lyon', level: 2 },
];

function route() {
  const calls = [];
  const fetchImpl = async (url) => {
    const parsed = new URL(String(url), 'http://localhost');
    const offset = Number(parsed.searchParams.get('offset') || 0);
    // La route peut rendre moins que la taille demandée : la couche doit
    // continuer tant que `hasMore` le dit.
    const limit = Math.min(Number(parsed.searchParams.get('limit') || 2), 2);
    calls.push({ offset, limit });
    const page = POINTS.slice(offset, offset + limit);
    const nextOffset = offset + page.length;
    const hasMore = nextOffset < POINTS.length;
    return {
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        points: page,
        total: POINTS.length,
        matching: POINTS.length,
        count: POINTS.length,
        offset,
        limit,
        hasMore,
        nextOffset: hasMore ? nextOffset : null,
      }),
    };
  };
  return { fetchImpl, calls };
}

function harness() {
  const collections = [];
  const sources = [];
  const overlay = { entries: [] };
  const viewer = {
    camera: {
      positionCartographic: { height: 1_200_000 },
      changed: { addEventListener() {}, removeEventListener() {} },
      computeViewRectangle: () => null,
    },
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
    dataSources: {
      add(source) {
        sources.push(source);
        return source;
      },
      remove(source) {
        const index = sources.indexOf(source);
        if (index >= 0) sources.splice(index, 1);
      },
    },
  };
  const overlayHost = {
    setEntries(id, entries) {
      overlay.entries = entries;
    },
    setVisible() {},
    clearSource() {
      overlay.entries = [];
    },
  };
  return { viewer, overlayHost, collections, sources, overlay };
}

function config() {
  return {
    id: 'statistical-observations',
    label: 'Observations statistiques localisées',
    color: '#94a3b8',
    icon: '▦',
    theme: 'statistique',
    country: 'WORLD',
    countries: ['CH', 'FR'],
    endpoint: '/api/pipeline/atlas/statistical-observations/points',
    members: ['ckan-swiss', 'ckan-fr'],
    levelList: [
      { value: 2, label: 'Zone' },
      { value: 3, label: 'Site' },
    ],
    levels: { 2: 'Zone', 3: 'Site' },
    source: 'ATLAS CKAN',
    licence: 'Licences par source',
    generatedAt: '2026-11-28T04:25:02.091Z',
  };
}

test('la couche lit toutes les pages et dessine des pays coloriés', async () => {
  const { fetchImpl, calls } = route();
  const { viewer, overlayHost, collections, sources } = harness();
  const layer = createAtlasLayer({
    overlayHost,
    config: config(),
    fetchImpl,
  });
  layer.init(viewer);
  layer.enable();
  await layer.update();

  // La lecture va jusqu'à la dernière page : rien n'est coupé.
  assert.deepEqual(
    calls.map((call) => call.offset),
    [0, 2, 4],
    'trois pages lues',
  );
  const stats = layer.getStats();
  assert.equal(stats.count, POINTS.length, 'tous les points stockés');
  assert.equal(stats.stored, POINTS.length);
  assert.equal(stats.renderMode, 'choropleth', 'le pays colorié est le défaut');
  assert.equal(stats.choropleth.ok, true);
  assert.equal(stats.choropleth.covered, 2, 'deux pays publiés');
  assert.ok(stats.choropleth.missing > 0, 'les pays sans valeur restent visibles');
  assert.equal(stats.choropleth.method, 'quantiles');
  assert.equal(stats.choropleth.pointsUsed, POINTS.length);
  assert.equal(stats.choropleth.provenance.date, '2026-11-28T04:25:02.091Z');
  assert.match(stats.choropleth.geometry, /Natural Earth admin-0/);

  // Les polygones sont posés dans une source de données groupée.
  assert.equal(sources.length, 1, 'une seule source de données');
  const entities = sources[0].entities.values;
  assert.ok(entities.length > 200, `entités pays : ${entities.length}`);
  const switzerland = entities.filter(
    (entity) => entity.properties.countryCode.getValue() === 'CH',
  );
  assert.ok(switzerland.length > 0, 'la Suisse a ses polygones');
  assert.ok(
    switzerland.every((entity) => entity.polygon && entity.polygon.hierarchy),
    'une hiérarchie de polygone, pas un point',
  );
  const france = entities.find(
    (entity) => entity.properties.countryCode.getValue() === 'FR',
  );
  assert.equal(france.properties.hasValue.getValue(), true);
  assert.equal(stats.drawn, entities.length);
  assert.equal(collections.at(0).length, 0, 'aucun point en mode choroplèthe');
});

test('la légende chiffrée accompagne le dessin', async () => {
  const { fetchImpl } = route();
  const { viewer, overlayHost } = harness();
  const layer = createAtlasLayer({
    overlayHost,
    config: config(),
    fetchImpl,
  });
  layer.init(viewer);
  layer.enable();
  await layer.update();

  const legend = layer.getChoroplethLegend();
  assert.ok(legend, 'une légende est publiée');
  assert.equal(legend.covered, 2);
  assert.equal(legend.unit, 'objets');
  assert.ok(legend.max >= legend.min);
  assert.ok(legend.buckets.length >= 1);
  assert.ok(legend.buckets.every((bucket) => /^#[0-9a-f]{6}$/i.test(bucket.color)));
  assert.equal(legend.noValueColor, '#4b5563');
  assert.match(legend.reading, /gris/);
});
