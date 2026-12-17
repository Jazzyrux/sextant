import { resolveCatalogSources } from './sourceComposition.js';
import { createWeatherClock } from '../layers/weather/clock.js';
import { worldClock } from '../time/worldClock.js';
import { NEWS_LAYER_ID } from '../layers/news/model.js';
import { createWeatherLayer } from '../layers/weather/index.js';
import { createApplicationCyclones } from './layers/cyclones.js';
import { createWindLayer } from '../layers/wind/index.js';
import { createLayerCatalog } from './catalog.js';
import { LAYER_STATE_REGISTRY } from '../data/layerState.js';
import { createMilitaryRegistry } from '../layers/aircraft/classification.js';
import { createApplicationFlights } from './layers/flights.js';
import { createApplicationMilitary } from './layers/militaryFlights.js';
import { createApplicationVessels } from './layers/aisLiveVessels.js';
import { createApplicationCctv } from './layers/cctv.js';
import { createApplicationRadio } from './layers/radio.js';
import { createApplicationTraffic } from './layers/traffic.js';
import { createApplicationBikeshare } from './layers/bikeshare.js';
import { createApplicationDirections } from './layers/directions.js';
import { createApplicationRecentImagery } from './layers/recentImagery.js';
import { createApplicationOsmPlaces } from './layers/osmPlaces.js';
import { createApplicationBusinesses } from './layers/businesses.js';
import { createApplicationMarketCells } from './layers/marketCells.js';
import { createApplicationMarketRoutes } from './layers/marketRoutes.js';
import { createApplicationMarketReference } from './layers/marketReference.js';
import { createApplicationMacro } from './layers/macro.js';
import { createApplicationGdp } from './layers/gdp.js';
import { createApplicationDefibrillators } from './layers/defibrillators.js';
import { createApplicationLibraries } from './layers/libraries.js';
import { createApplicationPharmacies } from './layers/pharmacies.js';
import { createApplicationAtlas } from './layers/atlas.js';
import { atlasMetadata } from '../layers/atlas/registry.js';
import { createApplicationRegisterCoverage } from './layers/registerCoverage.js';
import { createApplicationAustralia } from './layers/australia.js';
import { createApplicationTransit } from './layers/transit.js';
import { createApplicationRail } from './layers/rail.js';
import { createApplicationInstallations } from './layers/militaryInstallations.js';
import { createApplicationSatellites } from './layers/satellites.js';
import { createApplicationLaunches } from './layers/rocketLaunches.js';
import { createApplicationAlpr } from './layers/alprCameras.js';
import { createApplicationLocalAdsb } from './layers/localAdsb.js';
import { createApplicationAwareness } from './layers/militaryAwareness.js';
import { createApplicationFirms } from './layers/firms.js';
import { createLiveSourceLayers } from '../layers/liveSources/index.js';
import { createApplicationWorldFeeds } from './layers/worldFeeds.js';
import { createApplicationGeometryLines } from './layers/geometry.js';
import { createApplicationWindField } from './layers/windField.js';
import { createApplicationConflits } from './layers/conflits.js';
import { createApplicationNucleaire } from './layers/nucleaire.js';
import { createApplicationMatieresPremieres } from './layers/matieresPremieres.js';
import { createApplicationTech } from './layers/tech.js';
import { createApplicationIndicePays } from './layers/indicePays.js';
import { createApplicationPlacesFinancieres } from './layers/placesFinancieres.js';
import { createApplicationSpatioports } from './layers/spatioports.js';
import { createApplicationEnergie } from './layers/energie.js';
import { createApplicationSocietePositive } from './layers/societePositive.js';
import { createApplicationPipelines } from './layers/pipelines.js';
import { createApplicationDeplacements } from './layers/deplacements.js';
import { createApplicationPannes } from './layers/pannes.js';
import { createApplicationCyber } from './layers/cyber.js';
import { createApplicationReservoirs } from './layers/reservoirs.js';
import { createApplicationInvestissements } from './layers/investissements.js';
import { createApplicationSante } from './layers/sante.js';
import { createApplicationSanctions } from './layers/sanctions.js';
import { createApplicationEarthquakes } from './layers/earthquakes.js';
import { createApplicationAirQuality } from './layers/airQuality.js';
import { createApplicationFirePerimeters } from './layers/perimeters.js';
import { createApplicationGnssIntegrity } from './layers/gnss.js';
import { createApplicationGhostMaps } from './layers/ghostMaps.js';
import { createApplicationShipwrecks } from './layers/shipwrecks.js';
import { createApplicationDroneAirspace } from './layers/droneAirspace.js';
import { createApplicationNews } from './layers/news.js';
import { createApplicationWildlifeSightings } from './layers/wildlifeSightings.js';
import { createApplicationCables } from './layers/submarineCables.js';
import { createOsmOverlayLayers } from '../data/osmOverlays.js';
import { createApplicationStreetLevel } from './layers/streetLevel.js';
import { createInfrastructureLayers } from '../data/infrastructure.js';
import { localGeoJsonServices } from './localGeojsonServices.js';
import { createBhoteKoshiEventLayer } from '../data/bhoteKoshiEvent.js';
import { createBhoteKoshiLocatorLayer } from '../data/bhoteKoshiLocator.js';

