import * as Cesium from 'cesium';
import { msg } from '../../i18n/marker.js';
import {
  MACRO_LAYER_ID,
  macroColor,
  macroLabel,
  macroMetric,
  macroMetrics,
  macroSize,
} from './policy.js';
export * from './policy.js';

const OVERLAY_SOURCE_ID = MACRO_LAYER_ID;
const LABEL_LIMIT = 18;
const EMPTY = msg('No macro points yet. Load the public macro sources.');
const LOADED = msg('Macro data loaded');
const UNAVAILABLE = msg('Macro data unavailable');

/**
 * Macro Data — points published by public statistical sources.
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
 * The data is local to this machine and the page is a thin reader of the
 * pipeline's `/api/pipeline/macro/*` routes, which connect the existing macro
 * sources to the MCP maison. A published static build has no Node provider and
 * shows the unavailable message rather than a fabricated map.
 *
 * @param {{overlayHost: object, fetchImpl?: Function}} options
 */
export function createMacroLayer({
  overlayHost,
  fetchImpl = (...args) => fetch(...args),
} = {}) {
  if (!overlayHost) throw new TypeError('Macro Data requires an overlay host');
  let viewer = null;
  let collection = null;
  let enabled = false;
  let points = [];
  let statusMessage = EMPTY;
  let lastUpdate = null;
  let error = null;
  let inflight = null;

  // A color is parsed once per country/metric, not once per point: parsing
  // 53 000 CSS colors was most of the render cost for a layer whose palette is
  // a handful of entries.
  const colorCache = new Map();
  const outlineColor = Cesium.Color.BLACK.withAlpha(0.8);

  function colorFor(point, alpha) {
    const key = `${point.country || ''}|${point.regionCode || ''}|${point.metric || ''}|${alpha}`;
    let color = colorCache.get(key);
    if (!color) {
      color = Cesium.Color.fromCssColorString(
        macroColor(point.country, point.regionCode, point.metric),
      ).withAlpha(alpha);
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
      const value = macroMetric(point).value;
      placed.push({ point, value });
      collection.add({
        position: Cesium.Cartesian3.fromDegrees(point.lon, point.lat),
        pixelSize: macroSize(point),
        color: colorFor(point, value !== null ? 0.9 : 0.45),
        outlineColor,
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
        id: `${MACRO_LAYER_ID}:${point.id}`,
        position: Cesium.Cartesian3.fromDegrees(point.lon, point.lat),
        variant: 'label',
        title: macroLabel(point),
        accent: macroColor(point.country, point.regionCode, point.metric),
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
      render();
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
