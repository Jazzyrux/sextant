import { createIndicePaysLayer } from '../../layers/indicePays/index.js';

/** Wire the indice-pays layer for this application. */
export function createApplicationIndicePays(options) {
  return createIndicePaysLayer(options);
}
