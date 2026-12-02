import { createCompaniesWorldLayer } from '../../layers/companiesWorld/index.js';

/** Wire the hub's world companies layer into the application catalog. */
export function createApplicationCompaniesWorld() {
  return createCompaniesWorldLayer();
}
