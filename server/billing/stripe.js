import { createHmac, timingSafeEqual } from 'node:crypto';
import { paymentValues } from '../security/connectionVault.js';
import { planByPrice } from './plans.js';

/**
 * Stripe, over plain HTTPS.
 *
 * No SDK: the three calls a subscription product needs are a POST to create a
 * Checkout session, a POST to open the customer portal, and a webhook whose
 * signature is verified with the raw body. Keeping it to `fetch` means the
 * server has no extra dependency and the whole integration is readable here.
 *
 * Production credentials are read from the encrypted admin vault first, then
 * from the environment for existing installations and tests. Nothing secret is
 * ever stored in a row, a log or a browser response.
 */

const API = 'https://api.stripe.com/v1';

function paymentEnvironment(env, stored) {
  if (stored) return { ...env, ...stored };
  // An explicit env object is an isolated test/request context. Only the real
  // process environment reads the local vault, so tests never touch `.gev`.
  return env === process.env ? { ...env, ...paymentValues(process.env) } : env;
}

export function stripeConfig(env = process.env, { stored = null } = {}) {
  const effective = paymentEnvironment(env, stored);
  const secretKey = effective.STRIPE_SECRET_KEY || null;
  return {
    secretKey,
    webhookSecret: effective.STRIPE_WEBHOOK_SECRET || null,
    prices: {
      solo: effective.STRIPE_PRICE_SOLO || null,
      business: effective.STRIPE_PRICE_BUSINESS || null,
      scale: effective.STRIPE_PRICE_SCALE || null,
    },
    appOrigin: (
      effective.GEV_PUBLIC_ORIGIN ||
      effective.APP_ORIGIN ||
      ''
    ).replace(/\/$/, ''),
    configured: Boolean(secretKey),
    webhookConfigured: Boolean(secretKey && effective.STRIPE_WEBHOOK_SECRET),
  };
}

/**
 * A read-only credential check for the admin screen. It calls Stripe's balance
 * endpoint, drains the body, and returns only a status — never the submitted
 * key or an upstream error body.
 */
