import { createDeplacementsLayer } from '../../layers/deplacements/index.js';

/** Wire the deplacements layer for this application. */
export function createApplicationDeplacements(options) {
  return createDeplacementsLayer(options);
}
