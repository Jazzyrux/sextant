/**
 * A live source as a layer module the application manager can own.
 *
 * `src/data/lifecycle.js` drives every layer through
 * `init(viewer, { signal })`, `enable`, `disable`, `update(viewer, { signal })`,
 * `getStats()` and `destroy()`. The manager also owns the refresh interval, so
 * this module never arms a timer of its own: a second poll loop would double the
 * request rate against sources that rate-limit.
 *
 * The layer draws its own snapshot: collected features become ground-clamped
 * points in a data source named after the layer, so enabling a live layer shows
 * data on the globe instead of only filling a counter. The presentation rules
 * (colour, drawable features, render bound) live in `./render.mjs`.
 */
import * as Cesium from 'cesium';
import { collectSnapshot } from './adapters.mjs';
import {
  featureDetails,
  featureTitle,
  liveLayerColor,
  liveRenderLimit,
  noteLiveLayerActive,
  plottableFeatures,
} from './render.mjs';

const ICONS = Object.freeze({
  'Géographie de référence': '🗺️',
  'Bâtiments et parcelles': '🏢',
  'Entreprises et établissements': '🏭',
  'Capacités et disponibilités': '🔌',
  'Mobilité terrestre': '🚆',
  'Maritime et ports': '⚓',
  'Aviation et logistique': '✈️',
  'Météo et aléas': '🌩️',
  'Observation terrestre': '🛰️',
  'Énergie et réseaux': '⚡',
  'Immobilier et projets': '🏗️',
  'Emploi et compétences': '👷',
  'Commerce et production': '📦',
  'Économie et échanges': '💱',
  'Événements et contraintes': '🚨',
  'Missions et résultats': '🎯',
});

/**
 * Panel order per family: the layer panel groups rows under the family heading
 * the catalog publishes, so 1 135 live layers arrive sorted instead of in one
 * "Other layers" heap. The numbers sit after the hand-ordered groups (which end
 * at 70) and before the unpositioned bucket (90).
 */
const FAMILY_PANEL_ORDER = Object.freeze({
  'Mobilité terrestre': 10,
  'Maritime et ports': 11,
  'Aviation et logistique': 12,
  'Météo et aléas': 13,
  'Événements et contraintes': 14,
  'Observation terrestre': 15,
  'Énergie et réseaux': 16,
  'Capacités et disponibilités': 17,
});

/** Points are small discs so a dense layer stays readable at world zoom. */
const POINT_PIXELS = 7;

