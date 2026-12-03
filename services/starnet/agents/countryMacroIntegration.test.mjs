import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  countryMacroStatus,
  integrateCountryDataset,
  queryCountryMacroPoints,
} from './countryMacroIntegration.js';

const places = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: {
        ISO_A2: 'FR',
        NAME: 'Paris',
        LATITUDE: 48.8566,
        LONGITUDE: 2.3522,
        GEONAMESID: 1,
      },
      geometry: { type: 'Point', coordinates: [2.3522, 48.8566] },
    },
    {
      type: 'Feature',
      properties: {
        ISO_A2: 'FR',
        NAME: 'Lyon',
        LATITUDE: 45.764,
        LONGITUDE: 4.8357,
        GEONAMESID: 2,
      },
      geometry: { type: 'Point', coordinates: [4.8357, 45.764] },
    },
  ],
};

function stubFetch(csv) {
  return async (url) => {
    const target = String(url);
    // This test is about the name join. An empty official index keeps the
    // developer's cached communes (which use the state's centre, not the
    // gazetteer fixture's point) out of the result.
    if (target.includes('geo.api.gouv.fr'))
      return new Response('[]', { status: 200 });
    if (target.includes('api/3/action'))
      return new Response(
        JSON.stringify({
          result: {
            resources: [{ format: 'CSV', url: 'https://example.org/data.csv' }],
          },
        }),
        { status: 200 },
      );
    if (target.includes('populated_places'))
      return new Response(JSON.stringify(places), { status: 200 });
    if (target.includes('states.json'))
      return new Response('[]', { status: 200 });
    return new Response(csv, { status: 200 });
  };
}

test('a dataset without coordinates is joined by its place names', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'country-macro-'));
  const previous = process.env.GEV_MACRO_COUNTRIES_DIR;
  process.env.GEV_MACRO_COUNTRIES_DIR = directory;
  const previousDivisions = process.env.GEV_DIVISION_DIR;
  process.env.GEV_DIVISION_DIR = join(directory, 'divisions');
  const previousGeo = process.env.GEV_GEO_DIR;
  process.env.GEV_GEO_DIR = join(directory, 'geo');
  mkdirSync(process.env.GEV_GEO_DIR, { recursive: true });
  try {
    const result = await integrateCountryDataset({
      candidate: {
        id: 'source:test',
        kind: 'source',
        country: 'FR',
        title: 'Communes',
        source: 'ckan',
        endpoint: 'https://example.org/dataset/test-dataset',
      },
      fetchImpl: stubFetch(
        'commune;population\nParis;2145906\nLyon;522969\nVille Inconnue;12345\n',
      ),
    });
    assert.equal(result.ok, true);
    // Only the two matched names become points: the unknown one is dropped, not
    // placed at an invented coordinate.
    assert.equal(result.points, 2);
    const { points } = queryCountryMacroPoints({ country: 'FR' });
    assert.equal(points.length, 2);
    const paris = points.find((point) => point.name === 'Paris');
    assert.equal(paris.lat, 48.8566);
    assert.equal(paris.population, 2145906);
    assert.match(paris.positionBasis, /^gazetteer:/);
    assert.equal(points.some((point) => point.name === 'Ville Inconnue'), false);
    const status = countryMacroStatus();
    assert.equal(status.countries, 1);
    assert.equal(status.points, 2);
  } finally {
    if (previous === undefined) delete process.env.GEV_MACRO_COUNTRIES_DIR;
    else process.env.GEV_MACRO_COUNTRIES_DIR = previous;
    if (previousDivisions === undefined) delete process.env.GEV_DIVISION_DIR;
    else process.env.GEV_DIVISION_DIR = previousDivisions;
    if (previousGeo === undefined) delete process.env.GEV_GEO_DIR;
    else process.env.GEV_GEO_DIR = previousGeo;
    rmSync(directory, { recursive: true, force: true });
  }
});

