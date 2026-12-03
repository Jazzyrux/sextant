import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  acquisitionStatus,
  buildAcquisitionPlan,
  readAcquisitionState,
  runAcquisitionCycle,
  runCensusUnit,
} from './countryAcquisitionArmy.js';
import { CensusSkip } from './censusImporters.js';

function planFor(products = []) {
  const censusPlan = [
    {
      country: 'ZZ',
      name: 'Nowhere',
      register: null,
      registerAccess: null,
      status: products.length ? 'ready' : 'blocked',
      blocker: products.length ? null : 'Aucun registre catalogué.',
      products,
      completePossible: products.some(
        (product) => product.supported && product.coverage === 'national',
      ),
      activeOnlyPossible: false,
    },
  ];
  return buildAcquisitionPlan({
    censusPlan,
    macroSnapshot: { countries: [{ iso2: 'ZZ', values: {} }] },
  });
}

const area = { id: 'city:1', name: 'Testville', level: 'city', country: 'ZZ' };
const company = {
  id: 'osm:node:1',
  source: 'osm-subdivision',
  sourceId: 'osm:node:1',
  name: 'Test Company',
  country: 'ZZ',
  city: 'Testville',
};

test('a country without a product gets its own subdivision unit', () => {
  const plan = planFor();
  assert.equal(plan.length, 1);
  assert.equal(plan[0].census.mode, 'subdivisions');
  assert.match(plan[0].census.reason, /Aucun registre/);
  assert.equal(plan[0].macro.mode, 'subdivisions');
});

test('a national product is imported by the unit, not by a manual command', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'army-national-'));
  const dbPath = join(directory, 'census.sqlite');
  const stateFile = join(directory, 'army.json');
  const plan = planFor([
    {
      id: 'sirene',
      label: 'Sirene',
      supported: true,
      coverage: 'national',
    },
  ]);
  const state = readAcquisitionState(stateFile);
  const country = plan[0];
  const countryState = {
    census: {
      status: 'pending',
      mode: 'national',
      productId: 'sirene',
      nationalDone: false,
      imported: 0,
      attempts: 0,
      nextAttemptAt: 0,
      subdivisions: { levelIndex: 0, cursor: 0, areas: [] },
    },
    macro: {
      status: 'pending',
      mode: 'subdivisions',
      attempts: 0,
      nextAttemptAt: 0,
      subdivisions: { levelIndex: 0, cursor: 0, areas: [] },
    },
  };
  try {
    const result = await runCensusUnit({
      country,
      state: countryState,
      dbPath,
      priorState: {},
      importProduct: async (_id, options) => {
        assert.equal(options.maxBytes, 0);
        assert.equal(options.maxRecords, 0);
        return { written: 6_000_000, read: 6_000_000 };
      },
      recordImport: () => {},
      now: 1,
    });
    assert.equal(result.status, 'complete');
    assert.equal(countryState.census.imported, 6_000_000);
    assert.equal(countryState.census.nationalDone, true);
    assert.equal(state.countries.ZZ, undefined);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('a national file is never replaced by subdivisions because of a ceiling', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'army-fallback-'));
  const dbPath = join(directory, 'census.sqlite');
  const plan = planFor([
    {
      id: 'sirene',
      label: 'Sirene',
      supported: true,
      coverage: 'national',
    },
  ]);
  const countryState = {
    census: {
      status: 'pending',
      mode: 'national',
      productId: 'sirene',
      nationalDone: false,
      imported: 0,
      attempts: 0,
      nextAttemptAt: 0,
      subdivisions: { levelIndex: 0, cursor: 0, areas: [] },
    },
    macro: {
      status: 'pending',
      mode: 'subdivisions',
      attempts: 0,
      nextAttemptAt: 0,
      subdivisions: { levelIndex: 0, cursor: 0, areas: [] },
    },
  };
  try {
    const result = await runCensusUnit({
      country: plan[0],
      state: countryState,
      dbPath,
      priorState: {},
      importProduct: async () => {
        throw new CensusSkip('too-large', 'fichier plus gros que le plafond');
      },
      recordImport: () => {},
      discover: async () => [area],
      fetchArea: async () => [company],
      importArea: async () => ({ written: 1 }),
      now: 10,
    });
    assert.equal(result.status, 'blocked');
    assert.equal(countryState.census.imported, 0);
    assert.equal(countryState.census.mode, 'national');
    assert.equal(countryState.census.subdivisions.levelIndex, 0);
    assert.match(countryState.census.lastError, /plafond/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('one acquisition cycle runs both halves of a country unit', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'army-cycle-'));
  const stateFile = join(directory, 'army.json');
  const dbPath = join(directory, 'census.sqlite');
  const plan = planFor();
  try {
    const result = await runAcquisitionCycle({
      plan,
      stateFile,
      dbPath,
      limitCountries: 1,
      concurrency: 1,
      priorState: {},
      discover: async () => [area],
      fetchArea: async () => [company],
      importArea: async () => ({ written: 1 }),
      findMacroSources: async () => ({
        candidates: [{ url: 'https://example.test/macro.csv' }],
      }),
      now: 100,
    });
    assert.equal(result.selected, 1);
    assert.equal(result.results[0].country, 'ZZ');
    assert.equal(result.results[0].census.status, 'partial');
    assert.equal(result.results[0].macro.status, 'candidate');
    const state = readAcquisitionState(stateFile);
    assert.equal(state.countries.ZZ.census.imported, 1);
    assert.equal(state.countries.ZZ.macro.candidates.length, 1);
    const status = acquisitionStatus({ state, plan });
    assert.equal(status.census.partial, 1);
    assert.equal(status.macro.candidate, 1);
    assert.equal(status.imported, 1);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
