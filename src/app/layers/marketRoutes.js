import { createMarketRoutesLayer } from '../../layers/marketRoutes/index.js';
import { overlayHost } from './overlayHost.js';

/** Wire the route-planning layer to the application overlay host. */
export function createApplicationMarketRoutes() {
  return createMarketRoutesLayer({ overlayHost });
}
