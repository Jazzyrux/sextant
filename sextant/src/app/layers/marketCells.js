import { createMarketCellsLayer } from '../../layers/marketCells/index.js';
import { overlayHost } from './overlayHost.js';

/** Wire the sectorisation layer to the application overlay host. */
export function createApplicationMarketCells() {
  return createMarketCellsLayer({ overlayHost });
}
