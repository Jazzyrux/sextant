import { createConflitsLayer } from '../../layers/conflits/index.js';

/** Wire the conflits layer for this application. */
export function createApplicationConflits(options) {
  return createConflitsLayer(options);
}