export async function testStripeConnection({
  secretKey,
  fetchImpl = fetch,
  timeoutMs = 12_000,
} = {}) {
  if (!secretKey)
    return { ok: false, status: 0, detail: 'Clé secrète Stripe absente.' };
  const started = Date.now();
  try {
    const response = await fetchImpl(`${API}/balance`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${secretKey}` },
      signal: AbortSignal.timeout(timeoutMs),
    });
    await response.body?.cancel().catch(() => {});
    return {
      ok: response.ok,
      status: response.status,
      ms: Date.now() - started,
      detail: response.ok
        ? 'Stripe répond avec cette clé.'
        : `Stripe HTTP ${response.status}`,
    };
  } catch {
    return {
      ok: false,
      status: 0,
      ms: Date.now() - started,
      detail: 'Stripe est injoignable ou la clé a expiré.',
    };
  }
}

async function stripeRequest(path, body, { secretKey, method = 'POST' } = {}) {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${secretKey}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body,
    signal: AbortSignal.timeout(20_000),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok)
    throw Object.assign(
      new Error(payload?.error?.message || `Stripe HTTP ${response.status}`),
      {
        code: 'STRIPE_ERROR',
        status: 502,
        stripe: payload?.error || null,
      },
    );
  return payload;
}

/** Form-encode nested Stripe parameters without pulling in a dependency. */
export function encodeForm(value, prefix = '', output = new URLSearchParams()) {
  if (value === undefined || value === null) return output;
  if (typeof value === 'object' && !Array.isArray(value)) {
    for (const [key, child] of Object.entries(value))
      encodeForm(child, prefix ? `${prefix}[${key}]` : key, output);
    return output;
  }
  if (Array.isArray(value)) {
    value.forEach((child, index) =>
      encodeForm(child, `${prefix}[${index}]`, output),
    );
    return output;
  }
  output.append(prefix, String(value));
  return output;
}

export async function createCheckoutSession(
  {
    planId,
    priceId,
    accountId,
    email = null,
    successUrl,
    cancelUrl,
    trialDays = 0,
  },
  { env = process.env } = {},
) {
  const config = stripeConfig(env);
  if (!config.configured)
    throw Object.assign(
      new Error('Stripe n’est pas configuré (STRIPE_SECRET_KEY absent)'),
      {
        code: 'NEEDS_CONFIG',
        status: 409,
        missing: ['STRIPE_SECRET_KEY'],
      },
    );
  if (!priceId)
    throw Object.assign(
      new Error(`Aucun tarif Stripe pour le plan ${planId}`),
      {
        code: 'NEEDS_CONFIG',
        status: 409,
        missing: [
          'STRIPE_PRICE_SOLO',
          'STRIPE_PRICE_BUSINESS',
          'STRIPE_PRICE_SCALE',
        ],
      },
    );
  const form = encodeForm({
    mode: 'subscription',
    line_items: [{ price: priceId, quantity: 1 }],
    client_reference_id: accountId,
    success_url: successUrl,
    cancel_url: cancelUrl,
    allow_promotion_codes: true,
    billing_address_collection: 'auto',
    automatic_tax: { enabled: true },
    subscription_data: {
      metadata: { plan: planId, account: accountId },
      ...(trialDays > 0 ? { trial_period_days: trialDays } : {}),
    },
    ...(email ? { customer_email: email } : {}),
  });
  const session = await stripeRequest('/checkout/sessions', form, config);
  return {
    id: session.id,
    url: session.url,
    mode: session.mode,
    status: session.status,
  };
}

export async function createPortalSession(
  { customerId, returnUrl },
  { env = process.env } = {},
) {
  const config = stripeConfig(env);
  if (!config.configured)
    throw Object.assign(new Error('Stripe n’est pas configuré'), {
      code: 'NEEDS_CONFIG',
      status: 409,
    });
  const session = await stripeRequest(
    '/billing_portal/sessions',
    encodeForm({ customer: customerId, return_url: returnUrl }),
    config,
  );
  return { url: session.url };
}

/**
 * Verify a Stripe webhook signature.
 *
 * Stripe signs `${timestamp}.${rawBody}` with the endpoint secret. The payload is
 * the exact bytes received — re-serialising the JSON would break the signature,
 * which is why the handler reads the raw body before parsing it.
 *
 * @param {{payload: string|Buffer, header: string, secret: string,
 *   toleranceSeconds?: number, now?: number}} input
 */
export function verifyWebhookSignature({
  payload,
  header,
  secret,
  toleranceSeconds = 300,
  now = Date.now(),
}) {
  if (!secret || !header)
    return { ok: false, reason: 'missing-secret-or-header' };
  const parts = String(header)
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .reduce((accumulator, part) => {
      const [key, value] = part.split('=');
      if (!key || !value) return accumulator;
      (accumulator[key] ||= []).push(value);
      return accumulator;
    }, {});
  const timestamp = Number(parts.t?.[0]);
  if (!Number.isFinite(timestamp))
    return { ok: false, reason: 'missing-timestamp' };
  if (Math.abs(now / 1000 - timestamp) > toleranceSeconds)
    return { ok: false, reason: 'timestamp-out-of-tolerance' };
  const expected = createHmac('sha256', secret)
    .update(
      `${timestamp}.${Buffer.isBuffer(payload) ? payload.toString('utf8') : payload}`,
    )
    .digest('hex');
  const provided = parts.v1 || [];
  const match = provided.some((signature) => {
    if (signature.length !== expected.length) return false;
    try {
      return timingSafeEqual(
        Buffer.from(signature, 'utf8'),
        Buffer.from(expected, 'utf8'),
      );
    } catch {
      return false;
    }
  });
  return match
    ? { ok: true, reason: null, timestamp }
    : { ok: false, reason: 'signature-mismatch' };
}

/** The plan a subscription event refers to, from its metadata or its price. */
export function planFromSubscription(subscription, env = process.env) {
  const metaPlan = subscription?.metadata?.plan;
  if (metaPlan) return metaPlan;
  const prices = (subscription?.items?.data || [])
    .map((item) => item.price?.id)
    .filter(Boolean);
  const configured = stripeConfig(env).prices;
  for (const [planId, price] of Object.entries(configured)) {
    if (price && prices.includes(price)) return planId;
  }
  // Keep supporting plans read from an explicit environment (older setup).
  for (const price of prices) {
    const plan = planByPrice(price, env);
    if (plan) return plan.id;
  }
  return null;
}

/**
 * Apply one Stripe event to the local account. Returns what changed, so the
 * caller can log it; unknown event types are acknowledged and ignored.
 */
export function applyStripeEvent(store, event, { env = process.env } = {}) {
  const type = event?.type || 'unknown';
  const object = event?.data?.object || {};
  if (type === 'checkout.session.completed') {
    const accountId =
      object.client_reference_id || object.metadata?.account || 'default';
    const planId =
      object.metadata?.plan ||
      planFromSubscription(object.subscription, env) ||
      null;
    if (!planId) return { applied: false, reason: 'no-plan' };
    store.setPlan(accountId, {
      plan: planId,
      status: 'active',
      stripeCustomerId: object.customer || null,
      stripeSubscriptionId: object.subscription || null,
    });
    return {
      applied: true,
      account: accountId,
      plan: planId,
      status: 'active',
    };
  }
  if (
    type === 'customer.subscription.updated' ||
    type === 'customer.subscription.deleted'
  ) {
    const account =
      object.metadata?.account ||
      store.accountByCustomer(object.customer)?.id ||
      'default';
    const planId = planFromSubscription(object, env) || 'demo';
    const status =
      type === 'customer.subscription.deleted'
        ? 'canceled'
        : object.status === 'active' || object.status === 'trialing'
          ? object.status
          : 'past_due';
    store.setPlan(account, {
      plan: type === 'customer.subscription.deleted' ? 'demo' : planId,
      status,
      stripeCustomerId: object.customer || null,
      stripeSubscriptionId: object.id || null,
    });
    return { applied: true, account, plan: planId, status };
  }
  if (type === 'invoice.payment_failed') {
    const account = store.accountByCustomer(object.customer)?.id || 'default';
    const current = store.getAccount(account);
    store.setPlan(account, {
      plan: current?.plan || 'demo',
      status: 'past_due',
    });
    return { applied: true, account, status: 'past_due' };
  }
  return { applied: false, reason: `ignored:${type}` };
}
