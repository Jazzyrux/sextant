import { officeSummary } from './offices.js';
import { growthPlan, goalStatus } from './goal.js';
import { readStripeRevenue } from './revenue.js';
import { buildWorldView } from './world.js';

/**
 * StarNet in one call: offices, source, revenue, goal, local model and the
 * world read model. Routes and the UI use this function so they cannot show
 * different numbers for the same thing.
 */

export const STARNET_VERSION = 2;

export async function starNetStatus({
  root = process.cwd(),
  env = process.env,
  fetchImpl = globalThis.fetch,
  revenue = null,
} = {}) {
  const offices = officeSummary({ root });
  const measuredRevenue =
    revenue || (await readStripeRevenue({ env, fetchImpl }));
  const goal = goalStatus({ revenue: measuredRevenue, root });
  const world = buildWorldView({ root, offices, goal, revenue: measuredRevenue });
  const plan = growthPlan({ goal, offices, world });
  return {
    version: STARNET_VERSION,
    service: 'starnet',
    title: 'StarNet',
    asOf: new Date().toISOString(),
    ideology: {
      components: ['God’s Eye View', 'StarNet', 'La source'],
      rule:
        'God’s Eye View montre le monde ; la source le nourrit ; StarNet le fait grandir et rend le revenu mesurable.',
      target: '10 000 000 USD observés, pas promis.',
    },
    offices,
    revenue: measuredRevenue,
    goal,
    world,
    plan,
  };
}

export { OFFICES, officeStatuses, officeSummary } from './offices.js';
export { goalStatus, growthPlan, STARNET_TARGET_USD } from './goal.js';
export { readStripeRevenue } from './revenue.js';
export { answerWorld, buildWorldView } from './world.js';
export {
  armyRoster,
  factionRoster,
  registerDirectory,
  systemInventory,
} from './registry.js';
