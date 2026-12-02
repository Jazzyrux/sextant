import test from 'node:test';
import assert from 'node:assert/strict';
import { createBilling } from './index.js';
import { monthPeriod, openBillingStore } from './store.js';

const store = () => openBillingStore({ file: ':memory:' });

test('the period is the current month, UTC, and the account follows it', () => {
  const { start, end } = monthPeriod(Date.UTC(2026, 10, 12));
  assert.equal(new Date(start).toISOString(), '2026-11-01T00:00:00.000Z');
  assert.equal(new Date(end).toISOString(), '2026-12-01T00:00:00.000Z');
  const billing = store();
  const account = billing.ensureAccount({
    id: 'a',
    plan: 'solo',
    email: 'x@example.test',
  });
  assert.equal(account.plan, 'solo');
  assert.ok(account.periodStart < account.periodEnd);
  billing.close();
});

test('usage is summed for the period and unknown metrics are refused', () => {
  const billing = store();
  billing.ensureAccount({ id: 'a' });
  billing.record('a', 'queries', 3);
  billing.record('a', 'queries', 2, { intent: 'find' });
  billing.record('a', 'studies', 1);
  assert.deepEqual(billing.usageThisPeriod('a'), { queries: 5, studies: 1 });
  assert.equal(billing.usageThisPeriod('a').aiCalls, undefined);
  assert.throws(() => billing.record('a', 'nope', 1), /inconnue/);
  assert.equal(billing.recentUsage('a', 2).length, 2);
  billing.close();
});

test('a plan change keeps the provider identifiers when the event omits them', () => {
  const billing = store();
  billing.ensureAccount({ id: 'a' });
  billing.setPlan('a', {
    plan: 'business',
    stripeCustomerId: 'cus_1',
    stripeSubscriptionId: 'sub_1',
  });
  billing.setPlan('a', { plan: 'solo' });
  const account = billing.getAccount('a');
  assert.equal(account.plan, 'solo');
  assert.equal(account.stripeCustomerId, 'cus_1');
  assert.equal(account.stripeSubscriptionId, 'sub_1');
  billing.close();
});

test('a provider event is stored once', () => {
  const billing = store();
  assert.equal(billing.recordEvent({ eventId: 'evt_1', type: 'x' }), true);
  assert.equal(billing.recordEvent({ eventId: 'evt_1', type: 'x' }), false);
  assert.equal(billing.recordEvent({ eventId: null, type: 'y' }), true);
  assert.equal(billing.recordEvent({ eventId: null, type: 'y' }), true);
  billing.close();
});

test('enforcement is off by default and blocks only when asked', () => {
  const billing = createBilling({
    env: { GEV_BILLING_DB: ':memory:', GEV_PLAN: 'demo' },
    getStorage: () => ({ companies: 10, sources: 0 }),
  });
  for (let index = 0; index < 50; index += 1) billing.meter('queries', 1);
  const over = billing.meter('queries', 1);
  assert.equal(over.ok, false);
  assert.equal(over.enforce, false);
  assert.equal(billing.store.usageThisPeriod('default').queries, 51);
  billing.close();

  const enforced = createBilling({
    env: {
      GEV_BILLING_DB: ':memory:',
      GEV_PLAN: 'demo',
      GEV_BILLING_ENFORCE: '1',
    },
    getStorage: () => ({ companies: 10, sources: 0 }),
  });
  for (let index = 0; index < 50; index += 1) enforced.meter('queries', 1);
  assert.throws(
    () => enforced.meter('queries', 1),
    (error) => error.code === 'QUOTA_EXCEEDED' && error.status === 402,
  );
  assert.equal(enforced.store.usageThisPeriod('default').queries, 50);
  enforced.close();
});

test('the status page reports the plan, the quotas and the storage counters', () => {
  const billing = createBilling({
    env: { GEV_BILLING_DB: ':memory:', GEV_PLAN: 'business' },
    getStorage: () => ({ companies: 1234, sources: 2 }),
  });
  billing.meter('studies', 2);
  const status = billing.status();
  assert.equal(status.plan.id, 'business');
  assert.equal(status.metrics.companies.used, 1234);
  assert.equal(status.metrics.studies.used, 2);
  assert.equal(status.metrics.companies.limit, 50_000);
  assert.equal(status.enforce, false);
  assert.equal(status.plans.length, 5);
  assert.equal(status.storage.sources, 2);
  billing.close();
});

test('the owner access unlocks everything without touching the demo catalog', () => {
  const billing = createBilling({
    env: {
      GEV_BILLING_DB: ':memory:',
      GEV_PLAN: 'demo',
      GEV_OWNER_ACCESS: '1',
      GEV_BILLING_ENFORCE: '1',
    },
    getStorage: () => ({ companies: 500_000, sources: 40 }),
  });
  for (let index = 0; index < 500; index += 1) billing.meter('queries', 1);
  const status = billing.status();
  assert.equal(status.owner, true);
  assert.equal(status.plan.id, 'owner');
  assert.equal(status.metrics.queries.limit, null);
  assert.equal(status.enforce, true);
  assert.equal(status.plans.length, 5);
  billing.close();
});
