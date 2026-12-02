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
import { liveGlyph, normalizeLiveDisplayMode } from './presentation.mjs';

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

/**
 * Heat mode paints soft radial glows instead of discs. The texture is built
 * once per page and shared by every layer, so switching representations costs
 * no per-point image.
 */
let heatImage = null;

function heatImageDataUrl() {
  if (heatImage !== null) return heatImage || null;
  const document = globalThis.document;
  if (typeof document?.createElement !== 'function') {
    heatImage = '';
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const context = canvas.getContext('2d');
  if (!context) {
    heatImage = '';
    return null;
  }
  const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, 'rgba(255,255,255,0.95)');
  gradient.addColorStop(0.5, 'rgba(255,255,255,0.45)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, 64, 64);
  heatImage = canvas.toDataURL('image/png');
  return heatImage;
}

/** The glow size a heat point paints with, in CSS pixels. */
const HEAT_PIXELS = 34;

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
  let displayMode = 'points';
  // Entity identity across polls: an unchanged point keeps its entity, so a
  // refresh updates positions instead of rebuilding ground-clamped geometry.
  const painted = new Map();

  const accent = liveLayerColor(entry);
  // A mode change swaps the primitive of every point: entities are rebuilt
  // once, then refreshed in place like any other poll.
  let paintedMode = displayMode;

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
    if (paintedMode !== displayMode) {
      clearEntities();
      paintedMode = displayMode;
    }
    const heat = displayMode === 'heat' ? heatImageDataUrl() : null;
    if (displayMode === 'heat' && !heat) {
      // No canvas (headless tests): the glow cannot be built, so the layer
      // keeps drawing its points rather than showing nothing.
      paintedMode = 'points';
    }
    const effectiveMode = displayMode === 'heat' && heat ? 'heat' : 'points';
    const color = Cesium.Color.fromCssColorString(accent);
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
        const entity =
          effectiveMode === 'heat'
            ? dataSource.entities.add({
                id,
                position,
                // Marker read by the app's generic probe, which must not open
                // its own card on top of the live infocard.
                properties: { gevLivePoint: true },
                billboard: {
                  image: heat,
                  color: color.withAlpha(0.36),
                  // A heat blur is a screen-space field: a fixed pixel
                  // radius keeps one station readable over a city and many
                  // stations additive from orbit. A distance curve here made a
                  // single halo cover the viewport at close range.
                  width: HEAT_PIXELS,
                  height: HEAT_PIXELS,
                  disableDepthTestDistance: Number.POSITIVE_INFINITY,
                },
                gevLabelModel: { title, details, accent },
              })
            : dataSource.entities.add({
                id,
                position,
                properties: { gevLivePoint: true },
                point: {
                  pixelSize: POINT_PIXELS,
                  color,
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
    icon: liveGlyph(entry.family),
    source: entry.name,
    family: entry.family,
    region: entry.region || 'Monde',
    cadence: entry.cadence || '',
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

    get displayMode() {
      return displayMode;
    },

    /**
     * Draw this layer as exact points or as a density field. Every live layer
     * exposes the same two representations, so the panel can switch all of
     * them through one control.
     * @param {'points'|'heat'} mode
     * @returns {'points'|'heat'}
     */
    setDisplayMode(mode) {
      const next = normalizeLiveDisplayMode(mode);
      if (next !== displayMode) {
        displayMode = next;
        if (enabled) paint();
      }
      return displayMode;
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
        displayMode,
        unit: 'points',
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
