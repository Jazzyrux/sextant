import { createDirectionsSource } from '../layers/directions/source.js';
import { createRecentImagerySource } from '../layers/recentImagery/source.js';
import { createOpenFreeMapSource } from '../sources/openFreeMap.js';
import {
  createFlightSource,
  createMilitarySource,
  createVesselSource,
} from '../sources/live/standalone.js';
import { createCctvSource } from '../layers/cctv/source.js';
import { createRadioSource } from '../layers/radio/source.js';
import { createTransitSource } from '../layers/transit/source.js';
import { createRailSource } from '../layers/rail/source.js';
import { createTrafficSource } from '../layers/traffic/source.js';
import { createBikeshareSource } from '../layers/bikeshare/source.js';
import { createInstallationSource } from '../layers/installations/source.js';
import { createSatelliteSource } from '../layers/satellites/source.js';
import { createLaunchSource } from '../layers/launches/source.js';
import { createAlprTileSource } from '../layers/alpr/source.js';
import { createWeatherSource } from '../layers/weather/source.js';
import { createCycloneSource } from '../layers/cyclones/source.js';
import { createWindSource } from '../layers/wind/source.js';
import { createFirmsSource } from '../layers/firms/source.js';
import { createGhostMapsSource } from '../layers/ghostMaps/source.js';
import { createNewsSource } from '../layers/news/source.js';
import { createShipwrecksSource } from '../layers/shipwrecks/source.js';
import { createMapillarySource } from '../layers/streetLevel/providers/mapillary/source.js';
import { createReferenceSources } from '../sources/reference.js';
import { createPipelineFetch } from '../sources/pipelineFetch.js';
export { createReferenceSources as createStandaloneReferenceSources } from '../sources/reference.js';

/** Select standalone providers without starting their acquisition. */
export function createStandaloneLayerSources(
  overrides = {},
  { createMapTiles = createOpenFreeMapSource, pipelineSources = false } = {},
) {
  if (!overrides || typeof overrides !== 'object' || Array.isArray(overrides))
    throw new TypeError('Source overrides must be an object');
  // The opt-in keeps unit tests on their exact fixture URLs while the running
  // app sends live source reads through the pipeline gateway.
  const fetchImpl = pipelineSources ? createPipelineFetch() : undefined;
  const trafficTiles = createMapTiles({
    fetchImpl,
    selectDecoded: ({ roads }) => ({ roads }),
  });
  const installationTiles = createMapTiles({
    fetchImpl,
    selectDecoded: ({ military }) => ({ military }),
  });
  const defaults = {
    ...createReferenceSources({ fetchImpl }),
    directions: createDirectionsSource({ fetchImpl }),
    'recent-imagery': createRecentImagerySource({ fetchImpl }),
    flights: createFlightSource({ fetchImpl }),
    military: createMilitarySource({ fetchImpl }),
    vessels: createVesselSource({
      fetchImpl,
      apiUrl: import.meta.env?.VITE_AIS_LIVE_API_URL || '/api/vessels',
      // Resolved against the document's address, which a panel host may
      // serve from its own scheme.
      origin: () => globalThis.document?.baseURI ?? 'http://localhost',
    }),
    cctv: createCctvSource({ fetchImpl }),
    radio: createRadioSource({ fetchImpl }),
    traffic: createTrafficSource({
      fetchImpl,
      tileFetchImpl: fetchImpl,
      mapTiles: trafficTiles,
    }),
    transit: createTransitSource({ fetchImpl }),
    rail: createRailSource({ fetchImpl }),
    bikeshare: createBikeshareSource({ fetchImpl }),
    installations: createInstallationSource({
      fetchImpl,
      tileFetchImpl: fetchImpl,
      mapTiles: installationTiles,
    }),
    satellites: createSatelliteSource({ fetchImpl }),
    launches: createLaunchSource({ fetchImpl }),
    alpr: createAlprTileSource({ tileFetchImpl: fetchImpl }),
    firms: createFirmsSource({ fetchImpl }),
    's2-ghostmaps': createGhostMapsSource({ fetchImpl }),
    // Same-origin /api/news: the local server proxies GEV_NEWS_ORIGIN and,
    // without it, answers "not configured", which the layer shows as
    // unavailable without retrying.
    news: createNewsSource({ fetchImpl }),
    shipwrecks: createShipwrecksSource({ fetchImpl }),
    wind: createWindSource({ fetchImpl }),
    weather: createWeatherSource({ fetchImpl }),
    cyclones: createCycloneSource({ fetchImpl }),
    mapillary: createMapillarySource({
      fetchImpl,
      token: import.meta.env?.MAPILLARY_CLIENT_TOKEN || '',
    }),
  };
  for (const name of Object.keys(overrides)) {
    if (!Object.hasOwn(defaults, name))
      throw new TypeError(`Unknown source: ${name}`);
  }
  return { ...defaults, ...overrides };
}
