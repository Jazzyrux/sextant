import assert from 'node:assert/strict';
import test from 'node:test';

import {
  censusStatus,
  compactDataset,
  countryAt,
  datagouvPage,
  datagouvPageUrl,
  examineDataset,
  packageSearchUrl,
  readSurvey,
  scanCensus,
} from './ckanCensus.mjs';
import { openCensus, closeCensus } from './ckanCensus.mjs';

function jsonResponse(value) {
  return {
    ok: true,
    status: 200,
    async json() {
      return value;
    },
  };
}

function textResponse(value, contentType = 'text/csv') {
  return {
    ok: true,
    status: 200,
    headers: { get: () => String(value.length) },
    async arrayBuffer() {
      return new TextEncoder().encode(value).buffer;
    },
  };
}

test('examineDataset reads a WFS layer advertised by GetCapabilities', async () => {
  const capabilities =
    '<wfs:WFS_Capabilities><wfs:FeatureTypeList><wfs:FeatureType><wfs:Name>demo:places</wfs:Name></wfs:FeatureType></wfs:FeatureTypeList></wfs:WFS_Capabilities>';
  const fetchImpl = async (url) => {
    if (/GetCapabilities/i.test(url)) return textResponse(capabilities, 'text/xml');
    if (/GetFeature/i.test(url))
      return textResponse(
        JSON.stringify({
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              geometry: { type: 'Point', coordinates: [149.13, -35.28] },
              properties: { name: 'Canberra' },
            },
          ],
        }),
        'application/json',
      );
    return jsonResponse({ success: true, result: { results: [] } });
  };
  const result = await examineDataset(
    {
      id: 'au:wfs-test',
      portal: 'au',
      country: 'AU',
      title: 'WFS places',
      resources: [
        {
          id: 'wfs-1',
          name: 'places WFS',
          format: 'WFS',
          kind: 'arcgis',
          geo: true,
          url: 'https://example.test/geoserver/wfs',
        },
      ],
    },
    { fetchImpl },
  );
  assert.equal(result.status, 'connected');
  assert.equal(result.basis, 'wfs');
  assert.equal(result.points.length, 1);
  assert.equal(result.fields.lat, 'latitude');
  assert.equal(result.points[0].country, 'AU');
});

test('a GeoJSON feature without geometry is placed by its lat/lon properties', async () => {
  const result = await examineDataset(
    {
      id: 'au:properties-geojson',
      portal: 'au',
      country: 'AU',
      title: 'Places without geometry',
      resources: [
        {
          id: 'geo-props',
          name: 'places.geojson',
          format: 'GeoJSON',
          kind: 'geojson',
          geo: true,
          url: 'https://example.test/places.geojson',
        },
      ],
    },
    {
      fetchImpl: async () =>
        textResponse(
          JSON.stringify({
            type: 'FeatureCollection',
            features: [
              { type: 'Feature', geometry: null, properties: { name: 'Alice Springs', latitude: -23.698, longitude: 133.88 } },
              { type: 'Feature', geometry: null, properties: { name: 'Broken Hill', lat: -31.95, lon: 141.47 } },
            ],
          }),
          'application/geo+json',
        ),
    },
  );
  assert.equal(result.status, 'connected');
  assert.equal(result.basis, 'geojson');
  assert.equal(result.points.length, 2);
  assert.equal(result.points[0].country, 'AU');
});

test('a CKAN resource landing page is resolved through package_show before reading', async () => {
  const calls = [];
  const result = await examineDataset(
    {
      id: 'au:landing-page',
      portal: 'au',
      portalBase: 'https://example.test',
      packageId: 'landing-package',
      country: 'AU',
      title: 'Landing page table',
      resources: [
        {
          id: 'r1',
          name: 'landing',
          format: 'CSV',
          kind: 'tabular',
          url: 'https://example.test/dataset/landing-package/resource/r1',
        },
      ],
    },
    {
      fetchImpl: async (url) => {
        calls.push(String(url));
        if (/package_show/i.test(url))
          return jsonResponse({
            success: true,
            result: {
              resources: [
                {
                  id: 'r1',
                  name: 'landing',
                  format: 'CSV',
                  url: 'https://example.test/files/landing.csv',
                },
              ],
            },
          });
        return textResponse('name,latitude,longitude\nSydney,-33.86,151.20\n');
      },
    },
  );
  assert.equal(result.status, 'connected');
  assert.equal(result.points.length, 1);
  assert.ok(calls.some((url) => /package_show/.test(url)));
  assert.ok(calls.some((url) => /landing\.csv/.test(url)));
});

