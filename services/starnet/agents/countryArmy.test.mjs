import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  buildCountryTasks,
  buildCountryUnits,
  countryArmyStatus,
  readCountryArmyState,
  runCountryArmyCycle,
  selectArmyUnits,
} from './countryArmy.js';

const snapshot = {
  countries: [
    {
      iso2: 'FR',
      iso3: 'FRA',
      name: 'France',
      capital: 'Paris',
      lat: 48.8566,
      lon: 2.3522,
      positionBasis: 'capital',
    },
    {
      iso2: 'NO',
      iso3: 'NOR',
      name: 'Norway',
      capital: 'Oslo',
      lat: 59.9139,
      lon: 10.7522,
      positionBasis: 'capital',
    },
    {
      iso2: 'TW',
      iso3: 'TWN',
      name: 'Taiwan',
      capital: null,
      lat: null,
      lon: null,
      positionBasis: 'unplaced',
    },
  ],
};
const registers = [
  { country: 'FR', name: 'France', register: 'SIRENE', access: 'open-api' },
  { country: 'NO', name: 'Norway', register: 'Enhetsregisteret', access: 'open-api' },
  { country: 'TW', name: 'Taiwan', register: 'Commerce', access: 'search' },
];

test('country army builds one unit per country and never invents a capital', () => {
  const units = buildCountryUnits({ snapshot, registers });
  assert.equal(units.length, 3);
  const fr = units.find((unit) => unit.country === 'FR');
  const tw = units.find((unit) => unit.country === 'TW');
  assert.equal(fr.roles.census, true);
  assert.equal(fr.roles.sources, true);
  assert.equal(fr.adapter, 'annuaire');
  assert.equal(tw.roles.census, false);
  assert.equal(tw.lat, null);
  assert.equal(tw.roles.sources, true);
  assert.equal(buildCountryTasks(tw, { sector: 'food' }).some((task) => task.source === 'osm'), false);
});

test('country tasks carry the country filter and the bounded search point', () => {
  const units = buildCountryUnits({ snapshot, registers });
  const fr = units.find((unit) => unit.country === 'FR');
  const tasks = buildCountryTasks(fr, { sector: 'food', at: 123 });
  assert.equal(tasks.length, 3);
  assert.ok(tasks.every((task) => task.params.country === 'FR'));
  assert.ok(tasks.every((task) => task.nextRunAt === 123));
  const osm = tasks.find((task) => task.source === 'osm');
  assert.equal(osm.params.lat, 48.8566);
  assert.equal(osm.params.city, 'Paris');
  assert.equal(osm.params.radiusKm, 20);
  assert.equal(osm.params.army, true);
  assert.equal(tasks.find((task) => task.source === 'annuaire').params.query, 'chocolatier');
});

test('the HQ selects the countries that waited longest', () => {
  const units = buildCountryUnits({ snapshot, registers });
  const selected = selectArmyUnits(
    units,
    {
      units: {
        FR: { lastRunAt: 1_000 },
        NO: { lastRunAt: 2_000 },
        TW: { lastRunAt: 3_000 },
      },
    },
    { limit: 2, now: 3_000, cooldownMs: 0 },
  );
  assert.deepEqual(
    selected.map((unit) => unit.country),
    ['FR', 'NO'],
  );
});

test('a country cycle runs a country-scoped harvest, enrichment and persisted state', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'country-army-'));
  const stateFile = join(directory, 'army.json');
  const units = buildCountryUnits({ snapshot, registers });
  const seeded = [];
  const calls = [];
  const probed = [];
  const store = {
    seedTasks(tasks) {
      seeded.push(...tasks);
      return tasks.length;
    },
    query() {
      return [
        {
          country: 'FR',
          book: 4,
          quantitative: 2,
          qualitative: 3,
          pending: 1,
          enriched: 3,
        },
      ];
    },
  };
  const agents = {
    store,
    async runHarvestCycle(options) {
      calls.push({ cycle: 'harvest', ...options });
      return { written: 1 };
    },
    async runEnrichCycle(options) {
      calls.push({ cycle: 'enrich', ...options });
      return { batch: 1 };
    },
  };
  try {
    const result = await runCountryArmyCycle({
      agents,
      units,
      stateFile,
      limit: 2,
      now: 10_000,
      sourceProbe: async (country) => {
        probed.push(country);
        return { country };
      },
    });
    assert.equal(result.selected, 2);
    assert.equal(result.errors.length, 0);
    assert.equal(seeded.length, 6);
    assert.ok(seeded.every((task) => ['FR', 'NO'].includes(task.params.country)));
    assert.deepEqual(
      calls.map((call) => call.country),
      ['FR', 'FR', 'NO', 'NO'],
    );
    assert.deepEqual(
      calls.filter((call) => call.cycle === 'harvest').map((call) => call.limit),
      [2, 2],
    );
    assert.deepEqual(
      calls.filter((call) => call.cycle === 'enrich').map((call) => call.limit),
      [1, 1],
    );
    assert.deepEqual(probed.sort(), ['FR', 'NO']);
    const state = JSON.parse(readFileSync(stateFile, 'utf8'));
    assert.equal(state.runs, 1);
    assert.equal(state.lastUnits.length, 2);
    assert.equal(state.units.FR.book, 4);
    assert.equal(state.units.FR.quantitative, 2);
    assert.equal(state.units.FR.qualitative, 3);
    assert.equal(state.units.FR.sourceRuns, 1);
    assert.equal(readCountryArmyState(stateFile).runs, 1);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('a second HQ cycle is refused while the first is running', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'country-army-lock-'));
  const stateFile = join(directory, 'army.json');
  const units = buildCountryUnits({ snapshot, registers });
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const agents = {
    store: { seedTasks: () => 0 },
    async runHarvestCycle() {
      await gate;
      return { written: 0 };
    },
    async runEnrichCycle() {
      return { batch: 0 };
    },
  };
  try {
    const first = runCountryArmyCycle({ agents, units, stateFile, limit: 1 });
    const second = await runCountryArmyCycle({
      agents,
      units,
      stateFile,
      limit: 1,
    });
    assert.equal(second.skipped, true);
    assert.equal(second.reason, 'cycle-running');
    release();
    const result = await first;
    assert.equal(result.skipped, undefined);
    assert.equal(result.selected, 1);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('the status exposes census, quantitative and qualitative coverage separately', () => {
  const units = buildCountryUnits({ snapshot, registers });
  const state = {
    version: 1,
    runs: 2,
    lastRunAt: new Date(10_000).toISOString(),
    units: {
      FR: {
        country: 'FR',
        book: 4,
        quantitative: 2,
        qualitative: 3,
        lastRunAt: 5_000,
      },
    },
  };
  const store = {
    query() {
      return [
        {
          country: 'FR',
          book: 4,
          quantitative: 2,
          qualitative: 3,
          pending: 1,
          enriched: 3,
        },
      ];
    },
  };
  const status = countryArmyStatus({ units, state, store });
  assert.equal(status.units, 3);
  assert.equal(status.countries.length, 3);
  assert.equal(status.withCensusRole, 2);
  assert.equal(status.withSourceRole, 3);
  assert.equal(status.withBook, 1);
  assert.equal(status.withQuantitative, 1);
  assert.equal(status.withQualitative, 1);
  assert.equal(status.visited, 1);
  assert.equal(status.topUnits[0].country, 'FR');
  assert.equal(status.runs, 2);
});
