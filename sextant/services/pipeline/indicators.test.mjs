import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  canadaGdpPoints,
  filterGdpPoints,
  geelongGdpPoints,
  loadGdpSnapshot,
  parseCsv,
} from './indicators.mjs';
import { surveyPortal } from './ckanSurvey.mjs';

test('parseCsv keeps quoted commas and embedded newlines', () => {
  const rows = parseCsv(
    'GEO,VALUE,NOTE\n"Toronto, Ontario",123,"a,\nb"\n"Montréal, Quebec",456,""\n',
  );
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[1], ['Toronto, Ontario', '123', 'a,\nb']);
});

const gazetteer = {
  resolve(name, { level }) {
    const rows = {
      Quebec: { name: 'Quebec', lat: 46.8, lon: -71.2, basis: 'state' },
      'Québec': { name: 'Québec', lat: 46.8, lon: -71.2, basis: 'city' },
      Toronto: { name: 'Toronto', lat: 43.7, lon: -79.4, basis: 'city' },
    };
    if (level === 'province' && name === 'Quebec') return rows.Quebec;
    return rows[name] || null;
  },
};

test('StatCan keeps the latest year per geography and never makes a position', () => {
  const csv = [
    'REF_DATE,GEO,DGUID,UOM,SCALAR_FACTOR,VALUE',
    '2021,"Toronto, Ontario",2011S0503001,Dollars,millions,100',
    '2022,"Toronto, Ontario",2011S0503001,Dollars,millions,120',
    '2022,"Non-census metropolitan areas, Ontario",,Dollars,millions,50',
    '2022,"Guelph, Ontario",2011S0503002,Dollars,millions,30',
    '2022,"Quebec",2016A000224,Dollars,millions,80',
  ].join('\n');
  const result = canadaGdpPoints(csv, { gazetteer });
  assert.equal(result.points.length, 2);
  const toronto = result.points.find((point) => point.name.startsWith('Toronto'));
  assert.equal(toronto.value, 120_000_000);
  assert.equal(toronto.year, 2022);
  assert.equal(toronto.level, 'city');
  assert.equal(toronto.unit, 'CAD');
  assert.equal(result.skipped[0].name, 'Guelph, Ontario');
});

test('Geelong reads the GRP row, not a component or population row', () => {
  const payload = {
    result: {
      records: [
        {
          'GRP Expenditure Method $M': 'Household Consumption',
          'Greater Geelong (C) (Mar 2015)': '$8,625.43',
        },
        {
          'GRP Expenditure Method $M': 'Gross Regional Product',
          'Greater Geelong (C) (Mar 2015)': '$10,846.74',
        },
        {
          'GRP Expenditure Method $M': 'Population',
          'Greater Geelong (C) (Mar 2015)': '210,873',
        },
      ],
    },
  };
  const result = geelongGdpPoints(payload, {
    gazetteer: {
      resolve: () => ({ lat: -38.1, lon: 144.3, basis: 'test' }),
    },
  });
  assert.equal(result.points.length, 1);
  assert.equal(result.points[0].value, 10_846_740_000);
  assert.equal(result.points[0].year, 2015);
  assert.equal(result.points[0].measure, 'grp_expenditure');
});

test('a missing value is never drawn as zero and a level filter is honoured', () => {
  const snapshot = {
    points: [
      { id: 'a', level: 'country', country: 'FR', lat: 48, lon: 2, value: 1 },
      { id: 'b', level: 'city', country: 'FR', lat: 45, lon: 4, value: null },
      { id: 'c', level: 'city', country: 'CA', lat: 43, lon: -79, value: 2 },
    ],
  };
  assert.equal(filterGdpPoints(snapshot, { level: 'city' }).length, 2);
  assert.equal(
    filterGdpPoints(snapshot, { country: 'CA', level: 'city' })[0].id,
    'c',
  );
  assert.deepEqual(
    filterGdpPoints(snapshot, { bbox: [0, 40, 10, 50] }).map(
      (point) => point.id,
    ),
    ['a', 'b'],
  );
});

test('the GDP cache is used until it is forced', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sextant-gdp-'));
  const cacheFile = path.join(dir, 'gdp.json');
  const world = {
    generatedAt: '2026-01-01T00:00:00.000Z',
    countries: [
      {
        iso3: 'FR',
        name: 'France',
        lat: 48.8,
        lon: 2.3,
        positionBasis: 'capital',
        values: { gdpUsd: { value: 100, year: 2024 } },
        region: 'Europe',
        regionCode: 'ECS',
      },
    ],
  };
  const worldFile = path.join(dir, 'world.json');
  fs.writeFileSync(worldFile, JSON.stringify(world));
  const fetchImpl = async (url) => {
    if (String(url).includes('36100468-eng.zip'))
      throw new Error('offline');
    if (String(url).includes('datastore_search'))
      throw new Error('offline');
    if (String(url).includes('PA.NUS.FCRF'))
      return new Response(JSON.stringify([{}, []]), { status: 200 });
    throw new Error(`unexpected ${url}`);
  };
  const first = await loadGdpSnapshot({
    cacheFile,
    worldFile,
    fetchImpl,
    now: new Date('2026-01-01T00:00:00.000Z'),
  });
  assert.equal(first.cached, false);
  assert.equal(first.count, 1);
  assert.equal(first.errors.length, 2);
  const second = await loadGdpSnapshot({
    cacheFile,
    worldFile,
    fetchImpl: async () => {
      throw new Error('must not fetch');
    },
    now: new Date('2026-01-01T01:00:00.000Z'),
  });
  assert.equal(second.cached, true);
  assert.equal(second.count, 1);
  assert.equal(second.points[0].valueUsd, 100);
});

test('CKAN survey reads an object-shaped facet map', async () => {
  const fetchImpl = async () => ({
    ok: true,
    json: async () => ({
      success: true,
      result: {
        count: 2,
        facets: {
          res_format: { CSV: 2 },
          organization: { 'org-a': 1 },
          license_id: { 'cc-by': 2 },
        },
      },
    }),
  });
  const result = await surveyPortal(
    { id: 'x', label: 'X', base: 'https://x.test', source: 'test' },
    { fetchImpl },
  );
  assert.equal(result.ok, true);
  assert.equal(result.count, 2);
  assert.deepEqual(result.formats, { CSV: 2 });
  assert.deepEqual(result.licences, { 'cc-by': 2 });
});
