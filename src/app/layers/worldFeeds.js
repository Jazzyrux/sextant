import { createWorldFeedsLayer } from '../../layers/worldFeeds/index.js';

/** Wire the catalogue layer for this application. */
export function createApplicationWorldFeeds(options) {
  return createWorldFeedsLayer(options);
}
