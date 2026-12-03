import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PLANS,
  PLAN_ORDER,
  cheapestPlanForModel,
  formatPrice,
  planByPrice,
  planCatalog,
  planFor,
} from './plans.js';

test('every plan is complete and the order covers the catalogue', () => {
  for (const id of PLAN_ORDER) {
    const plan = PLANS[id];
    assert.ok(plan, `plan ${id} exists`);
    assert.equal(plan.id, id);
    assert.ok(plan.name && plan.tagline);
    assert.ok(Array.isArray(plan.features) && plan.features.length > 0);
    for (const metric of [
      'companies',
      'queries',
      'studies',
      'aiCalls',
      'sources',
      'seats',
    ])
      assert.ok(metric in plan.limits, `${id} declares ${metric}`);
  }
  assert.equal(planCatalog().length, PLAN_ORDER.length);
});

test('the catalogue exposes no environment variable name', () => {
  const serialized = JSON.stringify(planCatalog());
  assert.equal(serialized.includes('STRIPE_PRICE'), false);
  assert.equal(serialized.includes('stripePriceEnv'), false);
});

test('prices are formatted in euros and enterprise is a quote', () => {
  assert.equal(formatPrice(0), 'Gratuit');
  assert.equal(formatPrice(3900), '39 € / mois');
  assert.equal(formatPrice(49000), '490 € / mois');
  assert.equal(formatPrice(null), 'Sur devis');
});

test('an unknown plan is refused instead of defaulting', () => {
  assert.throws(() => planFor('platinum'), /inconnu/);
});

test('a Stripe price maps back to its plan only when configured', () => {
  const env = { STRIPE_PRICE_SOLO: 'price_abc' };
  assert.equal(planByPrice('price_abc', env)?.id, 'solo');
  assert.equal(planByPrice('price_unknown', env), null);
  assert.equal(planByPrice('', env), null);
});

test('the cheapest plan that includes a model is the one suggested', () => {
  assert.equal(cheapestPlanForModel('gpt-4.1-mini').id, 'solo');
  assert.equal(cheapestPlanForModel('gpt-4.1').id, 'business');
  assert.equal(cheapestPlanForModel('o4-mini').id, 'scale');
  assert.equal(cheapestPlanForModel('unknown-model'), null);
});

test('enterprise is fair use, not an unlimited promise', () => {
  assert.equal(PLANS.enterprise.priceCents, null);
  for (const value of Object.values(PLANS.enterprise.limits))
    assert.equal(value, null);
  assert.equal(PLANS.enterprise.contact, true);
});

test('the owner plan is complete, unlimited and absent from the public catalog', async () => {
  const { PLANS, PLAN_ORDER, planCatalog, planFor } =
    await import('./plans.js');
  const owner = planFor('owner');
  assert.equal(owner.name, 'Propriétaire');
  for (const metric of [
    'companies',
    'queries',
    'studies',
    'aiCalls',
    'sources',
    'seats',
  ]) {
    assert.equal(owner.limits[metric], null, `${metric} must be fair use`);
  }
  assert.equal(owner.ai.monthlyTokens, null);
  assert.equal(owner.ai.models.length, 3);
  assert.ok(!PLAN_ORDER.includes('owner'));
  assert.ok(!planCatalog().some((plan) => plan.id === 'owner'));
  assert.equal(PLANS.owner.internal, true);
});
