import { createPlaceLayer } from '../../layers/places/index.js';
import { overlayHost } from './overlayHost.js';

/** Wire the Trafford pharmacies layer to the application overlay host. */
export function createApplicationPharmacies() {
  return createPlaceLayer({ overlayHost, theme: 'pharmacies' });
}
