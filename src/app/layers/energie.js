import { createEnergieLayer } from '../../layers/energie/index.js';

/** Wire the energie layer for this application. */
export function createApplicationEnergie(options) {
  return createEnergieLayer(options);
}
