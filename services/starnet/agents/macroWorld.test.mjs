import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  buildMacroWorldSnapshot,
  macroWorldStatus,
  mergeWorldBankIndicators,
  parseMacroResults,
  parsePortalCatalog,
  parseWorldBankCountries,
  parseWorldBankIndicator,
  queryWorldPoints,
  resolveCountryIso,
  runMacroWorldCycle,
} from './macroWorld.js';

const countryPayload = [
  { page: 1, pages: 1, per_page: 400, total: 3 },
  [
    {
      id: 'FRA',
      iso2Code: 'FR',
      name: 'France',
      region: { id: 'ECS', value: 'Europe & Central Asia' },
      incomeLevel: { value: 'High income' },
      lendingType: { value: 'Not classified' },
      capitalCity: 'Paris',
      latitude: '48.8566',
      longitude: '2.35097',
    },
    {
      id: 'USA',
      iso2Code: 'US',
      name: 'United States',
      region: { id: 'NAC', value: 'North America' },
      incomeLevel: { value: 'High income' },
      lendingType: { value: 'Not classified' },
      capitalCity: 'Washington D.C.',
      latitude: '38.8951',
      longitude: '-77.0364',
    },
    {
      id: 'AFE',
      iso2Code: 'ZH',
      name: 'Africa Eastern and Southern',
      region: { id: 'NA', value: 'Aggregates' },
      incomeLevel: { value: '' },
      lendingType: { value: '' },
      capitalCity: '',
      latitude: '',
      longitude: '',
    },
  ],
];

function indicatorPayload(rows) {
  return [
    {
      page: 1,
      pages: 1,
      per_page: 20000,
      total: rows.length,
    },
    rows,
  ];
}

function fakeFetch(calls = []) {
  return async (url) => {
    calls.push(String(url));
    const target = String(url);
    if (target.includes('/country?format=json')) {
      return new Response(JSON.stringify(countryPayload), { status: 200 });
    }
    if (target.includes('/indicator/SP.POP.TOTL')) {
      return new Response(
        JSON.stringify(
          indicatorPayload([
            {
              indicator: { id: 'SP.POP.TOTL' },
              country: { value: 'France' },
              countryiso3code: 'FRA',
              date: '2023',
              value: 68170228,
            },
            {
              indicator: { id: 'SP.POP.TOTL' },
              country: { value: 'United States' },
              countryiso3code: 'USA',
              date: '2023',
              value: null,
            },
            {
              indicator: { id: 'SP.POP.TOTL' },
              country: { value: 'Aggregate' },
              countryiso3code: 'AFE',
              date: '2023',
              value: 1,
            },
          ]),
        ),
        { status: 200 },
      );
    }
    if (target.includes('/indicator/')) {
      const id = target.match(/indicator\/([^?]+)/)?.[1] || 'UNKNOWN';
      return new Response(
        JSON.stringify(
          indicatorPayload([
            {
              indicator: { id },
              country: { value: 'France' },
              countryiso3code: 'FRA',
              date: '2023',
              value: 42,
            },
          ]),
        ),
        { status: 200 },
      );
    }
    if (target.includes('dataportals.org')) {
      return new Response(
        JSON.stringify({
          'portal-fr': {
            name: 'portal-fr',
            title: 'Données ouvertes France',
            url: 'https://data.example.fr/',
            country: 'FR',
            api_type: 'CKAN API',
            api_endpoint: 'https://data.example.fr/api/3',
          },
          'portal-http': {
            name: 'portal-http',
            title: 'Insecure',
            url: 'http://insecure.example/',
            country: 'FR',
          },
        }),
        { status: 200 },
      );
    }
    if (target.includes('/api/3/action/package_search')) {
      return new Response(
        JSON.stringify({
          result: {
            results: [
              {
                title: 'Population municipale 2023',
                name: 'population-municipale',
                notes: 'Population par commune.',
                license_title: 'Licence Ouverte',
                tags: [{ name: 'population' }, { name: 'commune' }],
                resources: [
                  {
                    url: 'https://data.example.fr/population.csv',
                    format: 'CSV',
                    name: 'CSV',
                  },
                ],
              },
              {
                title: 'Budget de la commune',
                name: 'budget',
                notes: 'Budget.',
                resources: [
                  {
                    url: 'https://data.example.fr/budget.csv',
                    format: 'CSV',
                  },
                ],
              },
            ],
          },
        }),
        { status: 200 },
      );
    }
    throw new Error(`Unexpected URL ${target}`);
  };
}

test('World Bank country roster drops aggregates and keeps capital positions explicit', () => {
  const countries = parseWorldBankCountries(countryPayload);
  assert.equal(countries.length, 2);
  assert.equal(countries[0].iso3, 'FRA');
  assert.equal(countries[0].iso2, 'FR');
  assert.equal(countries[0].positionBasis, 'capital');
  assert.equal(countries[0].positionEstimated, false);
  assert.ok(Number.isFinite(countries[0].lat));
  assert.ok(!countries.some((country) => country.iso3 === 'AFE'));
});

test('World Bank indicator parsing keeps years and never turns null into zero', () => {
  const rows = parseWorldBankIndicator(
    indicatorPayload([
      {
        countryiso3code: 'FRA',
        date: '2023',
        value: 68170228,
      },
      {
        countryiso3code: 'USA',
        date: '2023',
        value: null,
      },
    ]),
    'SP.POP.TOTL',
  );
  assert.deepEqual(rows, [
    {
      iso3: 'FRA',
      countryName: null,
      year: 2023,
      value: 68170228,
      indicatorId: 'SP.POP.TOTL',
    },
  ]);
});

