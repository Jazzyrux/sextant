import * as Cesium from 'cesium';
import { msg } from '../../i18n/marker.js';
import {
  MARKET_ROUTES_COLOR,
  MARKET_ROUTES_LAYER_ID,
  drawableRoute,
  routeWidth,
} from './policy.js';
export * from './policy.js';

const OVERLAY_SOURCE_ID = MARKET_ROUTES_LAYER_ID;
const EMPTY = msg('No route yet. Plan one from the Intelligence bar.');

/**
 * Plans de tournée, as a layer. The ordered stops and the distance are computed
 * by `/api/intel/tour`; the layer draws the line, the numbered stops and the
 * distance, and nothing else.
 *
 * Local-only, like every layer fed by this machine's book.
 * @param {{overlayHost: object}} options
 */
export function createMarketRoutesLayer({
  overlayHost,
  fetchImpl = (...args) => fetch(...args),
} = {}) {
  if (!overlayHost)
    throw new TypeError('The route layer requires an overlay host');
  let viewer = null;
  let dataSource = null;
  let enabled = false;
  let tour = null;
  let study = { city: null, sector: null, speedKmH: 40, maxStops: 25 };
  let statusMessage = EMPTY;
  let lastUpdate = null;
  let error = null;
  let inflight = null;

  function render() {
    if (!dataSource) return;
    dataSource.entities.removeAll();
    const overlay = [];
    if (drawableRoute(tour)) {
      const color = Cesium.Color.fromCssColorString(MARKET_ROUTES_COLOR);
      const positions = tour.stops.map((stop) =>
        Cesium.Cartesian3.fromDegrees(stop.lon, stop.lat),
      );
      dataSource.entities.add({
        id: `${MARKET_ROUTES_LAYER_ID}:line`,
        polyline: {
          positions,
          width: routeWidth(tour.km),
          material: color.withAlpha(0.85),
          clampToGround: true,
        },
      });
      for (const stop of tour.stops) {
        dataSource.entities.add({
          id: `${MARKET_ROUTES_LAYER_ID}:stop:${stop.order}`,
          position: Cesium.Cartesian3.fromDegrees(stop.lon, stop.lat),
          point: {
            pixelSize: stop.order === 1 ? 11 : 8,
            color: stop.order === 1 ? color : color.withAlpha(0.75),
            outlineColor: Cesium.Color.BLACK.withAlpha(0.85),
            outlineWidth: 1.5,
            heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
            disableDepthTestDistance: 2500,
          },
          properties: { order: stop.order, name: stop.name, city: stop.city },
        });
        overlay.push({
          id: `route-stop:${stop.order}`,
          position: Cesium.Cartesian3.fromDegrees(stop.lon, stop.lat),
          variant: 'label',
          title: `${stop.order}. ${String(stop.name || '').slice(0, 38)}`,
          accent: MARKET_ROUTES_COLOR,
          priority: 100 - stop.order,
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
    }
    if (enabled)
      overlayHost.setEntries(OVERLAY_SOURCE_ID, overlay, {
        cohortLimit: 40,
        collisionCapacity: 40,
        moving: false,
      });
  }

  async function load() {
    if (inflight) return inflight;
    inflight = (async () => {
      try {
        const params = new URLSearchParams({
          speedKmH: String(study.speedKmH || 40),
          maxStops: String(study.maxStops || 25),
        });
        if (study.city) params.set('city', study.city);
        if (study.sector) params.set('sector', study.sector);
        const response = await fetchImpl(`/api/intel/tour?${params}`, {
          headers: { Accept: 'application/json' },
          cache: 'no-store',
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        tour = await response.json();
        error = null;
        statusMessage = drawableRoute(tour)
          ? msg('Route planned from the Intelligence bar')
          : EMPTY;
      } catch (failure) {
        tour = null;
        error = failure;
        statusMessage = msg('Route planning unavailable');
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
    id: MARKET_ROUTES_LAYER_ID,
    name: 'Market Routes',
    icon: '⇢',
    // A derived plan over the same book, opened from the Intelligence bar, not
    // a second company entry in the layer panel.
    showInTogglePanel: false,
    source: 'Business book · local route planning',
    updateInterval: 120_000,

    getSourceAvailability() {
      return { available: true, source: MARKET_ROUTES_LAYER_ID, reason: null };
    },

    init(nextViewer) {
      viewer = nextViewer;
      dataSource = new Cesium.CustomDataSource(MARKET_ROUTES_LAYER_ID);
      dataSource.show = false;
      viewer.dataSources.add(dataSource);
      overlayHost.setVisible(OVERLAY_SOURCE_ID, false);
    },

    enable() {
      enabled = true;
      if (dataSource) dataSource.show = true;
      overlayHost.setVisible(OVERLAY_SOURCE_ID, true);
      render();
      void load();
      return true;
    },

    disable() {
      enabled = false;
      if (dataSource) dataSource.show = false;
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
      tour = null;
      overlayHost.clearSource(OVERLAY_SOURCE_ID);
      overlayHost.setVisible(OVERLAY_SOURCE_ID, false);
      if (dataSource && viewer) viewer.dataSources.remove(dataSource, true);
      dataSource = null;
      viewer = null;
    },

    setStudy(next = {}) {
      study = { ...study, ...next };
      return load();
    },

    getTour() {
      return tour ? { ...tour, stops: tour.stops.slice() } : null;
    },

    getStats() {
      return {
        stops: tour?.stops?.length || 0,
        km: tour?.km ?? null,
        minutes: tour?.minutes ?? null,
        city: study.city,
        sector: study.sector,
        lastUpdate,
        error: error ? error.message : null,
        statusMessage,
      };
    },

    getAnalystRecords(maxCount = 2000) {
      if (!enabled || !tour?.stops) return [];
      return tour.stops.slice(0, maxCount).map((stop) => ({ ...stop }));
    },
  };
}
