import { createSanctionsLayer } from '../../layers/sanctions/index.js';

/** Wire the sanctions layer for this application. */
export function createApplicationSanctions(options) {
  return createSanctionsLayer(options);
}
