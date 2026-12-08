/**
 * Macro Data — points published by public statistical sources, lus à l'échelle
 * de la caméra.
 *
 * France: one point per commune, at its official centre, with the commune's
 * population. China: one point per county, plus GeoNames postal points whose
 * population is the containing county's 2020 census population. Europe: one
 * point per NUTS 3 region, at its official GISCO label point, with Eurostat's
 * published population. The rest of the world: one country point per World
 * Bank economy, at its capital, with the reported national indicators. The
 * country pieces add their own statistical rows; company counts are not part
 * of this layer: the business book owns them. The country route is asked to
 * exclude that metric, so the same establishments cannot appear here a second
 * time. Each point says what it measures (`metric` and `value`,
 * `population` kept as an alias) and where its position comes from
 * (`positionBasis`); the layer never interpolates a missing value nor spreads
 * a commune total over its postal codes.
 *
 * **L'échelle.** Le monde à l'écran ne dessine que les pays ; entrer dans un
 * pays fait répondre ses régions, puis ses villes, et les villes mesurées
 * deviennent une heatmap (poids normalisé sur la maille la plus dense). Le
 * choix du niveau et l'agrégation vivent dans `src/data/resolutionLadder.mjs` :
 * cette couche ne décide ni des seuils ni des sommes, elle applique l'échelle.
 * Dézoomer re-agrège au niveau supérieur — le globe ne garde jamais 50 000
 * points à l'écran.
 *
 * The data is local to this machine and the page is a thin reader of the
 * pipeline's `/api/pipeline/macro/*` routes, which connect the existing macro
 * sources to the MCP maison. A published static build has no Node provider and
 * shows the unavailable message rather than a fabricated map.
 *
 * @param {{overlayHost: object, fetchImpl?: Function}} options
 */
import * as Cesium from 'cesium';
import { msg } from '../../i18n/marker.js';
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
  heatCells,
  pickLevel,
  rowsAtLevel,
  levelLegend,
  shouldRedraw,
  viewRectangleDegrees,
} from '../../data/resolutionLadder.mjs';
import { frustumZoom, screenZoom } from '../../viz/viewSpan.js';
import { LADDER_LEVELS } from '../../data/resolutionLadder.mjs';
import {
  MACRO_LAYER_ID,
  macroColor,
  macroMetrics,
  macroSize,
} from './policy.js';
import { createLayerFade } from '../../viz/layerFade.js';
import {
  buildTerritories,
  loadTerritoryUnits,
  paintTerritories,
} from '../../viz/territoryLayer.js';
export * from './policy.js';

const OVERLAY_SOURCE_ID = MACRO_LAYER_ID;
const LABEL_LIMIT = 18;
/** Au-delà, la maille est trop fine pour l'écran : on garde les plus grands. */
const MAX_ROWS = 4000;
const CAMERA_DEBOUNCE_MS = 120;
const EMPTY = msg('No macro points yet. Load the public macro sources.');
const LOADED = msg('Macro data loaded');
const UNAVAILABLE = msg('Macro data unavailable');

/** Combien de points par niveau, pour dire ce que la donnée contient. */
function levelCounts(points) {
  const counts = {};
  for (const point of points) {
    const level = String(point.level || point.granularity || 'unknown');
    counts[level] = (counts[level] || 0) + 1;
  }
  return counts;
}

/**
 * Une maille agrégée se nomme par son lieu, sa valeur et ce qu'elle mesure :
 * deux pays peuvent publier des indicateurs différents, et un point muet sur
 * sa mesure se lirait comme le même chiffre partout.
 */
function rowLabel(row) {
  if (!Number.isFinite(row.value)) return row.label;
  const formatted = new Intl.NumberFormat('fr-FR', {
    maximumFractionDigits: 0,
  }).format(row.value);
  const unit = row.unit ? ` ${row.unit}` : '';
  const measure = row.measure ? String(row.measure).replace(/_/g, ' ') : null;
  return `${row.label} · ${formatted}${unit}${measure && measure !== row.unit ? ` · ${measure}` : ''}`;
}

