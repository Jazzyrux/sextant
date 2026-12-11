import { createCyberLayer } from '../../layers/cyber/index.js';

/** Wire the cyber layer for this application. */
export function createApplicationCyber(options) {
  return createCyberLayer(options);
}
