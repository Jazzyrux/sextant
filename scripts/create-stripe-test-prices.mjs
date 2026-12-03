#!/usr/bin/env node
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { encodeForm } from '../server/billing/stripe.js';
import { CURRENCY, PLANS } from '../server/billing/plans.js';

/**
 * Create (or reuse) the three Stripe test prices for Sextant's paid plans.
 *
 * - Refuses a live key: this script only accepts sk_test_/rk_test_.
 * - Uses lookup keys so running it twice reuses the same prices.
 * - Verifies an existing price's amount/currency/interval before mapping it.
 * - Writes STRIPE_PRICE_* into .env without printing any existing value.
 *
 * The amount is the source of truth in server/billing/plans.js:
 *   Solo 3900 EUR cents, Business 14900, Scale 49000, monthly.
 */

const API = 'https://api.stripe.com/v1';
const TEST_KEY = /^(?:sk|rk)_test_/;
const PRICE_SPECS = Object.freeze(
  [
    { id: 'solo', lookupKey: 'sextant_solo_monthly_test' },
    { id: 'business', lookupKey: 'sextant_business_monthly_test' },
    { id: 'scale', lookupKey: 'sextant_scale_monthly_test' },
  ].map(({ id, lookupKey }) => ({
    id,
    name: PLANS[id].name,
    amount: PLANS[id].priceCents,
    env: PLANS[id].stripePriceEnv,
    lookupKey,
  })),
);

function fail(message) {
  throw new Error(message);
}

async function stripeRequest(
  fetchImpl,
  secretKey,
  route,
  { method = 'POST', body = null, idempotencyKey = null } = {},
) {
  const headers = {
    Authorization: `Bearer ${secretKey}`,
    'Content-Type': 'application/x-www-form-urlencoded',
  };
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
  let response;
  try {
    response = await fetchImpl(`${API}${route}`, {
      method,
      headers,
      body,
      signal: AbortSignal.timeout(20_000),
    });
  } catch (error) {
    fail(
      `Stripe est injoignable (${String(error?.message || error).slice(0, 160)}).`,
    );
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok)
    fail(
      `Stripe HTTP ${response.status}: ${String(
        payload?.error?.message || 'requête refusée',
      ).slice(0, 240)}`,
    );
  return payload;
}

async function findPrice(fetchImpl, secretKey, lookupKey) {
  const query = new URLSearchParams();
  query.append('lookup_keys[]', lookupKey);
  query.append('active', 'true');
  query.append('limit', '1');
  const payload = await stripeRequest(
    fetchImpl,
    secretKey,
    `/prices?${query.toString()}`,
    { method: 'GET' },
  );
  return payload?.data?.[0] || null;
}

function assertExistingPrice(price, spec) {
  if (price.unit_amount !== spec.amount)
    fail(
      `Le prix ${spec.lookupKey} existe avec ${price.unit_amount} centimes au lieu de ${spec.amount}.`,
    );
  if (
    String(price.currency || '').toLowerCase() !== CURRENCY.toLowerCase() ||
    price.recurring?.interval !== 'month'
  )
    fail(
      `Le prix ${spec.lookupKey} n’est pas en ${CURRENCY} mensuel (${price.currency}/${price.recurring?.interval}).`,
    );
  if (!/^price_/.test(String(price.id || '')))
    fail(`Stripe a renvoyé un identifiant de prix inattendu pour ${spec.id}.`);
}

