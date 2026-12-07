import * as Cesium from 'cesium';
import { msg } from '../../i18n/marker.js';
import { tn } from '../../i18n/index.js';
import {
  CKAN_SERVICES_LAYER_ID,
  ckanServiceKind,
  ckanServiceLabel,
  ckanServiceTitle,
  ckanWmsLayers,
  ckanWmsServiceUrl,
} from './policy.js';
export * from './policy.js';

const EMPTY = msg('No CKAN services discovered');
const LOADED = msg('CKAN services loaded');
const UNAVAILABLE = msg('CKAN services unavailable');

/**
 * CKAN Services — the WMS and ArcGIS layers the CKAN catalog publishes.
 *
 * The pipeline analyzes a portal and returns its services with their own
 * URLs. This layer drapes the ones Cesium can render; WFS is counted as
 * skipped, because a feature service is not an imagery layer. A service whose
 * URL is absent or whose WMS layer name cannot be read is named in `errors`,
 * not silently replaced by a guessed layer.
 *
 * @param {{overlayHost?: object, fetchImpl?: Function}} options
 */
export function createCkanServicesLayer({
  fetchImpl = (...args) => fetch(...args),
  portal = null,
  query = '',
  maxPages = 3,
  maxPackages = 100,
} = {}) {
  let viewer = null;
  let enabled = false;
  let services = [];
  let overlays = [];
  let errors = [];
  let statusMessage = EMPTY;
  let lastUpdate = null;
  let error = null;
  let inflight = null;

  function removeOverlays() {
    if (!viewer?.imageryLayers) {
      overlays = [];
      return;
    }
    for (const layer of overlays) {
      try {
        viewer.imageryLayers.remove(layer, true);
      } catch {
        // The scene may already be gone.
      }
    }
    overlays = [];
  }

  async function addService(service) {
    const kind = ckanServiceKind(service);
    if (kind === 'wfs') return { skipped: 'WFS' };
    if (!service?.url) return { error: 'URL absente' };
    if (!viewer?.imageryLayers) return { error: 'scène absente' };
    let provider;
    if (kind === 'wms') {
      const layers = ckanWmsLayers(service);
      if (!layers) return { error: 'nom de couche WMS illisible' };
      provider = new Cesium.WebMapServiceImageryProvider({
        url: ckanWmsServiceUrl(service.url),
        layers,
        parameters: { transparent: true, format: 'image/png' },
        enablePickFeatures: false,
      });
    } else if (kind === 'arcgis') {
      provider = await Cesium.ArcGisMapServerImageryProvider.fromUrl(
        service.url,
        { enablePickFeatures: false },
      );
    } else {
      return { skipped: kind || 'inconnu' };
    }
    const layer = viewer.imageryLayers.addImageryProvider(provider);
    layer.alpha = 0.78;
    layer.show = enabled;
    overlays.push(layer);
    return { added: true };
  }

  async function load() {
    if (inflight) return inflight;
    inflight = (async () => {
      try {
        removeOverlays();
        const params = new URLSearchParams({
          maxPages: String(maxPages),
          maxPackages: String(maxPackages),
        });
        if (portal) params.set('portal', portal);
        if (query) params.set('q', query);
        const response = await fetchImpl(
          `/api/pipeline/ckan/services?${params}`,
          { headers: { Accept: 'application/json' }, cache: 'no-store' },
        );
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const payload = await response.json();
        services = Array.isArray(payload?.services) ? payload.services : [];
        errors = Array.isArray(payload?.errors) ? payload.errors.slice() : [];
        const skipped = [];
        for (const service of services) {
          if (overlays.length >= 8) break;
          try {
            const result = await addService(service);
            if (result.skipped) skipped.push(result.skipped);
            if (result.error)
              errors.push({
                resource: ckanServiceLabel(service),
                error: result.error,
              });
          } catch (serviceError) {
            errors.push({
              resource: ckanServiceLabel(service),
              error: String(serviceError?.message || serviceError).slice(
                0,
                200,
              ),
            });
          }
        }
        error = null;
        statusMessage = services.length ? LOADED : EMPTY;
        if (skipped.length)
          statusMessage = `${statusMessage} · ${tn(
            skipped.length,
            '{count} ignoré(s)',
            '{count} ignoré(s)',
          )}`;
      } catch (loadError) {
        services = [];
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
    id: CKAN_SERVICES_LAYER_ID,
    name: msg('CKAN Services'),
    icon: '◈',
    source: 'CKAN · WMS / ArcGIS via pipeline',
    updateInterval: 15 * 60 * 1000,

    getSourceAvailability() {
      return { available: true, source: CKAN_SERVICES_LAYER_ID, reason: null };
    },

    init(nextViewer) {
      viewer = nextViewer;
    },

    enable() {
      enabled = true;
      for (const layer of overlays) layer.show = true;
      void load();
      return true;
    },

    disable() {
      enabled = false;
      removeOverlays();
      return true;
    },

    async update() {
      if (!enabled) return true;
      return load();
    },

    destroy() {
      enabled = false;
      removeOverlays();
      services = [];
      errors = [];
      viewer = null;
    },

    getStats() {
      return {
        count: services.length,
        services: services.length,
        overlays: overlays.length,
        wms: services.filter((service) => ckanServiceKind(service) === 'wms')
          .length,
        arcgis: services.filter(
          (service) => ckanServiceKind(service) === 'arcgis',
        ).length,
        wfs: services.filter((service) => ckanServiceKind(service) === 'wfs')
          .length,
        errors: errors.length,
        lastUpdate,
        error: error ? error.message : null,
        statusMessage,
      };
    },

    getAnalystRecords(maxCount = 2000) {
      if (!enabled) return [];
      return services.slice(0, maxCount).map((service) => ({
        ...service,
        title: ckanServiceTitle(service),
      }));
    },
  };
}
