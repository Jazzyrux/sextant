import * as Cesium from 'cesium';
import { msg } from '../../i18n/marker.js';
import {
  DEFIBRILLATORS_LAYER_ID,
  defibrillatorAccessCounts,
  defibrillatorColor,
  defibrillatorLabel,
  defibrillatorSize,
  defibrillatorSources,
} from './policy.js';
export * from './policy.js';

const OVERLAY_SOURCE_ID = DEFIBRILLATORS_LAYER_ID;
const LABEL_LIMIT = 14;
const EMPTY = msg('Aucun défibrillateur publié.');
const LOADED = msg('Défibrillateurs consolidés chargés');
const UNAVAILABLE = msg('Défibrillateurs indisponibles');

/**
 * Défibrillateurs — une couche thématique construite depuis trois jeux CKAN.
 *
 * Elle lit `/api/pipeline/defibrillators/points`, où le pipeline a consolidé
 * Trafford Data Lab, Calderdale Council et Basel-Stadt. Chaque point conserve
 * sa source, sa commune, son adresse et son accès ; un point sans coordonnée
 * n'est ni dessiné ni déplacé vers (0, 0).
 *
 * @param {{overlayHost: object, fetchImpl?: Function}} options
 */
export function createDefibrillatorLayer({
  overlayHost,
  fetchImpl = (...args) => fetch(...args),
} = {}) {
  if (!overlayHost)
    throw new TypeError('Défibrillateurs requires an overlay host');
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
    const key = `${defibrillatorColor(point)}|${alpha}`;
    let color = colorCache.get(key);
    if (!color) {
      color = Cesium.Color.fromCssColorString(defibrillatorColor(point)).withAlpha(
        alpha,
      );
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
      placed.push(point);
      collection.add({
        position: Cesium.Cartesian3.fromDegrees(point.lon, point.lat),
        pixelSize: defibrillatorSize(point),
        color: colorFor(point, 0.92),
        outlineColor: Cesium.Color.BLACK.withAlpha(0.8),
        outlineWidth: 1,
        disableDepthTestDistance: 2500,
        id: point,
      });
    }
    const sorted = placed
      .slice()
      .sort((left, right) =>
        String(defibrillatorLabel(left)).localeCompare(
          String(defibrillatorLabel(right)),
          'fr',
        ),
      );
    for (const point of sorted.slice(0, LABEL_LIMIT)) {
      overlay.push({
        id: `${DEFIBRILLATORS_LAYER_ID}:${point.id}`,
        position: Cesium.Cartesian3.fromDegrees(point.lon, point.lat),
        variant: 'label',
        title: defibrillatorLabel(point),
        accent: defibrillatorColor(point),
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
      throw new Error(payload?.error || 'Défibrillateurs indisponibles');
    return Array.isArray(payload?.points) ? payload.points : [];
  }

  async function load() {
    if (inflight) return inflight;
    inflight = (async () => {
      try {
        points = await fetchPoints(
          '/api/pipeline/defibrillators/points?limit=5000',
        );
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
    id: DEFIBRILLATORS_LAYER_ID,
    name: 'Défibrillateurs',
    icon: '✚',
    source: 'Trafford Data Lab · Calderdale Council · Basel-Stadt',
    updateInterval: 24 * 60 * 60 * 1000,

    getSourceAvailability() {
      return { available: true, source: DEFIBRILLATORS_LAYER_ID, reason: null };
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
      const sources = defibrillatorSources(points);
      return {
        count: points.length,
        points: points.length,
        countries: countries.size,
        access: defibrillatorAccessCounts(points),
        sources,
        sourceCount: Object.keys(sources).length,
        withAccess: points.filter((point) => point.access !== 'unknown').length,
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