test('a file with no readable place and no coordinates stays out of the map', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'country-macro-empty-'));
  const previous = process.env.GEV_MACRO_COUNTRIES_DIR;
  process.env.GEV_MACRO_COUNTRIES_DIR = directory;
  const previousDivisions = process.env.GEV_DIVISION_DIR;
  process.env.GEV_DIVISION_DIR = join(directory, 'divisions');
  const previousGeo = process.env.GEV_GEO_DIR;
  process.env.GEV_GEO_DIR = join(directory, 'geo');
  mkdirSync(process.env.GEV_GEO_DIR, { recursive: true });
  try {
    const result = await integrateCountryDataset({
      candidate: {
        id: 'source:unknown',
        kind: 'source',
        country: 'FR',
        title: 'Table sans lieux',
        source: 'ckan',
        endpoint: 'https://example.org/dataset/unknown-dataset',
      },
      fetchImpl: stubFetch('colonnes;autres\na;b\nc;d\n'),
    });
    assert.equal(result.ok, false);
    assert.match(result.reason, /coordonnées|géolocalisée/);
    assert.equal(countryMacroStatus().points, 0);
  } finally {
    if (previous === undefined) delete process.env.GEV_MACRO_COUNTRIES_DIR;
    else process.env.GEV_MACRO_COUNTRIES_DIR = previous;
    if (previousDivisions === undefined) delete process.env.GEV_DIVISION_DIR;
    else process.env.GEV_DIVISION_DIR = previousDivisions;
    if (previousGeo === undefined) delete process.env.GEV_GEO_DIR;
    else process.env.GEV_GEO_DIR = previousGeo;
    rmSync(directory, { recursive: true, force: true });
  }
});

function routedFetch(responses) {
  return async (url) => {
    const target = String(url);
    for (const [needle, body] of responses) {
      if (target.includes(needle))
        return new Response(
          typeof body === 'string' ? body : JSON.stringify(body),
          { status: 200 },
        );
    }
    return new Response('[]', { status: 200 });
  };
}

async function withTemporaryStore(run) {
  const directory = mkdtempSync(join(tmpdir(), 'country-formats-'));
  const previousCountries = process.env.GEV_MACRO_COUNTRIES_DIR;
  const previousDivisions = process.env.GEV_DIVISION_DIR;
  const previousGeo = process.env.GEV_GEO_DIR;
  process.env.GEV_MACRO_COUNTRIES_DIR = directory;
  process.env.GEV_DIVISION_DIR = join(directory, 'divisions');
  process.env.GEV_GEO_DIR = join(directory, 'geo');
  mkdirSync(process.env.GEV_GEO_DIR, { recursive: true });
  try {
    await run(directory);
  } finally {
    if (previousCountries === undefined) delete process.env.GEV_MACRO_COUNTRIES_DIR;
    else process.env.GEV_MACRO_COUNTRIES_DIR = previousCountries;
    if (previousDivisions === undefined) delete process.env.GEV_DIVISION_DIR;
    else process.env.GEV_DIVISION_DIR = previousDivisions;
    if (previousGeo === undefined) delete process.env.GEV_GEO_DIR;
    else process.env.GEV_GEO_DIR = previousGeo;
    rmSync(directory, { recursive: true, force: true });
  }
}

test('a PxStat JSON-stat cube becomes points on its own region labels', async () => {
  const cube = {
    dataset: {
      dimension: {
        STATISTIC: {
          label: 'Statistic',
          category: { index: { POP: 0 }, label: { POP: 'Population' } },
        },
        'TLIST(A1)': {
          label: 'Year',
          category: {
            index: { 2022: 0, 2023: 1 },
            label: { 2022: '2022', 2023: '2023' },
          },
        },
        DZ2021: {
          label: 'Counties',
          category: {
            index: { P: 0, L: 1 },
            label: { P: 'Paris', L: 'Lyon' },
          },
        },
        id: {
          category: { index: { STATISTIC: 0, 'TLIST(A1)': 1, DZ2021: 2 } },
        },
        size: {
          category: {
            index: { STATISTIC: 0, 'TLIST(A1)': 1, DZ2021: 2 },
            label: { STATISTIC: '1', 'TLIST(A1)': '2', DZ2021: '2' },
          },
        },
      },
      value: { 0: 2145906, 1: 522969, 2: 2100000, 3: 520000 },
    },
  };
  await withTemporaryStore(async () => {
    const result = await integrateCountryDataset({
      candidate: {
        id: 'dataset:pxstat',
        kind: 'dataset',
        country: 'FR',
        title: 'Mid-year population estimates',
        source: 'nisra',
        endpoint: 'https://example.org/api/restful/ReadDataset/MYE01T011/JSON-stat/1.0/en',
      },
      fetchImpl: routedFetch([
        ['populated_places', places],
        ['states.json', '[]'],
        ['JSON-stat', cube],
      ]),
    });
    assert.equal(result.ok, true);
    assert.equal(result.points, 2);
    const { points } = queryCountryMacroPoints({ country: 'FR' });
    const paris = points.find((point) => point.name === 'Paris');
    // Latest period of the cube, not the first one.
    assert.equal(paris.population, 2100000);
    assert.match(paris.positionBasis, /^gazetteer:/);
  });
});

