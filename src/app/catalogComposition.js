import { createApplicationCatalog } from './constructCatalog.js';
import { createStandaloneLayerSources } from './layerSources.js';
import { createSurfaceServices } from './surfaceServices.js';
import { createApplicationRequestServices } from '../services/requests.js';

/**
 * Create fresh layer instances from the application's default source choices.
 *
 * This is the composition itself, published from the application layer rather
 * than from standalone setup so the shell's Couches surface can build exactly
 * the catalog the Node entry builds: same modules, same sources, same
 * metadata.
 */
export function createApplicationCatalogFromDefaults({
  nepalBoundaryResolver,
  pipelineSources = false,
  sources = {},
  streetLevelProviders,
  signal = new AbortController().signal,
  surface = createSurfaceServices({
    terrainSource: createApplicationRequestServices().terrain,
    signal,
  }),
} = {}) {
  return createApplicationCatalog({
    nepalBoundaryResolver,
    surface,
    sources: createStandaloneLayerSources(sources, { pipelineSources }),
    streetLevelProviders,
    signal,
    vesselOptions: {
      maxRows: import.meta.env?.VITE_AIS_LIVE_MAX_ROWS,
      maxLabels: import.meta.env?.VITE_AIS_LIVE_LABEL_MAX_ROWS,
    },
  });
}
