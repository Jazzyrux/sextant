import * as Cesium from 'cesium';
import { msg } from '../../i18n/marker.js';
import {
  PIPELINE_LAYER_ID,
  pipelineColor,
  pipelineLabel,
  pipelinePixelSize,
  pipelineTitle,
} from './policy.js';
export * from './policy.js';

const OVERLAY_SOURCE_ID = PIPELINE_LAYER_ID;
const LABEL_LIMIT = 18;
const MAX_POINTS = 30_000;
const EMPTY = msg('No pipeline points');
const LOADED = msg('Pipeline data loaded');

/**
 * Pipeline Data — every point source the MCP maison exposes.
 *
 * The layer reads `/api/pipeline/layers`, then each `points` descriptor's
 * same-origin endpoint. CKAN, macro and the business book arrive through one
 * registry instead of three independent cables. A source that fails is named in
 * `getStats().sources` and does not hide the others.
 *
 * It draws only `lat`/`lon` rows. Service descriptors (WMS, WFS, ArcGIS,
 * GeoJSON) are counted as `unrendered` until a dedicated renderer handles them;
 * they are never reported as drawn.
 *
 * @param {{overlayHost: object, fetchImpl?: Function}} options
 */
export function createPipelineLayer({
  overlayHost,
  fetchImpl = (...args) => fetch(...args),
} = {}) {
  if (!overlayHost)
    throw new TypeError('Pipeline Data requires an overlay host');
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
        pixelSize: pipelinePixelSize(point),
        color: Cesium.Color.fromCssColorString(pipelineColor(point)),
        outlineColor: Cesium.Color.BLACK.withAlpha(0.8),
        outlineWidth: 1,
        disableDepthTestDistance: 2500,
        id: point,
      });
      if (point.label || point.name) labelled.push({ point, position });
    }
    for (const { point, position } of labelled.slice(0, LABEL_LIMIT)) {
      overlay.push({
        id: `${PIPELINE_LAYER_ID}:${point.id}`,
        position,
        variant: 'label',
        title: pipelineLabel(point),
        accent: pipelineColor(point),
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

  async function readDescriptor(descriptor, perSource) {
    const separator = String(descriptor.endpoint).includes('?') ? '&' : '?';
    const response = await fetchImpl(
      `${descriptor.endpoint}${separator}limit=${perSource}`,
      { headers: { Accept: 'application/json' }, cache: 'no-store' },
    );
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const payload = await response.json();
    if (payload?.ok === false)
      throw new Error(payload.reason || 'source indisponible');
    const rows = Array.isArray(payload?.points) ? payload.points : [];
    const source = descriptor.source || descriptor.id;
    return {
      source,
      id: descriptor.id,
      label: descriptor.label || descriptor.id,
      total: Number.isFinite(Number(payload?.total))
        ? Number(payload.total)
        : null,
      truncated: payload?.truncated === true || rows.length > perSource,
      points: rows.slice(0, perSource).map((point) => ({
        ...point,
        source: point.source || source,
        layer: descriptor.id,
      })),
    };
  }

  async function load() {
    if (inflight) return inflight;
    inflight = (async () => {
      try {
        const catalogResponse = await fetchImpl('/api/pipeline/layers', {
          headers: { Accept: 'application/json' },
          cache: 'no-store',
        });
        if (!catalogResponse.ok)
          throw new Error(`HTTP ${catalogResponse.status}`);
        const catalog = await catalogResponse.json();
        const allLayers = Array.isArray(catalog?.layers) ? catalog.layers : [];
        const descriptors = allLayers.filter(
          (layer) => layer?.kind === 'points' && layer?.endpoint,
        );
        const perSource = Math.max(
          1,
          Math.floor(MAX_POINTS / Math.max(1, descriptors.length)),
        );
        const results = await Promise.all(
          descriptors.map(async (descriptor) => {
            try {
              return await readDescriptor(descriptor, perSource);
            } catch (sourceError) {
              return {
                source: descriptor.source || descriptor.id,
                id: descriptor.id,
                label: descriptor.label || descriptor.id,
                total: null,
                truncated: false,
                error: String(sourceError?.message || sourceError).slice(
                  0,
                  200,
                ),
                points: [],
              };
            }
          }),
        );
        points = results
          .flatMap((result) => result.points)
          .slice(0, MAX_POINTS);
        meta = {
          layers: results.map(({ points: rows, ...rest }) => ({
            ...rest,
            points: rows.length,
          })),
          catalogLayers: allLayers.length,
          unrendered: allLayers.filter((layer) => layer?.kind !== 'points')
            .length,
          truncated:
            points.length >= MAX_POINTS ||
            results.some((result) => result.truncated),
        };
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
    id: PIPELINE_LAYER_ID,
    name: msg('Pipeline Data'),
    icon: '▤',
    source: 'Pipeline · MCP maison',
    updateInterval: 5 * 60 * 1000,

    getSourceAvailability() {
      return { available: true, source: PIPELINE_LAYER_ID, reason: null };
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
        layers: meta?.layers ?? [],
        catalogLayers: meta?.catalogLayers ?? null,
        unrendered: meta?.unrendered ?? null,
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
        title: pipelineTitle(point),
      }));
    },
  };
}
