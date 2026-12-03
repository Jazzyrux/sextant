import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  buildCensusPlan,
  censusCorpsStatus,
  readCensusCorpsState,
  recordCensusImport,
  runCensusCycle,
} from './censusCorps.js';
import { CensusSkip } from './censusImporters.js';

const units = [
  {
    country: 'FR',
    name: 'France',
    register: 'SIRENE',
    registerAccess: 'open-bulk',
  },
  {
    country: 'BE',
    name: 'Belgium',
    register: 'KBO/BCE',
    registerAccess: 'paid',
  },
  {
    country: 'ZZ',
    name: 'Nowhere',
    register: null,
    registerAccess: null,
  },
];

const products = [
  {
    id: 'sirene',
    label: 'Sirene',
    operator: 'Insee',
    country: 'FR',
    access: 'page',
    note: 'Fichier complet français.',
  },
];

const blocked = [
  {
    country: 'BE',
    requires: 'licence payante',
    note: 'Le dump complet est sous licence.',
  },
];

test('the plan covers every country and marks paid/no-register countries blocked', () => {
  const plan = buildCensusPlan({ units, products, blocked });
  assert.equal(plan.length, 3);
  const fr = plan.find((entry) => entry.country === 'FR');
  const be = plan.find((entry) => entry.country === 'BE');
  const zz = plan.find((entry) => entry.country === 'ZZ');
  assert.equal(fr.status, 'ready');
  assert.equal(fr.completePossible, true);
  assert.equal(be.status, 'blocked');
  assert.match(be.blocker, /licence payante/);
  assert.equal(zz.status, 'blocked');
  assert.match(zz.blocker, /Aucun registre/);
});

test('a blocked country is never processed as a partial census', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'census-blocked-'));
  const stateFile = join(directory, 'state.json');
  const dbPath = join(directory, 'census.sqlite');
  const plan = buildCensusPlan({ units, products, blocked });
  const calls = [];
  try {
    const result = await runCensusCycle({
      stateFile,
      plan,
      dbPath,
      limitCountries: 10,
      importProduct: async (id) => {
        calls.push(id);
        return { written: 1, read: 1 };
      },
    });
    assert.deepEqual(calls, ['sirene']);
    assert.equal(result.selected, 1);
    const state = readCensusCorpsState(stateFile);
    assert.equal(state.countries.FR.status, 'complete');
    assert.equal(state.countries.BE.status, 'blocked');
    assert.equal(state.countries.ZZ.status, 'blocked');
    const status = censusCorpsStatus({ state, plan });
    assert.equal(status.complete, 1);
    assert.equal(status.blocked, 2);
    assert.equal(status.importedRecords, 1);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('a manual import is recorded under the product and its real coverage', () => {
  const directory = mkdtempSync(join(tmpdir(), 'census-manual-'));
  const stateFile = join(directory, 'state.json');
  const plan = buildCensusPlan({ units, products, blocked });
  try {
    const state = recordCensusImport({
      stateFile,
      plan,
      productId: 'sirene',
      result: { written: 42, read: 42, skipped: 0 },
      now: 123,
    });
    assert.equal(state.countries.FR.status, 'complete');
    assert.equal(state.countries.FR.products.sirene.imported, 42);
    assert.equal(censusCorpsStatus({ state, plan }).importedRecords, 42);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('re-recording an import replaces the count instead of doubling it', () => {
  const directory = mkdtempSync(join(tmpdir(), 'census-recount-'));
  const stateFile = join(directory, 'state.json');
  const plan = buildCensusPlan({ units, products, blocked });
  try {
    recordCensusImport({
      stateFile,
      plan,
      productId: 'sirene',
      result: { written: 42, read: 42 },
    });
    const state = recordCensusImport({
      stateFile,
      plan,
      productId: 'sirene',
      result: { written: 50, read: 50 },
    });
    assert.equal(state.countries.FR.imported, 50);
    const status = censusCorpsStatus({ state, plan });
    assert.equal(status.importedRecords, 50);
    assert.equal(
      status.countriesStatus.find((entry) => entry.country === 'FR').blocker,
      null,
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('a too-large source is deferred, not marked complete', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'census-deferred-'));
  const stateFile = join(directory, 'state.json');
  const plan = buildCensusPlan({ units, products, blocked });
  try {
    const result = await runCensusCycle({
      stateFile,
      plan,
      dbPath: join(directory, 'census.sqlite'),
      importProduct: async () => {
        throw new CensusSkip('too-large', 'fichier trop gros');
      },
    });
    assert.equal(result.results[0].status, 'deferred');
    const state = readCensusCorpsState(stateFile);
    assert.equal(state.countries.FR.status, 'deferred');
    assert.equal(censusCorpsStatus({ state, plan }).complete, 0);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('one cycle is bounded and does not reprocess an imported product', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'census-once-'));
  const stateFile = join(directory, 'state.json');
  const plan = buildCensusPlan({ units, products, blocked });
  let calls = 0;
  try {
    const first = await runCensusCycle({
      stateFile,
      plan,
      dbPath: join(directory, 'census.sqlite'),
      importProduct: async () => {
        calls += 1;
        return { written: 2, read: 2 };
      },
    });
    assert.equal(first.results.length, 1);
    const second = await runCensusCycle({
      stateFile,
      plan,
      dbPath: join(directory, 'census.sqlite'),
      importProduct: async () => {
        calls += 1;
        return { written: 2, read: 2 };
      },
    });
    assert.equal(calls, 1);
    assert.equal(second.results.length, 0);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
