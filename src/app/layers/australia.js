import { createAustraliaLayers } from '../../layers/australia/index.js';
import { overlayHost } from './overlayHost.js';

/** Wire the four Australia register layers to the application overlay host. */
export function createApplicationAustralia() {
  return createAustraliaLayers({ overlayHost });
}
