import test from 'node:test';
import assert from 'node:assert/strict';

import {
  canadaGeoParts,
  canadaPoints,
  canadaProvincePlace,
  countryPoints,
  filterGdpPoints,
  handle,
  parseCsv,
  readZipText,
  recordsFromCsv,
  resetCacheForTests,
} from './gdp.js';

const BASE = 'https://site.test';

/** Archive ZIP minimale, entrées stockées (method 0) : de quoi tester le lecteur. */
function storedZip(name, text) {
  const encoder = new TextEncoder();
  const nameBytes = encoder.encode(name);
  const data = encoder.encode(text);
  const local = new Uint8Array(30 + nameBytes.length + data.length);
  const lv = new DataView(local.buffer);
  lv.setUint32(0, 0x04034b50, true);
  lv.setUint16(8, 0, true);
  lv.setUint32(18, data.length, true);
  lv.setUint32(22, data.length, true);
  lv.setUint16(26, nameBytes.length, true);
  local.set(nameBytes, 30);
  local.set(data, 30 + nameBytes.length);
  const central = new Uint8Array(46 + nameBytes.length);
  const cv = new DataView(central.buffer);
  cv.setUint32(0, 0x02014b50, true);
  cv.setUint16(10, 0, true);
  cv.setUint32(20, data.length, true);
  cv.setUint32(24, data.length, true);
  cv.setUint16(28, nameBytes.length, true);
  cv.setUint32(42, 0, true);
  central.set(nameBytes, 46);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, 1, true);
  ev.setUint16(10, 1, true);
  ev.setUint32(12, central.length, true);
  ev.setUint32(16, local.length, true);
  const out = new Uint8Array(local.length + central.length + end.length);
  out.set(local, 0);
  out.set(central, local.length);
  out.set(end, local.length + central.length);
  return out.buffer;
}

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

const GDP_ROWS = [
  { countryiso3code: 'FRA', date: '2023', value: 3_030_904_000_000 },
  { countryiso3code: 'CAN', date: '2023', value: 2_140_086_000_000 },
  // Agrégat régional : ce n'est pas un pays, il ne doit pas être dessiné.
  { countryiso3code: 'AFE', date: '2023', value: 750_491_370 },
  // Pays sans valeur publiée.
  { countryiso3code: 'CAN', date: '2022', value: null },
];

const STATCAN_CSV = [
  '"REF_DATE","GEO","DGUID","UOM","UOM_ID","SCALAR_FACTOR","SCALAR_ID","VECTOR","COORDINATE","VALUE","STATUS","SYMBOL","TERMINATED","DECIMALS"',
  '"2022","Canada","2016A000011124","Dollars","81","millions","6","v1","1","2000000","","","","0"',
  '"2022","Ontario","2016A000235","Dollars","81","millions","6","v2","2","900000","","","","0"',
  '"2022","Quebec","2016A000224","Dollars","81","millions","6","v3","3","450000","","","","0"',
  '"2022","Toronto, Ontario","2011S0503535","Dollars","81","millions","6","v4","4","522379","","","","0"',
  '"2022","Ottawa – Gatineau, Ontario part, Ontario/Quebec","2011S0503","Dollars","81","millions","6","v5","5","90000","","","","0"',
  '"2022","Non-census metropolitan areas, Ontario","2011S0504","Dollars","81","millions","6","v6","6","50000","","","","0"',
].join('\n');

