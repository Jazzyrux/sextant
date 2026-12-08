import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CITY_MIN_POPULATION,
  countryPoints,
  filterPoints,
  handle,
  inseeLevels,
  resetCacheForTests,
} from './macro.js';

const BASE = 'https://site.test';

const COUNTRIES = [
  {
    id: 'FRA',
    iso2Code: 'FR',
    name: 'France',
    region: { id: 'ECS', value: 'Europe & Central Asia' },
  },
  {
    id: 'CAN',
    iso2Code: 'CA',
    name: 'Canada',
    region: { id: 'NAC', value: 'North America' },
  },
  {
    id: 'AFE',
    iso2Code: 'ZH',
    name: 'Africa Eastern and Southern',
    region: { id: 'NA', value: 'Aggregates' },
  },
];

const POPULATION_ROWS = [
  { countryiso3code: 'FRA', date: '2023', value: 68_170_000 },
  { countryiso3code: 'CAN', date: '2023', value: 40_097_000 },
  { countryiso3code: 'AFE', date: '2023', value: 750_491_370 },
  { countryiso3code: 'CAN', date: '2022', value: null },
];

const REGIONS = [
  { code: '11', nom: 'Île-de-France' },
  { code: '84', nom: 'Auvergne-Rhône-Alpes' },
];

const COMMUNES = [
  {
    nom: 'Paris',
    code: '75056',
    population: 2_103_778,
    centre: { coordinates: [2.347, 48.8589] },
    codeRegion: '11',
  },
  {
    nom: 'Boulogne-Billancourt',
    code: '92012',
    population: 121_583,
    centre: { coordinates: [2.2399, 48.8352] },
    codeRegion: '11',
  },
  {
    nom: 'Lyon',
    code: '69123',
    population: 522_250,
    centre: { coordinates: [4.8357, 45.764] },
    codeRegion: '84',
  },
  {
    nom: 'Village sans centre',
    code: '84001',
    population: 900,
    centre: null,
    codeRegion: '84',
  },
  {
    nom: 'Hameau',
    code: '84002',
    population: 120,
    centre: { coordinates: [5.1, 45.2] },
    codeRegion: '84',
  },
];

function respondJson(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function stubFetch({ fail = null } = {}) {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    if (fail && String(url).includes(fail))
      return respondJson({ error: 'nope' }, 500);
    if (String(url).includes('/country?'))
      return respondJson([{ page: 1, pages: 1 }, COUNTRIES]);
    if (String(url).includes('SP.POP.TOTL'))
      return respondJson([{ page: 1, pages: 1 }, POPULATION_ROWS]);
    if (String(url).includes('/communes?')) return respondJson(COMMUNES);
    if (String(url).includes('/regions?')) return respondJson(REGIONS);
    throw new Error(`unexpected upstream ${url}`);
  };
  return { fetchImpl, calls };
}

test.beforeEach(() => resetCacheForTests());

test('country points keep published populations and drop aggregates', () => {
  const { points, withoutCoordinates } = countryPoints(POPULATION_ROWS, [
    ...COUNTRIES.filter((row) => row.region.id !== 'NA').map((row) => ({
      iso3: row.id,
      iso2: row.iso2Code,
      name: row.name,
      region: row.region.value,
      regionCode: row.region.id,
    })),
  ]);
  assert.equal(points.length, 2);
  assert.equal(withoutCoordinates.length, 0);
  const france = points.find((point) => point.country === 'FR');
  assert.equal(france.level, 'country');
  assert.equal(france.metric, 'population');
  assert.equal(france.value, 68_170_000);
  assert.equal(france.year, 2023);
  assert.ok(Number.isFinite(france.lat) && Number.isFinite(france.lon));
});

test('communes give both the city and the region maille', () => {
  const { cities, regions, withoutCoordinates } = inseeLevels(
    COMMUNES,
    REGIONS,
  );
  assert.equal(CITY_MIN_POPULATION, 5000);
  assert.deepEqual(
    cities.map((city) => city.name),
    ['Paris', 'Lyon', 'Boulogne-Billancourt'],
  );
  assert.equal(regions.length, 2);
  const idf = regions.find((region) => region.region === '11');
  assert.equal(idf.name, 'Île-de-France');
  assert.equal(idf.value, 2_103_778 + 121_583);
  assert.equal(idf.level, 'region');
  assert.equal(idf.complete, true);
  // Sa position est le barycentre pondéré des communes, pas le centre de Paris.
  const weightedLon =
    (2.347 * 2_103_778 + 2.2399 * 121_583) / (2_103_778 + 121_583);
  assert.ok(
    Math.abs(idf.lon - weightedLon) < 0.002,
    `${idf.lon} vs ${weightedLon}`,
  );
  const ara = regions.find((region) => region.region === '84');
  assert.equal(ara.value, 522_250 + 120);
  // Une commune écartée : la somme est incomplète et le dit.
  assert.equal(ara.complete, false);
  assert.deepEqual(
    withoutCoordinates.map((row) => row.name),
    ['Village sans centre'],
  );
});

