import * as Cesium from 'cesium';
import { msg } from '../../i18n/marker.js';
import {
  CKAN_GEOJSON_FILL,
  CKAN_GEOJSON_LAYER_ID,
  CKAN_GEOJSON_STROKE,
  ckanGeoFeatureLabel,
  ckanGeoFeatureTitle,
} from './policy.js';
export * from './policy.js';

const EMPTY = msg('No CKAN GeoJSON features');
const LOADED = msg('CKAN GeoJSON loaded');
const UNAVAILABLE = msg('CKAN GeoJSON unavailable');

/**
 * CKAN GeoJSON — the portal's GeoJSON resources as one data source.
 *
 * The pipeline reads the catalog, downloads a bounded number of GeoJSON
 * resources and merges their features. This layer draws that collection with
 * Cesium's GeoJsonDataSource; a resource that failed stays in `errors` and the
 * feature count is the number actually merged.
 *
 * @param {{overlayHost?: object, fetchImpl?: Function}} options
 */
export function createCkanGeoLayer({
  fetchImpl = (...args) => fetch(...args),
  portal = null,
  query = '',
  maxPages = 3,
  maxPackages = 300,
  maxResources = 3,
} = {}) {
  let viewer = null;
  let enabled = false;
  let dataSource = null;
  let features = [];
  let sources = [];
  let errors = [];
  let truncated = false;
  let statusMessage = EMPTY;
  let lastUpdate = null;
  let error = null;
  let inflight = null;

  function removeSource() {
    if (dataSource && viewer?.dataSources) {
      try {
        viewer.dataSources.remove(dataSource, true);
      } catch {
        // The scene may already be gone.
      }
    }
    dataSource = null;
  }

  async function load() {
    if (inflight) return inflight;
    inflight = (async () => {
      try {
        removeSource();
        const params = new URLSearchParams({
          maxPages: String(maxPages),
          maxPackages: String(maxPackages),
          maxResources: String(maxResources),
        });
        if (portal) params.set('portal', portal);
        if (query) params.set('q', query);
        const response = await fetchImpl(
          `/api/pipeline/ckan/geojson?${params}`,
          { headers: { Accept: 'application/json' }, cache: 'no-store' },
        );
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const payload = await response.json();
        features = Array.isArray(payload?.geojson?.features)
          ? payload.geojson.features
          : [];
        sources = Array.isArray(payload?.sources) ? payload.sources : [];
        errors = Array.isArray(payload?.errors) ? payload.errors : [];
        truncated = payload?.truncated === true;
        if (features.length && viewer?.dataSources) {
          dataSource = await Cesium.GeoJsonDataSource.load(
            { type: 'FeatureCollection', features },
            {
              clampToGround: false,
              stroke: Cesium.Color.fromCssColorString(CKAN_GEOJSON_STROKE),
              fill: Cesium.Color.fromCssColorString(
                CKAN_GEOJSON_FILL,
              ).withAlpha(0.22),
              strokeWidth: 2,
              markerColor: Cesium.Color.fromCssColorString(CKAN_GEOJSON_STROKE),
              markerSize: 7,
            },
          );
          dataSource.name = 'CKAN GeoJSON';
          dataSource.show = enabled;
          viewer.dataSources.add(dataSource);
        }
        error = null;
        statusMessage = features.length ? LOADED : EMPTY;
      } catch (loadError) {
        features = [];
        sources = [];
        errors = [];
        error = loadError;
        statusMessage = UNAVAILABLE;
      } finally {
        lastUpdate = Date.now();
        inflight = null;
      }
      return true;
    })();
    return inflight;
  }

  return {
    id: CKAN_GEOJSON_LAYER_ID,
    name: msg('CKAN GeoJSON'),
    icon: '◇',
    source: 'CKAN · GeoJSON via pipeline',
    updateInterval: 15 * 60 * 1000,

    getSourceAvailability() {
      return { available: true, source: CKAN_GEOJSON_LAYER_ID, reason: null };
    },

    init(nextViewer) {
      viewer = nextViewer;
    },

    enable() {
      enabled = true;
      if (dataSource) dataSource.show = true;
      void load();
      return true;
    },

    disable() {
      enabled = false;
      if (dataSource) dataSource.show = false;
      return true;
    },

    async update() {
      if (!enabled) return true;
      return load();
    },

    destroy() {
      enabled = false;
      removeSource();
      features = [];
      sources = [];
      errors = [];
      viewer = null;
    },

    getStats() {
      return {
        count: features.length,
        features: features.length,
        resources: sources.length,
        errors: errors.length,
        truncated,
        lastUpdate,
        error: error ? error.message : null,
        statusMessage,
      };
    },

    getAnalystRecords(maxCount = 2000) {
      if (!enabled) return [];
      return features.slice(0, maxCount).map((feature) => ({
        ...feature.properties,
        label: ckanGeoFeatureLabel(feature),
        title: ckanGeoFeatureTitle(feature),
      }));
    },
  };
}
