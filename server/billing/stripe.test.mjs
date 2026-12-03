import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import {
  applyStripeEvent,
  encodeForm,
  planFromSubscription,
  stripeConfig,
  testStripeConnection,
  verifyWebhookSignature,
} from './stripe.js';
import { openBillingStore } from './store.js';

const SECRET = 'whsec_test';

function sign(
  payload,
  timestamp = Math.floor(Date.now() / 1000),
  secret = SECRET,
) {
  const signature = createHmac('sha256', secret)
    .update(`${timestamp}.${payload}`)
    .digest('hex');
  return `t=${timestamp},v1=${signature}`;
}

test('the config reads the environment and never invents a key', () => {
  const config = stripeConfig({});
  assert.equal(config.configured, false);
  assert.equal(config.webhookConfigured, false);
  const full = stripeConfig({
    STRIPE_SECRET_KEY: 'sk_test_x',
    STRIPE_WEBHOOK_SECRET: 'whsec_x',
    STRIPE_PRICE_SOLO: 'price_solo',
    GEV_PUBLIC_ORIGIN: 'https://app.example/',
  });
  assert.equal(full.configured, true);
  assert.equal(full.webhookConfigured, true);
  assert.equal(full.prices.solo, 'price_solo');
  assert.equal(full.appOrigin, 'https://app.example');
});

test('the encrypted vault values take precedence over the environment', () => {
  const config = stripeConfig(
    { STRIPE_SECRET_KEY: 'sk_env', STRIPE_PRICE_SOLO: 'price_env' },
    {
      stored: {
        STRIPE_SECRET_KEY: 'sk_vault',
        STRIPE_WEBHOOK_SECRET: 'whsec_vault',
        STRIPE_PRICE_SOLO: 'price_vault',
        GEV_PUBLIC_ORIGIN: 'https://vault.example/',
      },
    },
  );
  assert.equal(config.secretKey, 'sk_vault');
  assert.equal(config.webhookSecret, 'whsec_vault');
  assert.equal(config.prices.solo, 'price_vault');
  assert.equal(config.appOrigin, 'https://vault.example');
  assert.equal(config.configured, true);
  assert.equal(config.webhookConfigured, true);
  assert.equal(JSON.stringify(config).includes('sk_vault'), true);
});

test('the Stripe credential test never returns the submitted key', async () => {
  const result = await testStripeConnection({
    secretKey: 'sk_test_never_return_me',
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      body: { cancel: async () => {} },
    }),
  });
  assert.equal(result.ok, true);
  assert.equal(result.status, 200);
  assert.equal(
    JSON.stringify(result).includes('sk_test_never_return_me'),
    false,
  );
  const refused = await testStripeConnection({
    secretKey: 'sk_test_never_return_me',
    fetchImpl: async () => ({
      ok: false,
      status: 401,
      body: { cancel: async () => {} },
    }),
  });
  assert.equal(refused.ok, false);
  assert.equal(refused.status, 401);
  assert.equal(
    JSON.stringify(refused).includes('sk_test_never_return_me'),
    false,
  );
});

test('nested parameters are form-encoded the way Stripe expects', () => {
  const form = encodeForm({
    mode: 'subscription',
    line_items: [{ price: 'price_1', quantity: 1 }],
  });
  assert.equal(
    form.toString(),
    'mode=subscription&line_items%5B0%5D%5Bprice%5D=price_1&line_items%5B0%5D%5Bquantity%5D=1',
  );
});

test('a genuine signature is accepted and a forged one is not', () => {
  const payload = JSON.stringify({
    id: 'evt_1',
    type: 'checkout.session.completed',
  });
  assert.equal(
    verifyWebhookSignature({ payload, header: sign(payload), secret: SECRET })
      .ok,
    true,
  );
  assert.equal(
    verifyWebhookSignature({
      payload,
      header: sign(payload, undefined, 'whsec_other'),
      secret: SECRET,
    }).ok,
    false,
  );
  assert.equal(
    verifyWebhookSignature({
      payload,
      header: sign(payload).replace(
        /v1=(.)/,
        (_, first) => `v1=${first === '0' ? '1' : '0'}`,
      ),
      secret: SECRET,
    }).ok,
    false,
  );
});

