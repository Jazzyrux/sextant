import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { METRICS } from './plans.js';

/**
 * Billing persistence: who the account is, which plan it holds, and what it
 * used this period.
 *
 * One row per account, one row per metered event. Nothing here talks to a
 * payment provider: the provider's webhook is what calls `setPlan`, so the
 * database is the single source of truth for what a subscriber may do — and it
 * stays usable when the provider is down.
 */

const SCHEMA = `
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  email TEXT,
  name TEXT,
  plan TEXT NOT NULL DEFAULT 'demo',
  status TEXT NOT NULL DEFAULT 'active',
  period_start INTEGER NOT NULL,
  period_end INTEGER NOT NULL,
  stripe_customer_id TEXT,
  stripe_subscription_id TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS usage (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account TEXT NOT NULL,
  metric TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  at INTEGER NOT NULL,
  meta TEXT
);
CREATE INDEX IF NOT EXISTS usage_by_account_metric ON usage (account, metric, at);
CREATE TABLE IF NOT EXISTS billing_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  provider TEXT NOT NULL,
  event_id TEXT,
  type TEXT NOT NULL,
  account TEXT,
  at INTEGER NOT NULL,
  payload TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS billing_events_id ON billing_events (provider, event_id);
`;

const now = () => Date.now();

/** First day of the current month, UTC, and the first day of the next one. */
export function monthPeriod(at = Date.now()) {
  const date = new Date(at);
  const start = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
  const end = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
  return { start, end };
}

/**
 * @param {{file?: string}} [options] `file` defaults to GEV_BILLING_DB, then
 *   `.gev/billing.sqlite`.
 */
export function openBillingStore({ file } = {}) {
  const requested = file || process.env.GEV_BILLING_DB || '.gev/billing.sqlite';
  const path = requested === ':memory:' ? requested : resolve(requested);
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA busy_timeout = 4000');
  db.exec(SCHEMA);

  const insertAccount = db.prepare(`
    INSERT INTO accounts (id, email, name, plan, status, period_start, period_end, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'active', ?, ?, ?, ?)
    ON CONFLICT (id) DO NOTHING
  `);
  const getAccountStatement = db.prepare('SELECT * FROM accounts WHERE id = ?');
  const updatePlan = db.prepare(`
    UPDATE accounts SET plan = ?, status = ?, stripe_customer_id = COALESCE(?, stripe_customer_id),
      stripe_subscription_id = COALESCE(?, stripe_subscription_id), updated_at = ?
    WHERE id = ?
  `);
  const updatePeriod = db.prepare(
    'UPDATE accounts SET period_start = ?, period_end = ?, updated_at = ? WHERE id = ?',
  );
  const insertUsage = db.prepare(
    'INSERT INTO usage (account, metric, quantity, at, meta) VALUES (?, ?, ?, ?, ?)',
  );
  const usageSince = db.prepare(
    'SELECT metric, SUM(quantity) AS total FROM usage WHERE account = ? AND at >= ? GROUP BY metric',
  );
  const usageAll = db.prepare(
    'SELECT metric, SUM(quantity) AS total FROM usage WHERE account = ? GROUP BY metric',
  );
  const recentUsage = db.prepare(
    'SELECT metric, quantity, at, meta FROM usage WHERE account = ? ORDER BY at DESC LIMIT ?',
  );
  const insertEvent = db.prepare(
    'INSERT INTO billing_events (provider, event_id, type, account, at, payload) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (provider, event_id) DO NOTHING',
  );
  const hasEvent = db.prepare(
    'SELECT 1 AS found FROM billing_events WHERE provider = ? AND event_id = ?',
  );
  const accountByCustomer = db.prepare(
    'SELECT * FROM accounts WHERE stripe_customer_id = ? LIMIT 1',
  );

  const accountRow = (row) =>
    row && {
      id: row.id,
      email: row.email,
      name: row.name,
      plan: row.plan,
      status: row.status,
      periodStart: row.period_start,
      periodEnd: row.period_end,
      stripeCustomerId: row.stripe_customer_id,
      stripeSubscriptionId: row.stripe_subscription_id,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };

  const store = {
    path,
    close() {
      db.close();
    },
    /** Create the account if it is missing, and refresh its period when stale. */
    ensureAccount({
      id = 'default',
      email = null,
      name = null,
      plan = 'demo',
    } = {}) {
      const period = monthPeriod();
      insertAccount.run(
        id,
        email,
        name,
        plan,
        period.start,
        period.end,
        now(),
        now(),
      );
      const account = accountRow(getAccountStatement.get(id));
      if (account && account.periodEnd <= now())
        updatePeriod.run(period.start, period.end, now(), id);
      return accountRow(getAccountStatement.get(id)) || account;
    },
    getAccount(id = 'default') {
      return accountRow(getAccountStatement.get(id));
    },
    accountByCustomer(customerId) {
      return accountRow(accountByCustomer.get(customerId));
    },
    setPlan(
      id,
      {
        plan,
        status = 'active',
        stripeCustomerId = null,
        stripeSubscriptionId = null,
      },
    ) {
      updatePlan.run(
        plan,
        status,
        stripeCustomerId,
        stripeSubscriptionId,
        now(),
        id,
      );
      return accountRow(getAccountStatement.get(id));
    },
    record(id, metric, quantity = 1, meta = null) {
      if (!METRICS[metric])
        throw Object.assign(new Error(`Métrique inconnue: ${metric}`), {
          code: 'BAD_METRIC',
        });
      const amount = Math.max(1, Math.trunc(quantity));
      insertUsage.run(
        id,
        metric,
        amount,
        now(),
        meta ? JSON.stringify(meta).slice(0, 1000) : null,
      );
      return amount;
    },
    usageThisPeriod(id = 'default', at = Date.now()) {
      const account = store.getAccount(id);
      const since = account?.periodStart ?? monthPeriod(at).start;
      const totals = {};
      for (const row of usageSince.all(id, since))
        totals[row.metric] = row.total;
      return totals;
    },
    usageAllTime(id = 'default') {
      const totals = {};
      for (const row of usageAll.all(id)) totals[row.metric] = row.total;
      return totals;
    },
    recentUsage(id = 'default', limit = 20) {
      return recentUsage
        .all(id, Math.max(1, Math.min(200, limit)))
        .map((row) => ({
          metric: row.metric,
          quantity: row.quantity,
          at: row.at,
          meta: row.meta ? JSON.parse(row.meta) : null,
        }));
    },
    /** Idempotent provider events: a retried webhook is stored once. */
    recordEvent({
      provider = 'stripe',
      eventId,
      type,
      account = null,
      payload = null,
    }) {
      if (eventId && hasEvent.get(provider, eventId)) return false;
      insertEvent.run(
        provider,
        eventId || `local-${crypto.randomUUID()}`,
        type,
        account,
        now(),
        payload ? JSON.stringify(payload).slice(0, 4000) : null,
      );
      return true;
    },
  };
  return store;
}