test('the filter honours bbox, country and limit', () => {
  const points = [
    { country: 'FR', lat: 48.8, lon: 2.3, value: 10 },
    { country: 'FR', lat: 45.7, lon: 4.8, value: 5 },
    { country: 'CA', lat: 45.5, lon: -73.5, value: 3 },
  ];
  assert.equal(filterPoints(points, { country: 'fr' }).length, 2);
  assert.equal(
    filterPoints(points, { bbox: { west: 1, south: 47, east: 3, north: 50 } })
      .length,
    1,
  );
  assert.deepEqual(
    filterPoints(points, { limit: 2 }).map((point) => point.value),
    [10, 5],
  );
});

test('the four macro routes answer with distinct slices', async () => {
  const { fetchImpl } = stubFetch();
  const paths = [
    '/api/pipeline/macro/countries/points?limit=400',
    '/api/pipeline/macro/regions/points?limit=4000',
    '/api/pipeline/macro/points?limit=60000',
    '/api/pipeline/macro/world/points?limit=400',
  ];
  const payloads = {};
  for (const path of paths) {
    const url = new URL(`${BASE}${path}`);
    const response = await handle(new Request(url), url, { fetchImpl });
    assert.equal(response.status, 200, path);
    payloads[path] = await response.json();
  }
  const countries = payloads[paths[0]];
  assert.equal(countries.schema, 'layer-point/1');
  assert.equal(countries.level, 'country');
  assert.equal(countries.points.length, 2);
  const regions = payloads[paths[1]];
  assert.equal(regions.level, 'region');
  assert.equal(regions.points.length, 2);
  const cities = payloads[paths[2]];
  assert.equal(cities.level, 'city');
  assert.equal(cities.points.length, 3);
  const world = payloads[paths[3]];
  assert.equal(world.level, 'world');
  assert.equal(world.points.length, 0);
  assert.equal(world.status.available, false);
  assert.match(world.status.reason, /countries\/points/);
  // L'union des tranches ne contient aucun doublon d'identifiant.
  const ids = [
    ...countries.points,
    ...regions.points,
    ...cities.points,
    ...world.points,
  ].map((point) => point.id);
  assert.equal(new Set(ids).size, ids.length);
});

test('the status names what this edition cannot serve', async () => {
  const { fetchImpl } = stubFetch();
  const url = new URL(`${BASE}/api/pipeline/macro/countries/points`);
  const response = await handle(new Request(url), url, { fetchImpl });
  const payload = await response.json();
  assert.equal(payload.status.levels.country, 2);
  // La maille non chargée par cette route se déclare `null`, pas `0`.
  assert.equal(payload.status.levels.region, null);
  assert.equal(payload.status.levels.city, null);
  assert.match(payload.status.absent.chinaCounties, /artefact/);
  assert.match(payload.status.absent.companies, /entreprises/);
});

test('a route only loads the maille it serves', async () => {
  const { fetchImpl, calls } = stubFetch();
  const countries = new URL(`${BASE}/api/pipeline/macro/countries/points`);
  await handle(new Request(countries), countries, { fetchImpl });
  assert.ok(
    !calls.some((call) => String(call).includes('/communes?')),
    'la route pays ne doit pas payer les communes INSEE',
  );
  const cities = new URL(`${BASE}/api/pipeline/macro/points`);
  await handle(new Request(cities), cities, { fetchImpl });
  assert.ok(calls.some((call) => String(call).includes('/communes?')));
});

test('an upstream failure is a 502 with its reason', async () => {
  const { fetchImpl } = stubFetch({ fail: 'SP.POP.TOTL' });
  const url = new URL(`${BASE}/api/pipeline/macro/countries/points`);
  const response = await handle(new Request(url), url, { fetchImpl });
  assert.equal(response.status, 502);
  const payload = await response.json();
  assert.equal(payload.error, 'MACRO_UPSTREAM_FAILED');
  assert.equal(payload.source, 'world-bank-wdi');
  assert.match(payload.reason, /500/);
});

test('a fallen source degrades the other maille instead of blinding it', async () => {
  const { fetchImpl } = stubFetch({ fail: '/communes?' });
  const countries = new URL(`${BASE}/api/pipeline/macro/countries/points`);
  const response = await handle(new Request(countries), countries, {
    fetchImpl,
  });
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.points.length, 2);
  // La route pays ne consulte pas cette source : l'erreur reste nulle, et la
  // maille qui en dépend répond son propre échec plus bas.
  assert.equal(payload.status.errors['insee-geo-api'], null);
  const cities = new URL(`${BASE}/api/pipeline/macro/points`);
  const cityResponse = await handle(new Request(cities), cities, { fetchImpl });
  assert.equal(cityResponse.status, 502);
  const regions = new URL(`${BASE}/api/pipeline/macro/regions/points`);
  const regionResponse = await handle(new Request(regions), regions, {
    fetchImpl,
  });
  assert.equal(regionResponse.status, 502);
});

test('the cache serves the second call and other routes stay untouched', async () => {
  const { fetchImpl, calls } = stubFetch();
  const url = new URL(`${BASE}/api/pipeline/macro/points`);
  await handle(new Request(url), url, { fetchImpl });
  const first = calls.length;
  await handle(new Request(url), url, { fetchImpl });
  assert.equal(calls.length, first);
  const other = new URL(`${BASE}/api/wind`);
  assert.equal(await handle(new Request(other), other), null);
  const unknown = new URL(`${BASE}/api/pipeline/macro/unknown`);
  const response = await handle(new Request(unknown), unknown, { fetchImpl });
  assert.equal(response.status, 404);
});
