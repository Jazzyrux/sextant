import { createCkanLayer } from '../../layers/ckan/index.js';
import { overlayHost } from './overlayHost.js';

/** Wire the CKAN silo points to the application overlay host. */
export function createApplicationCkan() {
  return createCkanLayer({ overlayHost });
}
