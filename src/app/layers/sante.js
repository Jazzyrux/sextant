import { createSanteLayer } from '../../layers/sante/index.js';

/** Wire the sante layer for this application. */
export function createApplicationSante(options) {
  return createSanteLayer(options);
}