function respondJson(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

/** Un `fetch` qui répond aux deux amonts WDI et au ZIP StatCan. */
function stubFetch({ gdpStatus = 200, statcanStatus = 200 } = {}) {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    if (String(url).includes('/country?'))
      return respondJson([{ page: 1, pages: 1 }, COUNTRIES]);
    if (String(url).includes('NY.GDP.MKTP.CD'))
      return respondJson(
        gdpStatus === 200 ? [{ page: 1, pages: 1 }, GDP_ROWS] : null,
        gdpStatus,
      );
    if (String(url).includes('PA.NUS.FCRF'))
      return respondJson([
        { page: 1, pages: 1 },
        [{ countryiso3code: 'CAN', date: '2022', value: 1.3013 }],
      ]);
    if (String(url).includes('36100468-eng.zip'))
      return new Response(storedZip('36100468.csv', STATCAN_CSV), {
        status: statcanStatus,
      });
    throw new Error(`unexpected upstream ${url}`);
  };
  return { fetchImpl, calls };
}

test.beforeEach(() => resetCacheForTests());

test('the CSV reader keeps quoted commas and newlines', () => {
  const rows = parseCsv('a,b\n"x, y","line\nbreak"\n');
  assert.deepEqual(rows[0], ['a', 'b']);
  assert.deepEqual(rows[1], ['x, y', 'line\nbreak']);
  const records = recordsFromCsv('"REF_DATE","GEO"\n"2022","Ontario"\n');
  assert.deepEqual(records[0], { REF_DATE: '2022', GEO: 'Ontario' });
});

test('the zip reader finds the CSV entry without node:zlib', async () => {
  const text = await readZipText(storedZip('36100468.csv', 'a,b\n1,2\n'));
  assert.equal(text, 'a,b\n1,2\n');
  await assert.rejects(
    () => readZipText(storedZip('meta.csv', 'x'), /^36100468\.csv$/i),
    /archive ZIP sans CSV/,
  );
});

test('country points drop aggregates and keep published values', () => {
  const { points, withoutCoordinates } = countryPoints(GDP_ROWS, [
    ...COUNTRIES.filter((row) => row.region.id !== 'NA').map((row) => ({
      iso3: row.id,
      iso2: row.iso2Code,
      name: row.name,
      region: row.region.value,
      regionCode: row.region.id,
    })),
  ]);
  assert.equal(points.length, 2);
  assert.deepEqual(points.map((point) => point.country).sort(), ['CA', 'FR']);
  const france = points.find((point) => point.country === 'FR');
  assert.equal(france.level, 'country');
  assert.equal(france.value, 3_030_904_000_000);
  assert.equal(france.valueUsd, france.value);
  assert.equal(france.year, 2023);
  assert.equal(france.positionBasis, 'natural-earth-label');
  assert.ok(Number.isFinite(france.lat) && Number.isFinite(france.lon));
  assert.equal(withoutCoordinates.length, 0);
});

test('a country without a label point is counted, not placed', () => {
  const { points, withoutCoordinates } = countryPoints(GDP_ROWS, [
    { iso3: 'FRA', iso2: 'FR', name: 'France', region: null, regionCode: null },
    {
      iso3: 'ZZZ',
      iso2: 'ZZ',
      name: 'Nowhere',
      region: null,
      regionCode: null,
    },
  ]);
  assert.equal(points.length, 1);
  assert.equal(withoutCoordinates.length, 0); // la ligne ZZZ n'existe pas dans l'indicateur
  const other = countryPoints(
    [{ countryiso3code: 'ZZZ', date: '2023', value: 12 }],
    [
      {
        iso3: 'ZZZ',
        iso2: 'ZZ',
        name: 'Nowhere',
        region: null,
        regionCode: null,
      },
    ],
  );
  assert.equal(other.points.length, 0);
  assert.deepEqual(other.withoutCoordinates, [
    { name: 'Nowhere', reason: 'sans coordonnée' },
  ]);
});