test('packageSearchUrl keeps the documented CKAN cursor', () => {
  assert.equal(
    packageSearchUrl({ base: 'https://data.gov.au/data' }, 2000, 1000),
    'https://data.gov.au/data/api/3/action/package_search?rows=1000&start=2000',
  );
  assert.match(
    packageSearchUrl({ base: 'https://data.qld.gov.au/api' }, 0, 10),
    /\/api\/3\/action\/package_search\?rows=10&start=0$/,
  );
});

test('compactDataset keeps provenance, resources and a real queue priority', () => {
  const compact = compactDataset(
    { id: 'au', base: 'https://data.gov.au/data' },
    {
      id: 'pkg-1',
      name: 'population-by-council',
      title: 'Population by council',
      license_title: 'CC BY 4.0',
      notes: 'Population estimates for every local government area.',
      organization: { title: 'Bureau of Statistics' },
      spatial: JSON.stringify({
        type: 'Point',
        coordinates: [151.2, -33.8],
      }),
      extras: [
        { key: 'contact_info', value: 'ignored' },
        { key: 'spatial_coverage', value: 'New South Wales' },
      ],
      resources: [
        {
          id: 'r1',
          name: 'population.csv',
          format: 'CSV',
          url: 'https://example.test/population.csv',
          datastore_active: true,
        },
      ],
    },
  );
  assert.equal(compact.id, 'au:pkg-1');
  assert.equal(compact.country, 'AU');
  assert.equal(compact.resources[0].kind, 'tabular');
  assert.equal(compact.resources[0].datastore, true);
  assert.equal(compact.extras.spatial_coverage, 'New South Wales');
  assert.equal(compact.extras.contact_info, undefined);
  assert.ok(compact.priority >= 100);
});

test('scanCensus reads every page and resumes without duplicating packages', async () => {
  const db = openCensus({ file: ':memory:' });
  try {
    const portal = {
      id: 'test',
      label: 'Test portal',
      base: 'https://example.test',
      country: 'FR',
      ok: true,
      count: 3,
    };
    const calls = [];
    const fetchImpl = async (url) => {
      calls.push(url);
      const start = Number(new URL(url).searchParams.get('start'));
      const rows =
        start === 0
          ? [
              { id: 'a', name: 'a', title: 'Paris population', resources: [] },
              { id: 'b', name: 'b', title: 'Lyon population', resources: [] },
            ]
          : [{ id: 'c', name: 'c', title: 'Lille population', resources: [] }];
      return jsonResponse({ success: true, result: { count: 3, results: rows } });
    };
    const first = await scanCensus({
      db,
      survey: [portal],
      rows: 2,
      concurrency: 1,
      fetchImpl,
    });
    assert.equal(first.packages, 3);
    assert.equal(first.pages, 2);
    assert.equal(calls.length, 2);
    const second = await scanCensus({
      db,
      survey: [portal],
      rows: 2,
      concurrency: 1,
      fetchImpl,
    });
    assert.equal(second.packages, 0);
    assert.equal(calls.length, 2);
    const status = censusStatus({ db });
    assert.equal(status.datasets, 3);
    assert.equal(status.portals[0].status, 'complete');
  } finally {
    closeCensus(db);
  }
});