/**
 * Hardware-local layers are registered like any other but never enter share
 * links or stored layer state: another browser cannot have this receiver.
 */
export const LOCAL_ONLY_LAYER_METADATA = Object.freeze([
  Object.freeze({ id: 'local-adsb', disposition: 'local-only' }),
  // Voice search results belong to this session, like a receiver to this machine.
  Object.freeze({ id: 'osm-places', disposition: 'local-only' }),
  // The business book is this machine's agent database, not shareable state.
  Object.freeze({ id: 'business-intel', disposition: 'local-only' }),
  // The three market views are derived from that same book: a share link
  // opened elsewhere would describe a different book with the same URL.
  Object.freeze({ id: 'market-cells', disposition: 'local-only' }),
  Object.freeze({ id: 'market-routes', disposition: 'local-only' }),
  Object.freeze({ id: 'market-reference', disposition: 'local-only' }),
  // The macro snapshot is downloaded into this machine's .gev cache.
  Object.freeze({ id: 'macro', disposition: 'local-only' }),
  // The consolidated GDP snapshot is built from local caches and public
  // statistical sources; a share link must not promise the same coverage.
  Object.freeze({ id: 'gdp', disposition: 'local-only' }),
  // The defibrillator snapshot is built from three public CKAN exports and
  // cached on this machine; a share link must not promise the same coverage.
  Object.freeze({ id: 'defibrillators', disposition: 'local-only' }),
  Object.freeze({ id: 'libraries', disposition: 'local-only' }),
  Object.freeze({ id: 'pharmacies', disposition: 'local-only' }),
  // Each atlas theme is a distinct CKAN publication cached on this machine.
  ...atlasMetadata(),
  // The register directory is shared knowledge, but the coverage it draws
  // depends on this machine's book, so the layer stays local.
  Object.freeze({ id: 'register-coverage', disposition: 'local-only' }),
  // The Australia geography layers read bundled packs cut by this repository
  // (Natural Earth, MRDS) and a selection of the live port layer: a share link
  // opened elsewhere would promise a snapshot this build read.
  Object.freeze({ id: 'au-states', disposition: 'local-only' }),
  Object.freeze({ id: 'au-cities', disposition: 'local-only' }),
  Object.freeze({ id: 'au-mines', disposition: 'local-only' }),
  Object.freeze({ id: 'au-ports', disposition: 'local-only' }),
  // The four Australia register layers carry the measurement of 2026-12-09
  // (documents, volumes, dates). A share link opened elsewhere would promise a
  // snapshot this machine read, not the recipient's: the fiches stay local.
  Object.freeze({ id: 'au-asic-companies', disposition: 'local-only' }),
  Object.freeze({ id: 'au-abn-bulk', disposition: 'local-only' }),
  Object.freeze({ id: 'au-abn-lookup', disposition: 'local-only' }),
  Object.freeze({ id: 'au-asic-gazette', disposition: 'local-only' }),
  // Les sept couches linéaires lisent un relevé embarqué dans ce dépôt : une
  // couche, un fichier, une géométrie entière. Un lien de partage ouvert
  // ailleurs promettrait un relevé que ce build a lu, pas celui du lecteur.
  Object.freeze({ id: 'lignes-rivers', disposition: 'local-only' }),
  Object.freeze({ id: 'lignes-lakes', disposition: 'local-only' }),
  Object.freeze({ id: 'lignes-canals', disposition: 'local-only' }),
  Object.freeze({ id: 'lignes-france-waterways', disposition: 'local-only' }),
  Object.freeze({ id: 'lignes-france-lakes', disposition: 'local-only' }),
  Object.freeze({ id: 'lignes-france-roads', disposition: 'local-only' }),
  Object.freeze({ id: 'lignes-france-limites', disposition: 'local-only' }),
  Object.freeze({ id: 'lignes-france-limites-regions', disposition: 'local-only' }),
  Object.freeze({ id: 'lignes-france-limites-epci', disposition: 'local-only' }),
  Object.freeze({ id: 'lignes-france-limites-communes', disposition: 'local-only' }),
  Object.freeze({ id: 'lignes-france-rail', disposition: 'local-only' }),
  Object.freeze({ id: 'lignes-france-risques', disposition: 'local-only' }),
  Object.freeze({ id: 'lignes-trajets', disposition: 'local-only' }),
]);

