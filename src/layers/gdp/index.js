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
  levelLegend,
  pickLevel,
  rowsAtLevel,
  shouldRedraw,
  viewRectangleDegrees,
} from '../../data/resolutionLadder.mjs';
import { frustumZoom, screenZoom } from '../../viz/viewSpan.js';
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
import { createLayerFade } from '../../viz/layerFade.js';
import {
  buildTerritories,
  loadTerritoryUnits,
  paintTerritories,
} from '../../viz/territoryLayer.js';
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
  /** Maille imposée par la feuille ; `null` rend la main au zoom. */
  let manualLevel = null;
  let viewState = null;
  let cameraAttached = false;
  let cameraTimer = null;
  /**
   * Le filet de `camera.changed`.
   *
   * L'événement ne part que si la caméra bouge de `percentageChanged` ; un
   * zoom continu, une restitution d'état ou un panoramique tactile peuvent le
   * laisser muet, et la couche restait alors à la maille pays une fois entrée
   * dans un pays. Une lecture périodique de la largeur vue rattrape le coup :
   * `refresh()` ne repeint que si la maille ou la fenêtre a changé.
   */
  let cameraWatcher = null;
  let statusMessage = EMPTY;
  let lastUpdate = null;
  let error = null;
  let inflight = null;
  const colorCache = new Map();

  // Le territoire : à la maille pays, la valeur se lit sur le pays lui-même,
  // pas sur une pastille posée dessus. Les anneaux viennent du pack Natural
  // Earth déjà embarqué ; un pays sans polygone est compté, jamais inventé.
  let territories = null;
  let territoryUnits = null;
  let territoryLoading = null;
  let territoryReport = null;
  let legend = [];
  // Le fondu de couche : un canal, l'horloge du module, jamais un second
  // état de visibilité.
  const fade = createLayerFade({ durationMs: 460 });
  let fadeAlpha = 0;
  let fadeTimer = null;
  let overlayRows = [];

  /** `requestAnimationFrame` quand la page en a un, une horloge sinon. */
  const raf =
    typeof globalThis.requestAnimationFrame === 'function'
      ? globalThis.requestAnimationFrame.bind(globalThis)
      : (fn) => setTimeout(fn, 16);
  const caf =
    typeof globalThis.cancelAnimationFrame === 'function'
      ? globalThis.cancelAnimationFrame.bind(globalThis)
      : clearTimeout;

  function applyOverlay(alpha) {
    if (!enabled) return;
    overlayHost.setEntries(OVERLAY_SOURCE_ID, overlayRows, {
      cohortLimit: LABEL_LIMIT,
      collisionCapacity: LABEL_LIMIT,
      moving: false,
      alpha,
    });
  }

  /** Le fondu repeint les territoires par paliers, pas à chaque image. */
  function tick() {
    fadeTimer = null;
    const before = fadeAlpha;
    fadeAlpha = fade.alpha();
    if (territories?.show && Math.abs(fadeAlpha - before) > 0.12)
      paintTerritoryFills();
    if (enabled) applyOverlay(fadeAlpha);
    if (fade.done()) {
      if (fadeAlpha <= 0.001) {
        if (collection) collection.show = false;
        if (territories) {
          territories.entities.removeAll();
          territories.show = false;
        }
      }
      return;
    }
    fadeTimer = raf(tick);
  }

  function startFade(target) {
    fade.begin(target);
    fadeAlpha = fade.alpha();
    if (fadeTimer) caf(fadeTimer);
    fadeTimer = raf(tick);
  }

  const legendFormat = new Intl.NumberFormat('fr-FR', {
    notation: 'compact',
    maximumFractionDigits: 1,
  });
  const compactLegendValue = (value) => legendFormat.format(value);

  function ensureTerritoryUnits() {
    if (territoryUnits || territoryLoading) return;
    territoryLoading = loadTerritoryUnits()
      .then((units) => {
        territoryUnits = units;
        territoryLoading = null;
        if (enabled) render();
      })
      .catch((failure) => {
        territoryLoading = null;
        territoryReport = { error: String(failure?.message || failure) };
      });
  }

  /** Remplit les pays du niveau pays, ou vide la couche aux mailles fines. */
  function paintTerritoryFills() {
    if (!territories) return 0;
    if (activeLevel !== 'country' || !territoryUnits || !drawn.length) {
      territories.entities.removeAll();
      territories.show = false;
      legend = [];
      territoryReport = null;
      return 0;
    }
    // Compact labels: the sheet is narrow, and "9,4 M – 17,8 M" reads better
    // there than a full grouped number per class.
    const built = buildTerritories({
      rows: drawn,
      units: territoryUnits,
      format: compactLegendValue,
    });
    legend = built.legend;
    territoryReport = {
      measured: built.measured,
      missing: built.missing.length,
      unmatched: built.unmatched.length,
      parts: built.fills.length,
    };
    // Pendant un fondu sortant la couche n'est plus `enabled` mais doit rester
    // visible jusqu'à zéro : c'est `fadeAlpha` qui décide, pas le drapeau.
    territories.show = enabled || fadeAlpha > 0.001;
    return paintTerritories({
      Cesium,
      dataSource: territories,
      fills: built.fills,
      alpha: fadeAlpha,
    });
  }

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
    // 1. La mesure à l'écran : deux points posés sur l'ellipsoïde. Elle vaut en
    //    vue plate comme en 3D, là où la hauteur de caméra et le rectangle vu
    //    annonçaient tous deux « monde » alors qu'on était dans un pays.
    const measured = screenZoom({ Cesium, scene, camera });
    if (measured)
      return {
        zoom: measured.zoom,
        span: measured.span,
        bbox,
        source: 'screen',
      };
    // 2. La vue aplatie : le frustum orthographique porte la largeur en mètres.
    const flat = frustumZoom({ camera });
    if (flat)
      return { zoom: flat.zoom, span: flat.span, bbox, source: 'frustum' };
    // 3. Sinon la hauteur — et le mode est déclaré, pas silencieusement monde.
    return { zoom: zoom ?? 0, bbox, source: zoom === null ? 'none' : 'height' };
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
    const countryLevel = activeLevel === 'country';
    if (countryLevel) ensureTerritoryUnits();
    else if (territories) {
      territories.entities.removeAll();
      territories.show = false;
      territoryReport = null;
    }
    collection.show = !countryLevel;
    collection.removeAll();
    if (countryLevel) {
      paintTerritoryFills();
    } else {
      // La légende suit la maille : les cellules dessinées, leur nombre et
      // l'étendue réellement mesurée à ce niveau.
      legend = levelLegend({
        level: activeLevel,
        rows: drawn,
        format: compactLegendValue,
      });
    }
    const rowsToDraw = countryLevel ? [] : drawn;
    const overlay = [];
    for (const row of rowsToDraw) {
      // Une cellule sans mesure reste absente : jamais dessinée à zéro.
      if (!Number.isFinite(row.value)) continue;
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
    overlayRows = overlay;
    if (enabled) applyOverlay(fadeAlpha);
  }

  /**
   * Recalcule le niveau et ne repeint que si le zoom a changé de maille ou si la
   * fenêtre a bougé d'un quart — le globe ne repeint pas à chaque image.
   */
  function refresh({ force = false } = {}) {
    if (!collection) return false;
    const view = cameraView();
    // Une maille imposée par la feuille l'emporte sur le zoom, sans le remplacer.
    const level =
      manualLevel ?? pickLevel(view?.zoom ?? 0, availableLevels(points));
    const fine = level === 'region' || level === 'city';
    const next = {
      level,
      zoom: view?.zoom ?? 0,
      source: view?.source ?? null,
      span: view?.span ?? null,
      bbox: fine ? (view?.bbox ?? null) : null,
    };
    if (!force && !shouldRedraw(viewState, next)) {
      // La vue a bougé sans changer de maille : la mesure publiée suit quand
      // même, sinon la feuille afficherait un zoom périmé.
      if (viewState)
        viewState = {
          ...viewState,
          zoom: next.zoom,
          source: next.source,
          span: next.span,
        };
      return false;
    }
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
      territories = new Cesium.CustomDataSource(`${GDP_LAYER_ID}-territories`);
      territories.show = false;
      viewer.dataSources.add(territories);
      overlayHost.setVisible(OVERLAY_SOURCE_ID, false);
    },

    enable() {
      enabled = true;
      if (collection) collection.show = true;
      overlayHost.setVisible(OVERLAY_SOURCE_ID, true);
      startFade(1);
      if (viewer && !cameraAttached) {
        viewer.camera.changed.addEventListener(onCameraChanged);
        claimCameraSensitivity(viewer.camera, GDP_LAYER_ID, 0.05);
        cameraAttached = true;
      }
      if (!cameraWatcher) {
        cameraWatcher = setInterval(() => {
          if (enabled) refresh();
        }, 1500);
      }
      refresh({ force: true });
      void load();
      return true;
    },

    disable() {
      enabled = false;
      // Le fondu sortant repeint les territoires jusqu'à zéro avant de les
      // vider : c'est `tick` qui les retire, pas ce chemin synchrone.
      startFade(0);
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
      if (cameraWatcher) {
        clearInterval(cameraWatcher);
        cameraWatcher = null;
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
      if (cameraWatcher) {
        clearInterval(cameraWatcher);
        cameraWatcher = null;
      }
      if (collection && viewer) {
        try {
          viewer.scene.primitives.remove(collection);
        } catch {
          // The scene may already be torn down with the page.
        }
      }
      if (fadeTimer) {
        caf(fadeTimer);
        fadeTimer = null;
      }
      if (territories && viewer) {
        try {
          viewer.dataSources.remove(territories, true);
        } catch {
          // The scene may already be torn down with the page.
        }
      }
      territories = null;
      legend = [];
      territoryReport = null;
      overlayRows = [];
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

    /** La légende du rendu en cours, sans recalculer les statistiques. */
    getLegendRows() {
      return legend.slice(0, 8);
    },

    /** La maille que la caméra a fait choisir : monde, pays, région, ville. */
    getLevel() {
      return activeLevel;
    },

    /** La maille, le zoom qui l'a fait choisir et son origine. */
    getScale() {
      return {
        level: activeLevel,
        zoom: viewState?.zoom ?? null,
        source: viewState?.source ?? null,
        span: viewState?.span ?? null,
        manual: manualLevel,
        cells: drawn.length,
      };
    },

    /** Impose une maille (`null` : le zoom reprend la main). */
    setScaleLevel(level) {
      manualLevel = typeof level === 'string' ? level : null;
      refresh({ force: true });
      return true;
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
        // La maille et la légende du rendu en cours : ce que le panneau montre.
        level: activeLevel,
        legend,
        territories: territoryReport,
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
