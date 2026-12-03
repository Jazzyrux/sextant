import { createPlaceLayer } from '../../layers/places/index.js';
import { overlayHost } from './overlayHost.js';

/** Wire the Trafford libraries layer to the application overlay host. */
export function createApplicationLibraries() {
  return createPlaceLayer({ overlayHost, theme: 'libraries' });
}