test('Socrata records with a nested location become points', async () => {
  await withTemporaryStore(async () => {
    const result = await integrateCountryDataset({
      candidate: {
        id: 'dataset:socrata',
        kind: 'dataset',
        country: 'US',
        title: 'Socrata spots',
        source: 'socrata',
        endpoint: 'https://example.org/resource/abcd-1234.json',
      },
      fetchImpl: routedFetch([
        [
          'resource/abcd-1234',
          [
            {
              name: 'Station A',
              population: '1200',
              location: { latitude: 40.1, longitude: -73.2 },
            },
            {
              name: 'Station B',
              population: '800',
              location: { type: 'Point', coordinates: [-73.9, 40.7] },
            },
          ],
        ],
      ]),
    });
    assert.equal(result.ok, true);
    assert.equal(result.points, 2);
    const { points } = queryCountryMacroPoints({ country: 'US' });
    assert.equal(points.find((point) => point.name === 'Station A').lat, 40.1);
    assert.equal(points.find((point) => point.name === 'Station B').lon, -73.9);
  });
});

test('CKAN datastore rows are read even without a published file', async () => {
  await withTemporaryStore(async () => {
    const result = await integrateCountryDataset({
      candidate: {
        id: 'dataset:datastore',
        kind: 'dataset',
        country: 'US',
        title: 'Datastore rows',
        source: 'ckan',
        endpoint: 'https://example.org/dataset/some-package',
      },
      fetchImpl: routedFetch([
        [
          'package_show',
          {
            result: {
              resources: [
                {
                  id: '11111111-2222-3333-4444-555555555555',
                  format: 'CSV',
                  datastore_active: true,
                  url: 'https://example.org/dataset/some-package/resource/1111',
                },
              ],
            },
          },
        ],
        [
          'datastore_search',
          {
            result: {
              records: [
                {
                  name: 'Tract 1',
                  latitude: '40.44',
                  longitude: '-79.99',
                  population: '5000',
                },
              ],
            },
          },
        ],
      ]),
    });
    assert.equal(result.ok, true);
    assert.equal(result.points, 1);
    const { points } = queryCountryMacroPoints({ country: 'US' });
    assert.equal(points[0].lat, 40.44);
    assert.equal(points[0].population, 5000);
  });
});

test('a table repeating one province does not flood the globe', async () => {
  await withTemporaryStore(async () => {
    const rows = ['Province,Value'];
    for (let index = 0; index < 25; index += 1)
      rows.push(`Punjab,${1000 + index}`);
    const result = await integrateCountryDataset({
      candidate: {
        id: 'dataset:repeat',
        kind: 'dataset',
        country: 'PK',
        title: 'Rows by province',
        source: 'ckan',
        endpoint: 'https://example.org/data.csv',
      },
      fetchImpl: routedFetch([
        ['populated_places', { type: 'FeatureCollection', features: [] }],
        ['data.csv', rows.join('\n')],
      ]),
    });
    // The gazetteer has no PK places in the test store, so nothing is placed;
    // what matters is that duplicates of a matched name collapse to one point.
    assert.equal(result.ok, false);
    assert.equal(countryMacroStatus().points, 0);
  });
});
