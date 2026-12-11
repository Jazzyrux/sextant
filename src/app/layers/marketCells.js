import { createMarketCellsLayer } from '../../layers/market/index.js';
import { overlayHost } from './overlayHost.js';

/** Wire the sectorisation layer to the application overlay host. */
export function createApplicationMarketCells() {
  return createMarketCellsLayer({ overlayHost });
}
