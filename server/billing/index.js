import { checkQuota, snapshot } from './entitlements.js';
import { planCatalog, planFor } from './plans.js';
import { openBillingStore } from './store.js';

/**
 * Billing for this process: the account, its plan, its usage and the guards the
 * metered routes call.
 *
 * Enforcement is a switch, not a default. A self-hosted owner running the demo
 * for themselves must not be blocked by quotas they never bought; a hosted
 * deployment sets `GEV_BILLING_ENFORCE=1` and the same calls start returning
 * 402 with the plan that would lift the limit. Usage is recorded either way, so
 * the numbers on the billing page are the numbers the guards use.
 */

export function createBilling({
  env = process.env,
  getStorage = () => ({}),
} = {}) {
  const store = openBillingStore({ file: env.GEV_BILLING_DB });
  const accountId = env.GEV_ACCOUNT_ID || 'default';
  // The owner's instance: all plans unlocked, no metering wall. It is opt-in, so
  // a demo deployment still shows the demo's quotas unless it asks for this.
  const ownerAccess = env.GEV_OWNER_ACCESS === '1';
  const planIdOf = (current) =>
    ownerAccess ? 'owner' : current?.plan || 'demo';

  function account() {
    return store.ensureAccount({
      id: accountId,
      email: env.GEV_ACCOUNT_EMAIL || null,
      name: env.GEV_ACCOUNT_NAME || null,
      plan: env.GEV_PLAN || 'demo',
    });
  }

  function status() {
    const current = account();
    const planId = planIdOf(current);
    const plan = planFor(planId);
    let usage = {};
    try {
      usage = store.usageThisPeriod(accountId);
    } catch {
      usage = {};
    }
    let storage = {};
    try {
      storage = getStorage();
    } catch {
      storage = {};
    }
    return {
      account: current,
      plan: { ...plan, limits: plan.limits },
      ...snapshot({ planId, usage, storage }),
      storage,
      owner: ownerAccess,
      enforce: env.GEV_BILLING_ENFORCE === '1',
      plans: planCatalog(),
    };
  }

  function guard(metric, quantity = 1) {
    const current = account();
    const planId = planIdOf(current);
    let usage = {};
    let storage = {};
    try {
      usage = store.usageThisPeriod(accountId);
      storage = getStorage();
    } catch {
      // A failed measurement must not block a subscriber: report 0 and continue.
    }
    const verdict = checkQuota({ planId, usage, storage, metric, quantity });
    return { ...verdict, planId, enforce: env.GEV_BILLING_ENFORCE === '1' };
  }

  return {
    store,
    account,
    status,
    guard,
    /** Record usage, whatever the enforcement mode. */
    charge(metric, quantity = 1, meta = null) {
      return store.record(accountId, metric, quantity, meta);
    },
    /** The guard the metered routes call: charge first, refuse if over quota. */
    meter(metric, quantity = 1, meta = null) {
      const verdict = guard(metric, quantity);
      if (!verdict.ok && verdict.enforce) {
        const error = new Error(verdict.reason);
        error.code = 'QUOTA_EXCEEDED';
        error.status = 402;
        error.quota = verdict;
        throw error;
      }
      store.record(accountId, metric, quantity, meta);
      return verdict;
    },
    close() {
      store.close();
    },
  };
}
