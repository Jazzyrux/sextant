// The layer manager entry.
//
// The lifecycle lives in `./lifecycle.js`; the panel that used to be built here
// belonged to the deleted document, so this module no longer constructs it.
import { LayerLifecycle } from './lifecycle.js';

export { layerFeedState } from './feedState.js';

/** The application layer lifecycle, without the deleted toggle panel. */
export class DataLayerManager extends LayerLifecycle {
  constructor(viewer, options) {
    super(viewer, { visibilityTarget: globalThis.document, ...options });
  }
}
