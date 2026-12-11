import { createSpatioportsLayer } from '../../layers/spatioports/index.js';

/** Wire the spatioports layer for this application. */
export function createApplicationSpatioports(options) {
  return createSpatioportsLayer(options);
}
