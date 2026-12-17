/**
 * Layer and source names as the page shows them.
 *
 * Layer ids, English module names (`layer.name`) and declared source names
 * stay English in layer state, share links and AI tool output; these helpers
 * translate them only at a presentation boundary. The layer panel, the HUD
 * and the voice card name a layer the same way through them.
 *
 * Pure: imports only i18n, no DOM.
 * @module ui/layerNames
 */
import { msg, t, translateKnown } from '../i18n/index.js';

/** English module names (`layer.name`) by layer id. */
export const LAYER_NAME_KEYS = Object.freeze({
  flights: msg('Live Flights'),
  military: msg('Military Flights'),
  earthquakes: msg('Earthquakes (24h)'),
  satellites: msg('Satellites'),
  'rocket-launches': msg('Space Missions (30d)'),
  traffic: msg('Street Traffic'),
  cctv: msg('CCTV'),
  radio: msg('Radio'),
  bikeshare: msg('Bikeshare'),
  'ais-live-vessels': msg('Live AIS Vessels'),
  'military-installations': msg('Mapped Installations'),
  'military-awareness': msg('Global Context'),
  'local-datacenters': msg('Datacenters'),
  'local-dams': msg('Dams'),
  'telegeography-submarine-cables': msg('Submarine Cables'),
  'local-firms': msg('FIRMS Active Fires'),
  'local-adsb': msg('Local ADS-B'),
  'open-meteo-cities': msg('City Forecasts'),
  'osm-places': msg('OSM Places'),
  'business-intel': msg('Business Intelligence'),
  'market-cells': msg('Market Cells'),
  'market-routes': msg('Market Routes'),
  'market-reference': msg('Market vs Reference'),
  macro: msg('Macro Data'),
  gdp: msg('PIB'),
  defibrillators: msg('Défibrillateurs'),
  libraries: msg('Bibliothèques'),
  pharmacies: msg('Pharmacies'),
  'register-coverage': msg('Register coverage'),
  'au-states': msg('Australie — États et territoires'),
  'au-cities': msg('Australie — grandes villes'),
  'au-mines': msg('Australie — mines et gisements'),
  'au-ports': msg('Australie — ports (sélection)'),
  'au-asic-companies': msg('Australie — sociétés ASIC'),
  'au-abn-bulk': msg('Australie — extrait ABN'),
  'au-abn-lookup': msg('Australie — fiche ABN'),
  'au-asic-gazette': msg('Australie — gazette ASIC'),
  transit: msg('Transit'),
  rail: msg('Rail'),
  'recent-imagery': msg('Recent Imagery'),
  'fire-perimeters': msg('Fire Perimeters'),
  'gnss-integrity': msg('GNSS Integrity'),
  'drone-airspace': msg('Prohibited & Restricted Airspace'),
  'wildlife-sightings': msg('Wildlife Sightings'),
  's2-ghostmaps': msg('S2 GhostMaps'),
  news: msg('News'),
  shipwrecks: msg('Shipwrecks'),
  wind: msg('Wind'),
  'wind-field': msg('Champ de vent'),
  addresses: msg('Adresses'),
  'property-sales': msg('Ventes immobilières'),
  'cadastral-parcels': msg('Parcelles cadastrales'),
  'natural-hazards': msg('Risques naturels et technologiques'),
  'transit-vehicles': msg('Véhicules de transport en temps réel'),
  'weather-radar': msg('Rain radar'),
  'weather-satellite': msg('Satellite clouds'),
  'weather-lightning': msg('Lightning density'),
  'weather-cyclones': msg('Cyclone advisories'),
  'air-quality': msg('Air quality'),
  'world-feeds': msg('World Monitor catalogue'),
  // Les 15 couches du catalogue repris au lot 3.
  conflits: msg('Conflits armés'),
  sanctions: msg('Sanctions'),
  nucleaire: msg('Nucléaire'),
  'matieres-premieres': msg('Matières premières'),
  tech: msg('Tech'),
  'indice-pays': msg('Indice pays'),
  'places-financieres': msg('Places financières'),
  spatioports: msg('Spaceports'),
  energie: msg('Énergie'),
  'societe-positive': msg('Société positive'),
  pipelines: msg('Pipelines'),
  deplacements: msg('Déplacements'),
  pannes: msg('Pannes'),
  cyber: msg('Cyber'),
  reservoirs: msg('Réservoirs'),
  investissements: msg('Investissements'),
  sante: msg('Santé'),
  directions: msg('Directions'),
  'alpr-cameras': msg('ALPR Cameras'),
  'sea-marks': msg('Sea Marks'),
  'ski-pistes': msg('Ski Pistes'),
  // The layers the catalog gained after this table was written: each name is
  // the one its module already declares (`layer.name`), spelled for the panel.
  'bhote-koshi-2026': msg('Bhote Koshi Flood'),
  'bhote-koshi-locator': msg('Bhote Koshi Locator'),
  'street-level': msg('Street Level'),
  hospitals: msg('Hôpitaux'),
  'fire-stations': msg('Casernes de pompiers'),
  'gp-practices': msg('Cabinets de médecine générale'),
  dentists: msg('Dentistes'),
  'care-homes': msg('Établissements de soins'),
  'mental-health-services': msg('Services de santé mentale'),
  schools: msg('Écoles et collèges'),
  'ev-charging': msg('Bornes de recharge électrique'),
  'bus-stops': msg('Arrêts de bus'),
  'food-banks': msg('Banques alimentaires'),
  'places-of-worship': msg('Lieux de culte'),
  'sports-clubs': msg('Clubs sportifs'),
  'green-space-access': msg('Accès aux espaces verts et à la nature'),
  'public-parking': msg('Parkings publics'),
  'waste-dumps': msg('Dépôts sauvages'),
  graffiti: msg('Graffitis'),
  'microclimate-stations': msg('Stations microclimat'),
  'public-properties': msg('Patrimoine immobilier public'),
  'waste-collection-points': msg('Points de collecte des déchets'),
  'planning-applications': msg("Demandes d'urbanisme"),
  'water-quality': msg("Qualité de l'eau"),
  'transit-equipment': msg('Équipements de transport'),
  'bike-parking': msg('Stationnements vélo'),
  'speed-limits': msg('Panneaux de limitation de vitesse'),
  'cultural-venues': msg('Lieux culturels et bibliothèques'),
  'unfinished-housing': msg('Logements inachevés'),
  'bike-share': msg('Vélos en libre-service'),
  'bike-repair': msg('Stations de réparation vélo'),
  advertising: msg('Supports publicitaires'),
  'park-entrances': msg('Entrées de parc sans marches'),
  'accessible-parks': msg('Parcs accessibles'),
  'petrol-stations': msg('Stations-service'),
  'administrative-areas': msg('Découpage administratif'),
  'urban-projects': msg('Projets urbains'),
  'air-quality-observations': msg("Qualité de l'air — mesures publiées"),
  'carbon-storage-licences': msg('Licences de stockage carbone'),
  'petroleum-licences': msg('Licences pétrolières onshore'),
  'street-performers': msg('Cliqueurs de Loutsk'),
  roadworks: msg('Travaux routiers'),
  geosites: msg('Sites géologiques'),
  population: msg('Population'),
  'bathing-temperature': msg('Températures de baignade'),
  'resident-parking': msg('Stationnement résidentiel'),
  'parking-rules': msg('Règlement de stationnement'),
  'mineral-sites': msg('Sites miniers et gisements'),
  'water-catchments': msg('Bassins versants'),
  'community-actors': msg('Acteurs communautaires'),
  'zoning-plan': msg('Plan directeur communal'),
  'asthma-prevalence': msg("Prévalence de l'asthme"),
  'tree-canopy': msg('Couverture arborée'),
  'statistical-observations': msg('Observations statistiques localisées'),
  // Live sources wired by src/layers/liveSources.
  'live-jma': msg('Japon — séismes et alertes (monde)'),
  'live-wis2': msg('WIS2 — notifications météo (monde)'),
  'live-air-sensors': msg("Qualité de l'air — capteurs citoyens (monde)"),
  'live-bikeshare-stations': msg('Vélos en libre-service — stations (monde)'),
  'live-transit-vehicles': msg('Transports — positions des véhicules (monde)'),
  'live-transit-delays': msg('Transports — retards et suppressions (monde)'),
  'live-transit-alerts': msg('Transports — alertes de service (monde)'),
  blitzortung: msg('Lightning Strikes'),
  'canada-wateroffice': msg('Canada Hydrometric'),
  'cbp-border-wait': msg('Border Wait Times'),
  'cdec-reservoirs': msg('California Reservoirs'),
  celestrak: msg('Orbital Elements'),
  'digitraffic-marine': msg('Finland AIS'),
  'digitraffic-road': msg('Finland Road Weather'),
  'fmi-wfs': msg('Finland Weather'),
  'hko-warning': msg('Hong Kong Warnings'),
  'hubeau-hydrometrie': msg('France Hydrology'),
  'imgw-hydro': msg('Poland Hydrology'),
  'inpe-deter': msg('Amazon Fire Alerts'),
  irail: msg('Belgian Rail Departures'),
  'jma-amedas': msg('Japan AMeDAS'),
  'madrid-traffic': msg('Madrid Traffic'),
  meteoalarm: msg('European Weather Warnings'),
  'ndw-road-traffic': msg('Netherlands Traffic'),
  'nifc-wildfires': msg('US Wildfire Perimeters'),
  'nina-bbk': msg('German Civil Alerts'),
  'noaa-swpc-l1': msg('Solar Wind L1'),
  'paris-bike-counters': msg('Paris Bike Counters'),
  pegelonline: msg('German Water Levels'),
  'ptwc-tsunami': msg('Tsunami Bulletins'),
  'seattle-fire911': msg('Seattle Fire 911'),
  'sensor-community': msg('Citizen Air Sensors'),
  'singapore-nea': msg('Singapore Environment'),
  'smhi-obs': msg('Sweden Observations'),
  snotel: msg('Snow Water Equivalent'),
  'tfl-cycles': msg('London Bike Points'),
  'tfl-road': msg('London Road Disruptions'),
  'uk-ea-flood': msg('UK Flood Monitoring'),
  'usgs-geomag': msg('Geomagnetic Field'),
  vatsim: msg('VATSIM Traffic'),
  'waterinfo-vmm': msg('Flanders Water Levels'),
  'wikimedia-eventstreams': msg('Wikimedia Live Edits'),
  // Linear layers: one line from start to end, never a point.
  'lignes-rivers': msg('World rivers'),
  'lignes-lakes': msg('World lakes'),
  'lignes-canals': msg('Canals'),
  'lignes-france-waterways': msg('France watercourses'),
  'lignes-france-lakes': msg('France water bodies'),
  'lignes-france-roads': msg('France roads'),
  'lignes-france-limites': msg('France administrative boundaries'),
  'lignes-france-limites-regions': msg('France administrative boundaries — regions'),
  'lignes-france-limites-epci': msg('France administrative boundaries — EPCI'),
  'lignes-france-limites-communes': msg('France administrative boundaries — communes'),
  'lignes-france-rail': msg('France railways'),
  'lignes-france-risques': msg('France risk zones'),
  'lignes-trajets': msg('Journeys'),
});

