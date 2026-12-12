import { createWindFieldLayer } from '../../layers/windField/index.js';

/** Wire the wind-field layer for this application. */
export function createApplicationWindField(options) {
  return createWindFieldLayer(options);
}