test('an old signature is refused, and a missing one too', () => {
  const payload = '{"id":"evt_1"}';
  const old = Math.floor(Date.now() / 1000) - 3600;
  const verdict = verifyWebhookSignature({
    payload,
    header: sign(payload, old),
    secret: SECRET,
  });
  assert.equal(verdict.ok, false);
  assert.equal(verdict.reason, 'timestamp-out-of-tolerance');
  assert.equal(
    verifyWebhookSignature({ payload, header: undefined, secret: SECRET }).ok,
    false,
  );
  assert.equal(
    verifyWebhookSignature({ payload, header: sign(payload), secret: '' }).ok,
    false,
  );
});

test('a subscription maps to its plan by metadata first, then by price', () => {
  const env = { STRIPE_PRICE_BUSINESS: 'price_business' };
  assert.equal(
    planFromSubscription({ metadata: { plan: 'scale' } }, env),
    'scale',
  );
  assert.equal(
    planFromSubscription(
      { items: { data: [{ price: { id: 'price_business' } }] } },
      env,
    ),
    'business',
  );
  assert.equal(planFromSubscription({ items: { data: [] } }, env), null);
});

test('checkout and subscription events move the account, and retries are ignored', () => {
  const store = openBillingStore({ file: ':memory:' });
  store.ensureAccount({ id: 'default' });
  const checkout = {
    id: 'evt_1',
    type: 'checkout.session.completed',
    data: {
      object: {
        client_reference_id: 'default',
        customer: 'cus_1',
        subscription: 'sub_1',
        metadata: { plan: 'business' },
      },
    },
  };
  assert.equal(
    store.recordEvent({ eventId: checkout.id, type: checkout.type }),
    true,
  );
  assert.equal(
    store.recordEvent({ eventId: checkout.id, type: checkout.type }),
    false,
  );
  const applied = applyStripeEvent(store, checkout, { env: {} });
  assert.equal(applied.applied, true);
  assert.equal(store.getAccount('default').plan, 'business');
  assert.equal(store.getAccount('default').stripeCustomerId, 'cus_1');

  const updated = {
    id: 'evt_2',
    type: 'customer.subscription.updated',
    data: {
      object: {
        id: 'sub_1',
        customer: 'cus_1',
        status: 'active',
        metadata: { plan: 'solo', account: 'default' },
      },
    },
  };
  applyStripeEvent(store, updated, { env: {} });
  assert.equal(store.getAccount('default').plan, 'solo');

  const failed = {
    id: 'evt_3',
    type: 'invoice.payment_failed',
    data: { object: { customer: 'cus_1' } },
  };
  applyStripeEvent(store, failed, { env: {} });
  assert.equal(store.getAccount('default').status, 'past_due');

  const deleted = {
    id: 'evt_4',
    type: 'customer.subscription.deleted',
    data: { object: { id: 'sub_1', customer: 'cus_1', status: 'canceled' } },
  };
  applyStripeEvent(store, deleted, { env: {} });
  assert.equal(store.getAccount('default').plan, 'demo');
  assert.equal(store.getAccount('default').status, 'canceled');
  store.close();
});

test('an unknown event is acknowledged without touching the account', () => {
  const store = openBillingStore({ file: ':memory:' });
  store.ensureAccount({ id: 'default', plan: 'solo' });
  const result = applyStripeEvent(store, {
    id: 'evt_x',
    type: 'customer.created',
    data: { object: {} },
  });
  assert.equal(result.applied, false);
  assert.equal(store.getAccount('default').plan, 'solo');
  store.close();
});