/** The layer panel's own English names, where they differ from the module's. */
export const PANEL_LABEL_KEYS = Object.freeze({
  'ais-live-vessels': msg('Live Vessels'),
  bikeshare: msg('Bike Share'),
  cctv: msg('Cameras'),
  'street-level': msg('Street Level'),
  'alpr-cameras': msg('Mapped ALPR Cameras'),
  'local-datacenters': msg('Data Centers'),
  'local-firms': msg('Active Fires'),
});

/** What the loading status names for a load that is not a layer's. */
export const LOADING_NAME_KEYS = Object.freeze({
  'place-names': msg('Place names'),
});

// Looked up by the English text, so a surface that holds `layer.name` keeps
// its English data and only the shown text translates.
const MODULE_NAME_KEYS = new Map(
  [
    ...Object.values(LAYER_NAME_KEYS),
    ...Object.values(PANEL_LABEL_KEYS),
    ...Object.values(LOADING_NAME_KEYS),
  ].map((key) => [key, key]),
);

/**
 * Translate a layer's English module name for display; any other text
 * (a provider name, an unknown layer) is returned unchanged.
 * @param {string} name English `layer.name`.
 * @returns {string}
 */
export function localizeLayerName(name) {
  const key = MODULE_NAME_KEYS.get(String(name ?? '').trim());
  return key ? t(key) : name;
}

