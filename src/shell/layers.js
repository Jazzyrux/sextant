// The Couches surface: the application's own layer lifecycle, not a switchboard.
//
// The catalog is built by `createStandaloneCatalog`, the same composition the
// Node server runs: every row below is a layer module the runtime constructed,
// its name and source come from the module itself, and its switch calls
// `DataLayerManager.setEnabled`, which runs that layer's own enable()/disable()
// against the Cesium viewer. Nothing here keeps a parallel "on" state: the
// sheet reads `isEnabled()` after the lifecycle settles.
//
// Only layers whose data this edition really carries are exposed: the business
// snapshot shipped with the bundle, the local GeoJSON infrastructure and the
// bundled Bhote Koshi event. A layer that reads a server route stays out,
// because a static origin has no server to answer it.
//
// This module is loaded after the scene is ready (see map.js), so the catalog's
// weight never delays the first paint of the globe.
import {
  bindLayerToggle,
  failLayers,
  layerRows,
  layersError,
  layersStatus,
} from './layerState.js';
import { DataLayerManager } from '../data/manager.js';
import { createApplicationCatalogFromDefaults } from '../app/catalogComposition.js';

let manager = null;
let availability = () => null;
/** Layers whose source did not answer in time; the sheet stops saying “busy”. */
const stuck = new Set();

/** Re-read the manager: the module owns the state, this only mirrors it. */
function refresh() {
  if (!manager) return;
  // Every layer this build registered, in catalog order. A layer whose data
  // source is not configured here is left out rather than shown as a switch
  // that cannot do anything: the sheet lists what the map can really draw.
  layerRows.value = manager
    .getAll()
    .filter((entry) => availability(entry.id)?.available !== false)
    .map((entry) => ({
      id: entry.id,
      label: entry.name || entry.id,
      source: entry.source || '',
      icon: entry.icon || '▣',
      on: manager.isEnabled(entry.id),
      busy:
        !stuck.has(entry.id) &&
        (entry.lifecycleState === 'enabling' ||
          entry.lifecycleState === 'disabling'),
    }));
}

/** Drive the real lifecycle. The sheet calls this; the map follows. */
export function toggleLayer(id, enabled) {
  if (!manager) {
    layersError.value = 'Couches non initialisées';
    return;
  }
  // A source that never answers must not freeze the switch: the sheet reports
  // the delay, and the layer's own activity still refreshes it if it lands.
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(new Error('source indisponible : délai dépassé')),
      45000,
    );
  });
  Promise.race([manager.setEnabled(id, enabled), deadline])
    .catch((failure) => {
      layersError.value = failure?.message || String(failure);
      stuck.add(id);
    })
    .finally(() => {
      clearTimeout(timer);
      // A heavy catalogue can land after the deadline: the switch is the truth,
      // so a layer that finally came up must not keep the delay message.
      if (manager.isEnabled(id) === enabled) {
        stuck.delete(id);
        if (layersError.value) layersError.value = '';
      }
      refresh();
    });
}

/**
 * Build the catalog and register it once. Runs after the scene is ready so the
 * globe paints first; a failure is reported in the sheet, never hidden.
 */
export function mountLayerControls({
  viewer,
  mapStackController,
  surface,
  signal,
  defer,
} = {}) {
  if (layersStatus.value === 'ready' || layersStatus.value === 'loading')
    return manager;
  layersStatus.value = 'loading';
  try {
    const catalog = createApplicationCatalogFromDefaults({ surface, signal });
    availability = catalog.getSourceAvailability;
    manager = new DataLayerManager(viewer, {
      getSourceAvailability: availability,
    });
    // The registration order is the application's (see the former data phase):
    // register every module, hand it the manager and the map stack, then seal
    // the registry so state restoration cannot see a partial catalog.
    for (const layer of catalog.layers) manager.register(layer);
    for (const layer of catalog.layers) layer.attachDataManager?.(manager);
    for (const layer of catalog.layers)
      layer.attachMapStackController?.(mapStackController);
    manager.finalizeRegistrations(catalog.metadata);
    manager.subscribeActivity(() => refresh());
    defer?.(() => manager.destroyAll());
    refresh();
    bindLayerToggle(toggleLayer);
    layersStatus.value = 'ready';
  } catch (failure) {
    failLayers(failure);
  }
  return manager;
}
