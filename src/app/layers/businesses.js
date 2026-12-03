import { createBusinessesLayer } from '../../layers/businesses/index.js';
import { overlayHost } from './overlayHost.js';

/** Wire Business Intelligence labels to the application overlay host. */
export function createApplicationBusinesses() {
  return createBusinessesLayer({ overlayHost });
}