/**
 * A layer id's module name in the active language, or null for an id this
 * module does not know.
 * @param {string} id Layer id, e.g. `earthquakes`.
 * @returns {string|null}
 */
export function layerNameForId(id) {
  const key = Object.hasOwn(LAYER_NAME_KEYS, id)
    ? LAYER_NAME_KEYS[id]
    : Object.hasOwn(PANEL_LABEL_KEYS, id)
      ? PANEL_LABEL_KEYS[id]
      : null;
  return key ? t(key) : null;
}

/**
 * A layer as shown: its English module name or its id, whichever is known,
 * in the active language; otherwise the text as given.
 * @param {string} [name] English `layer.name`, or an id when the layer had none.
 * @param {string} [id] Layer id.
 * @returns {string}
 */
export function shownLayerName(name, id) {
  const text = String(name ?? '').trim();
  if (text && MODULE_NAME_KEYS.has(text)) return t(MODULE_NAME_KEYS.get(text));
  return layerNameForId(id || text) || text || String(id ?? '');
}

// Layer-declared source names. Provider names (USGS, CelesTrak, GTFS-RT…)
// are not listed and pass through unchanged unless the catalog knows them.
const SOURCE_LABEL_KEYS = new Map(
  [
    msg('Flights'),
    msg('Military aircraft'),
    msg('Vessels'),
    msg('CCTV + Street View fallback'),
    msg('OpenStreetMap + optional Google Maps Places'),
    msg('GFS / ECMWF IFS · FORECAST'),
    msg('NOAA nowCOAST · OBSERVED'),
    msg('NASA FIRMS · LIVE'),
    msg('OSM routing'),
    msg('Mapped camera locations'),
    msg('OpenStreetMap · community mapped'),
  ].map((key) => [key, key]),
);

/**
 * A layer's declared source name as shown.
 * @param {string} source English source name, e.g. `Flights` or `OpenSky`.
 * @returns {string}
 */
export function sourceLabel(source) {
  if (typeof source !== 'string') return source;
  if (source === 'Local') return t('Local', { context: 'data source' });
  const key = SOURCE_LABEL_KEYS.get(source);
  if (key) return t(key);
  // A layer with several providers joins their names ("Mapillary · Google
  // Street View"); a name with a translation shows it.
  return source.includes(' · ')
    ? source.split(' · ').map(translateKnown).join(' · ')
    : translateKnown(source);
}

/**
 * A provider name with the feed state it answered in, so a fallback or stale
 * snapshot does not read as the live primary feed.
 * @param {string} source English source name.
 * @param {'fallback'|'stale'|null} status Feed state from `layerFeedState`.
 * @returns {string}
 */
export function sourceStatusLabel(source, status) {
  const name = sourceLabel(source);
  if (status === 'fallback') return `${name} · ${t('FALLBACK')}`;
  if (status === 'stale') return `${name} · ${t('STALE')}`;
  return name;
}
