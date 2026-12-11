import { createDatacentersLayer } from '../../layers/datacenters/index.js';

/** Wire the datacenters layer for this application. */
export function createApplicationDatacenters(options) {
  return createDatacentersLayer(options);
}
