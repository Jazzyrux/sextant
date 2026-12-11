import { createTechLayer } from '../../layers/tech/index.js';

/** Wire the tech layer for this application. */
export function createApplicationTech(options) {
  return createTechLayer(options);
}
