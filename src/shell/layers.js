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
  bindLayerPlayback,
  bindLayerScale,
  bindLayerToggle,
  failLayers,
  layerRows,
  layersError,
  layersStatus,
} from './layerState.js';
import { DataLayerManager } from '../data/manager.js';
import { LEVEL_LABELS } from '../data/resolutionLadder.mjs';
import { createApplicationCatalogFromDefaults } from '../app/catalogComposition.js';

let manager = null;
let availability = () => null;
/** Layers whose source did not answer in time; the sheet stops saying “busy”. */
const stuck = new Set();

/**
 * A layer's legend rows, when it publishes one (Macro and PIB do, at the
 * country level). A layer whose stats throw must not break the sheet: no
 * legend is a valid answer, a crashing row is not.
 */
function legendOf(entry) {
  // `getStats()` walks the layer's points and would be too heavy for the whole
  // catalog on every activity event: layers that publish a legend expose the
  // cheap accessor, and every other layer answers nothing. A layer that is off
  // shows no legend: the classes describe a rendering that is not on screen.
  if (!manager || !manager.isEnabled(entry.id)) return null;
  try {
    // `getAll()` ne transporte pas de méthodes : la légende se demande au
    // manager, qui la lit sur la couche (voir `DataLayerManager.getLegendRows`).
    const rows = manager.getLegendRows?.(entry.id);
    return Array.isArray(rows) && rows.length ? rows.slice(0, 8) : null;
  } catch {
    return null;
  }
}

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
      legend: legendOf(entry),
      levelLabel: levelOf(entry),
      status: statusOf(entry),
      playback: playbackOf(entry),
      scale: scaleOf(entry),
      on: manager.isEnabled(entry.id),
      busy:
        !stuck.has(entry.id) &&
        (entry.lifecycleState === 'enabling' ||
          entry.lifecycleState === 'disabling'),
    }));
}

/**
 * La maille affichée par une couche à échelle, nommée pour la feuille.
 *
 * Une couche qui ne publie pas d'échelle n'affiche rien : mieux vaut pas de
 * mention qu'une mention fausse.
 */
/**
 * Le statut qu'une couche publie (`absence`, `erreur`) et sa raison, nommée.
 * Une couche qui affiche quelque chose n'encombre pas sa ligne.
 */
function statusOf(entry) {
  if (!manager || !manager.isEnabled(entry.id)) return null;
  try {
    const status = manager.getStatus?.(entry.id) ?? null;
    if (!status || status.state === 'off') return null;
    if (status.state === 'visible') {
      const label = 'Rendu';
      return status.reason ? `${label} · ${status.reason}` : label;
    }
    if (status.state === 'idle') return null;
    const label = status.state === 'absent' ? 'Absent' : 'Erreur';
    return status.reason ? `${label} · ${status.reason}` : label;
  } catch {
    return null;
  }
}

/** L'état de lecture d'une couche animée, pour le bouton de la ligne. */
function playbackOf(entry) {
  if (!manager || !manager.isEnabled(entry.id)) return null;
  try {
    const state = manager.getPlayback?.(entry.id) ?? null;
    if (!state || !(state.frames > 1)) return null;
    return { playing: Boolean(state.playing), frames: state.frames };
  } catch {
    return null;
  }
}

/** Lecture/pause depuis la feuille, puis relecture du statut. */
function setLayerPlayback(id) {
  manager?.togglePlayback?.(id);
  refresh();
}

/** L'échelle publiée par la couche, pour le sélecteur de maille. */
function scaleOf(entry) {
  if (!manager || !manager.isEnabled(entry.id)) return null;
  try {
    const scale = manager.getScale?.(entry.id) ?? null;
    if (!scale) return null;
    return {
      level: scale.level,
      manual: scale.manual ?? '',
      cells: Number(scale.cells) || 0,
    };
  } catch {
    return null;
  }
}

function levelOf(entry) {
  if (!manager || !manager.isEnabled(entry.id)) return null;
  try {
    const scale = manager.getScale?.(entry.id) ?? null;
    const level = scale?.level ?? manager.getLevel?.(entry.id) ?? null;
    if (!level) return null;
    const label = LEVEL_LABELS[level] || level;
    const zoom = Number(scale?.zoom);
    if (!Number.isFinite(zoom)) return label;
    const span = Number(scale?.span);
    const origin =
      scale?.source === 'screen' ? 'écran' : (scale?.source ?? '—');
    const measured = Number.isFinite(span)
      ? ` · ${origin} ${span < 10 ? span.toFixed(1) : Math.round(span)}°`
      : ` · ${origin}`;
    return `${label} · zoom ${zoom.toFixed(1)}${measured}`;
  } catch {
    return null;
  }
}

/**
 * Une légende arrive avec les données, pas avec le clic.
 *
 * Macro et PIB ne posent aucun point à la maille pays : elles peignent des
 * territoires, donc le manager n'émet aucune activité et la feuille ne se
 * relisait jamais. On relit la feuille après l'arrivée attendue des données.
 */
function refreshLegendLater(id) {
  if (!manager || typeof manager.getLegendRows !== 'function') return;
  for (const delay of [1500, 4500, 12000]) setTimeout(() => refresh(), delay);
}

/**
 * Impose une maille à une couche à échelle.
 *
 * Le zoom automatique reste le chemin normal ; ce sélecteur existe pour que
 * le changement de maille reste possible quand aucune mesure de caméra ne
 * répond (vue particulière, globe absent), et pour le prouver à la main.
 * `''` rend la main au zoom.
 */
export function setLayerScale(id, level) {
  if (!manager) return;
  manager.setScale?.(id, level || null);
  refresh();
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
      if (enabled) refreshLegendLater(id);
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
    // La maille change au zoom, pas au clic : la feuille la relit et ne se
    // repeint que lorsque l'une d'elles a bougé.
    let scaleStamp = '';
    setInterval(() => {
      const next = manager
        .getAll()
        .map((entry) => {
          const status = manager.getStatus?.(entry.id);
          const playback = manager.getPlayback?.(entry.id);
          return `${entry.id}:${manager.getLevel?.(entry.id) ?? ''}:${manager.getScale?.(entry.id)?.zoom ?? ''}:${status?.state ?? ''}:${status?.reason ?? ''}:${playback?.playing ? 'play' : ''}`;
        })
        .join('|');
      if (next !== scaleStamp) {
        scaleStamp = next;
        refresh();
      }
    }, 1500);
    defer?.(() => manager.destroyAll());
    refresh();
    bindLayerToggle(toggleLayer);
    bindLayerScale(setLayerScale);
    bindLayerPlayback(setLayerPlayback);
    layersStatus.value = 'ready';
  } catch (failure) {
    failLayers(failure);
  }
  return manager;
}
