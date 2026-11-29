import { createAtlasLayer } from '../../layers/atlas/index.js';
import { ATLAS_LAYERS } from '../../layers/atlas/registry.js';
import { overlayHost } from './overlayHost.js';

/**
 * Wire every global indicator as its own layer. Country datasets are sources
 * behind that indicator; « macro » is a family, not a layer.
 */
export function createApplicationAtlas() {
  return ATLAS_LAYERS.map((config) =>
    createAtlasLayer({ overlayHost, config }),
  );
}
