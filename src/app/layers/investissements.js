import { createInvestissementsLayer } from '../../layers/investissements/index.js';

/** Wire the investissements layer for this application. */
export function createApplicationInvestissements(options) {
  return createInvestissementsLayer(options);
}
