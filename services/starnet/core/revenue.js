/**
 * Revenue, as Stripe actually reports it.
 *
 * The 10,000,000 USD goal is a target, not a number this module can produce.
 * Until a secret key is configured and Stripe answers, the only truthful value
 * is `available: false` with the reason. Returning zero would turn "I cannot
 * see the money" into "there is no money", which is exactly the lie the rest of
 * this project refuses.
 *
 * Only successful, non-refunded charges in the requested currency are summed.
 * A charge in another currency is counted separately and never converted with
 * an invented exchange rate.
 */

export const REVENUE_CURRENCY = 'usd';
export const REVENUE_SOURCE = 'Stripe — charges encaissées';

function money(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

/**
 * @param {{
 *   env?: Record<string, string|undefined>,
 *   fetchImpl?: typeof fetch,
 *   currency?: string,
 *   pageSize?: number,
 *   maxPages?: number,
 *   timeoutMs?: number,
 * }} [options]
 */
export async function readStripeRevenue({
  env = process.env,
  fetchImpl = globalThis.fetch,
  currency = REVENUE_CURRENCY,
  pageSize = 100,
  maxPages = 20,
  timeoutMs = 8_000,
} = {}) {
  const observedAt = new Date().toISOString();
  const key = env.STRIPE_SECRET_KEY;
  if (!key) {
    return {
      available: false,
      currency,
      grossUsd: null,
      charges: null,
      otherCurrencies: null,
      complete: false,
      source: REVENUE_SOURCE,
      observedAt,
      reason: 'STRIPE_SECRET_KEY absent — revenu non mesuré.',
    };
  }

  const limit = Math.max(1, Math.min(Number(pageSize) || 100, 100));
  const pages = Math.max(1, Math.min(Number(maxPages) || 20, 100));
  let startingAfter = null;
  let receipts=0, refunds=0;
  const seen = new Set();
  const accounts = Object.create(null);
  let grossCents = 0;
  let charges = 0;
  let otherCurrencies = 0;
  let hasMore = false;

  try {
    for (let page = 0; page < pages; page += 1) {
      const url = new URL('https://api.stripe.com/v1/charges');
      url.searchParams.set('limit', String(limit));
      if (startingAfter) url.searchParams.set('starting_after', startingAfter);
      const response = await fetchImpl(url, {
        method: 'GET',
        headers: { Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(timeoutMs),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        return {
          available: false,
          currency,
          grossUsd: null,
          charges: null,
          otherCurrencies: null,
          complete: false,
          source: REVENUE_SOURCE,
          observedAt,
          reason: `Stripe a répondu HTTP ${response.status} — revenu non mesuré.`,
        };
      }
      if (!Array.isArray(payload?.data) || typeof payload.has_more !== 'boolean') throw Error('Invalid page');
      const rows = payload.data;
      for (const row of rows) {
        if (String(row?.currency || '').toLowerCase() !== currency) {
          otherCurrencies += 1;
          continue;
        }
        if (row?.paid !== true || row?.status !== 'succeeded') continue;
        if (!row.id || seen.has(row.id)) throw Error('Duplicate or missing charge');
        seen.add(row.id);
        const received=money(row.amount), refunded=money(row.amount_refunded??0);
        if(!Number.isSafeInteger(received)||!Number.isSafeInteger(refunded)||received<0||refunded<0||refunded>received) throw Error('Invalid amount');
        const account=['ATLAS','STN-VENTURES'].includes(row.metadata?.atlas_account)?row.metadata.atlas_account:'unallocated';
        const period=Number.isSafeInteger(row.created)?new Date(row.created*1000).toISOString().slice(0,7):'unknown';
        const bucket=accounts[account+':'+period] ||= {account,period,currency,receivedCents:0,refundedCents:0,netCents:0};
        receipts+=received;refunds+=refunded;
        bucket.receivedCents+=received;bucket.refundedCents+=refunded;bucket.netCents+=received-refunded;
        const amount = Math.max(
          0,
          (money(row.amount) || 0) - (money(row.amount_refunded) || 0),
        );
        grossCents += amount;
        charges += 1;
      }
      startingAfter = rows.at(-1)?.id || null;
      hasMore = payload?.has_more === true;
      if (!hasMore || !startingAfter) break;
    }
    return {
      available: true,
      currency,
      grossUsd: currency==='usd' ? Math.round(grossCents) / 100 : null,
      receivedCents: receipts, refundedCents: refunds, netCents:grossCents,
      breakdown:Object.values(accounts),
      charges,
      otherCurrencies,
      complete: !hasMore,
      source: REVENUE_SOURCE,
      observedAt,
      reason: hasMore
        ? `Lecture arrêtée après ${pages} page(s) : le total est un plancher, pas le total complet.`
        : null,
    };
  } catch {
    return {
      available: false,
      currency,
      grossUsd: null,
      charges: null,
      otherCurrencies: null,
      complete: false,
      source: REVENUE_SOURCE,
      observedAt,
      reason: 'Stripe est injoignable — revenu non mesuré.',
    };
  }
}