test('examineDataset reads coordinate columns and keeps the real country', async () => {
  const db = openCensus({ file: ':memory:' });
  try {
    const dataset = {
      id: 'test:points',
      portal: 'test',
      title: 'Population by city',
      country: 'FR',
      licence: 'ODbL',
      resources: [
        {
          id: 'r1',
          name: 'cities.csv',
          format: 'CSV',
          kind: 'tabular',
          url: 'https://example.test/cities.csv',
          datastore: false,
          geo: false,
        },
      ],
      spatial: '',
      organization: 'INSEE',
    };
    const fetchImpl = async () =>
      textResponse(
        'name,latitude,longitude,population\nParis,48.8566,2.3522,2100000\nLyon,45.7640,4.8357,515000\n',
      );
    const result = await examineDataset(dataset, {
      fetchImpl,
      placeIndex: async () => new Map(),
    });
    assert.equal(result.status, 'connected');
    assert.equal(result.points.length, 2);
    assert.equal(result.points[0].country, 'FR');
    assert.equal(result.points[0].positionBasis, 'dataset-columns:latitude,longitude');
    assert.ok(db);
  } finally {
    closeCensus(db);
  }
});

test('examineDataset turns a named statistical package into one city point', async () => {
  const db = openCensus({ file: ':memory:' });
  try {
    const result = await examineDataset(
      {
        id: 'test:paris',
        portal: 'test',
        title: 'Recensement de la population — Paris',
        country: 'FR',
        licence: 'ODbL',
        resources: [
          {
            id: 'r1',
            name: 'population.xlsx',
            format: 'XLSX',
            kind: 'tabular',
            url: 'https://example.test/population.xlsx',
            datastore: false,
            geo: false,
          },
        ],
        spatial: '',
      },
      {
        fetchImpl: async () => {
          throw new Error('le fichier ne doit pas être téléchargé pour un titre localisé');
        },
        placeIndex: async () =>
          new Map([
            ['paris', { lat: 48.8566, lon: 2.3522, level: 'city', name: 'Paris' }],
          ]),
      },
    );
    assert.equal(result.status, 'connected');
    assert.equal(result.basis, 'title-gazetteer');
    assert.equal(result.points.length, 1);
    assert.equal(result.points[0].name, 'Paris');
    assert.ok(db);
  } finally {
    closeCensus(db);
  }
});

test('datagouvPage traduit une page réelle au nom de champ CKAN', () => {
  const page = datagouvPage({
    total: 77636,
    page: 1,
    page_size: 1,
    data: [
      {
        id: '5f1a',
        slug: 'base-adresse-nationale',
        title: 'Base Adresse Nationale',
        description: 'Adresses géolocalisées du territoire.',
        license: 'lov2',
        last_modified: '2026-12-12T06:00:00+00:00',
        organization: { name: 'ign', title: 'IGN' },
        spatial: { granularity: 'poi', zones: ['country:fr'] },
        extras: { geographic_coverage: 'France métropolitaine', contact: 'x' },
        tags: [{ name: 'adresse' }, { name: 'commune' }],
        resources: [
          {
            id: 'r1',
            title: 'BAN géolocalisée',
            format: 'geojson',
            url: 'https://example.test/adresses.geojson',
            filesize: 1200,
          },
          {
            id: 'r2',
            title: 'Fichier du département',
            format: 'csv',
            url: 'https://example.test/adresses.csv.gz',
          },
        ],
      },
    ],
  });
  assert.equal(page.result.count, 77636);
  const [dataset] = page.result.results;
  assert.equal(dataset.id, '5f1a');
  assert.equal(dataset.name, 'base-adresse-nationale');
  assert.equal(dataset.license_id, 'lov2');
  assert.equal(dataset.license_title, 'Licence Ouverte 2.0');
  assert.equal(dataset.organization.title, 'IGN');
  assert.equal(dataset.metadata_modified, '2026-12-12T06:00:00+00:00');
  assert.equal(dataset.spatial, 'France métropolitaine');
  assert.equal(dataset.extras.length, 2);
  assert.ok(!dataset.extras.some((extra) => extra.key === 'contact'));
  assert.equal(dataset.resources[0].size, 1200);
  assert.equal(dataset.resources[0].datastore_active, false);
  // Un champ absent reste absent : rien n'est complété d'office.
  const [bare] = datagouvPage({ total: 1, data: [{ id: 'x' }] }).result.results;
  assert.equal(bare.license_title, null);
  assert.equal(bare.organization, null);
  assert.equal(bare.spatial, null);
});

