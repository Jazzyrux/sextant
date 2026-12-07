import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  atlasSqlLayer,
  atlasSqlStatus,
  ingestAtlasToSql,
  queryAtlasSql,
} from './atlasSql.mjs';

const directory = mkdtempSync(path.join(tmpdir(), 'atlas-sql-'));
const file = path.join(directory, 'atlas.sqlite');
test.after(() => rmSync(directory, { recursive: true, force: true }));

const layers = [
  {
    id: 'test-paris',
    label: 'Paris test',
    country: 'FR',
    theme: 'mobilite',
    area: 'Paris',
    dataset: 'Jeu Paris',
    resourceUrl: 'https://example.test/paris.geojson',
    licence: 'ODbL',
    portal: 'https://example.test',
  },
  {
    id: 'test-lyon',
    label: 'Lyon test',
    country: 'FR',
    theme: 'sante',
    area: 'Lyon',
    dataset: 'Jeu Lyon',
    resourceUrl: 'https://example.test/lyon.geojson',
    licence: 'ODbL',
    portal: 'https://example.test',
  },
];

const point = (id, layerId, lon, lat, extra = {}) => ({
  id,
  layerId,
  label: id,
  name: id,
  lat,
  lon,
  country: 'FR',
  countryLabel: 'France',
  theme: layerId === 'test-paris' ? 'mobilite' : 'sante',
  category: extra.category || null,
  notes: [],
  metrics: {},
  positionEstimated: false,
  ...extra,
});

const snapshots = {
  'test-paris': {
    count: 3,
    stored: 3,
    truncated: false,
    generatedAt: '2026-01-01T00:00:00.000Z',
    countryLabel: 'France',
    points: [
      point('p1', 'test-paris', 2.35, 48.86, { category: 'borne' }),
      point('p2', 'test-paris', 2.36, 48.87),
      point('p3', 'test-paris', 4.84, 45.76),
    ],
  },
  'test-lyon': {
    count: 1,
    stored: 1,
    truncated: false,
    generatedAt: '2026-01-01T00:00:00.000Z',
    countryLabel: 'France',
    points: [point('l1', 'test-lyon', 4.85, 45.77)],
  },
};

const loadSnapshot = async (id) => snapshots[id];
const noopProgress = null;

test('status sans base ne crée rien', () => {
  const missing = path.join(directory, 'absent.sqlite');
  const status = atlasSqlStatus({ file: missing });
  assert.equal(status.exists, false);
  assert.equal(status.layers, 0);
  assert.equal(queryAtlasSql({ layerId: 'test-paris', file: missing }), null);
});

test('ingestion atomique : couches, points, métadonnées', async () => {
  const result = await ingestAtlasToSql({
    file,
    layers,
    loadSnapshot,
    now: '2026-02-02T12:00:00.000Z',
    onProgress: noopProgress,
  });
  assert.equal(result.layers, 2);
  assert.equal(result.points, 4);
  assert.ok(result.bytes > 0);

  const status = atlasSqlStatus({ file });
  assert.equal(status.exists, true);
  assert.equal(status.layers, 2);
  assert.equal(status.points, 4);
  assert.equal(status.generatedAt, '2026-02-02T12:00:00.000Z');

  const layer = atlasSqlLayer('test-paris', { file });
  assert.equal(layer.points, 3);
  assert.equal(layer.theme, 'mobilite');
  assert.equal(layer.metadata.resourceUrl, 'https://example.test/paris.geojson');
});

test('les requêtes SQL rendent les points, filtres et comptages publiés', () => {
  const all = queryAtlasSql({ layerId: 'test-paris', file });
  assert.equal(all.total, 3);
  assert.equal(all.plotted, 3);
  assert.equal(all.points[0].lat, 48.86);

  const limited = queryAtlasSql({
    layerId: 'test-paris',
    file,
    limit: 2,
    offset: 1,
  });
  assert.equal(limited.plotted, 2);
  assert.deepEqual(
    limited.points.map((entry) => entry.id),
    ['p2', 'p3'],
  );

  const categorized = queryAtlasSql({
    layerId: 'test-paris',
    file,
    category: 'borne',
  });
  assert.deepEqual(
    categorized.points.map((entry) => entry.id),
    ['p1'],
  );

  const inLyon = queryAtlasSql({
    layerId: 'test-paris',
    file,
    bbox: [4.8, 45.7, 4.9, 45.8],
  });
  assert.deepEqual(
    inLyon.points.map((entry) => entry.id),
    ['p3'],
  );

  const otherTheme = queryAtlasSql({
    layerId: 'test-paris',
    file,
    theme: 'sante',
  });
  assert.equal(otherTheme.plotted, 0);
  assert.equal(otherTheme.total, 3);
});

test('réingestion idempotente et remplacement complet', async () => {
  const smaller = {
    ...snapshots,
    'test-paris': {
      ...snapshots['test-paris'],
      count: 1,
      stored: 1,
      points: [snapshots['test-paris'].points[0]],
    },
  };
  await ingestAtlasToSql({
    file,
    layers,
    loadSnapshot: async (id) => smaller[id],
    now: '2026-03-03T00:00:00.000Z',
    onProgress: noopProgress,
  });
  assert.equal(atlasSqlStatus({ file }).points, 2);
  const all = queryAtlasSql({ layerId: 'test-paris', file });
  assert.equal(all.total, 1);
  assert.equal(all.plotted, 1);
});

test('un comptage incohérent annule tout le lot', async () => {
  const brokenFile = path.join(directory, 'broken.sqlite');
  await assert.rejects(
    ingestAtlasToSql({
      file: brokenFile,
      layers,
      loadSnapshot: async (id) =>
        id === 'test-paris'
          ? { ...snapshots[id], count: 99 }
          : snapshots[id],
      onProgress: noopProgress,
    }),
    /incohérente/,
  );
  assert.equal(atlasSqlStatus({ file: brokenFile }).exists, false);
});
