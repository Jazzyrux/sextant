import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  datasetCatalogStatus,
  queryDatasetCatalog,
  runDatasetPass,
  scanDatasetCatalog,
} from './datasetCatalog.js';
import { queryCountryMacroPoints } from './countryMacroIntegration.js';

/**
 * The catalogue is a queue, not a trophy. These tests hold the three promises:
 * all dataset records are stored page by page, a read dataset is never read
 * twice, and the rows it publishes reach the same layer as every other source.
 */

const CATALOG_PAGE = {
  total: 3,
  data: [
    {
      id: 'd1',
      slug: 'communes-population',
      title: 'Communes et population',
      organization: { name: 'DINUM' },
      license: 'lov2',
      resources: [
        { id: 'r1', title: 'communes.csv', format: 'csv', url: 'https://example.org/communes.csv' },
      ],
      spatial: { granularity: 'fr:commune', zones: ['fr:commune:75056'], geom: null },
    },
    {
      id: 'd2',
      slug: 'sans-ressource',
      title: 'Fiche sans fichier',
      resources: [],
      spatial: null,
    },
    {
      id: 'd3',
      slug: 'deuxieme',
      title: 'Deuxième jeu',
      resources: [{ id: 'r3', format: 'json', url: 'https://example.org/other.json' }],
      spatial: null,
    },
  ],
};

const PLACES = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { ISO_A2: 'FR', NAME: 'Paris', LATITUDE: 48.8566, LONGITUDE: 2.3522 },
      geometry: { type: 'Point', coordinates: [2.3522, 48.8566] },
    },
    {
      type: 'Feature',
      properties: { ISO_A2: 'FR', NAME: 'Lyon', LATITUDE: 45.764, LONGITUDE: 4.8357 },
      geometry: { type: 'Point', coordinates: [4.8357, 45.764] },
    },
  ],
};

function fakeFetch() {
  const calls = [];
  const impl = async (url) => {
    const target = String(url);
    calls.push(target);
    if (target.includes('/api/1/datasets/?page_size='))
      return new Response(JSON.stringify(CATALOG_PAGE), { status: 200 });
    if (target.endsWith('/api/1/datasets/d1/'))
      return new Response(
        JSON.stringify({
          resources: [{ format: 'CSV', url: 'https://example.org/communes.csv' }],
        }),
        { status: 200 },
      );
    if (target.includes('communes.csv'))
      return new Response('commune;population\nParis;2145906\nLyon;522969\n', { status: 200 });
    // The official index that places a commune code without a coordinate.
    if (target.includes('geo.api.gouv.fr/communes?'))
      return new Response(
        JSON.stringify([
          { nom: 'Paris', code: '75056', centre: { coordinates: [2.3522, 48.8566] } },
          { nom: 'Lyon', code: '69123', centre: { coordinates: [4.8357, 45.764] } },
        ]),
        { status: 200 },
      );
    if (target.includes('populated_places')) return new Response(JSON.stringify(PLACES), { status: 200 });
    if (target.includes('states.json')) return new Response('[]', { status: 200 });
    if (target.includes('other.json')) return new Response('{"note":"pas un tableau"}', { status: 200 });
    return new Response('[]', { status: 200 });
  };
  impl.calls = calls;
  return impl;
}

function sandbox() {
  const dir = mkdtempSync(join(tmpdir(), 'dataset-catalog-'));
  return {
    dir,
    apply() {
      process.env.GEV_DATASET_DIR = join(dir, 'datasets');
      process.env.GEV_MACRO_COUNTRIES_DIR = join(dir, 'countries');
      process.env.GEV_DIVISION_DIR = join(dir, 'divisions');
      process.env.GEV_GEO_DIR = join(dir, 'geo');
    },
    restore(previous) {
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

function withSandbox() {
  const previous = {
    GEV_DATASET_DIR: process.env.GEV_DATASET_DIR,
    GEV_MACRO_COUNTRIES_DIR: process.env.GEV_MACRO_COUNTRIES_DIR,
    GEV_DIVISION_DIR: process.env.GEV_DIVISION_DIR,
    GEV_GEO_DIR: process.env.GEV_GEO_DIR,
  };
  const box = sandbox();
  box.apply();
  return { box, previous };
}

test('le catalogue se stocke page par page et ne se relit pas', async () => {
  const { box, previous } = withSandbox();
  try {
    const fetchImpl = fakeFetch();
    const first = await scanDatasetCatalog({ pages: 2, fetchImpl });
    assert.equal(first.scanned, 3);
    const status = await datasetCatalogStatus();
    assert.equal(status.total, 3);
    assert.equal(status.scanned, 3);
    assert.equal(status.complete, true);
    assert.equal(status.withResources, 2);
    assert.equal(status.withCoverage, 1);

    // A second call sees a complete catalogue and asks nothing.
    const before = fetchImpl.calls.length;
    const second = await scanDatasetCatalog({ pages: 2, fetchImpl });
    assert.equal(second.done, true);
    assert.equal(fetchImpl.calls.length, before);

    const list = await queryDatasetCatalog({ q: 'communes' });
    assert.equal(list.total, 1);
    assert.equal(list.datasets[0].status, 'queued');
    assert.equal(list.datasets[0].formats[0], 'CSV');
  } finally {
    box.restore(previous);
  }
});

test('les lignes d’un jeu du catalogue arrivent dans la couche, une seule fois', async () => {
  const { box, previous } = withSandbox();
  try {
    const fetchImpl = fakeFetch();
    await scanDatasetCatalog({ pages: 2, fetchImpl });
    const run = await runDatasetPass({ limit: 5, fetchImpl });
    assert.equal(run.points, 2);
    assert.equal(run.integrated >= 1, true);

    // The rows are the layer's, placed at their own commune.
    const { points } = queryCountryMacroPoints({ country: 'FR', limit: 50 });
    assert.equal(points.length, 2);
    const paris = points.find((point) => point.name === 'Paris');
    assert.equal(paris.population, 2145906);
    assert.equal(paris.dataset, 'Communes et population');

    // Once read, a dataset is not read again: the queue moves on.
    const again = await runDatasetPass({ limit: 5, fetchImpl });
    assert.equal(again.results.some((row) => row.id === 'd1'), false);

    const status = await datasetCatalogStatus();
    assert.equal(status.read >= 1, true);
    assert.equal(status.layerPoints, 2);

    const attempts = readFileSync(join(box.dir, 'datasets', 'attempts.ndjson'), 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    assert.equal(attempts.filter((row) => row.id === 'd1').length, 1);
  } finally {
    box.restore(previous);
  }
});
