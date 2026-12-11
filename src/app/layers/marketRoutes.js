import { createMarketRoutesLayer } from '../../layers/market/index.js';
import { overlayHost } from './overlayHost.js';

/** Wire the route-planning layer to the application overlay host. */
export function createApplicationMarketRoutes() {
  return createMarketRoutesLayer({ overlayHost });
}