async function createOrReusePrice(fetchImpl, secretKey, spec) {
  const existing = await findPrice(fetchImpl, secretKey, spec.lookupKey);
  if (existing) {
    assertExistingPrice(existing, spec);
    return { ...existing, created: false, plan: spec.id };
  }
  const form = encodeForm({
    product_data: {
      name: `Sextant ${spec.name}`,
      metadata: {
        plan: spec.id,
        source: 'sextant',
        environment: 'test',
      },
    },
    unit_amount: spec.amount,
    currency: CURRENCY.toLowerCase(),
    recurring: { interval: 'month' },
    nickname: `Sextant ${spec.name} — mensuel (test)`,
    lookup_key: spec.lookupKey,
    metadata: {
      plan: spec.id,
      source: 'sextant',
      environment: 'test',
    },
  });
  const price = await stripeRequest(fetchImpl, secretKey, '/prices', {
    body: form.toString(),
    idempotencyKey: `sextant-test-price-${spec.id}-${spec.amount}-v1`,
  });
  assertExistingPrice(price, spec);
  return { ...price, created: true, plan: spec.id };
}

/**
 * Replace or append the three STRIPE_PRICE_* assignments in an env file.
 * Existing contents, comments and unrelated values are preserved.
 */
export function mapPricesToEnv(prices, { envFile = '.env' } = {}) {
  const entries = {};
  for (const spec of PRICE_SPECS) {
    const price = prices[spec.id];
    if (!price?.id?.startsWith('price_'))
      fail(`Prix manquant pour ${spec.id}.`);
    entries[spec.env] = price.id;
  }
  const absolute = path.resolve(envFile);
  const original = existsSync(absolute)
    ? readFileSync(absolute, 'utf8').replace(/\r\n/g, '\n')
    : '';
  const lines = original ? original.split('\n') : [];
  const written = new Set();
  const output = [];
  for (const line of lines) {
    const match = line.match(/^\s*([A-Z][A-Z0-9_]*)\s*=/);
    const key = match?.[1];
    if (!key || !(key in entries)) {
      output.push(line);
      continue;
    }
    if (written.has(key)) continue;
    output.push(`${key}=${entries[key]}`);
    written.add(key);
  }
  for (const [key, value] of Object.entries(entries)) {
    if (!written.has(key)) output.push(`${key}=${value}`);
  }
  const content = `${output.join('\n').replace(/\n*$/, '')}\n`;
  writeFileSync(absolute, content, { mode: 0o600 });
  chmodSync(absolute, 0o600);
  return { envFile: absolute, keys: Object.keys(entries) };
}

export async function createTestPrices({
  secretKey = process.env.STRIPE_SECRET_KEY,
  envFile = process.env.GEV_ENV_FILE || '.env',
  fetchImpl = globalThis.fetch,
  writeEnv = true,
} = {}) {
  if (!secretKey)
    fail(
      'STRIPE_SECRET_KEY absent. Ajoutez une clé de test Stripe dans .env ou dans les secrets du projet.',
    );
  if (!TEST_KEY.test(secretKey))
    fail(
      'STRIPE_SECRET_KEY doit être une clé de test (sk_test_… ou rk_test_…) : aucun prix live ne sera créé.',
    );
  if (typeof fetchImpl !== 'function')
    fail('fetch est indisponible dans ce runtime.');

  const prices = {};
  for (const spec of PRICE_SPECS)
    prices[spec.id] = await createOrReusePrice(fetchImpl, secretKey, spec);
  const mapping = writeEnv ? mapPricesToEnv(prices, { envFile }) : null;
  return {
    mode: 'test',
    prices: Object.fromEntries(
      PRICE_SPECS.map((spec) => [
        spec.id,
        {
          id: prices[spec.id].id,
          amount: spec.amount,
          currency: CURRENCY.toLowerCase(),
          interval: 'month',
          created: prices[spec.id].created,
          env: spec.env,
          lookupKey: spec.lookupKey,
        },
      ]),
    ),
    mapping,
  };
}

async function main() {
  const result = await createTestPrices();
  console.log(JSON.stringify(result, null, 2));
}

if (import.meta.url === `file://${path.resolve(process.argv[1] || '')}`) {
  main().catch((error) => {
    console.error(String(error?.message || error));
    process.exitCode = 1;
  });
}

export { PRICE_SPECS };
