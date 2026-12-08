import {
  claimCameraSensitivity,
  releaseCameraSensitivity,
} from '../../data/cameraSensitivity.js';
import {
  aggregateAtLevel,
  availableLevels,
  bboxContains,
  cameraZoom,
  filterByBbox,
  pickLevel,
  rowsAtLevel,
  shouldRedraw,
  viewRectangleDegrees,
} from '../../data/resolutionLadder.mjs';
import * as Cesium from 'cesium';
import { msg } from '../../i18n/marker.js';
import {
  GDP_LAYER_ID,
  gdpColor,
  gdpGroupLabel,
  gdpLevels,
  gdpSize,
  gdpSources,
  gdpValue,
} from './policy.js';
export * from './policy.js';

const OVERLAY_SOURCE_ID = GDP_LAYER_ID;
const LABEL_LIMIT = 18;
/** Une fenêtre de pays dessine ses provinces, pas 5 000 points dans un pixel. */
const MAX_ROWS = 5000;
const CAMERA_DEBOUNCE_MS = 120;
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
 * **L'échelle.** Le PIB par pays se lit au niveau pays quand le globe entier
 * est à l'écran ; entrer dans un pays fait répondre ses provinces, puis ses
 * villes, quand la donnée existe à cette maille. Le niveau vient de
 * `src/data/resolutionLadder.mjs` : cette couche ne calcule ni seuils ni
 * sommes, et n'invente jamais une province à partir d'un total national.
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
  /** Les mailles du niveau actif : un point par pays, province ou ville. */
  let drawn = [];
  let activeLevel = null;
  let viewState = null;
  let cameraAttached = false;
  let cameraTimer = null;
  let statusMessage = EMPTY;
  let lastUpdate = null;
  let error = null;
  let inflight = null;
  const colorCache = new Map();

  function colorFor(row, alpha) {
    const key = `${row.level || ''}|${row.measure || ''}|${alpha}`;
    let color = colorCache.get(key);
    if (!color) {
      color = Cesium.Color.fromCssColorString(gdpColor(row)).withAlpha(alpha);
      colorCache.set(key, color);
    }
    return color;
  }

  /** La largeur que la caméra voit, en zoom d'échelle — ou null sans scène. */
  function cameraView() {
    const scene = viewer?.scene;
    const camera = viewer?.camera;
    if (!scene || !camera) return null;
    const height = Number(camera.positionCartographic?.height);
    const fovy = Number(camera.frustum?.fovy) || Math.PI / 3;
    const pixelHeight = Number(scene.canvas?.clientHeight) || 900;
    const zoom = cameraZoom({ height, fovyRadians: fovy, pixelHeight });
    let bbox = null;
    try {
      bbox = viewRectangleDegrees(
        scene.camera.computeViewRectangle?.(scene.globe?.ellipsoid),
      );
    } catch {
      // A camera with no globe under it has no view rectangle: keep the world.
    }
    return { zoom: zoom ?? 0, bbox };
  }

  /** Les mailles du niveau actif, agrégées puis réduites à ce que voit la caméra. */
  function resolveDrawn(level, bbox) {
    if (!level) return [];
    const atLevel = rowsAtLevel(points, level);
    const fine = level === 'region' || level === 'city';
    const scoped = fine ? filterByBbox(atLevel, bbox) : atLevel;
    return aggregateAtLevel(scoped, level)
      .groups.filter(
        (group) =>
          Number.isFinite(group.lat) &&
          Number.isFinite(group.lon) &&
          (!fine || bboxContains(bbox, group.lat, group.lon)),
      )
      .sort((left, right) => (right.value ?? 0) - (left.value ?? 0))
      .slice(0, MAX_ROWS);
  }

  function render() {
    if (!collection) return;
    collection.removeAll();
    const overlay = [];
    for (const row of drawn) {
      if (!Number.isFinite(row.lat) || !Number.isFinite(row.lon)) continue;
      collection.add({
        position: Cesium.Cartesian3.fromDegrees(row.lon, row.lat),
        pixelSize: gdpSize({ value: row.value }),
        color: colorFor(row, Number.isFinite(row.value) ? 0.92 : 0.45),
        outlineColor: Cesium.Color.BLACK.withAlpha(0.8),
        outlineWidth: 1,
        disableDepthTestDistance: 2500,
        id: row,
      });
    }
    const labelled = drawn
      .filter((row) => Number.isFinite(row.value))
      .slice(0, LABEL_LIMIT);
    for (const row of labelled) {
      overlay.push({
        id: `${GDP_LAYER_ID}:${row.key}`,
        position: Cesium.Cartesian3.fromDegrees(row.lon, row.lat),
        variant: 'label',
        title: gdpGroupLabel(row),
        accent: gdpColor(row),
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

  /**
   * Recalcule le niveau et ne repeint que si le zoom a changé de maille ou si la
   * fenêtre a bougé d'un quart — le globe ne repeint pas à chaque image.
   */
  function refresh({ force = false } = {}) {
    if (!collection) return false;
    const view = cameraView();
    const level = pickLevel(view?.zoom ?? 0, availableLevels(points));
    const fine = level === 'region' || level === 'city';
    const next = {
      level,
      zoom: view?.zoom ?? 0,
      bbox: fine ? (view?.bbox ?? null) : null,
    };
    if (!force && !shouldRedraw(viewState, next)) return false;
    viewState = next;
    activeLevel = level;
    drawn = resolveDrawn(level, next.bbox);
    render();
    return true;
  }

  function onCameraChanged() {
    if (cameraTimer) clearTimeout(cameraTimer);
    cameraTimer = setTimeout(() => {
      cameraTimer = null;
      refresh();
    }, CAMERA_DEBOUNCE_MS);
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
      refresh({ force: true });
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
      if (viewer && !cameraAttached) {
        viewer.camera.changed.addEventListener(onCameraChanged);
        claimCameraSensitivity(viewer.camera, GDP_LAYER_ID, 0.05);
        cameraAttached = true;
      }
      refresh({ force: true });
      void load();
      return true;
    },

    disable() {
      enabled = false;
      if (collection) collection.show = false;
      if (collection) collection.removeAll();
      if (cameraTimer) {
        clearTimeout(cameraTimer);
        cameraTimer = null;
      }
      if (viewer && cameraAttached) {
        viewer.camera.changed.removeEventListener(onCameraChanged);
        releaseCameraSensitivity(viewer.camera, GDP_LAYER_ID);
        cameraAttached = false;
      }
      overlayHost.clearSource(OVERLAY_SOURCE_ID);
      overlayHost.setVisible(OVERLAY_SOURCE_ID, false);
      return true;
    },

    async update() {
      if (!enabled) return true;
      await load();
      refresh();
      return true;
    },

    destroy() {
      enabled = false;
      points = [];
      drawn = [];
      viewState = null;
      activeLevel = null;
      overlayHost.clearSource(OVERLAY_SOURCE_ID);
      overlayHost.setVisible(OVERLAY_SOURCE_ID, false);
      if (viewer && cameraAttached) {
        viewer.camera.changed.removeEventListener(onCameraChanged);
        releaseCameraSensitivity(viewer.camera, GDP_LAYER_ID);
        cameraAttached = false;
      }
      if (cameraTimer) {
        clearTimeout(cameraTimer);
        cameraTimer = null;
      }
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

    /** Les mailles du niveau actif, telles que dessinées. */
    getDrawnRows() {
      return drawn.slice();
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
        resolution: {
          level: activeLevel,
          zoom: viewState?.zoom ?? null,
          drawn: drawn.length,
          bbox: viewState?.bbox ?? null,
        },
        lastUpdate,
        error: error ? error.message : null,
        statusMessage,
      };
    },

    getAnalystRecords(maxCount = 2000) {
      if (!enabled) return [];
      return drawn.slice(0, maxCount).map((row) => ({ ...row }));
    },
  };
}
