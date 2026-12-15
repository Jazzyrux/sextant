/**
 * The StarNet goal: 10,000,000 USD observed, not 10,000,000 USD promised.
 *
 * The target is persisted so a restart does not reset the mission. Progress is
 * computed only from a measured revenue figure; when Stripe is not configured
 * or does not answer, `progress` and `remainingUsd` are null and the status is
 * `unmeasured`. StarNet keeps working, but it does not pretend to know how far
 * it is.
 */

import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { readJson } from '../../shared/readers.js';

export const STARNET_GOAL_VERSION = 1;
export const STARNET_TARGET_USD = 10_000_000;
export const STARNET_GOAL_FILE = '.gev/starnet/goal.json';

export function goalPath(root = process.cwd()) {
  return resolve(root, process.env.GEV_STARNET_GOAL || STARNET_GOAL_FILE);
}

/** Create the goal file once; an existing target is never overwritten. */
export function ensureGoal({ root = process.cwd(), targetUsd = STARNET_TARGET_USD } = {}) {
  const file = goalPath(root);
  const existing = readJson(file, null);
  if (existing?.version === STARNET_GOAL_VERSION) return existing;
  const goal = {
    version: STARNET_GOAL_VERSION,
    id: 'starnet-10m',
    label: 'Générer 10 000 000 USD avec StarNet',
    targetUsd: Number(targetUsd) || STARNET_TARGET_USD,
    createdAt: new Date().toISOString(),
    currency: 'USD',
    measurement: 'Stripe — charges encaissées',
    rule: 'Le revenu observé est la somme des charges Stripe réussies et non remboursées ; une cible n’est jamais un résultat.',
  };
  mkdirSync(dirname(file), { recursive: true });
  try {
    // The existence check above is the guard: another process may have created
    // the goal between the read and this write, and its target wins.
    if (!existsSync(file)) writeFileSync(file, `${JSON.stringify(goal, null, 2)}\n`);
  } catch {
    // A read-only state directory leaves the in-memory goal usable.
  }
  return goal;
}

/**
 * @param {{revenue?: object, root?: string, targetUsd?: number}} [options]
 */
export function goalStatus({
  revenue = null,
  root = process.cwd(),
  targetUsd = STARNET_TARGET_USD,
} = {}) {
  const goal = ensureGoal({ root, targetUsd });
  const target = Number(goal.targetUsd) || STARNET_TARGET_USD;
  const measured = revenue?.available === true && revenue.complete !== false &&
    !revenue.otherCurrencies && (revenue.currency ?? 'usd')==='usd' &&
    Number.isFinite(revenue.grossUsd) && revenue.grossUsd>=0;
  const observed = measured ? Number(revenue.grossUsd) : null;
  const remaining = measured ? Math.max(0, target - observed) : null;
  const progress = measured ? Math.min(1, observed / target) : null;
  const reached = measured && observed >= target;
  const status = !measured ? 'unmeasured' : reached ? 'reached' : 'active';
  return {
    ...goal,
    targetUsd: target,
    observedUsd: observed,
    remainingUsd: remaining,
    progress,
    reached,
    status,
    continuation: reached ? 'stopped' : 'active',
    observedAt: revenue?.observedAt || null,
    source: revenue?.source || goal.measurement,
    reason:
      status === 'unmeasured'
        ? revenue?.reason || (revenue?.otherCurrencies ? 'Devises non consolidées.' : 'Aucune mesure de revenu disponible.')
        : reached
          ? 'La cible est atteinte : StarNet peut s’arrêter.'
          : 'La cible n’est pas atteinte : StarNet continue.',
    note:
      `Cible configurée : ${target} USD. Progression indisponible si la lecture est partielle ou multidevise.`,
  };
}

/** What the goal needs next, computed from measured gaps rather than guesses. */
export function growthPlan({ goal, offices, world } = {}) {
  if (goal?.reached) return { state: 'reached', actions: [] };
  const actions = [];
  if (goal?.status === 'unmeasured') {
    actions.push({
      office: 'analytics',
      label: 'Brancher la mesure du revenu',
      reason: goal.reason,
    });
  }
  for (const office of offices?.items || []) {
    if (!office.staffed) {
      actions.push({
        office: office.id,
        label: `Staffer le ${office.label.toLowerCase()}`,
        reason: office.note || 'Bureau déclaré sans agent.',
      });
    }
  }
  if (world?.source?.lastError) {
    actions.push({
      office: 'source',
      label: 'Réparer la source',
      reason: world.source.lastError,
    });
  }
  if (
    Number.isFinite(world?.globe?.countries) &&
    Number.isFinite(world?.acquisition?.countries) &&
    world.acquisition.countries < world.globe.countries
  ) {
    actions.push({
      office: 'acquisition',
      label: 'Étendre la couverture pays',
      reason: `${world.acquisition.countries} pays avec unité pour ${world.globe.countries} pays dans le monde.`,
    });
  }
  // One action per office: the screen and the operator should not see the same
  // bureau twice because two different gaps touched it.
  const byOffice = new Map();
  for (const action of actions) {
    const previous = byOffice.get(action.office);
    if (previous) {
      previous.reason = `${previous.reason} · ${action.reason}`;
    } else {
      byOffice.set(action.office, { ...action });
    }
  }
  return { state: 'active', actions: [...byOffice.values()].slice(0, 8) };
}