test('data.gouv.fr est un portail du census, paginé par page et non par start', () => {
  const portal = { id: 'data-gouv-fr', base: 'https://www.data.gouv.fr', dialect: 'datagouv' };
  assert.equal(
    datagouvPageUrl('https://www.data.gouv.fr', 0, 1000),
    'https://www.data.gouv.fr/api/1/datasets/?page_size=1000&page=1',
  );
  assert.equal(
    packageSearchUrl(portal, 2000, 1000),
    'https://www.data.gouv.fr/api/1/datasets/?page_size=1000&page=3',
  );
  // Les autres portails gardent le curseur CKAN, octet pour octet.
  assert.equal(
    packageSearchUrl({ base: 'https://data.gov.au/data' }, 2000, 1000),
    'https://data.gov.au/data/api/3/action/package_search?rows=1000&start=2000',
  );
  const france = readSurvey().find((entry) => entry.id === 'data-gouv-fr');
  assert.ok(france, 'data.gouv.fr doit être connu même sans survey.json');
  assert.equal(france.country, 'FR');
  assert.equal(france.dialect, 'datagouv');
  assert.equal(france.ok, true);
});

test('scanCensus lit data.gouv.fr page par page sans se croire complet', async () => {
  const db = openCensus({ file: ':memory:' });
  const portal = {
    id: 'data-gouv-fr',
    label: 'data.gouv.fr',
    base: 'https://www.data.gouv.fr',
    country: 'FR',
    dialect: 'datagouv',
    ok: true,
    count: null,
  };
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    const page = Number(new URL(url).searchParams.get('page'));
    const rowsOf = {
      1: [
        { id: 'a', slug: 'ban', title: 'Base Adresse Nationale', license: 'lov2', resources: [{ id: 'r1', title: 'a.geojson', format: 'geojson', url: 'https://example.test/a.geojson' }] },
        { id: 'b', slug: 'dvf', title: 'Valeurs foncières', license: 'lov2', resources: [] },
      ],
      2: [{ id: 'c', slug: 'cadastre', title: 'Plan cadastral', license: null, resources: [] }],
    };
    return jsonResponse({ total: 3, page, page_size: 2, data: rowsOf[page] || [] });
  };
  try {
    const scan = await scanCensus({
      db,
      survey: [portal],
      rows: 2,
      concurrency: 1,
      maxPages: 1,
      fetchImpl,
    });
    assert.equal(scan.packages, 2);
    assert.equal(scan.pages, 1);
    let state = censusStatus({ db }).portals[0];
    assert.equal(state.announced, 3);
    assert.equal(state.status, 'reading');

    const rest = await scanCensus({
      db,
      survey: [portal],
      rows: 2,
      concurrency: 1,
      fetchImpl,
    });
    assert.equal(rest.packages, 1);
    state = censusStatus({ db }).portals[0];
    assert.equal(state.status, 'complete');
    assert.equal(state.scanned, 3);
    const row = db
      .prepare('SELECT country, licence, resources FROM census_datasets WHERE package_id = ?')
      .get('a');
    assert.equal(row.country, 'FR');
    assert.equal(row.licence, 'Licence Ouverte 2.0');
    assert.equal(JSON.parse(row.resources)[0].kind, 'geojson');
    assert.ok(calls.every((url) => /\/api\/1\/datasets\//.test(url)));
  } finally {
    closeCensus(db);
  }
});

test('countryAt uses the Natural Earth pack, not the portal name', () => {
  assert.equal(countryAt(48.8566, 2.3522), 'FR');
  assert.equal(countryAt(38.9072, -77.0369), 'US');
  assert.equal(countryAt(0, 0), null);
});
