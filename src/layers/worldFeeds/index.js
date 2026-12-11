/**
 * La couche du catalogue worldmonitor repris.
 *
 * One layer, one selection: the panel chooses a catalogue entry, the layer
 * reads `/api/world/read?id=<entry>` and draws the points the source returned.
 * A layer that needs a key, or whose source ships a bundled dataset, draws
 * nothing and says why through `getSourceAvailability`.
 *
 * The count in `getStats()` is the number of points the source returned at the
 * last read. It is never a placeholder.
 */
import * as Cesium from 'cesium';
import { msg } from '../../i18n/marker.js';
import { worldEntry } from '../../worldFeeds/registry.mjs';

const EMPTY = msg('No point for this layer right now.');
const LOADED = msg('Catalogue layer loaded');
const UNAVAILABLE = msg('Catalogue layer unavailable');
const READ_INTERVAL_MS = 5 * 60 * 1000;
const MAX_POINTS = 2000;

function safeColor(value) {
  try {
    return Cesium.Color.fromCssColorString(value);
  } catch {
    return Cesium.Color.WHITE;
  }
}

/**
 * @param {{fetchImpl?: Function, entryId?: string}} [options]
 */
export function createWorldFeedsLayer({
  fetchImpl = (...args) => fetch(...args),
  entryId = 'natural',
} = {}) {
  let viewer = null;
  let collection = null;
  let enabled = false;
  let entry = entryId;
  let points = [];
  let count = 0;
  let unit = '';
  let lastRead = null;
  let error = null;
  let statusMessage = EMPTY;
  let inflight = null;
  let color = null;

  function selected() {
    return worldEntry(entry);
  }

  function availability() {
    const chosen = selected();
    if (!chosen)
      return { available: false, source: entry, reason: 'entree inconnue' };
    if (chosen.access !== 'live')
      return {
        available: false,
        source: chosen.id,
        reason: chosen.reason || 'entree non lisible ici',
      };
    return { available: true, source: chosen.id, reason: null };
  }

  function render() {
    if (!collection) return;
    collection.removeAll();
    const chosen = selected();
    color = safeColor(chosen?.access === 'live' ? '#7fd8ff' : '#8a94a6');
    for (const point of points.slice(0, MAX_POINTS)) {
      if (!Number.isFinite(point.lat) || !Number.isFinite(point.lon)) continue;
      collection.add({
        position: Cesium.Cartesian3.fromDegrees(point.lon, point.lat),
        pixelSize: 7,
        color: color.withAlpha(0.9),
        outlineColor: Cesium.Color.BLACK.withAlpha(0.8),
        outlineWidth: 1,
        disableDepthTestDistance: 2500,
        id: point,
      });
    }
  }

  async function load() {
    const chosen = selected();
    if (!chosen || chosen.access !== 'live') {
      points = [];
      count = 0;
      lastRead = Date.now();
      error = null;
      statusMessage = UNAVAILABLE;
      render();
      return false;
    }
    if (inflight) return inflight;
    inflight = (async () => {
      try {
        const response = await fetchImpl(
          `/api/world/read?id=${encodeURIComponent(chosen.id)}`,
          { headers: { Accept: 'application/json' }, cache: 'no-store' },
        );
        const payload = await response.json().catch(() => ({}));
        if (!response.ok || payload?.ok === false) {
          points = [];
          count = 0;
          error = new Error(payload?.reason || `HTTP ${response.status}`);
          statusMessage = UNAVAILABLE;
        } else {
          points = Array.isArray(payload.points) ? payload.points : [];
          count = Number(payload.count) || points.length;
          unit = String(payload.unit || '');
          error = null;
          statusMessage = count ? LOADED : EMPTY;
        }
      } catch (loadError) {
        points = [];
        count = 0;
        error = loadError;
        statusMessage = UNAVAILABLE;
      } finally {
        lastRead = Date.now();
        inflight = null;
      }
      render();
      return true;
    })();
    return inflight;
  }

  return {
    id: 'world-feeds',
    name: msg('World Monitor catalogue'),
    icon: 'language',
    source: msg('worldmonitor catalogue (facts only)'),
    updateInterval: READ_INTERVAL_MS,

    getSourceAvailability() {
      return availability();
    },

    init(nextViewer) {
      viewer = nextViewer;
      collection = new Cesium.PointPrimitiveCollection();
      collection.show = false;
      viewer.scene.primitives.add(collection);
    },

    enable() {
      enabled = true;
      if (collection) collection.show = true;
      void load();
      return true;
    },

    disable() {
      enabled = false;
      if (collection) collection.show = false;
      if (collection) collection.removeAll();
      return true;
    },

    async update() {
      if (!enabled) return true;
      return load();
    },

    setParams(params = {}) {
      const next = String(params?.entry || '').trim();
      if (!next || next === entry) return;
      entry = next;
      points = [];
      count = 0;
      lastRead = null;
      error = null;
      render();
      if (enabled) void load();
    },

    getParams() {
      return { entry };
    },

    destroy() {
      enabled = false;
      points = [];
      if (collection && viewer) {
        try {
          viewer.scene.primitives.remove(collection);
        } catch {
          // The scene may already be torn down with the page.
        }
      }
      collection = null;
      viewer = null;
    },

    getRenderStats() {
      return {
        label: selected()?.label || entry,
        points: points.length,
        drawn: collection ? collection.length : 0,
        visible: Boolean(enabled && collection?.show),
      };
    },

    getStats() {
      const chosen = selected();
      return {
        count,
        points: points.length,
        unit,
        entry,
        label: chosen?.label || entry,
        provider: chosen?.provider || '',
        sourceUrl: chosen?.sourceUrl || '',
        attribution: chosen?.attribution || '',
        license: chosen?.license || '',
        lastRead,
        error: error ? error.message : null,
        statusMessage,
      };
    },

    getAnalystRecords(maxCount = 200) {
      if (!enabled) return [];
      return points.slice(0, maxCount).map((point) => ({ ...point }));
    },
  };
}