test('StatCan geographies: provinces placed, CMAs counted, aggregates ignored', () => {
  assert.deepEqual(canadaGeoParts('Ontario'), {
    key: 'Ontario',
    kind: 'province',
  });
  assert.equal(canadaGeoParts('Canada'), null);
  assert.equal(
    canadaGeoParts('Ottawa – Gatineau, Ontario part, Ontario/Quebec'),
    null,
  );
  assert.equal(canadaGeoParts('Non-census metropolitan areas, Ontario'), null);
  assert.ok(canadaProvincePlace('Quebec'));
  assert.equal(canadaProvincePlace('Atlantis'), null);

  const { points, withoutCoordinates } = canadaPoints(STATCAN_CSV, {
    rate: 1.3013,
  });
  const ontario = points.find((point) => point.name === 'Ontario');
  assert.equal(ontario.level, 'province');
  assert.equal(ontario.value, 900_000_000_000);
  assert.equal(ontario.valueUsd, Math.round(900_000_000_000 / 1.3013));
  assert.equal(ontario.year, 2022);
  assert.ok(Number.isFinite(ontario.lat));
  assert.equal(points.length, 2);
  assert.equal(withoutCoordinates.length, 1);
  assert.match(withoutCoordinates[0].name, /^Toronto/);
});

test('the filter honours level, country, bbox and limit', () => {
  const points = [
    { level: 'country', country: 'FR', lat: 46, lon: 2, value: 10 },
    { level: 'province', country: 'CA', lat: 50, lon: -100, value: 20 },
    {
      level: 'city',
      country: 'FR',
      lat: 48.8,
      lon: 2.3,
      value: 5,
      valueUsd: 6,
    },
  ];
  assert.equal(filterGdpPoints(points, { level: 'region' }).length, 1);
  assert.equal(filterGdpPoints(points, { country: 'fr' }).length, 2);
  assert.equal(
    filterGdpPoints(points, {
      bbox: { west: -1, south: 47, east: 4, north: 50 },
    }).length,
    1,
  );
  assert.deepEqual(
    filterGdpPoints(points, { limit: 2 }).map((point) => point.value),
    [20, 10],
  );
});

test('the points route answers the layer schema with real values', async () => {
  const { fetchImpl } = stubFetch();
  const url = new URL(`${BASE}/api/pipeline/gdp/points?limit=10`);
  const response = await handle(new Request(url), url, { fetchImpl });
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.ok, true);
  assert.equal(payload.schema, 'layer-point/1');
  assert.equal(payload.layerId, 'gdp');
  assert.equal(payload.points.length, 4);
  assert.equal(payload.status.levels.country, 2);
  assert.equal(payload.status.levels.province, 2);
  assert.equal(payload.status.canada.withoutCoordinates, 1);
});

test('the status route states both sources', async () => {
  const { fetchImpl } = stubFetch();
  const url = new URL(`${BASE}/api/pipeline/gdp/status`);
  const response = await handle(new Request(url), url, { fetchImpl });
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.worldBank.year, 2023);
  assert.equal(payload.canada.exchangeRate, 1.3013);
});

test('an upstream failure is a 502 with its reason, never an empty 200', async () => {
  const { fetchImpl } = stubFetch({ gdpStatus: 403 });
  const url = new URL(`${BASE}/api/pipeline/gdp/points`);
  const response = await handle(new Request(url), url, { fetchImpl });
  assert.equal(response.status, 502);
  const payload = await response.json();
  assert.equal(payload.error, 'GDP_UPSTREAM_FAILED');
  assert.match(payload.reason, /403/);
});

test('the second call rides the cache instead of the network', async () => {
  const { fetchImpl, calls } = stubFetch();
  const url = new URL(`${BASE}/api/pipeline/gdp/points`);
  await handle(new Request(url), url, { fetchImpl });
  const first = calls.length;
  await handle(new Request(url), url, { fetchImpl });
  assert.equal(calls.length, first);
});

test('other routes and methods are left alone', async () => {
  const other = new URL(`${BASE}/api/wind`);
  assert.equal(await handle(new Request(other), other), null);
  const url = new URL(`${BASE}/api/pipeline/gdp/points`);
  const response = await handle(
    new Request(url, { method: 'POST' }),
    url,
    stubFetch(),
  );
  assert.equal(response.status, 405);
});