/** Serialization metadata for every layer the application catalog constructs. */
export const APPLICATION_LAYER_METADATA = Object.freeze([
  ...LAYER_STATE_REGISTRY,
  ...LOCAL_ONLY_LAYER_METADATA,
]);

/** Construct the current catalog without choosing any source provider.
 * Scene engines remain page-owned; layers and classification have this app's lifetime.
 * The manager owns layer destruction, while abort releases classification even if startup fails.
 */
export function createApplicationCatalog({
  surface,
  sources,
  signal,
  metadata = APPLICATION_LAYER_METADATA,
  vesselOptions,
  newsOptions,
  resolveAsset,
  nepalBoundaryResolver,
  streetLevelProviders,
}) {
  if (!signal?.addEventListener)
    throw new TypeError('An application lifetime signal is required');
  signal.throwIfAborted();
  if (!surface?.groundFloor || !surface?.terrain)
    throw new TypeError('Application surface services are required');

  const sourceComposition = resolveCatalogSources(sources);
  sources = sourceComposition.sources;
  const militaryRegistry = createMilitaryRegistry();
  const weatherClock = createWeatherClock({ world: worldClock });
  const dispose = () => {
    signal.removeEventListener('abort', dispose);
    militaryRegistry.dispose();
    weatherClock.destroy();
  };
  signal.addEventListener('abort', dispose, { once: true });
  try {
    if (sourceComposition.isConfigured('military'))
      militaryRegistry.configureSource(sources.military, { signal });
    const flights = createApplicationFlights({
      surface,
      source: sources.flights,
      militaryRegistry,
      resolveAsset,
    });
    const military = createApplicationMilitary({
      surface,
      source: sources.military,
      militaryRegistry,
      resolveAsset,
    });
    const vessels = createApplicationVessels({
      source: sources.vessels,
      options: vesselOptions,
    });
    const installations = createApplicationInstallations({
      surface,
      source: sources.installations,
    });
    const satellites = createApplicationSatellites({
      source: sources.satellites,
    });
    const catalog = createLayerCatalog(
      [
        createBhoteKoshiEventLayer(),
        createBhoteKoshiLocatorLayer({
          boundaryResolver: nepalBoundaryResolver,
        }),
        flights,
        military,
        createApplicationLocalAdsb({
          surface,
          enrichment: sources.flights,
          displayParams: () => flights.getParams(),
          ...(resolveAsset ? { resolveAsset } : {}),
        }),
        createApplicationEarthquakes({ source: sources.earthquakes }),
        createApplicationAirQuality({ source: sources['air-quality'] }),
        createApplicationFirePerimeters({
          source: sources['fire-perimeters'],
        }),
        createApplicationGnssIntegrity({
          source: sources['gnss-integrity'],
          windowMs: sources['gnss-integrity'].windowMs,
        }),
        createApplicationGhostMaps({ source: sources['s2-ghostmaps'] }),
        createApplicationShipwrecks({ source: sources.shipwrecks }),
        createApplicationDroneAirspace({
          source: sources['drone-airspace'],
        }),
        // Ages, the window and the counts read the world clock: a host that
        // follows it for the layer shows the news at the time on the timeline.
        createApplicationNews({
          now: worldClock.timeFor(NEWS_LAYER_ID),
          ...newsOptions,
          source: sources.news,
        }),
        createApplicationWildlifeSightings({
          source: sources['wildlife-sightings'],
          groundFloor: surface.groundFloor,
        }),
        createApplicationAlpr({ surface, source: sources.alpr }),
        createApplicationStreetLevel({
          surface,
          sources: { mapillary: sources.mapillary },
          providers: streetLevelProviders,
        }),
        satellites,
        createApplicationLaunches({ source: sources.launches, satellites }),
        createApplicationTraffic({ source: sources.traffic, surface }),
        createApplicationCctv({ surface, source: sources.cctv }),
        createApplicationRadio({ surface, source: sources.radio }),
        createApplicationTransit({ surface, source: sources.transit }),
        createApplicationBikeshare({ source: sources.bikeshare }),
        createApplicationDirections({ source: sources.directions }),
        createApplicationRecentImagery({ source: sources['recent-imagery'] }),
        createApplicationOsmPlaces(),
        createApplicationBusinesses(),
        createApplicationMarketCells(),
        createApplicationMarketRoutes(),
        createApplicationMarketReference(),
        createApplicationMacro(),
        createApplicationGdp(),
        createApplicationDefibrillators(),
        createApplicationLibraries(),
        createApplicationPharmacies(),
        ...createApplicationAtlas(),
        createApplicationRegisterCoverage(),
        ...createApplicationAustralia(),
        vessels,
        installations,
        createApplicationAwareness({
          flights,
          military,
          vessels,
          installations,
        }),
        createWindLayer({ feed: sources.wind, clock: weatherClock }),
        createWeatherLayer({
          feed: sources.weather,
          id: 'weather-radar',
          clock: weatherClock,
        }),
        createWeatherLayer({
          feed: sources.weather,
          id: 'weather-satellite',
          clock: weatherClock,
        }),
        createWeatherLayer({
          feed: sources.weather,
          id: 'weather-lightning',
          clock: weatherClock,
        }),
        createApplicationCyclones({ feed: sources.cyclones }),
        ...createOsmOverlayLayers(),
        ...createInfrastructureLayers(localGeoJsonServices),
        createApplicationCables({ source: sources.cables }),
        createApplicationRail({ surface, source: sources.rail }),
        ...createLiveSourceLayers(),
        createApplicationWorldFeeds(),
        // Les sept couches linéaires : rivières, lacs, canaux, cours d'eau et
        // plans d'eau de France, voies ferrées de France, trajets dérivés.
        ...createApplicationGeometryLines(),
        createApplicationWindField(),
        // Les 15 couches du catalogue repris au lot 3 : chacune lit ses
        // entrées par /api/world/read, le lecteur et le cache existants.
        createApplicationConflits(),
        createApplicationNucleaire(),
        createApplicationMatieresPremieres(),
        createApplicationTech(),
        createApplicationIndicePays(),
        createApplicationEnergie(),
        createApplicationSocietePositive(),
        createApplicationPipelines(),
        createApplicationDeplacements(),
        createApplicationPannes(),
        createApplicationCyber(),
        createApplicationReservoirs(),
        createApplicationInvestissements(),
        createApplicationSante(),
        // Deux hôtes pour des entrées qui répondaient sans être dessinées.
        createApplicationPlacesFinancieres(),
        createApplicationSpatioports(),
        // La couche de sanctions : deux juridictions à terme, la liste
        // britannique d'abord, lue par la route existante.
        createApplicationSanctions(),
        createApplicationFirms({
          surface,
          id: 'local-firms',
          name: 'FIRMS Active Fires',
          icon: '▲',
          source: 'NASA FIRMS · LIVE',
          feed: sources.firms,
        }),
      ],
      metadata,
    );
    return Object.freeze({
      ...catalog,
      getSourceAvailability: sourceComposition.createAvailabilityLookup(
        catalog.layers,
      ),
      militaryRegistry,
      surface,
      weatherClock,
    });
  } catch (error) {
    dispose();
    throw error;
  }
}
