import * as Cesium from 'cesium';
import { msg } from '../../i18n/marker.js';
import { atlasCategoryCounts, atlasLabel } from './policy.js';
export * from './policy.js';

const LABEL_LIMIT = 12;
// Une réponse porte au plus 50 000 points ; la couche, elle, garde tout. Une
// couche dense demande une agrégation par maille au dézoom et les points
// exacts de la fenêtre en zoomant.
const FETCH_LIMIT = 50_000;
const EMPTY = msg('Aucun lieu publié pour cette couche.');
const LOADED = msg('Couche d’atlas chargée');
const UNAVAILABLE = msg('Couche d’atlas indisponible');

/**
 * Une couche thématique de l'atlas CKAN.
 *
 * Elle lit `/api/pipeline/atlas/<id>/points`, où le pipeline a converti une
 * publication réelle en points `layer-point/1`. Chaque point garde sa source,
 * son jeu, sa licence et sa catégorie ; un polygone est réduit à son centroïde
 * et signalé comme estimé.
 *
 * @param {{overlayHost: object, config: object, fetchImpl?: Function}} options
 */
export function createAtlasLayer({
  overlayHost,
  config,
  fetchImpl = (...args) => fetch(...args),
} = {}) {
  if (!overlayHost) throw new TypeError('Atlas requires an overlay host');
  if (!config?.id) throw new TypeError('Atlas requires a layer config');
  const overlaySourceId = config.id;
  let viewer = null;
  let collection = null;
  let enabled = false;
  let points = [];
  let statusMessage = EMPTY;
  let lastUpdate = null;
  let error = null;
  let inflight = null;
  const palette = new Map();
  let aggregated = false;
  let loadHeight = null;
  let reloadTimer = null;
  let activeLevel = null;
  let cameraListener = null;

  // Plus on zoome, plus les mailles fines de l'indicateur apparaissent. Une
  // couche à un seul niveau ignore ce filtre : tous ses points restent visibles.
  const LEVEL_HEIGHT = Object.freeze({
    1: 3_000_000,
    2: 800_000,
    3: 200_000,
  });

  function targetLevel() {
    if (!Array.isArray(config.levelList) || config.levelList.length < 2)
      return null;
    const height = Number(viewer?.camera?.positionCartographic?.height);
    if (!Number.isFinite(height)) return 1;
    if (height > LEVEL_HEIGHT[1]) return 1;
    if (height > LEVEL_HEIGHT[2]) return 2;
    if (height > LEVEL_HEIGHT[3]) return 3;
    return Math.max(...config.levelList.map((entry) => entry.value));
  }

  function visiblePoints() {
    if (activeLevel === null) return points;
    const filtered = points.filter(
      (point) => Number(point.level || 3) <= activeLevel,
    );
    return filtered.length ? filtered : points;
  }

  function updateLevel() {
    const next = targetLevel();
    if (next === activeLevel) return;
    activeLevel = next;
    render();
  }

  // Le type publié colore le point ; la couleur ne remplace jamais le nom.
  function pointColor(point, alpha) {
    const css = config.categoryColors?.[point.category] || config.color;
    const key = `${css}|${alpha}`;
    let value = palette.get(key);
    if (!value) {
      value = Cesium.Color.fromCssColorString(css).withAlpha(alpha);
      palette.set(key, value);
    }
    return value;
  }

  function cameraHeight() {
    const height = Number(viewer?.camera?.positionCartographic?.height);
    return Number.isFinite(height) ? height : null;
  }

  /** La fenêtre visible en degrés, ou null quand le globe entier est visible. */
  function visibleBbox() {
    const rectangle = viewer?.camera?.computeViewRectangle?.();
    if (!rectangle) return null;
    const west = Cesium.Math.toDegrees(rectangle.west);
    const south = Cesium.Math.toDegrees(rectangle.south);
    const east = Cesium.Math.toDegrees(rectangle.east);
    const north = Cesium.Math.toDegrees(rectangle.north);
    if (![west, south, east, north].every(Number.isFinite)) return null;
    if (east - west > 300) return null;
    return [west, south, east, north];
  }

  /** La maille de base de la couche, élargie quand l'écran couvre un pays. */
  function gridForHeight() {
    const base = Number(config.aggregate) || 0.005;
    const height = cameraHeight() || 0;
    if (height > 3_000_000) return base * 40;
    if (height > 1_000_000) return base * 10;
    if (height > 400_000) return base * 2;
    return base;
  }

  function shouldAggregate() {
    const height = cameraHeight();
    return Boolean(config.aggregate && height && height > 250_000);
  }

  function render() {
    if (!collection) return;
    collection.removeAll();
    const overlay = [];
    const shown = visiblePoints();
    for (const point of shown) {
      if (!Number.isFinite(point.lat) || !Number.isFinite(point.lon)) continue;
      const cellCount = Number(point.count) || 0;
      collection.add({
        position: Cesium.Cartesian3.fromDegrees(point.lon, point.lat),
        pixelSize: cellCount
          ? Math.min(30, 8 + Math.log2(cellCount) * 3)
          : point.positionEstimated === true
            ? 6
            : 7,
        color: pointColor(point, point.positionEstimated === true ? 0.78 : 0.92),
        outlineColor: Cesium.Color.BLACK.withAlpha(0.8),
        outlineWidth: 1,
        disableDepthTestDistance: 2500,
        id: point,
      });
    }
    const sorted = shown
      .filter(
        (point) => Number.isFinite(point.lat) && Number.isFinite(point.lon),
      )
      .slice()
      .sort((left, right) =>
        String(atlasLabel(left)).localeCompare(String(atlasLabel(right)), 'fr'),
      );
    for (const point of sorted.slice(0, LABEL_LIMIT)) {
      overlay.push({
        id: `${overlaySourceId}:${point.id}`,
        position: Cesium.Cartesian3.fromDegrees(point.lon, point.lat),
        variant: 'label',
        title: atlasLabel(point),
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

  async function fetchPayload(path) {
    const response = await fetchImpl(path, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok)
      throw new Error(payload?.error || `HTTP ${response.status} sur ${path}`);
    if (payload?.ok === false)
      throw new Error(payload?.error || 'Couche d’atlas indisponible');
    return payload;
  }

  function scheduleReload() {
    if (!enabled || !config.aggregate) return;
    const height = cameraHeight();
    if (!height || !loadHeight) return;
    if (Math.abs(height - loadHeight) / Math.max(loadHeight, 1) < 0.35) return;
    if (reloadTimer) clearTimeout(reloadTimer);
    reloadTimer = setTimeout(() => {
      reloadTimer = null;
      if (enabled) void load();
    }, 300);
  }

  /*
   * Le relevé statique, quand le service n'est pas joignable (site publié sans
   * serveur). Le fichier `data/layers/<id>.json` porte ce que le pipeline a lu :
   * des points, ou une maille calculée sur eux. Il ne remplace pas le service :
   * il prend sa place quand il n'y a personne.
   */
  async function loadStaticSnapshot() {
    const ids =
      Array.isArray(config.members) && config.members.length
        ? config.members.map(String)
        : [String(config.id)];
    const merged = [];
    let maille = false;
    for (const id of ids) {
      try {
        const response = await fetchImpl(
          `/data/layers/${encodeURIComponent(id)}.json`,
          { headers: { Accept: 'application/json' }, cache: 'no-store' },
        );
        if (!response.ok) continue;
        const body = await response.json();
        const step = Number(body?.maille?.pas) || 0;
        if (step) maille = true;
        for (const point of Array.isArray(body?.points) ? body.points : []) {
          if (!Number.isFinite(point?.lat) || !Number.isFinite(point?.lon)) continue;
          const count = Number(point.count) || 0;
          merged.push({
            ...point,
            id: point.id || `${id}:${merged.length}`,
            layerId: id,
            label: point.title || point.label || point.meta || id,
            name: point.title || null,
            count,
            grid: step || null,
            positionBasis: step ? 'grid-cell-centre' : 'published-point',
            positionEstimated: step ? true : point.positionEstimated === true,
          });
        }
      } catch {
        // Une source absente ne vide pas les autres du même indicateur.
      }
    }
    if (!merged.length) return null;
    const bbox = visibleBbox();
    const inside = bbox
      ? merged.filter(
          (point) =>
            point.lon >= bbox[0] &&
            point.lon <= bbox[2] &&
            point.lat >= bbox[1] &&
            point.lat <= bbox[3],
        )
      : merged;
    const shown = inside.length ? inside : merged;
    // Une maille nationale tient dans une réponse par fenêtre ; hors fenêtre,
    // la couche garde une page de cellules au lieu du pays entier.
    return { points: shown.slice(0, FETCH_LIMIT), maille };
  }

  async function load() {
    if (inflight) return inflight;
    inflight = (async () => {
      try {
        loadHeight = cameraHeight();
        const params = new URLSearchParams({ limit: String(FETCH_LIMIT) });
        const bbox = visibleBbox();
        if (bbox) params.set('bbox', bbox.map((value) => value.toFixed(5)).join(','));
        if (shouldAggregate())
          params.set('grid', String(gridForHeight()));
        let payload = await fetchPayload(`${config.endpoint}?${params}`);
        // Une page incomplète ne se lit jamais comme la couche entière : si la
        // fenêtre contient plus que la page, la couche dense passe à la maille
        // (comptée sur tous les points) au lieu d'afficher un sous-ensemble.
        for (let attempt = 0; payload?.hasMore === true && attempt < 2; attempt += 1) {
          if (!config.aggregate) break;
          const next = payload?.grid
            ? Number(payload.grid) * 4
            : Math.max(Number(config.aggregate) || 0.005, gridForHeight());
          if (!(next > 0)) break;
          params.set('grid', String(next));
          payload = await fetchPayload(`${config.endpoint}?${params}`);
        }
        points = Array.isArray(payload?.points) ? payload.points : [];
        aggregated = Boolean(payload?.grid);
        // Une route qui répond sans JSON — un site publié sans serveur rend sa
        // page — ne donne aucun point : le relevé publié prend alors sa place.
        if (!points.length) {
          const fallback = await loadStaticSnapshot();
          if (fallback) {
            points = fallback.points;
            aggregated = fallback.maille;
          }
        }
        error = null;
        statusMessage = points.length ? LOADED : EMPTY;
      } catch (loadError) {
        const fallback = await loadStaticSnapshot();
        if (fallback) {
          points = fallback.points;
          aggregated = fallback.maille;
          error = null;
          statusMessage = points.length ? LOADED : EMPTY;
        } else {
          points = [];
          error = loadError;
          statusMessage = UNAVAILABLE;
        }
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
    // The panel groups indicators by domain instead of dumping fifty rows
    // under "Other layers". These are display metadata, not map data.
    panelGroup: config.panelGroup,
    panelGroupOrder: config.panelGroupOrder,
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
      activeLevel = targetLevel();
      cameraListener = () => {
        updateLevel();
        scheduleReload();
      };
      viewer.camera.changed.addEventListener(cameraListener);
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
      if (reloadTimer) {
        clearTimeout(reloadTimer);
        reloadTimer = null;
      }
      if (cameraListener && viewer?.camera?.changed) {
        viewer.camera.changed.removeEventListener(cameraListener);
      }
      cameraListener = null;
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

    /** Ce que la scène contient réellement pour cette couche, après rendu. */
    getRenderStats() {
      return {
        label: config.label,
        color: config.color,
        points: points.length,
        visiblePoints: visiblePoints().length,
        drawn: collection ? collection.length : 0,
        aggregated,
        visible: Boolean(enabled && collection?.show),
        activeLevel,
        levels: config.levelList || [],
        estimated: points.filter((point) => point.positionEstimated === true)
          .length,
      };
    },

    getStats() {
      const categories = atlasCategoryCounts(points);
      return {
        count: points.length,
        points: points.length,
        categories,
        categoryCount: Object.keys(categories).length,
        country: config.country,
        area: config.area,
        theme: config.theme,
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
