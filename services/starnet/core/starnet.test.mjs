import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { officeStatuses, officeSummary } from './offices.js';
import { goalStatus, growthPlan } from './goal.js';
import { readStripeRevenue } from './revenue.js';
import { answerWorld, buildWorldView } from './world.js';

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'starnet-'));
  const write = (path, value) => {
    const file = join(root, path);
    mkdirSync(join(file, '..'), { recursive: true });
    writeFileSync(file, JSON.stringify(value));
  };
  write('.gev/agents/country-army.json', {
    units: { BR: { country: 'BR' }, FR: { country: 'FR' } },
  });
  write('.gev/agents/integration-army.json', { teams: { GLOBAL: {} } });
  write('.gev/agents/factions.json', { factions: { BR: {} } });
  write('.gev/pipeline/state.json', {
    scanned: 10,
    total: 20,
    pages: 2,
    nextPage: 2,
    readDatasets: 3,
    layers: 4,
    lastLoopAt: '2026-11-24T00:00:00.000Z',
    lastError: null,
  });
  write('.gev/steward/state.json', {
    passes: 2,
    actions: [{ role: 'archiviste' }],
  });
  write('.gev/smith/ledger.json', {
    tasks: { one: { applied: true, attempts: [{ passed: 3 }] } },
  });
  write('.gev/macro/world-snapshot.json', {
    generatedAt: '2026-11-24T00:00:00.000Z',
    source: 'World Bank WDI',
    countries: [{}, {}],
    indicators: [{}],
  });
  write('.gev/macro/world-state.json', { withPosition: 2, withNationalData: 2 });
  write('.gev/training/model.json', {
    accuracy: 0.6,
    baseline: { share: 0.4 },
  });
  return root;
}

test('offices read real state and keep the unstaffed ones visible', () => {
  const root = fixture();
  try {
    const offices = officeStatuses({ root });
    const acquisition = offices.find((office) => office.id === 'acquisition');
    assert.equal(acquisition.staffed, true);
    assert.equal(acquisition.facts.countries, 2);
    assert.equal(acquisition.facts.units, 2);
    assert.equal(offices.find((office) => office.id === 'source').facts.scanned, 10);
    assert.equal(offices.find((office) => office.id === 'nuit').facts.modulesKept, 1);
    const marketing = offices.find((office) => office.id === 'marketing');
    assert.equal(marketing.staffed, false);
    assert.equal(marketing.status, 'empty');
    const summary = officeSummary({ root });
    assert.equal(summary.total, 6);
    assert.ok(summary.emptyIds.includes('marketing'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('revenue without a Stripe key is unmeasured, not zero', async () => {
  const revenue = await readStripeRevenue({ env: {} });
  assert.equal(revenue.available, false);
  assert.equal(revenue.grossUsd, null);
  assert.match(revenue.reason, /non mesuré/);
});

test('revenue sums only successful USD charges and never converts other currencies', async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    return {
      ok: true,
      status: 200,
      json: async () => ({
        data: [
          { id: 'ch_1', currency: 'usd', paid: true, status: 'succeeded', amount: 10_000, amount_refunded: 2_000 },
          { id: 'ch_2', currency: 'usd', paid: true, status: 'succeeded', amount: 5_000 },
          { id: 'ch_3', currency: 'usd', paid: false, status: 'failed', amount: 99_000 },
          { id: 'ch_4', currency: 'eur', paid: true, status: 'succeeded', amount: 7_000 },
        ],
        has_more: false,
      }),
    };
  };
  const revenue = await readStripeRevenue({
    env: { STRIPE_SECRET_KEY: 'sk_test_fixture' },
    fetchImpl,
  });
  assert.equal(calls.length, 1);
  assert.equal(revenue.available, true);
  assert.equal(revenue.grossUsd, 130);
  assert.equal(revenue.charges, 2);
  assert.equal(revenue.otherCurrencies, 1);
  assert.equal(revenue.complete, true);
});

test('the 10M goal stays unmeasured until revenue exists, then reports a fraction', () => {
  const root = fixture();
  try {
    const unknown = goalStatus({ root, revenue: { available: false, reason: 'no key' } });
    assert.equal(unknown.status, 'unmeasured');
    assert.equal(unknown.progress, null);
    assert.equal(unknown.remainingUsd, null);
    const measured = goalStatus({
      root,
      revenue: { available: true, grossUsd: 2_500_000, observedAt: '2026-11-24' },
    });
    assert.equal(measured.status, 'active');
    assert.equal(measured.progress, 0.25);
    assert.equal(measured.remainingUsd, 7_500_000);
    assert.equal(measured.reached, false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('Jarvis answers from the world view and refuses what it does not measure', () => {
  const root = fixture();
  try {
    const offices = officeSummary({ root });
    const goal = goalStatus({ root, revenue: { available: false, reason: 'STRIPE absent' } });
    const view = buildWorldView({
      root,
      offices,
      goal,
      revenue: { available: false, reason: 'STRIPE absent' },
    });
    assert.equal(view.globe.countries, 2);
    assert.equal(view.source.scanned, 10);
    assert.equal(view.ml.accuracy, 0.6);
    const unknown = answerWorld('Quel est le revenu ?', view);
    assert.equal(unknown.measured, false);
    assert.match(unknown.answer, /non mesuré/);
    const globe = answerWorld('Combien de pays ?', view);
    assert.equal(globe.measured, true);
    assert.match(globe.answer, /2 pays/);
    const refusal = answerWorld('Quelle est la capitale du Brésil ?', view);
    assert.equal(refusal.kind, 'unknown');
    assert.equal(refusal.sources.length, 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('the plan names only measured gaps, and stops when the target is reached', () => {
  const root = fixture();
  try {
    const offices = officeSummary({ root });
    const goal = goalStatus({ root, revenue: { available: false, reason: 'STRIPE absent' } });
    const view = buildWorldView({ root, offices, goal, revenue: { available: false } });
    const plan = growthPlan({ goal, offices, world: view });
    assert.equal(plan.state, 'active');
    assert.ok(plan.actions.some((action) => action.office === 'analytics'));
    const reached = growthPlan({
      goal: { reached: true },
      offices,
      world: view,
    });
    assert.deepEqual(reached, { state: 'reached', actions: [] });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