export function createMacroLayer({
  overlayHost,
  fetchImpl = (...args) => fetch(...args),
} = {}) {
  if (!overlayHost) throw new TypeError('Macro Data requires an overlay host');
  let viewer = null;
  let collection = null;
  let enabled = false;
  let points = [];
  /** Les lignes réellement dessinées : un groupe par maille du niveau actif. */
  let drawn = [];
  /** Le poids de heatmap par clé de maille, au niveau fin seulement. */
  let heat = new Map();
  let activeLevel = null;
  /** Maille imposée par la feuille ; `null` rend la main au zoom. */
  let manualLevel = null;
  let viewState = null;
  let cameraAttached = false;
  let cameraTimer = null;
  /** Le filet de `camera.changed` : voir le commentaire de la couche PIB. */
  let cameraWatcher = null;
  let statusMessage = EMPTY;
  let lastUpdate = null;
  let error = null;
  let inflight = null;

  // A color is parsed once per country/metric, not once per point: parsing
  // 53 000 CSS colors was most of the render cost for a layer whose palette is
  // a handful of entries.
  const colorCache = new Map();
  const outlineColor = Cesium.Color.BLACK.withAlpha(0.8);

  // À la maille pays, la valeur d'un pays se lit sur son territoire. Les
  // anneaux sont ceux du pack Natural Earth embarqué ; un pays sans polygone
  // est compté dans le rapport, jamais déplacé ni inventé.
  let territories = null;
  let territoryUnits = null;
  let territoryLoading = null;
  let territoryReport = null;
  let legend = [];
  // Le fondu de couche : un seul canal, porté par l'horloge du module.
  const fade = createLayerFade({ durationMs: 460 });
  let fadeAlpha = 0;
  let fadeTimer = null;
  let overlayRows = [];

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
    const key = `${row.country || ''}|${row.regionCode || ''}|${row.metric || ''}|${alpha}`;
    let color = colorCache.get(key);
    if (!color) {
      color = Cesium.Color.fromCssColorString(
        macroColor(row.country, row.regionCode, row.metric),
      ).withAlpha(alpha);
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

  /** Ce que le niveau actif doit montrer, sans jamais mélanger deux mailles. */
  function resolveDrawn(level, bbox) {
    if (!level) return { rows: [], heat: new Map() };
    const atLevel = rowsAtLevel(points, level);
    const fine = level === 'region' || level === 'city';
    const scoped = fine ? filterByBbox(atLevel, bbox) : atLevel;
    const aggregated = aggregateAtLevel(scoped, level);
    const rows = aggregated.groups
      .filter(
        (group) =>
          Number.isFinite(group.lat) &&
          Number.isFinite(group.lon) &&
          (!fine || bboxContains(bbox, group.lat, group.lon)),
      )
      .sort((left, right) => (right.value ?? 0) - (left.value ?? 0))
      .slice(0, MAX_ROWS);
    const weights =
      level === 'city'
        ? new Map(
            heatCells(scoped, { level: 'city' }).map((cell) => [
              cell.key,
              cell,
            ]),
          )
        : new Map();
    return { rows, heat: weights };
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
      const weightCell = heat.get(row.key);
      const weight = weightCell ? weightCell.weight : null;
      const alpha = weight === null ? 0.9 : 0.28 + weight * 0.62;
      collection.add({
        position: Cesium.Cartesian3.fromDegrees(row.lon, row.lat),
        pixelSize:
          weight === null
            ? macroSize({ value: row.value })
            : Math.round(6 + weight * 26),
        color: colorFor(row, alpha),
        outlineColor,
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
        id: `${MACRO_LAYER_ID}:${row.key}`,
        position: Cesium.Cartesian3.fromDegrees(row.lon, row.lat),
        variant: 'label',
        title: rowLabel(row),
        accent: macroColor(row.country, row.region, row.metric),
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
   * fenêtre a bougé d'un quart : une caméra qui tremble ne repeint rien.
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
    const resolved = resolveDrawn(level, next.bbox);
    drawn = resolved.rows;
    heat = resolved.heat;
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
    if (!response.ok) throw new Error(`HTTP ${response.status} sur ${path}`);
    return response.json();
  }

  async function load() {
    if (inflight) return inflight;
    inflight = (async () => {
      const [local, world, regions, countries] = await Promise.allSettled([
        fetchPoints('/api/pipeline/macro/points?limit=60000'),
        fetchPoints('/api/pipeline/macro/world/points?limit=400'),
        fetchPoints('/api/pipeline/macro/regions/points?limit=4000'),
        fetchPoints(
          '/api/pipeline/macro/countries/points?limit=20000&exclude=companies',
        ),
      ]);
      const failures = [];
      const localPoints =
        local.status === 'fulfilled' && Array.isArray(local.value?.points)
          ? local.value.points
          : [];
      const worldPoints =
        world.status === 'fulfilled' && Array.isArray(world.value?.points)
          ? world.value.points
          : [];
      const regionPoints =
        regions.status === 'fulfilled' && Array.isArray(regions.value?.points)
          ? regions.value.points
          : [];
      const countryPoints =
        countries.status === 'fulfilled' &&
        Array.isArray(countries.value?.points)
          ? countries.value.points
          : [];
      if (local.status === 'rejected') failures.push(local.reason);
      if (world.status === 'rejected') failures.push(world.reason);
      if (regions.status === 'rejected') failures.push(regions.reason);
      if (countries.status === 'rejected') failures.push(countries.reason);
      points = [
        ...localPoints,
        ...worldPoints,
        ...regionPoints,
        ...countryPoints,
      ];
      error = failures.length
        ? new Error(
            failures.map((failure) => failure.message || failure).join(' · '),
          )
        : null;
      statusMessage = points.length ? LOADED : UNAVAILABLE;
      lastUpdate = Date.now();
      inflight = null;
      // Le premier choix se fait avec la caméra du moment : ouvrir la couche
      // déjà zoomé sur un pays montre ses villes, pas un globe de capitales.
      refresh({ force: true });
      return true;
    })();
    return inflight;
  }

  return {
    id: MACRO_LAYER_ID,
    name: 'Macro Data',
    icon: '▦',
    source:
      'INSEE / API Geo · China census · GeoNames · World Bank · registres pays (hors entreprises)',
    updateInterval: 6 * 60 * 60 * 1000,

    getSourceAvailability() {
      return { available: true, source: MACRO_LAYER_ID, reason: null };
    },

    init(nextViewer) {
      viewer = nextViewer;
      collection = new Cesium.PointPrimitiveCollection();
      collection.show = false;
      viewer.scene.primitives.add(collection);
      territories = new Cesium.CustomDataSource(
        `${MACRO_LAYER_ID}-territories`,
      );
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
        // Through the shared ledger: several layers want a finer
        // `percentageChanged`, and none may hand the coarse default back while
        // another still drives off the camera.
        claimCameraSensitivity(viewer.camera, MACRO_LAYER_ID, 0.05);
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
      // Le fondu sortant repeint les territoires jusqu'à zéro ; `tick` les vide.
      startFade(0);
      if (collection) collection.show = false;
      if (collection) collection.removeAll();
      if (cameraTimer) {
        clearTimeout(cameraTimer);
        cameraTimer = null;
      }
      if (viewer && cameraAttached) {
        viewer.camera.changed.removeEventListener(onCameraChanged);
        releaseCameraSensitivity(viewer.camera, MACRO_LAYER_ID);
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
      heat = new Map();
      viewState = null;
      activeLevel = null;
      overlayHost.clearSource(OVERLAY_SOURCE_ID);
      overlayHost.setVisible(OVERLAY_SOURCE_ID, false);
      if (viewer && cameraAttached) {
        viewer.camera.changed.removeEventListener(onCameraChanged);
        releaseCameraSensitivity(viewer.camera, MACRO_LAYER_ID);
        cameraAttached = false;
      }
      if (cameraWatcher) {
        clearInterval(cameraWatcher);
        cameraWatcher = null;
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

    /** Les mailles réellement dessinées, au niveau que la caméra a choisi. */
    getDrawnRows() {
      return drawn.slice();
    },

    /** Les poids de heatmap du niveau ville : ce qu'un rendu raster consomme. */
    getHeatCells() {
      return [...heat.values()];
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
      const countries = new Set(points.map((point) => point.country));
      return {
        count: points.length,
        points: points.length,
        countries: countries.size,
        withPopulation: points.filter((point) =>
          Number.isFinite(point.population),
        ).length,
        // What the layer measures, per metric: a register point is counted as
        // a company point, not silently read as a point without population.
        metrics: macroMetrics(points),
        levels: levelCounts(points),
        resolution: {
          level: activeLevel,
          levels: LADDER_LEVELS,
          zoom: viewState?.zoom ?? null,
          drawn: drawn.length,
          heat: heat.size,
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
      return points.slice(0, maxCount).map((point) => ({ ...point }));
    },
  };
}
