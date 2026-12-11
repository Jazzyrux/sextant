import { createMatieresPremieresLayer } from '../../layers/matieresPremieres/index.js';

/** Wire the matieres-premieres layer for this application. */
export function createApplicationMatieresPremieres(options) {
  return createMatieresPremieresLayer(options);
}
