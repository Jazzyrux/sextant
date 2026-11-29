import { createBilling } from './index.js';

/**
 * Billing for the socle process.
 *
 * The agent business store now lives in `services/starnet`, so the socle's
 * metered model routes must not import it. The plan, quota and account are
 * local; the business counters are simply absent here, and `services/starnet`
 * keeps its own instance with the real storage figures.
 */
let billingInstance = null;

export function businessBilling() {
  billingInstance ??= createBilling({ getStorage: () => ({}) });
  return billingInstance;
}

export function closeBilling() {
  billingInstance?.close();
  billingInstance = null;
}
