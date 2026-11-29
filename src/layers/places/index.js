import * as Cesium from 'cesium';
import { msg } from '../../i18n/marker.js';
import { placeCategoryCounts, placeLabel, placeTheme } from './policy.js';
export * from './policy.js';

const LABEL_LIMIT = 14;
const EMPTY = msg('Aucun lieu publié.');
const LOADED = msg('Lieux publiés chargés');
const UNAVAILABLE = msg('Lieux indisponibles');

/**
 * Une couche thématique de lieux publics (bibliothèques ou pharmacies).
 *
 * Elle lit l'endpoint consolidé du pipeline, où le jeu CKAN a été filtré aux
 * seules géométries ponctuelles. Un point sans coordonnée n'est ni dessiné ni
 * déplacé vers (0, 0).
 *
 * @param {{overlayHost: object, theme: string, fetchImpl?: Function}} options
 */
export function createPlaceLayer({
  overlayHost,
  theme,
  fetchImpl = (...args) => fetch(...args),
} = {}) {
  if (!overlayHost) throw new TypeError('Lieux requires an overlay host');
  const config = placeTheme(theme);
  if (!config) throw new TypeError(`Thème de lieux inconnu : ${theme}`);
  const overlaySourceId = config.id;
  let viewer = null;
  let collection = null;
  let enabled = false;
  let points = [];
  let statusMessage = EMPTY;
  let lastUpdate = null;
  let error = null;
  let inflight = null;
  let color = null;

  function pointColor(alpha) {
    if (!color)
      color = Cesium.Color.fromCssColorString(config.color).withAlpha(alpha);
    return color;
  }

  function render() {
    if (!collection) return;
    collection.removeAll();
    const overlay = [];
    for (const point of points) {
      if (!Number.isFinite(point.lat) || !Number.isFinite(point.lon)) continue;
      collection.add({
        position: Cesium.Cartesian3.fromDegrees(point.lon, point.lat),
        pixelSize: 7,
        color: pointColor(0.92),
        outlineColor: Cesium.Color.BLACK.withAlpha(0.8),
        outlineWidth: 1,
        disableDepthTestDistance: 2500,
        id: point,
      });
    }
    const sorted = points
      .filter(
        (point) => Number.isFinite(point.lat) && Number.isFinite(point.lon),
      )
      .slice()
      .sort((left, right) =>
        String(placeLabel(left)).localeCompare(String(placeLabel(right)), 'fr'),
      );
    for (const point of sorted.slice(0, LABEL_LIMIT)) {
      overlay.push({
        id: `${overlaySourceId}:${point.id}`,
        position: Cesium.Cartesian3.fromDegrees(point.lon, point.lat),
        variant: 'label',
        title: placeLabel(point),
        accent: config.color,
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
      overlayHost.setEntries(overlaySourceId, overlay, {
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
      throw new Error(payload?.error || 'Lieux indisponibles');
    return Array.isArray(payload?.points) ? payload.points : [];
  }

  async function load() {
    if (inflight) return inflight;
    inflight = (async () => {
      try {
        points = await fetchPoints(`${config.endpoint}?limit=5000`);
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
    id: config.id,
    name: config.label,
    icon: config.icon,
    source: config.source,
    updateInterval: 24 * 60 * 60 * 1000,

    getSourceAvailability() {
      return { available: true, source: config.id, reason: null };
    },

    init(nextViewer) {
      viewer = nextViewer;
      collection = new Cesium.PointPrimitiveCollection();
      collection.show = false;
      viewer.scene.primitives.add(collection);
      overlayHost.setVisible(overlaySourceId, false);
    },

    enable() {
      enabled = true;
      if (collection) collection.show = true;
      overlayHost.setVisible(overlaySourceId, true);
      render();
      void load();
      return true;
    },

    disable() {
      enabled = false;
      if (collection) collection.show = false;
      if (collection) collection.removeAll();
      overlayHost.clearSource(overlaySourceId);
      overlayHost.setVisible(overlaySourceId, false);
      return true;
    },

    async update() {
      if (!enabled) return true;
      return load();
    },

    destroy() {
      enabled = false;
      points = [];
      overlayHost.clearSource(overlaySourceId);
      overlayHost.setVisible(overlaySourceId, false);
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
      const categories = placeCategoryCounts(points);
      return {
        count: points.length,
        points: points.length,
        categories,
        categoryCount: Object.keys(categories).length,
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
