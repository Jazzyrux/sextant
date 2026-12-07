import * as Cesium from 'cesium';
import { msg } from '../../i18n/marker.js';
import {
  GDP_LAYER_ID,
  gdpColor,
  gdpLabel,
  gdpLevels,
  gdpSize,
  gdpSources,
  gdpValue,
} from './policy.js';
export * from './policy.js';

const OVERLAY_SOURCE_ID = GDP_LAYER_ID;
const LABEL_LIMIT = 18;
const EMPTY = msg('Aucun point de PIB publié.');
const LOADED = msg('PIB consolidé chargé');
const UNAVAILABLE = msg('PIB indisponible');

/**
 * PIB — une couche thématique, pas un lecteur de format.
 *
 * Elle lit `/api/pipeline/gdp/points`, où le pipeline a consolidé la Banque
 * mondiale, Statistique Canada et un GRP australien. Chaque point conserve sa
 * provenance, son année, son unité et son niveau géographique ; le panneau
 * compte les pays, provinces et villes réellement placés. Une observation sans
 * coordonnée n'est ni dessinée ni déplacée vers (0, 0).
 *
 * @param {{overlayHost: object, fetchImpl?: Function}} options
 */
export function createGdpLayer({
  overlayHost,
  fetchImpl = (...args) => fetch(...args),
} = {}) {
  if (!overlayHost) throw new TypeError('PIB requires an overlay host');
  let viewer = null;
  let collection = null;
  let enabled = false;
  let points = [];
  let statusMessage = EMPTY;
  let lastUpdate = null;
  let error = null;
  let inflight = null;
  const colorCache = new Map();

  function colorFor(point, alpha) {
    const key = `${point.level || ''}|${point.measure || ''}|${alpha}`;
    let color = colorCache.get(key);
    if (!color) {
      color = Cesium.Color.fromCssColorString(gdpColor(point)).withAlpha(alpha);
      colorCache.set(key, color);
    }
    return color;
  }

  function render() {
    if (!collection) return;
    collection.removeAll();
    const overlay = [];
    const placed = [];
    for (const point of points) {
      if (!Number.isFinite(point.lat) || !Number.isFinite(point.lon)) continue;
      const value = gdpValue(point);
      placed.push({ point, value });
      collection.add({
        position: Cesium.Cartesian3.fromDegrees(point.lon, point.lat),
        pixelSize: gdpSize(point),
        color: colorFor(point, value !== null ? 0.92 : 0.45),
        outlineColor: Cesium.Color.BLACK.withAlpha(0.8),
        outlineWidth: 1,
        disableDepthTestDistance: 2500,
        id: point,
      });
    }
    const labelled = placed
      .filter((entry) => entry.value !== null)
      .sort((left, right) => right.value - left.value);
    for (const { point } of labelled.slice(0, LABEL_LIMIT)) {
      overlay.push({
        id: `${GDP_LAYER_ID}:${point.id}`,
        position: Cesium.Cartesian3.fromDegrees(point.lon, point.lat),
        variant: 'label',
        title: gdpLabel(point),
        accent: gdpColor(point),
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

  async function fetchPoints(path) {
    const response = await fetchImpl(path, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok)
      throw new Error(payload?.error || `HTTP ${response.status} sur ${path}`);
    if (payload?.ok === false)
      throw new Error(payload?.error || 'PIB indisponible');
    return Array.isArray(payload?.points) ? payload.points : [];
  }

  async function load() {
    if (inflight) return inflight;
    inflight = (async () => {
      try {
        points = await fetchPoints('/api/pipeline/gdp/points?limit=5000');
        error = null;
        statusMessage = points.length ? LOADED : EMPTY;
      } catch (loadError) {
        points = [];
        error = loadError;
        statusMessage = UNAVAILABLE;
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
    id: GDP_LAYER_ID,
    name: 'PIB',
    icon: '◈',
    source: 'Banque mondiale · Statistique Canada · data.gov.au',
    updateInterval: 6 * 60 * 60 * 1000,

    getSourceAvailability() {
      return { available: true, source: GDP_LAYER_ID, reason: null };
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
      if (collection) collection.removeAll();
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
      const countries = new Set(
        points.map((point) => point.country).filter(Boolean),
      );
      const levels = gdpLevels(points);
      return {
        count: points.length,
        points: points.length,
        countries: countries.size,
        levels,
        sources: gdpSources(points),
        withValue: points.filter((point) => gdpValue(point) !== null).length,
        lastUpdate,
        error: error ? error.message : null,
        statusMessage,
      };
    },

    getAnalystRecords(maxCount = 2000) {
      if (!enabled) return [];
      return points.slice(0, maxCount).map((point) => ({ ...point }));
    },
  };
}
