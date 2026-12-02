import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkModel,
  checkQuota,
  checkTokens,
  snapshot,
} from './entitlements.js';

test('consumption and stock are measured from their own counter', () => {
  const verdict = checkQuota({
    planId: 'demo',
    usage: { queries: 10 },
    storage: { companies: 120 },
    metric: 'queries',
  });
  assert.equal(verdict.used, 10);
  const stock = checkQuota({
    planId: 'demo',
    usage: { queries: 10 },
    storage: { companies: 120 },
    metric: 'companies',
  });
  assert.equal(stock.used, 120);
  assert.equal(stock.limit, 250);
});

test('a quota is refused when the next unit would pass the limit', () => {
  const verdict = checkQuota({
    planId: 'demo',
    usage: { queries: 49 },
    metric: 'queries',
    quantity: 2,
  });
  assert.equal(verdict.ok, false);
  assert.equal(verdict.remaining, 1);
  assert.match(verdict.reason, /Quota/);
  assert.equal(verdict.upgrade, 'solo');
});

test('the upgrade suggested is the first plan that would fit', () => {
  const verdict = checkQuota({
    planId: 'solo',
    usage: { aiCalls: 300 },
    metric: 'aiCalls',
  });
  assert.equal(verdict.ok, false);
  assert.equal(verdict.upgrade, 'business');
});

test('fair use is allowed and says so instead of "unlimited"', () => {
  const verdict = checkQuota({
    planId: 'enterprise',
    metric: 'queries',
    quantity: 1_000_000,
  });
  assert.equal(verdict.ok, true);
  assert.equal(verdict.fairUse, true);
  assert.equal(verdict.limit, null);
  assert.equal(verdict.remaining, null);
});

test('a plan without a model refuses it and names the plan that has one', () => {
  const demo = checkModel({ planId: 'demo', model: 'gpt-4.1-mini' });
  assert.equal(demo.ok, false);
  assert.equal(demo.upgrade, 'solo');
  assert.equal(checkModel({ planId: 'business', model: 'gpt-4.1' }).ok, true);
  const refused = checkModel({ planId: 'solo', model: 'o4-mini' });
  assert.equal(refused.ok, false);
  assert.equal(refused.upgrade, 'scale');
});

test('the snapshot reports percentages for consumption only', () => {
  const state = snapshot({
    planId: 'solo',
    usage: { queries: 1000 },
    storage: { companies: 2500 },
  });
  assert.equal(state.metrics.queries.percent, 0.5);
  assert.equal(state.metrics.queries.period, 'month');
  assert.equal(state.metrics.companies.period, 'current');
  assert.equal(state.metrics.seats.limit, 1);
  assert.equal(state.plan.id, 'solo');
});

test('the token budget is per period and independent from the call count', () => {
  assert.equal(
    checkTokens({ planId: 'solo', usedTokens: 100_000, tokens: 1000 }).ok,
    true,
  );
  assert.equal(
    checkTokens({ planId: 'solo', usedTokens: 299_900, tokens: 1000 }).ok,
    false,
  );
  assert.equal(
    checkTokens({ planId: 'enterprise', usedTokens: 1e12, tokens: 1000 }).ok,
    true,
  );
});