test('merge keeps reported values and leaves a missing country value absent', () => {
  const countries = parseWorldBankCountries(countryPayload);
  const merged = mergeWorldBankIndicators(countries, {
    population: [
      {
        iso3: 'FRA',
        year: 2023,
        value: 68170228,
        indicatorId: 'SP.POP.TOTL',
      },
    ],
  });
  const france = merged.find((country) => country.iso3 === 'FRA');
  const usa = merged.find((country) => country.iso3 === 'USA');
  assert.equal(france.values.population.value, 68170228);
  assert.equal(france.values.population.year, 2023);
  assert.equal(usa.values.population, undefined);
});

test('portal catalog keeps HTTPS entries and builds CKAN API candidates', () => {
  const portals = parsePortalCatalog({
    fr: {
      name: 'fr',
      title: 'Données ouvertes',
      url: 'https://data.example.fr/',
      country: 'FR',
      api_type: 'CKAN API',
      api_endpoint: 'https://data.example.fr/api/3',
    },
    insecure: {
      name: 'insecure',
      title: 'Insecure',
      url: 'http://insecure.example/',
      country: 'FR',
    },
  });
  assert.equal(portals.length, 1);
  assert.equal(portals[0].countryCode, 'FR');
  assert.ok(
    portals[0].apiCandidates.includes(
      'https://data.example.fr/api/3/action/package_search',
    ),
  );
});

test('macro result parsing refuses irrelevant datasets and keeps granularity honest', () => {
  const portal = {
    id: 'portal-fr',
    title: 'Données ouvertes',
    url: 'https://data.example.fr',
    countryName: 'France',
  };
  const results = parseMacroResults(
    {
      result: {
        results: [
          {
            title: 'Population communale 2023',
            name: 'population',
            notes: 'Population par commune.',
            tags: [{ name: 'population' }],
            resources: [{ url: 'https://data.example.fr/pop.csv' }],
          },
          {
            title: 'Budget municipal',
            name: 'budget',
            notes: 'Budget.',
            resources: [{ url: 'https://data.example.fr/budget.csv' }],
          },
          {
            title: 'Projected population by district',
            name: 'projection',
            notes: 'Projection for the next ten years.',
            resources: [{ url: 'https://data.example.fr/projection.csv' }],
          },
          {
            title: 'Population Health Division Contract Disclosure Report',
            name: 'health-contract',
            notes: 'Contract disclosure.',
            resources: [{ url: 'https://data.example.fr/contract.csv' }],
          },
          {
            title: 'Population sans fichier',
            name: 'empty',
            resources: [],
          },
        ],
      },
    },
    portal,
    'FRA',
  );
  assert.equal(results.length, 2);
  assert.equal(results[0].countryIso, 'FRA');
  assert.equal(results[0].granularity, 'municipal');
  assert.equal(results[0].status, 'candidate');
  assert.equal(results[0].reported, false);
  assert.equal(results[0].nature, 'reported');
  assert.equal(results[1].nature, 'estimated');
});

test('country aliases resolve portal names to the roster', () => {
  const countries = parseWorldBankCountries(countryPayload);
  assert.equal(resolveCountryIso('France', countries), 'FRA');
  assert.equal(resolveCountryIso('United States of America', countries), 'USA');
  assert.equal(resolveCountryIso('Nowhere', countries), null);
});

test('snapshot is reusable and exposes all countries with finite values', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sextant-macro-world-'));
  try {
    const file = join(dir, 'world-snapshot.json');
    const calls = [];
    const snapshot = await buildMacroWorldSnapshot({
      fetchImpl: fakeFetch(calls),
      file,
    });
    assert.equal(snapshot.countries.length, 2);
    assert.equal(snapshot.countries[0].values.population.value, 68170228);
    const again = await buildMacroWorldSnapshot({
      fetchImpl: async () => {
        throw new Error('cache should avoid the second request');
      },
      file,
    });
    assert.equal(again.generatedAt, snapshot.generatedAt);
    const points = queryWorldPoints(snapshot);
    assert.equal(points.total, 2);
    assert.equal(points.points[0].granularity, 'country');
    assert.equal(points.points[0].positionBasis, 'capital');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('one agent cycle records a portal source without downloading its file', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sextant-macro-cycle-'));
  try {
    const calls = [];
    const { state } = await runMacroWorldCycle({
      fetchImpl: fakeFetch(calls),
      stateFile: join(dir, 'world-state.json'),
      snapshotFile: join(dir, 'world-snapshot.json'),
      portalsFile: join(dir, 'world-portals.json'),
    });
    assert.equal(state.countries, 2);
    assert.equal(state.withNationalData, 1);
    assert.equal(state.portalsMatched, 1);
    assert.equal(state.portalsSearchable, 1);
    assert.equal(state.sources.length, 1);
    assert.equal(state.sources[0].countryIso, 'FRA');
    assert.equal(state.sources[0].granularity, 'municipal');
    assert.equal(
      calls.some((url) => url.includes('population.csv')),
      false,
      'the agent records metadata and never downloads the resource',
    );
    const status = macroWorldStatus({
      state,
      snapshot: await buildMacroWorldSnapshot({
        fetchImpl: fakeFetch([]),
        file: join(dir, 'world-snapshot.json'),
      }),
    });
    assert.equal(status.countries, 2);
    assert.equal(status.withNationalData, 1);
    assert.equal(status.sources, 1);
    assert.equal(status.portalsMatched, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
