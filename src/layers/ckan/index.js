import * as Cesium from 'cesium';
import { msg } from '../../i18n/marker.js';
import {
  CKAN_LAYER_ID,
  ckanColor,
  ckanLabel,
  ckanPixelSize,
  ckanTitle,
} from './policy.js';
export * from './policy.js';

const OVERLAY_SOURCE_ID = CKAN_LAYER_ID;
const LABEL_LIMIT = 18;
const EMPTY = msg('No georeferenced CKAN rows');
const LOADED = msg('CKAN data loaded');

/**
 * CKAN Data — the georeferenced rows the local CKAN silo already holds.
 *
 * The layer owns no extraction. It reads `/api/pipeline/ckan/points`, the MCP
 * maison's CKAN source, which scans the SQLite silo and returns only rows with
 * explicit latitude and longitude fields in EPSG:4326, plus the counters of
 * what it read. A row without both coordinates is counted and left off the
 * map; an empty silo shows its message instead of a fabricated point.
 *
 * The silo belongs to this machine, so the layer is local-only: it never
 * enters share links or stored layer state.
 *
 * @param {{overlayHost: object, fetchImpl?: Function}} options
 */
export function createCkanLayer({
  overlayHost,
  fetchImpl = (...args) => fetch(...args),
} = {}) {
  if (!overlayHost) throw new TypeError('CKAN Data requires an overlay host');
  let viewer = null;
  let collection = null;
  let enabled = false;
  let points = [];
  let meta = null;
  let statusMessage = EMPTY;
  let lastUpdate = null;
  let error = null;
  let inflight = null;

  function render() {
    if (!collection) return;
    collection.removeAll();
    const overlay = [];
    const labelled = [];
    for (const point of points) {
      if (!Number.isFinite(point.lat) || !Number.isFinite(point.lon)) continue;
      const position = Cesium.Cartesian3.fromDegrees(point.lon, point.lat);
      collection.add({
        position,
        pixelSize: ckanPixelSize(point),
        color: Cesium.Color.fromCssColorString(ckanColor(point)),
        outlineColor: Cesium.Color.BLACK.withAlpha(0.8),
        outlineWidth: 1,
        disableDepthTestDistance: 2500,
        id: point,
      });
      if (point.label) labelled.push({ point, position });
    }
    for (const { point, position } of labelled.slice(0, LABEL_LIMIT)) {
      overlay.push({
        id: `${CKAN_LAYER_ID}:${point.id}`,
        position,
        variant: 'label',
        title: ckanLabel(point),
        accent: ckanColor(point),
        priority: LABEL_LIMIT - overlay.length,
        collisionGroup: 'ambient-label',
        paintLane: 'ambient-label',
        interactive: false,
        edgeFade: 'keyhole',
        horizonCull: true,
        terrainOcclusion: false,
        gapPx: 12,
        verticalOnly: true,
        placement: 'above',
      });
    }
    if (enabled)
      overlayHost.setEntries(OVERLAY_SOURCE_ID, overlay, {
        cohortLimit: LABEL_LIMIT,
        collisionCapacity: LABEL_LIMIT,
        moving: false,
      });
  }

  async function load() {
    if (inflight) return inflight;
    inflight = (async () => {
      try {
        const response = await fetchImpl(
          '/api/pipeline/ckan/points?limit=20000',
          {
            headers: { Accept: 'application/json' },
            cache: 'no-store',
          },
        );
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const payload = await response.json();
        if (payload?.ok === false)
          throw new Error(payload.reason || 'silo absent');
        meta = {
          total: Number.isFinite(Number(payload?.total))
            ? Number(payload.total)
            : null,
          scanned: Number.isFinite(Number(payload?.scanned))
            ? Number(payload.scanned)
            : null,
          georeferenced: Number.isFinite(Number(payload?.georeferenced))
            ? Number(payload.georeferenced)
            : null,
          withoutCoordinates: Number.isFinite(
            Number(payload?.withoutCoordinates),
          )
            ? Number(payload.withoutCoordinates)
            : null,
          truncated: payload?.truncated === true,
          portals: Array.isArray(payload?.portals) ? payload.portals : [],
          datasets: Array.isArray(payload?.datasets) ? payload.datasets : [],
        };
        points = Array.isArray(payload?.points) ? payload.points : [];
        error = null;
        statusMessage = points.length ? LOADED : EMPTY;
      } catch (loadError) {
        points = [];
        meta = null;
        error = loadError;
        statusMessage = EMPTY;
      } finally {
        lastUpdate = Date.now();
        inflight = null;
      }
      render();
      return true;
    })();
    return inflight;
  }

  return {
    id: CKAN_LAYER_ID,
    name: 'CKAN',
    icon: '▣',
    source: 'CKAN · silo local',
    updateInterval: 5 * 60 * 1000,

    getSourceAvailability() {
      return { available: true, source: CKAN_LAYER_ID, reason: null };
    },

    init(nextViewer) {
      viewer = nextViewer;
      collection = new Cesium.PointPrimitiveCollection();
      collection.show = false;
      viewer.scene.primitives.add(collection);
      overlayHost.setVisible(OVERLAY_SOURCE_ID, false);
    },

    enable() {
      enabled = true;
      if (collection) collection.show = true;
      overlayHost.setVisible(OVERLAY_SOURCE_ID, true);
      render();
      void load();
      return true;
    },

    disable() {
      enabled = false;
      if (collection) collection.show = false;
      overlayHost.clearSource(OVERLAY_SOURCE_ID);
      overlayHost.setVisible(OVERLAY_SOURCE_ID, false);
      return true;
    },

    async update() {
      if (!enabled) return true;
      return load();
    },

    destroy() {
      enabled = false;
      points = [];
      meta = null;
      overlayHost.clearSource(OVERLAY_SOURCE_ID);
      overlayHost.setVisible(OVERLAY_SOURCE_ID, false);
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

    getPoints() {
      return points.slice();
    },

    getStats() {
      return {
        count: points.length,
        total: meta?.total ?? null,
        scanned: meta?.scanned ?? null,
        georeferenced: meta?.georeferenced ?? null,
        withoutCoordinates: meta?.withoutCoordinates ?? null,
        datasets: meta?.datasets?.length ?? null,
        portals: meta?.portals?.length ?? null,
        truncated: meta?.truncated === true,
        lastUpdate,
        error: error ? error.message : null,
        statusMessage,
      };
    },

    getAnalystRecords(maxCount = 2000) {
      if (!enabled) return [];
      const limit = Number.isFinite(maxCount)
        ? Math.max(1, Math.floor(maxCount))
        : 2000;
      return points.slice(0, limit).map((point) => ({
        ...point,
        title: ckanTitle(point),
      }));
    },
  };
}
