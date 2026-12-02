import { createMarketReferenceLayer } from '../../layers/marketReference/index.js';
import { overlayHost } from './overlayHost.js';

/** Wire the population/GDP comparison layer to the application overlay host. */
export function createApplicationMarketReference() {
  return createMarketReferenceLayer({ overlayHost });
}
