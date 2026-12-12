/**
 * The commercial offer's data.
 *
 * Every number comes from `/api/billing/plans`, which reads the same table the
 * product enforces (`server/billing/plans.js`): prices, quotas and features
 * cannot drift from what Sextant actually applies.
 */

export type PlanOffre = {
  id: string;
  name: string;
  tagline?: string;
  priceCents: number | null;
  currency?: string;
  interval?: string;
  limits?: Record<string, number | null>;
  features?: string[];
  missing?: string[];
  cta?: string;
};

/** One row per quota: its key in `limits`, then its singular and plural words. */
export const LIMITES: ReadonlyArray<readonly [string, string, string]> = [
  ['companies', 'fiches', 'fiches'],
  ['queries', 'questions', 'questions'],
  ['studies', 'études', 'études'],
  ['aiCalls', 'appels IA', 'appels IA'],
  ['sources', 'source', 'sources'],
  ['seats', 'siège', 'sièges'],
];

const CONTACT = 'contact@sextant.app';
const NOMBRES = new Intl.NumberFormat('fr-FR');

/** The plan's price, or the words that stand for one. */
export function prix(plan: PlanOffre): string {
  if (plan.priceCents === null) return 'Sur devis';
  if (plan.priceCents === 0) return 'Gratuit';
  return new Intl.NumberFormat('fr-FR', {
    style: 'currency',
    currency: plan.currency || 'EUR',
    maximumFractionDigits: 0,
  }).format(plan.priceCents / 100);
}

/** The billing period after the price, empty when there is no price to bill. */
export function periode(plan: PlanOffre): string {
  if (plan.priceCents === null || plan.priceCents === 0) return '';
  return plan.interval === 'year' ? ' / an' : ' / mois';
}

/** One quota line: "50 fiches", "500 appels IA", "illimité (sièges)". */
export function ligneLimite(
  plan: PlanOffre,
  [key, one, many]: readonly [string, string, string],
): string {
  const value = plan.limits?.[key];
  if (value === null) return `illimité (${many})`;
  if (key === 'aiCalls' && value === 0) return 'sans modèle IA';
  return `${NOMBRES.format(value ?? 0)} ${value !== undefined && value > 1 ? many : one}`;
}

/** The plan's call to action address, with the plan's name in the subject. */
export function courriel(plan: PlanOffre): string {
  return `mailto:${CONTACT}?subject=${encodeURIComponent(`Sextant — ${plan.name}`)}`;
}

/** Read the offer once. A failed read rejects with the panel's error line. */
export async function chargerOffre(): Promise<PlanOffre[]> {
  const response = await fetch('/api/billing/plans', {
    cache: 'no-store',
    headers: { Accept: 'application/json' },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error(body.error || `HTTP ${response.status}`);
  return Array.isArray(body.plans) ? (body.plans as PlanOffre[]) : [];
}
