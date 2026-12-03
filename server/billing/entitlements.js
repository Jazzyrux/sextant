import { PLANS, PLAN_ORDER, METRICS, planFor } from './plans.js';

/**
 * Quota arithmetic, kept pure so it can be tested without a database.
 *
 * Two kinds of metered value:
 *  - consumption (`queries`, `studies`, `aiCalls`): counted per billing period,
 *    reset by the period, never cumulative;
 *  - stock (`companies`, `sources`, `seats`): the current size, measured live
 *    from the book, not summed from events.
 *
 * A `null` limit is fair use: allowed, and reported as such rather than as
 * "unlimited" so the page never promises something the contract does not.
 */

const CONSUMPTION = new Set(['queries', 'studies', 'aiCalls']);
const STOCK = new Set(['companies', 'sources', 'seats']);

export function usageOf({ usage = {}, storage = {} }, metric) {
  if (CONSUMPTION.has(metric)) return Number(usage[metric]) || 0;
  if (STOCK.has(metric)) return Number(storage[metric]) || 0;
  return 0;
}

export function snapshot({ planId = 'demo', usage = {}, storage = {} }) {
  const plan = planFor(planId);
  const metrics = {};
  for (const metric of Object.keys(METRICS)) {
    const limit = plan.limits[metric];
    const used = usageOf({ usage, storage }, metric);
    metrics[metric] = {
      metric,
      label: METRICS[metric].label,
      unit: METRICS[metric].unit,
      used,
      limit,
      fairUse: limit === null,
      remaining: limit === null ? null : Math.max(0, limit - used),
      percent: limit ? Math.min(1, used / limit) : null,
      period: CONSUMPTION.has(metric) ? 'month' : 'current',
    };
  }
  return {
    plan: {
      id: plan.id,
      name: plan.name,
      priceCents: plan.priceCents,
      interval: plan.interval,
      cta: plan.cta,
    },
    metrics,
    models: plan.ai.models,
  };
}

/**
 * @returns {{ok: boolean, metric: string, used: number, limit: number|null,
 *   remaining: number|null, fairUse: boolean, upgrade: string|null, reason: string|null}}
 */
export function checkQuota({
  planId = 'demo',
  usage = {},
  storage = {},
  metric,
  quantity = 1,
}) {
  if (!METRICS[metric])
    throw Object.assign(new Error(`Métrique inconnue: ${metric}`), {
      code: 'BAD_METRIC',
    });
  const plan = planFor(planId);
  const limit = plan.limits[metric];
  const used = usageOf({ usage, storage }, metric);
  if (limit === null)
    return {
      ok: true,
      metric,
      used,
      limit: null,
      remaining: null,
      fairUse: true,
      upgrade: null,
      reason: null,
    };
  const ok = used + quantity <= limit;
  const upgrade = ok
    ? null
    : PLAN_ORDER.filter((id) => {
        const candidate = PLANS[id];
        return (
          candidate.limits[metric] === null ||
          candidate.limits[metric] > used + quantity
        );
      })[0] || null;
  return {
    ok,
    metric,
    used,
    limit,
    remaining: Math.max(0, limit - used),
    fairUse: false,
    upgrade,
    reason: ok
      ? null
      : `Quota « ${METRICS[metric].label} » atteint pour le plan ${plan.name} : ${used}/${limit} ce mois-ci.`,
  };
}

/** A model is usable only when the plan lists it. */
export function checkModel({ planId = 'demo', model, freeModel = null }) {
  const plan = planFor(planId);
  // The self-hosted model costs the operator nothing, so every plan includes it.
  // Hosted models stay gated: that is what the plan actually sells.
  if (freeModel && model && model === freeModel)
    return { ok: true, reason: null, upgrade: null, free: true };
  if (!plan.ai.models.length)
    return {
      ok: false,
      reason: `Le plan ${plan.name} n’inclut pas de modèle IA.`,
      upgrade: PLAN_ORDER.find((id) => PLANS[id].ai.models.length > 0) || null,
    };
  if (!plan.ai.models.includes(model))
    return {
      ok: false,
      reason: `Le modèle ${model} n’est pas inclus dans le plan ${plan.name}.`,
      upgrade:
        PLAN_ORDER.find((id) => PLANS[id].ai.models.includes(model)) || null,
    };
  return { ok: true, reason: null, upgrade: null };
}

/** Token budget for the period, independent from the call count. */
export function checkTokens({ planId = 'demo', usedTokens = 0, tokens = 0 }) {
  const plan = planFor(planId);
  const budget = plan.ai.monthlyTokens;
  if (budget === null)
    return { ok: true, budget: null, used: usedTokens, remaining: null };
  return {
    ok: usedTokens + tokens <= budget,
    budget,
    used: usedTokens,
    remaining: Math.max(0, budget - usedTokens),
  };
}