export function createLiveLayer(
  entry,
  { fetchImpl, onSnapshot, onError, now = () => Date.now() } = {},
) {
  if (!entry?.id) throw new TypeError('A live layer requires a registry entry');
  let viewer = null;
  let dataSource = null;
  let enabled = false;
  let snapshot = null;
  let lastUpdate = null;
  let lastError = null;
  let rendered = 0;
  let truncated = false;
  let inFlight = null;
  let counted = false;
  // Entity identity across polls: an unchanged point keeps its entity, so a
  // refresh updates positions instead of rebuilding ground-clamped geometry.
  const painted = new Map();

  const accent = liveLayerColor(entry);

  function clearEntities() {
    if (dataSource) {
      dataSource.entities.suspendEvents();
      for (const id of painted.keys()) dataSource.entities.removeById(id);
      dataSource.entities.resumeEvents();
    }
    painted.clear();
    rendered = 0;
  }

  /**
   * Draw the current snapshot. Called after each successful collection and on
   * enable, so a snapshot collected while disabled still appears when the layer
   * is switched on.
   */
  function paint() {
    if (!dataSource) return;
    const plan = plottableFeatures(snapshot, { limit: liveRenderLimit() });
    truncated = plan.truncated;
    if (!enabled) {
      clearEntities();
      return;
    }
    dataSource.entities.suspendEvents();
    try {
      const seen = new Set();
      for (const point of plan.points) {
        const id = `${entry.id}:${point.key}`;
        seen.add(id);
        const position = Cesium.Cartesian3.fromDegrees(point.lon, point.lat);
        const title = featureTitle(entry, point);
        const details = featureDetails(entry, point);
        const existing = painted.get(id);
        if (existing) {
          existing.position = position;
          existing.gevLabelModel = { title, details, accent };
          continue;
        }
        const entity = dataSource.entities.add({
          id,
          position,
          point: {
            pixelSize: POINT_PIXELS,
            color: Cesium.Color.fromCssColorString(accent),
            outlineColor: Cesium.Color.BLACK.withAlpha(0.8),
            outlineWidth: 1,
            heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
          },
          gevLabelModel: { title, details, accent },
        });
        painted.set(id, entity);
      }
      for (const [id, entity] of painted) {
        if (seen.has(id)) continue;
        dataSource.entities.remove(entity);
        painted.delete(id);
      }
      rendered = painted.size;
    } finally {
      dataSource.entities.resumeEvents();
    }
  }

  async function collect({ signal } = {}) {
    if (inFlight) return inFlight;
    inFlight = (async () => {
      try {
        const result = await collectSnapshot(entry, { fetchImpl, signal });
        snapshot = {
          ...result,
          id: entry.id,
          at: new Date(now()).toISOString(),
        };
        // Epoch ms: the panel's age label subtracts this from Date.now(), and
        // the shared snapshot helpers expect a number, not an ISO string.
        lastUpdate = now();
        lastError = null;
        paint();
        onSnapshot?.(snapshot);
        return true;
      } catch (error) {
        // The layer reports the failure through getStats instead of rejecting:
        // one unreachable feed must not take down the manager's refresh lane.
        lastError = String(error?.message || error);
        onError?.(error);
        return true;
      } finally {
        inFlight = null;
      }
    })();
    return inFlight;
  }

  return {
    id: entry.id,
    name: entry.name,
    icon: ICONS[entry.family] || '🛰️',
    source: entry.name,
    family: entry.family,
    // The panel renders one heading per family; the manager copies both fields
    // into its row so the sort stays stable between repaints.
    panelGroup: entry.family,
    panelGroupOrder: FAMILY_PANEL_ORDER[entry.family] ?? 90,
    protocol: entry.protocol,
    requiresKey: entry.needsKey,
    updateInterval: entry.updateIntervalMs,
    refreshInterval: entry.updateIntervalMs,
    accent,
    dataSourceName: entry.id,

    get enabled() {
      return enabled;
    },

    get viewer() {
      return viewer;
    },

    init(target) {
      if (viewer)
        throw new Error(`Live layer ${entry.id} is already initialized`);
      viewer = target;
      // A headless viewer (scripts, tests) has no data-source collection: the
      // layer still collects and reports stats, it simply has nothing to draw.
      if (typeof viewer?.dataSources?.add !== 'function') return;
      dataSource = new Cesium.CustomDataSource(entry.id);
      dataSource.show = false;
      viewer.dataSources.add(dataSource);
    },

    enable() {
      if (!enabled && !counted) {
        counted = true;
        noteLiveLayerActive(1);
      }
      enabled = true;
      if (dataSource) dataSource.show = true;
      paint();
      return true;
    },

    disable() {
      if (counted) {
        counted = false;
        noteLiveLayerActive(-1);
      }
      enabled = false;
      if (dataSource) dataSource.show = false;
      clearEntities();
      return true;
    },

    /** Manager-driven refresh; a disabled layer performs no request. */
    async update(_viewer, { signal } = {}) {
      if (!enabled) return true;
      return collect({ signal });
    },

    /** Direct snapshot for scripts and tests, independent of visibility. */
    async refresh({ signal } = {}) {
      return collect({ signal });
    },

    getSnapshot() {
      return snapshot;
    },

    get dataSource() {
      return dataSource;
    },

    getStats() {
      return {
        // The row counts what the globe actually shows: a merged snapshot can
        // repeat an id (several JMA reports for one quake), and the panel must
        // not promise more points than were drawn. `features` keeps the raw
        // collected total for diagnostics.
        count: rendered,
        features: snapshot?.features?.length ?? 0,
        rendered,
        truncated,
        lastUpdate,
        lastError,
        source: entry.id,
        protocol: entry.protocol,
        requiresKey: entry.needsKey,
      };
    },

    async destroy() {
      if (counted) {
        counted = false;
        noteLiveLayerActive(-1);
      }
      enabled = false;
      snapshot = null;
      clearEntities();
      if (dataSource) {
        viewer?.dataSources.remove(dataSource, true);
        dataSource = null;
      }
      viewer = null;
      return true;
    },
  };
}
