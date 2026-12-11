import { createNucleaireLayer } from '../../layers/nucleaire/index.js';

/** Wire the nucleaire layer for this application. */
export function createApplicationNucleaire(options) {
  return createNucleaireLayer(options);
}
