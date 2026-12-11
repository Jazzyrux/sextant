import { createPannesLayer } from '../../layers/pannes/index.js';

/** Wire the pannes layer for this application. */
export function createApplicationPannes(options) {
  return createPannesLayer(options);
}
