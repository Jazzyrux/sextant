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
  'weather-radar': msg('Rain radar'),
  'weather-satellite': msg('Satellite clouds'),
  'weather-lightning': msg('Lightning density'),
  'weather-cyclones': msg('Cyclone advisories'),
  'air-quality': msg('Air quality'),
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
  'community-actors': msg('Acteurs communautaires'),
  'zoning-plan': msg('Plan directeur communal'),
  'asthma-prevalence': msg("Prévalence de l'asthme"),
  'tree-canopy': msg('Couverture arborée'),
  'statistical-observations': msg('Observations statistiques localisées'),
  // Live sources wired by src/layers/liveSources.
  blitzortung: msg('Lightning Strikes'),
  'canada-wateroffice': msg('Canada Hydrometric'),
  'cbp-border-wait': msg('Border Wait Times'),
  'cdec-reservoirs': msg('California Reservoirs'),
  celestrak: msg('Orbital Elements'),
  'digitraffic-marine': msg('Finland AIS'),
  'digitraffic-road': msg('Finland Road Weather'),
  'entur-gtfsrt': msg('Norway Vehicle Positions'),
  'fmi-wfs': msg('Finland Weather'),
  'hko-warning': msg('Hong Kong Warnings'),
  'hubeau-hydrometrie': msg('France Hydrology'),
  'imgw-hydro': msg('Poland Hydrology'),
  'inpe-deter': msg('Amazon Fire Alerts'),
  irail: msg('Belgian Rail Departures'),
  'jma-amedas': msg('Japan AMeDAS'),
  'jma-quake': msg('Japan Earthquakes'),
  'jma-warning': msg('Japan Warnings'),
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
  'sncf-gtfsrt': msg('SNCF Live Trains'),
  snotel: msg('Snow Water Equivalent'),
  'tfl-cycles': msg('London Bike Points'),
  'tfl-road': msg('London Road Disruptions'),
  'tisseo-gtfsrt': msg('Toulouse Live Transit'),
  'uk-ea-flood': msg('UK Flood Monitoring'),
  'usgs-geomag': msg('Geomagnetic Field'),
  vatsim: msg('VATSIM Traffic'),
  'waterinfo-vmm': msg('Flanders Water Levels'),
  'wikimedia-eventstreams': msg('Wikimedia Live Edits'),
  'wis2-meteofrance': msg('WIS2 Weather Notifications'),
  'wis2-noaa': msg('WIS2 NOAA Notifications'),
  'gtfsrt-acadia-national-park-island-explorer-3214': msg(
    'Acadia National Park - Island Explorer · vehicle positions',
  ),
  'gtfsrt-actv-automobilistico-busone-3547': msg(
    'ACTV Automobilistico - BusOne · vehicle positions',
  ),
  'gtfsrt-actv-navigazione-busone-3550': msg(
    'ACTV Navigazione - BusOne · vehicle positions',
  ),
  'gtfsrt-adelaide-metro-1772': msg('Adelaide Metro · vehicle positions'),
  'gtfsrt-amtab-busone-3581': msg('AMTAB - BusOne · vehicle positions'),
  'gtfsrt-arlington-transit-1790': msg('Arlington Transit · vehicle positions'),
  'gtfsrt-asociatia-de-dezvoltare-intercomunit-2104': msg(
    'Asociația de Dezvoltare Intercomunitară pentru Transport Public București – Ilfov (TPBI) · vehicle positions',
  ),
  'gtfsrt-aucorsa-autobuses-de-cordoba-s-a-3625': msg(
    'AUCORSA (Autobuses de Córdoba S.A.) · vehicle positions',
  ),
  'gtfsrt-autolinee-federico-3118': msg(
    'Autolinee Federico · vehicle positions',
  ),
  'gtfsrt-autolinee-toscane-busone-3565': msg(
    'Autolinee Toscane - BusOne · vehicle positions',
  ),
  'gtfsrt-azienda-del-consorzio-trasporti-vene-3424': msg(
    'Azienda del Consorzio Trasporti Veneziano (ACTV) Automobilistico · vehicle positions',
  ),
  'gtfsrt-azienda-del-consorzio-trasporti-vene-3422': msg(
    'Azienda del Consorzio Trasporti Veneziano (ACTV) Navigazione · vehicle positions',
  ),
  'gtfsrt-barrie-transit-1382': msg('Barrie Transit · vehicle positions'),
  'gtfsrt-bas-my-alor-setar-3168': msg('BAS.MY Alor Setar · vehicle positions'),
  'gtfsrt-bas-my-johor-bahru-3174': msg(
    'BAS.MY Johor Bahru · vehicle positions',
  ),
  'gtfsrt-bas-my-kangar-3167': msg('BAS.MY Kangar · vehicle positions'),
  'gtfsrt-bas-my-kota-bharu-3169': msg('BAS.MY Kota Bharu · vehicle positions'),
  'gtfsrt-bas-my-kuala-terengganu-3170': msg(
    'BAS.MY Kuala Terengganu · vehicle positions',
  ),
  'gtfsrt-bas-my-kuching-3152': msg('BAS.MY Kuching · vehicle positions'),
  'gtfsrt-bas-my-melaka-3173': msg('BAS.MY Melaka · vehicle positions'),
  'gtfsrt-bas-my-seremban-a-3171': msg('BAS.MY Seremban A · vehicle positions'),
  'gtfsrt-bas-my-seremban-b-3172': msg('BAS.MY Seremban B · vehicle positions'),
  'gtfsrt-bc-transit-100-mile-house-2497': msg(
    'BC Transit (100 Mile House) · vehicle positions',
  ),
  'gtfsrt-bc-transit-ashcroft-cache-creek-clin-2494': msg(
    'BC Transit (Ashcroft-Cache-Creek-Clinton) · vehicle positions',
  ),
  'gtfsrt-bc-transit-bulkley-nechako-prince-ge-2513': msg(
    'BC Transit (Bulkley-Nechako | Prince George) · vehicle positions',
  ),
  'gtfsrt-bc-transit-campbell-river-transit-1378': msg(
    'BC Transit (Campbell River Transit) · vehicle positions',
  ),
  'gtfsrt-bc-transit-central-fraser-valley-chi-2517': msg(
    'BC Transit (Central Fraser Valley| Chilliwack| Agassiz-Harrison | Hope) · vehicle positions',
  ),
  'gtfsrt-bc-transit-clearwater-2518': msg(
    'BC Transit (Clearwater) · vehicle positions',
  ),
  'gtfsrt-bc-transit-columbia-valley-cranbrook-2523': msg(
    'BC Transit (Columbia Valley | Cranbrook | Elk Valley | Kimberley) · vehicle positions',
  ),
  'gtfsrt-bc-transit-comox-valley-transit-syst-2527': msg(
    'BC Transit (Comox Valley Transit System) · vehicle positions',
  ),
  'gtfsrt-bc-transit-cowichan-valley-regional-1379': msg(
    'BC Transit (Cowichan Valley Regional Transit System) · vehicle positions',
  ),
  'gtfsrt-bc-transit-creston-valley-2539': msg(
    'BC Transit (Creston Valley) · vehicle positions',
  ),
  'gtfsrt-bc-transit-dawson-creek-2542': msg(
    'BC Transit (Dawson Creek) · vehicle positions',
  ),
  'gtfsrt-bc-transit-fort-st-john-2550': msg(
    'BC Transit (Fort St. John) · vehicle positions',
  ),
  'gtfsrt-bc-transit-hazelton-kitimat-terrace-2477': msg(
    'BC Transit (Hazelton | Kitimat | Terrace) · vehicle positions',
  ),
  'gtfsrt-bc-transit-kamloops-transit-system-2554': msg(
    'BC Transit (Kamloops Transit System) · vehicle positions',
  ),
  'gtfsrt-bc-transit-kelowna-regional-transit-2558': msg(
    'BC Transit (Kelowna Regional Transit System) · vehicle positions',
  ),
  'gtfsrt-bc-transit-merritt-2503': msg(
    'BC Transit (Merritt) · vehicle positions',
  ),
  'gtfsrt-bc-transit-mount-waddington-2491': msg(
    'BC Transit (Mount Waddington) · vehicle positions',
  ),
  'gtfsrt-bc-transit-nanaimo-2476': msg(
    'BC Transit (Nanaimo) · vehicle positions',
  ),
  'gtfsrt-bc-transit-pemberton-valley-2500': msg(
    'BC Transit (Pemberton Valley) · vehicle positions',
  ),
  'gtfsrt-bc-transit-port-edward-prince-rupert-2546': msg(
    'BC Transit (Port Edward | Prince Rupert) · vehicle positions',
  ),
  'gtfsrt-bc-transit-powell-river-2559': msg(
    'BC Transit (Powell River) · vehicle positions',
  ),
  'gtfsrt-bc-transit-quesnel-2482': msg(
    'BC Transit (Quesnel) · vehicle positions',
  ),
  'gtfsrt-bc-transit-revelstoke-2485': msg(
    'BC Transit (Revelstoke) · vehicle positions',
  ),
  'gtfsrt-bc-transit-salt-spring-island-2488': msg(
    'BC Transit (Salt Spring Island) · vehicle positions',
  ),
  'gtfsrt-bc-transit-shuswap-vernon-2535': msg(
    'BC Transit (Shuswap | Vernon) · vehicle positions',
  ),
  'gtfsrt-bc-transit-smithers-2465': msg(
    'BC Transit (Smithers) · vehicle positions',
  ),
  'gtfsrt-bc-transit-south-okanagan-similkamee-2562': msg(
    'BC Transit (South Okanagan-Similkameen) · vehicle positions',
  ),
  'gtfsrt-bc-transit-squamish-2566': msg(
    'BC Transit (Squamish) · vehicle positions',
  ),
  'gtfsrt-bc-transit-sunshine-coast-transit-sy-2570': msg(
    'BC Transit (Sunshine Coast Transit System) · vehicle positions',
  ),
  'gtfsrt-bc-transit-victoria-regional-transit-2574': msg(
    'BC Transit (Victoria Regional Transit System) · vehicle positions',
  ),
  'gtfsrt-bc-transit-west-coast-2578': msg(
    'BC Transit (West Coast) · vehicle positions',
  ),
  'gtfsrt-bc-transit-west-kootenay-transit-sys-2582': msg(
    'BC Transit (West Kootenay Transit System) · vehicle positions',
  ),
  'gtfsrt-bc-transit-whistler-2586': msg(
    'BC Transit (Whistler) · vehicle positions',
  ),
  'gtfsrt-bc-transit-williams-lake-2590': msg(
    'BC Transit (Williams Lake) · vehicle positions',
  ),
  'gtfsrt-beach-cities-transit-1566': msg(
    'Beach Cities Transit · vehicle positions',
  ),
  'gtfsrt-belgium-national-gtfs-3687': msg(
    'Belgium National GTFS · vehicle positions',
  ),
  'gtfsrt-ben-franklin-transit-2125': msg(
    'Ben Franklin Transit · vehicle positions',
  ),
  'gtfsrt-benton-area-transportation-1762': msg(
    'Benton Area Transportation · service alerts',
  ),
  'gtfsrt-big-blue-bus-1436': msg('Big Blue Bus · vehicle positions'),
  'gtfsrt-broward-county-transit-3475': msg(
    'Broward County Transit · vehicle positions',
  ),
  'gtfsrt-burlington-transit-1417': msg(
    'Burlington Transit · vehicle positions',
  ),
  'gtfsrt-busitalia-veneto-busone-3586': msg(
    'Busitalia Veneto - BusOne · vehicle positions',
  ),
  'gtfsrt-butte-regional-transit-b-line-2428': msg(
    'Butte Regional Transit (B-Line) · vehicle positions',
  ),
  'gtfsrt-canberra-metro-operations-1423': msg(
    'Canberra Metro Operations · vehicle positions',
  ),
  'gtfsrt-capital-metro-1427': msg('Capital Metro · vehicle positions'),
  'gtfsrt-car-jaune-2459': msg('Car Jaune · vehicle positions'),
  'gtfsrt-carris-2058': msg('Carris · vehicle positions'),
  'gtfsrt-carris-metropolitana-2028': msg(
    'Carris Metropolitana · vehicle positions',
  ),
  'gtfsrt-cecil-transit-3080': msg('Cecil Transit · vehicle positions'),
  'gtfsrt-champaign-urbana-mass-transit-distri-2889': msg(
    'Champaign-Urbana Mass Transit District · vehicle positions',
  ),
  'gtfsrt-charleston-area-regional-transportat-1736': msg(
    'Charleston Area Regional Transportation Authority · service alerts',
  ),
  'gtfsrt-cincinnati-metro-1489': msg('Cincinnati Metro · vehicle positions'),
  'gtfsrt-city-line-trolley-city-of-kokomo-3431': msg(
    'City-Line Trolley (City of Kokomo) · vehicle positions',
  ),
  'gtfsrt-clackco-connects-clackamas-county-2744': msg(
    'ClackCo Connects (Clackamas County) · vehicle positions',
  ),
  'gtfsrt-clovis-transit-2897': msg('Clovis Transit · vehicle positions'),
  'gtfsrt-cobblinc-3195': msg('CobbLinc · vehicle positions'),
  'gtfsrt-commerce-municipal-bus-lines-1794': msg(
    'Commerce Municipal Bus Lines · vehicle positions',
  ),
  'gtfsrt-community-transit-1448': msg('Community Transit · vehicle positions'),
  'gtfsrt-compania-de-transport-public-cluj-na-2614': msg(
    'Compania de Transport Public Cluj-Napoca · vehicle positions',
  ),
  'gtfsrt-compania-de-transport-public-iasi-2118': msg(
    'Compania de Transport Public Iași · vehicle positions',
  ),
  'gtfsrt-connecticut-transit-2422': msg(
    'Connecticut Transit · vehicle positions',
  ),
  'gtfsrt-cotral-busone-3387': msg('Cotral - BusOne · vehicle positions'),
  'gtfsrt-dbus-donostiabus-3066': msg('dBus (Donostiabus) · vehicle positions'),
  'gtfsrt-des-moines-area-regional-transit-aut-1771': msg(
    'Des Moines Area Regional Transit Authority (DART) · vehicle positions',
  ),
  'gtfsrt-druskininkai-3438': msg('Druskininkai · trip updates'),
  'gtfsrt-duluth-transit-1461': msg('Duluth Transit · vehicle positions'),
  'gtfsrt-durham-region-transit-1466': msg(
    'Durham Region Transit · vehicle positions',
  ),
  'gtfsrt-edmonton-transit-system-1496': msg(
    'Edmonton Transit System · vehicle positions',
  ),
  'gtfsrt-el-paso-transportation-authority-3204': msg(
    'El Paso Transportation Authority · vehicle positions',
  ),
  'gtfsrt-elron-3418': msg('ELRON · vehicle positions'),
  'gtfsrt-emery-go-round-2227': msg('Emery Go-Round · vehicle positions'),
  'gtfsrt-empresa-malaguena-de-transportes-emt-2213': msg(
    'Empresa Malagueña de Transportes (EMT) · vehicle positions',
  ),
  'gtfsrt-empresa-municipal-de-transportes-de-2402': msg(
    'Empresa Municipal de Transportes de Fuenlabrada (EMTF) · vehicle positions',
  ),
  'gtfsrt-empresa-municipal-de-transportes-de-3102': msg(
    'Empresa Municipal de Transportes de Madrid (EMT Madrid) · service alerts',
  ),
  'gtfsrt-everett-transit-3074': msg('Everett Transit · vehicle positions'),
  'gtfsrt-flexcom-kommunikacios-kft-3484': msg(
    'FlexCom Kommunikációs Kft. · vehicle positions',
  ),
  'gtfsrt-foothill-transit-2229': msg('Foothill Transit · vehicle positions'),
  'gtfsrt-frederick-county-transit-3070': msg(
    'Frederick County TransIT · vehicle positions',
  ),
  'gtfsrt-go-ahead-1797': msg('Go-Ahead · vehicle positions'),
  'gtfsrt-grand-river-transit-3447': msg(
    'Grand River Transit · service alerts',
  ),
  'gtfsrt-greater-cleveland-regional-transit-a-3410': msg(
    'Greater Cleveland Regional Transit Authority (GCRTA) · vehicle positions',
  ),
  'gtfsrt-greater-portland-metro-bus-2645': msg(
    'Greater Portland Metro Bus · vehicle positions',
  ),
  'gtfsrt-gruppo-torinese-trasporti-2696': msg(
    'Gruppo Torinese Trasporti · vehicle positions',
  ),
  'gtfsrt-gtfs-de-delfi-realtime-data-3101': msg(
    'gtfs.de DELFI Realtime data · trip updates',
  ),
  'gtfsrt-gtt-busone-3589': msg('GTT - BusOne · vehicle positions'),
  'gtfsrt-guelph-transit-2592': msg('Guelph Transit · vehicle positions'),
  'gtfsrt-halifax-transit-1607': msg('Halifax Transit · vehicle positions'),
  'gtfsrt-hamilton-street-railway-1458': msg(
    'Hamilton Street Railway · vehicle positions',
  ),
  'gtfsrt-helsingin-seudun-liikenne-3229': msg(
    'Helsingin seudun liikenne · vehicle positions',
  ),
  'gtfsrt-humboldt-transit-1494': msg('Humboldt Transit · service alerts'),
  'gtfsrt-ilevia-metropole-europeenne-de-lille-1792': msg(
    'Ilévia (Métropole Européenne de Lille) · trip updates',
  ),
  'gtfsrt-intercity-transit-1537': msg('Intercity Transit · vehicle positions'),
  'gtfsrt-italo-busone-3572': msg('Italo - BusOne · trip updates'),
  'gtfsrt-jsp-skopje-3067': msg('JSP Skopje · trip updates'),
  'gtfsrt-kecskemeti-kisvasut-3449': msg(
    'Kecskeméti Kisvasút · vehicle positions',
  ),
  'gtfsrt-king-county-metro-1542': msg('King County Metro · vehicle positions'),
  'gtfsrt-kingston-transit-1433': msg('Kingston Transit · vehicle positions'),
  'gtfsrt-kitsap-transit-2694': msg('Kitsap Transit · service alerts'),
  'gtfsrt-klaipedos-keleivinis-transportas-3440': msg(
    'Klaipėdos keleivinis transportas · trip updates',
  ),
  'gtfsrt-knoxville-area-transit-kat-3513': msg(
    'Knoxville Area Transit (KAT) · vehicle positions',
  ),
  'gtfsrt-lanka-metro-transit-3489': msg(
    'Lanka Metro Transit · vehicle positions',
  ),
  'gtfsrt-lvivavtodor-2376': msg('Lvivavtodor · vehicle positions'),
  'gtfsrt-madera-county-connection-1757': msg(
    'Madera County Connection · service alerts',
  ),
  'gtfsrt-marne-bois-bateau-bus-3468': msg(
    'Marne Bois Bateau Bus · vehicle positions',
  ),
  'gtfsrt-maryland-transit-administration-1619': msg(
    'Maryland Transit Administration · vehicle positions',
  ),
  'gtfsrt-massachusetts-bay-transportation-aut-1602': msg(
    'Massachusetts Bay Transportation Authority (MBTA) · vehicle positions',
  ),
  'gtfsrt-merced-county-transit-the-bus-1506': msg(
    'Merced County Transit (The Bus) · vehicle positions',
  ),
  'gtfsrt-metro-bilbao-3058': msg('Metro Bilbao · vehicle positions'),
  'gtfsrt-metro-st-louis-1414': msg('Metro St. Louis · vehicle positions'),
  'gtfsrt-metro-transit-1610': msg('Metro Transit · vehicle positions'),
  'gtfsrt-metro-transit-city-of-madison-2097': msg(
    'Metro Transit - City of Madison · vehicle positions',
  ),
  'gtfsrt-metrolink-2891': msg('MetroLink · service alerts'),
  'gtfsrt-metropolitan-atlanta-rapid-transit-a-1601': msg(
    'Metropolitan Atlanta Rapid Transit Authority (MARTA) · vehicle positions',
  ),
  'gtfsrt-metropolitan-transit-authority-mta-1624': msg(
    'Metropolitan Transit Authority (MTA) · vehicle positions',
  ),
  'gtfsrt-middletown-area-transit-2271': msg(
    'Middletown Area Transit · vehicle positions',
  ),
  'gtfsrt-milwaukee-county-transit-system-mcts-2130': msg(
    'Milwaukee County Transit System (MCTS) · vehicle positions',
  ),
  'gtfsrt-miway-1612': msg('MiWay · vehicle positions'),
  'gtfsrt-monroe-county-transportation-authori-3436': msg(
    'Monroe County Transportation Authority (MCTA) · vehicle positions',
  ),
  'gtfsrt-montebello-bus-lines-2218': msg(
    'Montebello Bus Lines · vehicle positions',
  ),
  'gtfsrt-mountain-line-transit-1980': msg(
    'Mountain Line Transit · vehicle positions',
  ),
  'gtfsrt-mountain-view-transportation-managem-2110': msg(
    'Mountain View Transportation Management Association (MVgo) · vehicle positions',
  ),
  'gtfsrt-nassau-inter-county-express-nice-bus-1623': msg(
    'Nassau Inter-County Express (NICE Bus) · service alerts',
  ),
  'gtfsrt-ny-waterway-3199': msg('NY Waterway · vehicle positions'),
  'gtfsrt-nyc-ferry-1638': msg('NYC Ferry · trip updates'),
  'gtfsrt-oslo-region-ruter-1798': msg('Oslo region (Ruter) · trip updates'),
  'gtfsrt-ovapi-1646': msg('OVapi · vehicle positions'),
  'gtfsrt-pasadena-transit-1655': msg('Pasadena Transit · trip updates'),
  'gtfsrt-pks-w-rzeszowie-s-a-3428': msg(
    'PKS w Rzeszowie S.A. · vehicle positions',
  ),
  'gtfsrt-port-alberni-1405': msg('Port Alberni · vehicle positions'),
  'gtfsrt-port-authority-of-allegheny-county-1711': msg(
    'Port Authority of Allegheny County · vehicle positions',
  ),
  'gtfsrt-prazska-integrovana-doprava-pid-2391': msg(
    'Prazska integrovana doprava (PID) · vehicle positions',
  ),
  'gtfsrt-regia-transport-electric-chisinau-i-2342': msg(
    'Regia Transport Electric Chișinău, Î.M. Parcul Urban de Autobuze · vehicle positions',
  ),
  'gtfsrt-regional-transportation-district-rtd-1678': msg(
    'Regional Transportation District (RTD) · vehicle positions',
  ),
  'gtfsrt-renfe-commuter-trains-cercanias-2835': msg(
    'Renfe commuter trains (Cercanias) · vehicle positions',
  ),
  'gtfsrt-riverside-transit-agency-1665': msg(
    'Riverside Transit Agency · vehicle positions',
  ),
  'gtfsrt-rlv-mobilites-2405': msg('RLV Mobilités · vehicle positions'),
  'gtfsrt-rogue-valley-transportation-district-3458': msg(
    'Rogue Valley Transportation District · vehicle positions',
  ),
  'gtfsrt-roma-servizi-per-la-mobilita-1776': msg(
    'Roma Servizi per la Mobilità · vehicle positions',
  ),
  'gtfsrt-rzeszowski-transport-miejski-3429': msg(
    'Rzeszowski Transport Miejski · vehicle positions',
  ),
  'gtfsrt-reseau-urbain-cap-cotentin-1841': msg(
    'Réseau urbain Cap Cotentin · vehicle positions',
  ),
  'gtfsrt-sandy-area-metro-2747': msg('Sandy Area Metro · vehicle positions'),
  'gtfsrt-santa-cruz-metro-scmtd-1910': msg(
    'Santa Cruz Metro (SCMTD) · vehicle positions',
  ),
  'gtfsrt-seta-modena-busone-3556': msg(
    'SETA Modena - BusOne · vehicle positions',
  ),
  'gtfsrt-seta-piacenza-busone-3562': msg(
    'SETA Piacenza - BusOne · vehicle positions',
  ),
  'gtfsrt-seta-reggio-emilia-busone-3559': msg(
    'SETA Reggio Emilia - BusOne · vehicle positions',
  ),
  'gtfsrt-shore-transit-3443': msg('Shore Transit · vehicle positions'),
  'gtfsrt-societe-de-transport-collectif-de-pi-2380': msg(
    'Société de transport collectif de Pierre-De Saurel · vehicle positions',
  ),
  'gtfsrt-south-bend-public-transportation-cor-3077': msg(
    'South Bend Public Transportation Corporation · vehicle positions',
  ),
  'gtfsrt-south-florida-regional-transportatio-3674': msg(
    'South Florida Regional Transportation Authority (Tri-Rail) · vehicle positions',
  ),
  'gtfsrt-south-metro-area-regional-transit-sm-2707': msg(
    'South Metro Area Regional Transit (SMART) · vehicle positions',
  ),
  'gtfsrt-southeastern-pennsylvania-transporta-3060': msg(
    'Southeastern Pennsylvania Transportation Authority (SEPTA) · vehicle positions',
  ),
  'gtfsrt-spirit-bus-2221': msg('Spirit Bus · vehicle positions'),
  'gtfsrt-springfield-mass-transit-district-sm-1781': msg(
    'Springfield Mass Transit District (SMTD) · vehicle positions',
  ),
  'gtfsrt-sta-busone-3575': msg('STA - BusOne · vehicle positions'),
  'gtfsrt-stanislaus-regional-transit-authorit-1614': msg(
    'Stanislaus Regional Transit Authority (StanRTA) · vehicle positions',
  ),
  'gtfsrt-start-romagna-busone-3578': msg(
    'START Romagna - BusOne · vehicle positions',
  ),
  'gtfsrt-staten-island-railway-1637': msg(
    'Staten Island Railway · vehicle positions',
  ),
  'gtfsrt-stc-societa-trasporti-cerignola-3662': msg(
    'STC Società Trasporti Cerignola · vehicle positions',
  ),
  'gtfsrt-si-susisiekimo-paslaugos-2383': msg(
    "SĮ 'Susisiekimo paslaugos' · vehicle positions",
  ),
  'gtfsrt-tep-busone-3553': msg('TEP - BusOne · vehicle positions'),
  'gtfsrt-tep-parma-3452': msg('TEP PARMA · vehicle positions'),
  'gtfsrt-thousand-oaks-transit-1689': msg(
    'Thousand Oaks Transit · service alerts',
  ),
  'gtfsrt-tompkins-consolidated-area-transit-t-1649': msg(
    'Tompkins Consolidated Area Transit (TCAT) · vehicle positions',
  ),
  'gtfsrt-toronto-transit-commission-ttc-2140': msg(
    'Toronto Transit Commission (TTC) · vehicle positions',
  ),
  'gtfsrt-towson-loop-1787': msg('Towson Loop · vehicle positions'),
  'gtfsrt-tpl-fvg-busone-3568': msg('TPL FVG - BusOne · vehicle positions'),
  'gtfsrt-transbus-buzau-2113': msg('Transbus Buzău · vehicle positions'),
  'gtfsrt-transit-authority-of-river-city-tarc-2665': msg(
    'Transit Authority of River City (TARC) · vehicle positions',
  ),
  'gtfsrt-translink-south-east-queensland-tran-1700': msg(
    'TransLink South East Queensland (TransLink SEQ) · vehicle positions',
  ),
  'gtfsrt-translink-sunbus-cairns-1704': msg(
    'TransLink Sunbus Cairns · vehicle positions',
  ),
  'gtfsrt-transports-bordeaux-metropole-tbm-2625': msg(
    'Transports Bordeaux Métropole (TBM) · vehicle positions',
  ),
  'gtfsrt-trenitalia-busone-3570': msg('Trenitalia - BusOne · trip updates'),
  'gtfsrt-trentino-trasporti-busone-3583': msg(
    'Trentino Trasporti - BusOne · trip updates',
  ),
  'gtfsrt-trolleybus-transport-pleven-2120': msg(
    'Trolleybus Transport Pleven · trip updates',
  ),
  'gtfsrt-university-of-georgia-2619': msg(
    'University of Georgia · vehicle positions',
  ),
  'gtfsrt-university-of-minnesota-3528': msg(
    'University of Minnesota · vehicle positions',
  ),
  'gtfsrt-urban-mobility-center-sofia-traffic-2847': msg(
    'Urban Mobility Center - Sofia Traffic · vehicle positions',
  ),
  'gtfsrt-valley-metro-1722': msg('Valley Metro · vehicle positions'),
  'gtfsrt-valley-regional-transit-2454': msg(
    'Valley Regional Transit · vehicle positions',
  ),
  'gtfsrt-verkehrsverbund-berlin-brandenburg-v-2378': msg(
    'Verkehrsverbund Berlin-Brandenburg (VBB) · trip updates',
  ),
  'gtfsrt-verkehrsverbund-rhein-neckar-3531': msg(
    'Verkehrsverbund Rhein-Neckar · trip updates',
  ),
  'gtfsrt-via-mobility-2398': msg('Via Mobility · vehicle positions'),
  'gtfsrt-votran-1740': msg('Votran · vehicle positions'),
  'gtfsrt-vy-buss-se-1801': msg('Vy Buss (SE) · vehicle positions'),
  'gtfsrt-vy-express-1803': msg('Vy Express · vehicle positions'),
  'gtfsrt-washington-park-shuttle-1745': msg(
    'Washington Park Shuttle · service alerts',
  ),
  'gtfsrt-west-hollywood-3656': msg('West Hollywood · vehicle positions'),
  'gtfsrt-york-region-transit-1750': msg(
    'York Region Transit · vehicle positions',
  ),
  'gtfsrt-zarzad-drog-i-transportu-miejskiego-1968': msg(
    'Zarząd Dróg i Transportu Miejskiego (ZDiTM) · vehicle positions',
  ),
  'gtfsrt-zarzad-transportu-miejskiego-poznan-2335': msg(
    'Zarząd Transportu Miejskiego Poznań (ZTM Poznań) · vehicle positions',
  ),
  'gtfsrt-zarzad-transportu-publicznego-w-krak-2340': msg(
    'Zarząd Transportu Publicznego w Krakowie (ZTP Kraków) · vehicle positions',
  ),
  'gtfsrt-area-metropolitana-de-barcelona-amb-2368': msg(
    'Àrea Metropolitana de Barcelona (AMB) · trip updates',
  ),
  'gtfsrt-ile-de-france-mobilites-3471': msg(
    'Île-de-France Mobilités · trip updates',
  ),
  'gbfs-7-vallees-velo-7vallees': msg('7 Vallées Vélo · bike share'),
  'gbfs-aar-bike-linka-aar-bike': msg('AAR Bike · bike share'),
  'gbfs-ab-mit-lara-5534922f6997f4d861': msg('AB mit Lara · bike share'),
  'gbfs-acces-velo-saguenay-bike': msg('Accès Vélo · bike share'),
  'gbfs-alba-iulia-velocity-nextbike-ai': msg(
    'Alba Iulia Velocity · bike share',
  ),
  'gbfs-alf-das-affstatter-lastenfahrrad-herrenberg-alf': msg(
    'ALF - das Affstätter Lastenfahrrad · bike share',
  ),
  'gbfs-altervelo-libre-service-altervelo': msg(
    'Altervelo Libre-service · bike share',
  ),
  'gbfs-ambici-nextbike-bs': msg('AMBici · bike share'),
  'gbfs-aqta-auray-quiberon': msg('AQTA · bike share'),
  'gbfs-arriva-bike-nextbike-as': msg('Arriva Bike · bike share'),
  'gbfs-auch-velo-c-auchveloc': msg("Auch Velo'C · bike share"),
  'gbfs-auto-en-velay-auto-en-velay': msg('Auto-en-Velay · bike share'),
  'gbfs-aventura-bcycle-bcycle-aventura': msg('Aventura BCycle · bike share'),
  'gbfs-aw-bike-nextbike-rh': msg('AW-bike · bike share'),
  'gbfs-bajk-trnavskej-zupy-nextbike-zu': msg(
    'Bajk Trnavskej župy · bike share',
  ),
  'gbfs-bajs-zagreb-croatia-nextbike-hd': msg(
    'Bajs Zagreb (Croatia) · bike share',
  ),
  'gbfs-bentonville-bcycle-bcycle-bentonville': msg(
    'Bentonville BCycle · bike share',
  ),
  'gbfs-bergen-city-bike-bergen-city-bike': msg(
    'Bergen City Bike · bike share',
  ),
  'gbfs-bergisches-e-bike-nextbike-ac': msg('Bergisches e-Bike · bike share'),
  'gbfs-beryl-bcp-beryl-bcp': msg('Beryl - BCP · bike share'),
  'gbfs-beryl-bradford-beryl-bradford': msg('Beryl - Bradford · bike share'),
  'gbfs-beryl-brighton-beryl-brighton': msg('Beryl - Brighton · bike share'),
  'gbfs-beryl-canterbury-beryl-canterbury': msg(
    'Beryl - Canterbury · bike share',
  ),
  'gbfs-beryl-cornwall-beryl-cornwall': msg('Beryl - Cornwall · bike share'),
  'gbfs-beryl-eastleigh-beryl-eastleigh': msg('Beryl - Eastleigh · bike share'),
  'gbfs-beryl-greater-manchester-beryl-greater-manc': msg(
    'Beryl - Greater Manchester · bike share',
  ),
  'gbfs-beryl-guildford-beryl-guildford': msg('Beryl - Guildford · bike share'),
  'gbfs-beryl-hackney-cargo-bike-beryl-hackney-carg': msg(
    'Beryl - Hackney Cargo Bike · bike share',
  ),
  'gbfs-beryl-hereford-beryl-hereford': msg('Beryl - Hereford · bike share'),
  'gbfs-beryl-hertsmere-beryl-hertsmere': msg('Beryl - Hertsmere · bike share'),
  'gbfs-beryl-isle-of-wight-beryl-isle-of-wigh': msg(
    'Beryl - Isle of Wight · bike share',
  ),
  'gbfs-beryl-leeds-beryl-leeds': msg('Beryl - Leeds · bike share'),
  'gbfs-beryl-norwich-beryl-norwich': msg('Beryl - Norwich · bike share'),
  'gbfs-beryl-plymouth-beryl-plymouth': msg('Beryl - Plymouth · bike share'),
  'gbfs-beryl-portsmouth-beryl-portsmouth': msg(
    'Beryl - Portsmouth · bike share',
  ),
  'gbfs-beryl-southampton-beryl-southampton': msg(
    'Beryl - Southampton · bike share',
  ),
  'gbfs-beryl-stevenage-beryl-stevenage': msg('Beryl - Stevenage · bike share'),
  'gbfs-beryl-watford-beryl-watford': msg('Beryl - Watford · bike share'),
  'gbfs-beryl-west-midlands-beryl-west-midland': msg(
    'Beryl - West Midlands · bike share',
  ),
  'gbfs-beryl-weymouth-beryl-weymouth': msg('Beryl - Weymouth · bike share'),
  'gbfs-beryl-wool-beryl-wool': msg('Beryl - Wool · bike share'),
  'gbfs-beryl-worcester-beryl-worcester': msg('Beryl - Worcester · bike share'),
  'gbfs-beryl-belfast-beryl-belfast': msg('Beryl Belfast · bike share'),
  'gbfs-bibo-nextbike-by': msg('bibo · bike share'),
  'gbfs-biciarteixo-nextbike-aa': msg('biciArteixo · bike share'),
  'gbfs-bicicoruna-acoruna': msg('Bicicoruña · bike share'),
  'gbfs-bicikelj-ljubljana': msg('BicikeLJ · bike share'),
  'gbfs-bicimad-bicimad-madrid': msg('bicimad · bike share'),
  'gbfs-bicimislata-nextbike-ad': msg('BiciMislata · bike share'),
  'gbfs-bicing-bike-barcelona': msg('Bicing · bike share'),
  'gbfs-bicinrivas-rivas': msg('BicinRivas · bike share'),
  'gbfs-bicipalma-nextbike-ea': msg('BiciPalma · bike share'),
  'gbfs-bike-brasilia-bike-brasilia': msg('Bike Brasilia · bike share'),
  'gbfs-bike-chattanooga-bike-chattanooga': msg(
    'Bike Chattanooga · bike share',
  ),
  'gbfs-bike-estacio-curitiba': msg('Bike Estácio · bike share'),
  'gbfs-bike-itau-pernambuco-bike-pe': msg(
    'Bike Itaú - Pernambuco · bike share',
  ),
  'gbfs-bike-itau-rio-bike-rio': msg('Bike Itaú - Rio · bike share'),
  'gbfs-bike-itau-salvador-bike-salvador': msg(
    'Bike Itaú - Salvador · bike share',
  ),
  'gbfs-bike-itau-sampa-bike-sampa': msg('Bike Itaú - Sampa · bike share'),
  'gbfs-bike-itau-santiago-bike-santiago': msg(
    'Bike Itaú - Santiago · bike share',
  ),
  'gbfs-bike-nordelta-bike-nordelta': msg('Bike Nordelta · bike share'),
  'gbfs-bike-porto-alegre-bike-poa': msg('Bike Porto Alegre · bike share'),
  'gbfs-bike-share-lanterna-croatia-nextbike-ma': msg(
    'BIKE SHARE LANTERNA(Croatia) · bike share',
  ),
  'gbfs-bike-share-toronto-bike-share-toronto': msg(
    'Bike Share Toronto · bike share',
  ),
  'gbfs-bike-sharing-alimos-nextbike-gv': msg(
    'Bike Sharing Alimos · bike share',
  ),
  'gbfs-bike-sharing-elliniko-argyroupoli-nextbike-gu': msg(
    'Bike Sharing Elliniko – Argyroupoli · bike share',
  ),
  'gbfs-bike-sharing-glyfada-nextbike-gx': msg(
    'Bike Sharing Glyfada · bike share',
  ),
  'gbfs-bike-sharing-palaio-faliro-nextbike-gy': msg(
    'Bike Sharing Palaio Faliro · bike share',
  ),
  'gbfs-bikecity-campia-turzii-nextbike-rc': msg(
    'BikeCity Campia Turzii · bike share',
  ),
  'gbfs-bikekia-nextbike-ak': msg('BikeKIA · bike share'),
  'gbfs-bikelnk-bcycle-bikelnk': msg('BikeLNK · bike share'),
  'gbfs-bikesharing-amprion-nextbike-wp': msg(
    'Bikesharing Amprion · bike share',
  ),
  'gbfs-biketown-biketown-pdx': msg('BIKETOWN · bike share'),
  'gbfs-biki-go-biki': msg('Biki · bike share'),
  'gbfs-bilbao-bizi-bilbao': msg('Bilbao Bizi · bike share'),
  'gbfs-bird-adeje-bird-adeje': msg('Bird Adeje · bike share'),
  'gbfs-bird-ajaccio-bird-ajaccio': msg('Bird Ajaccio · bike share'),
  'gbfs-bird-barcelona-bird-barcelona': msg('Bird Barcelona · bike share'),
  'gbfs-bird-blois-provider-null-bloi': msg('Bird Blois · bike share'),
  'gbfs-bird-bordeaux-bird-bordeaux': msg('Bird Bordeaux · bike share'),
  'gbfs-bird-cascais-bird-cascais': msg('Bird Cascais · bike share'),
  'gbfs-bird-gap-bird-gap': msg('Bird Gap · bike share'),
  'gbfs-bird-halifax-bird-halifax': msg('Bird Halifax · bike share'),
  'gbfs-bird-laval-bird-laval': msg('Bird Laval · bike share'),
  'gbfs-bird-lisbon-bikr-lisbon': msg('Bird Lisbon · bike share'),
  'gbfs-bird-matosinhos-bird-matosinhos': msg('Bird Matosinhos · bike share'),
  'gbfs-bird-ottawa-bird-ottawa': msg('Bird Ottawa · bike share'),
  'gbfs-bird-porto-bird-porto': msg('Bird Porto · bike share'),
  'gbfs-bird-schaffhausen-bird-schaffhausen': msg(
    'Bird Schaffhausen · bike share',
  ),
  'gbfs-bird-vaughan-bird-vaughan': msg('Bird Vaughan · bike share'),
  'gbfs-bird-vichy-bird-vichy': msg('Bird Vichy · bike share'),
  'gbfs-bixi-montreal-bixi-mtl': msg('BIXI Montréal · bike share'),
  'gbfs-bizi-zaragoza': msg('Bizi · bike share'),
  'gbfs-bizkaibizi-spain-nextbike-bw': msg('bizkaibizi (Spain) · bike share'),
  'gbfs-bizkaibizi-4-0-nextbike-bk': msg('bizkaibizi 4.0 · bike share'),
  'gbfs-bl-bike-nextbike-bj': msg('BL bike · bike share'),
  'gbfs-blue-bikes-bluebikes': msg('Blue Bikes · bike share'),
  'gbfs-blue-bike-bluebike': msg('Blue-bike · bike share'),
  'gbfs-bogota-bogota-bike': msg('Bogotá · bike share'),
  'gbfs-bolt-liverpool-bolteu-liverpool': msg('Bolt Liverpool · bike share'),
  'gbfs-bolt-technology-ou-bolteu-austin': msg(
    'Bolt Technology OÜ · bike share',
  ),
  'gbfs-bolt-technology-ou-bolteu-brussels': msg(
    'Bolt Technology OÜ · bike share (2)',
  ),
  'gbfs-bolt-technology-ou-bolteu-washington': msg(
    'Bolt Technology OÜ · bike share (3)',
  ),
  'gbfs-bolt-technology-ou-bolt-basel': msg(
    'Bolt Technology OÜ · bike share (4)',
  ),
  'gbfs-bolt-technology-ou-bolt-karlsruhe': msg(
    'Bolt Technology OÜ · bike share (5)',
  ),
  'gbfs-bolt-technology-ou-bolt-stuttgart': msg(
    'Bolt Technology OÜ · bike share (6)',
  ),
  'gbfs-bolt-technology-ou-bolt-zurich': msg(
    'Bolt Technology OÜ · bike share (7)',
  ),
  'gbfs-bora-bora-viseu': msg('Bora · bike share'),
  'gbfs-boulder-bcycle-bcycle-boulder': msg('Boulder BCycle · bike share'),
  'gbfs-bre-bike-nextbike-bq': msg('Bre.Bike · bike share'),
  'gbfs-breizhgo-breizhgo': msg('BreizhGo · bike share'),
  'gbfs-brennus-a-velo-sens-brennus-a-velo-sen': msg(
    'Brennus à Vélo (Sens) · bike share',
  ),
  'gbfs-bubi-3-0-inurba-budapest': msg('Bubi 3.0 · bike share'),
  'gbfs-bublr-bikes-bcycle-bublr': msg('Bublr Bikes · bike share'),
  'gbfs-buzau-velocity-nextbike-bv': msg('Buzau VeloCity · bike share'),
  'gbfs-bycor-mp-tarare': msg('BYCOR · bike share'),
  'gbfs-bysykkel-lillestrom': msg('Bysykkel · bike share'),
  'gbfs-c-velo-cvelo-fr-clermont': msg('C-Vélo · bike share'),
  'gbfs-calivelo-calivelo': msg('CaliVélo · bike share'),
  'gbfs-call-a-bike-callabike': msg('Call a Bike · bike share'),
  'gbfs-campus-berlin-buch-nextbike-cb': msg('Campus Berlin-Buch · bike share'),
  'gbfs-capcotentin-capcotentin': msg('CapCotentin · bike share'),
  'gbfs-capital-bike-share-cabi': msg('Capital Bike Share · bike share'),
  'gbfs-capmetro-austin': msg('CapMetro · bike share'),
  'gbfs-car-ship-car-ship': msg('Car-ship · bike share'),
  'gbfs-careem-bike-careem-bike': msg('Careem BIKE · bike share'),
  'gbfs-carsharing-in-wertheim-stadtwerke-werthei': msg(
    'Carsharing in Wertheim · bike share',
  ),
  'gbfs-carsharing-renningen-oekostadt-renninge': msg(
    'CarSharing Renningen · bike share',
  ),
  'gbfs-carvelo-ecargo-bike-sharing-carvelo2go-ch': msg(
    'carvelo eCargo-Bike Sharing · bike share',
  ),
  'gbfs-chatellerault-mp-chatellerault': msg('CHATELLERAULT · bike share'),
  'gbfs-choletbus-2-roues-choletbus': msg('Choletbus 2 Roues · bike share'),
  'gbfs-cincy-red-bike-bcycle-cincyredbik': msg('Cincy Red Bike · bike share'),
  'gbfs-citi-bike-lyft-nyc': msg('Citi Bike · bike share'),
  'gbfs-citiz-alpes-loire-citiz-alpes-loire': msg(
    'Citiz Alpes Loire · bike share',
  ),
  'gbfs-citiz-angers-citiz-angers': msg('Citiz Angers · bike share'),
  'gbfs-citiz-aupa-aupa': msg('Citiz AUPA · bike share'),
  'gbfs-citiz-bfc-citiz-bfc': msg('Citiz BFC · bike share'),
  'gbfs-citiz-developpement-citiz-developpemen': msg(
    'Citiz Développement · bike share',
  ),
  'gbfs-citiz-gironde-citiz-gironde': msg('Citiz Gironde · bike share'),
  'gbfs-citiz-grand-est-citiz-grand-est': msg('Citiz Grand Est · bike share'),
  'gbfs-citiz-grand-poitiers-citiz-grand-poitie': msg(
    'Citiz Grand Poitiers · bike share',
  ),
  'gbfs-citiz-la-rochelle-citiz-la-rochelle': msg(
    'Citiz La Rochelle · bike share',
  ),
  'gbfs-citiz-lille-arras-citiz-lille-arras': msg(
    'Citiz Lille Arras · bike share',
  ),
  'gbfs-citiz-metropole-lyon-citiz-metropole-ly': msg(
    'Citiz Métropole Lyon · bike share',
  ),
  'gbfs-citiz-nantes-citiz-nantes': msg('Citiz Nantes · bike share'),
  'gbfs-citiz-occitanie-citiz-occitanie': msg('Citiz Occitanie · bike share'),
  'gbfs-citiz-provence-citiz-provence': msg('Citiz Provence · bike share'),
  'gbfs-citiz-rennes-metropole-citiz-rennes-metro': msg(
    'Citiz Rennes Métropole · bike share',
  ),
  'gbfs-city-bike-linz-nextbike-al': msg('city bike Linz · bike share'),
  'gbfs-city-bikes-helsinki-citybikes-helsinki': msg(
    'City Bikes Helsinki · bike share',
  ),
  'gbfs-cite-cycle-citecycle': msg('Cité Cycle · bike share'),
  'gbfs-citedia-services-citedia-services': msg(
    'Citédia Services · bike share',
  ),
  'gbfs-clem-clem-france': msg('Clem · bike share'),
  'gbfs-clemson-bikeshare-bcycle-clemson': msg(
    'Clemson BikeShare · bike share',
  ),
  'gbfs-compte-mobilite-mulhouse': msg('Compte Mobilité · bike share'),
  'gbfs-conficars-conficars-ulm': msg('Conficars · bike share'),
  'gbfs-cycl-am-cyclam': msg("Cycl'AM · bike share"),
  'gbfs-cyclocity-toyama': msg('CyclOcity · bike share'),
  'gbfs-cyclocity-vilnius': msg('Cyclocity · bike share'),
  'gbfs-cyclolibre-cyclolibre': msg('Cyclolibre · bike share'),
  'gbfs-cyclovis-cyclovis': msg('Cyclovis · bike share'),
  'gbfs-cykl-ckl': msg('Cykl · bike share'),
  'gbfs-dalmacija-croatia-nextbike-se': msg('Dalmacija (Croatia) · bike share'),
  'gbfs-dbizi-sansebastian': msg('Dbizi · bike share'),
  'gbfs-deer-deer': msg('Deer · bike share'),
  'gbfs-dej-velo-city-dej-bikecity': msg('Dej Velo City · bike share'),
  'gbfs-des-moines-b-cycle-bcycle-desmoines': msg(
    'Des Moines B-cycle · bike share',
  ),
  'gbfs-die-grune-flotte-gruene-flotte-frei': msg(
    'Die Grüne Flotte · bike share',
  ),
  'gbfs-divvy-lyft-chi': msg('Divvy · bike share'),
  'gbfs-docomo-bike-share-service-docomo-cycle': msg(
    'docomo bike share service · bike share',
  ),
  'gbfs-docomo-bike-share-service-docomo-cycle-tokyo': msg(
    'docomo bike share service · bike share (2)',
  ),
  'gbfs-donkey-epfl-lausanne-epfl-lausanne': msg(
    'Donkey EPFL - Lausanne · bike share',
  ),
  'gbfs-donkey-ergolding-ergolding': msg('Donkey Ergolding · bike share'),
  'gbfs-donkey-kelheim-kelheim': msg('Donkey Kelheim · bike share'),
  'gbfs-donkey-kielregion-smile24-donkey-kielsmile': msg(
    'Donkey KielRegion+Smile24 · bike share',
  ),
  'gbfs-donkey-neutraubling-neutraubling': msg(
    'Donkey Neutraubling · bike share',
  ),
  'gbfs-donkey-obertraubling-obertraubling': msg(
    'Donkey Obertraubling · bike share',
  ),
  'gbfs-donkey-ochtrup-donkey-ochtrup': msg('Donkey Ochtrup · bike share'),
  'gbfs-donkey-regensburg-donkey-regensburg': msg(
    'Donkey Regensburg · bike share',
  ),
  'gbfs-donkey-republic-aarhus-donkey-aarhus': msg(
    'Donkey Republic Aarhus · bike share',
  ),
  'gbfs-donkey-republic-amsterdam-donkey-am': msg(
    'Donkey Republic Amsterdam · bike share',
  ),
  'gbfs-donkey-republic-antwerp-donkey-antwerp': msg(
    'Donkey Republic Antwerp · bike share',
  ),
  'gbfs-donkey-republic-augsburg-augsburg': msg(
    'Donkey Republic Augsburg · bike share',
  ),
  'gbfs-donkey-republic-barcelona-donkey-barcelona': msg(
    'Donkey Republic Barcelona · bike share',
  ),
  'gbfs-donkey-republic-bayern-komplett-bayern-komplett': msg(
    'Donkey Republic Bayern Komplett · bike share',
  ),
  'gbfs-donkey-republic-cirencester-donkey-cirencester': msg(
    'Donkey Republic Cirencester · bike share',
  ),
  'gbfs-donkey-republic-copenhagen-donkey-copenhagen': msg(
    'Donkey Republic Copenhagen · bike share',
  ),
  'gbfs-donkey-republic-den-haag-donkey-den-haag': msg(
    'Donkey Republic Den Haag · bike share',
  ),
  'gbfs-donkey-republic-dordrecht-donkey-dordrecht': msg(
    'Donkey Republic Dordrecht · bike share',
  ),
  'gbfs-donkey-republic-geneva-donkey-ge': msg(
    'Donkey Republic Geneva · bike share',
  ),
  'gbfs-donkey-republic-ghent-donkey-gh': msg(
    'Donkey Republic Ghent · bike share',
  ),
  'gbfs-donkey-republic-gorinchem-donkey-gorinchem': msg(
    'Donkey Republic Gorinchem · bike share',
  ),
  'gbfs-donkey-republic-hannover-donkey-hannover': msg(
    'Donkey Republic Hannover · bike share',
  ),
  'gbfs-donkey-republic-helsinki-donkey-helsinki': msg(
    'Donkey Republic Helsinki · bike share',
  ),
  'gbfs-donkey-republic-hillerd-donkey-hillerod': msg(
    'Donkey Republic Hillerød · bike share',
  ),
  'gbfs-donkey-republic-iisalmi-donkey-iisalmi': msg(
    'Donkey Republic Iisalmi · bike share',
  ),
  'gbfs-donkey-republic-imatra-donkey-imatra': msg(
    'Donkey Republic Imatra · bike share',
  ),
  'gbfs-donkey-republic-katwijk-donkey-katwijk': msg(
    'Donkey Republic Katwijk · bike share',
  ),
  'gbfs-donkey-republic-kiel-donkey-kiel': msg(
    'Donkey Republic Kiel · bike share',
  ),
  'gbfs-donkey-republic-kotka-donkey-kotka': msg(
    'Donkey Republic Kotka · bike share',
  ),
  'gbfs-donkey-republic-kouvola-donkey-kouvola': msg(
    'Donkey Republic Kouvola · bike share',
  ),
  'gbfs-donkey-republic-kreuzlingen-donkey-kreuzlingen': msg(
    'Donkey Republic Kreuzlingen · bike share',
  ),
  'gbfs-donkey-republic-lappeenranta-donkey-lappeenrant': msg(
    'Donkey Republic Lappeenranta · bike share',
  ),
  'gbfs-donkey-republic-mikkeli-donkey-mikkeli': msg(
    'Donkey Republic Mikkeli · bike share',
  ),
  'gbfs-donkey-republic-munich-donkey-munich': msg(
    'Donkey Republic Munich · bike share',
  ),
  'gbfs-donkey-republic-mantsala-donkey-maentsaelae': msg(
    'Donkey Republic Mäntsälä · bike share',
  ),
  'gbfs-donkey-republic-neuchatel-donkey-neuchatel': msg(
    'Donkey Republic Neuchâtel · bike share',
  ),
  'gbfs-donkey-republic-oxford-donkey-oxford': msg(
    'Donkey Republic Oxford · bike share',
  ),
  'gbfs-donkey-republic-qbuzz-donkey-qbuzz': msg(
    'Donkey Republic Qbuzz · bike share',
  ),
  'gbfs-donkey-republic-raasepori-donkey-raasepori': msg(
    'Donkey Republic Raasepori · bike share',
  ),
  'gbfs-donkey-republic-regensburg-donkey-regensburg': msg(
    'Donkey Republic Regensburg · bike share',
  ),
  'gbfs-donkey-republic-riihimaki-donkey-riihimaki': msg(
    'Donkey Republic Riihimäki · bike share',
  ),
  'gbfs-donkey-republic-rivierenland-donkey-rivierenlan': msg(
    'Donkey Republic Rivierenland · bike share',
  ),
  'gbfs-donkey-republic-schleswig-donkey-schleswig': msg(
    'Donkey Republic Schleswig · bike share',
  ),
  'gbfs-donkey-republic-store-heddinge-donkey-store-heddi': msg(
    'Donkey Republic Store Heddinge · bike share',
  ),
  'gbfs-donkey-republic-thun-donkey-thun': msg(
    'Donkey Republic Thun · bike share',
  ),
  'gbfs-donkey-republic-turku-donkey-turku': msg(
    'Donkey Republic Turku · bike share',
  ),
  'gbfs-donkey-republic-valenciennes-valenciennes': msg(
    'Donkey Republic Valenciennes · bike share',
  ),
  'gbfs-donkey-republic-westhoek-donkey-westhoek': msg(
    'Donkey Republic Westhoek · bike share',
  ),
  'gbfs-donkey-republic-worthing-donkey-worthing': msg(
    'Donkey Republic Worthing · bike share',
  ),
  'gbfs-donkey-republic-yverdon-les-bains-donkey-yverdon-les': msg(
    'Donkey Republic Yverdon-les-Bains · bike share',
  ),
  'gbfs-dott-aachen-dott-aachen': msg('Dott Aachen · bike share'),
  'gbfs-dott-abu-dhabi-dott-abu-dhabi': msg('Dott Abu Dhabi · bike share'),
  'gbfs-dott-basel-dott-basel': msg('Dott Basel · bike share'),
  'gbfs-dott-bath-dott-bath': msg('Dott Bath · bike share'),
  'gbfs-dott-berlin-dott-berlin': msg('Dott Berlin · bike share'),
  'gbfs-dott-bochum-dott-bochum': msg('Dott Bochum · bike share'),
  'gbfs-dott-bordeaux-dott-bordeaux': msg('Dott Bordeaux · bike share'),
  'gbfs-dott-bourgoin-jallieu-dott-bourgoin-jall': msg(
    'Dott Bourgoin-Jallieu · bike share',
  ),
  'gbfs-dott-bristol-dott-bristol': msg('Dott Bristol · bike share'),
  'gbfs-dott-brunel-university-dott-brunel-univer': msg(
    'Dott brunel-university · bike share',
  ),
  'gbfs-dott-brussels-dott-brussels': msg('Dott Brussels · bike share'),
  'gbfs-dott-charleroi-dott-charleroi': msg('Dott Charleroi · bike share'),
  'gbfs-dott-colchester-dott-colchester': msg('Dott Colchester · bike share'),
  'gbfs-dott-cologne-dott-cologne': msg('Dott Cologne · bike share'),
  'gbfs-dott-copenhagen-dott-copenhagen': msg('Dott Copenhagen · bike share'),
  'gbfs-dott-dubai-dott-dubai': msg('Dott Dubai · bike share'),
  'gbfs-dott-dubai-hills-dott-dubai-hills': msg(
    'Dott Dubai Hills · bike share',
  ),
  'gbfs-dott-dusseldorf-dott-dusseldorf': msg('Dott Dusseldorf · bike share'),
  'gbfs-dott-essen-dott-essen': msg('Dott Essen · bike share'),
  'gbfs-dott-friedrichshafen-dott-friedrichshaf': msg(
    'Dott Friedrichshafen · bike share',
  ),
  'gbfs-dott-ghent-dott-ghent': msg('Dott Ghent · bike share'),
  'gbfs-dott-hannover-dott-hannover': msg('Dott Hannover · bike share'),
  'gbfs-dott-heidelberg-dott-heidelberg': msg('Dott Heidelberg · bike share'),
  'gbfs-dott-heilbronn-dott-heilbronn': msg('Dott Heilbronn · bike share'),
  'gbfs-dott-kaiserslautern-dott-kaiserslauter': msg(
    'Dott Kaiserslautern · bike share',
  ),
  'gbfs-dott-karlsruhe-dott-karlsruhe': msg('Dott Karlsruhe · bike share'),
  'gbfs-dott-langenfeld-dott-langenfeld': msg('Dott Langenfeld · bike share'),
  'gbfs-dott-leipzig-dott-leipzig': msg('Dott Leipzig · bike share'),
  'gbfs-dott-liege-dott-liege': msg('Dott Liege · bike share'),
  'gbfs-dott-ludwigsburg-dott-ludwigsburg': msg(
    'Dott Ludwigsburg · bike share',
  ),
  'gbfs-dott-lyon-dott-lyon': msg('Dott Lyon · bike share'),
  'gbfs-dott-milton-keynes-dott-milton-keynes': msg(
    'Dott Milton Keynes · bike share',
  ),
  'gbfs-dott-mons-dott-mons': msg('Dott Mons · bike share'),
  'gbfs-dott-munich-dott-munich': msg('Dott Munich · bike share'),
  'gbfs-dott-munster-dott-munster': msg('Dott Münster · bike share'),
  'gbfs-dott-nottingham-dott-nottingham': msg('Dott Nottingham · bike share'),
  'gbfs-dott-ol-vallee-dott-ol-vallee': msg('Dott Ol-Vallee · bike share'),
  'gbfs-dott-paris-dott-paris': msg('Dott Paris · bike share'),
  'gbfs-dott-potsdam-dott-potsdam': msg('Dott Potsdam · bike share'),
  'gbfs-dott-ras-al-khaimah-dott-ras-al-khaima': msg(
    'Dott Ras Al Khaimah · bike share',
  ),
  'gbfs-dott-region-hovedstaden-dott-region-h': msg(
    'Dott Region Hovedstaden · bike share',
  ),
  'gbfs-dott-riyadh-dott-riyadh': msg('Dott Riyadh · bike share'),
  'gbfs-dott-romanshorn-dott-romanshorn': msg('Dott Romanshorn · bike share'),
  'gbfs-dott-rorschach-dott-rorschach': msg('Dott Rorschach · bike share'),
  'gbfs-dott-roskilde-dott-roskilde': msg('Dott Roskilde · bike share'),
  'gbfs-dott-sbf-dott-sbf': msg('Dott SBF · bike share'),
  'gbfs-dott-sharjah-dott-sharjah': msg('Dott Sharjah · bike share'),
  'gbfs-dott-siemu-dott-siemu': msg('Dott SIEMU · bike share'),
  'gbfs-dott-st-gallen-dott-st-gallen': msg('Dott St. Gallen · bike share'),
  'gbfs-dott-stuttgart-dott-stuttgart': msg('Dott Stuttgart · bike share'),
  'gbfs-dott-tel-aviv-dott-tel-aviv': msg('Dott Tel-Aviv · bike share'),
  'gbfs-dott-versailles-grand-parc-dott-versailles-gr': msg(
    'Dott Versailles Grand-Parc · bike share',
  ),
  'gbfs-dott-zurich-dott-zurich': msg('Dott Zurich · bike share'),
  'gbfs-dublinbikes-dublin': msg('Dublinbikes · bike share'),
  'gbfs-ecobici-mex': msg('Ecobici · bike share'),
  'gbfs-ecobici-bike-buenosaires': msg('Ecobici · bike share (2)'),
  'gbfs-edeka-grunheide-nextbike-ed': msg('EDEKA Grünheide · bike share'),
  'gbfs-edrive-carsharing-edrivecarsharing-c': msg(
    'edrive carsharing · bike share',
  ),
  'gbfs-eifel-e-bike-nextbike-eb': msg('Eifel e-Bike · bike share'),
  'gbfs-einfach-unterwegs-einfach-unterwegs': msg(
    'Einfach Unterwegs · bike share',
  ),
  'gbfs-einfachmobil-nextbike-eh': msg('EinfachMobil · bike share'),
  'gbfs-el-paso-b-cycle-bcycle-elpaso': msg('El Paso B-cycle · bike share'),
  'gbfs-emobi-croatia-nextbike-em': msg('eMobi (Croatia) · bike share'),
  'gbfs-estrees-saint-denis-mp-estrees': msg(
    'Estrées Saint Denis · bike share',
  ),
  'gbfs-euregiobike-nextbike-an': msg('euregiobike · bike share'),
  'gbfs-eventbike-austria-nextbike-eq': msg('EVENTbike - Austria · bike share'),
  'gbfs-explore-bike-share-bcycle-memphis': msg(
    'Explore Bike Share · bike share',
  ),
  'gbfs-fa-mo-se-nextbike-fa': msg('Fa.Mo.Se · bike share'),
  'gbfs-fare-das-bananologen-lastenrad-herrenberg-fare': msg(
    'FaRe - das Bananologen Lastenrad · bike share',
  ),
  'gbfs-flamingo-auckland-flamingo-auckland': msg(
    'Flamingo Auckland · bike share',
  ),
  'gbfs-flamingo-christchurch-flamingo-christchu': msg(
    'Flamingo Christchurch · bike share',
  ),
  'gbfs-flamingo-dunedin-flamingo-dunedin': msg(
    'Flamingo Dunedin · bike share',
  ),
  'gbfs-flamingo-palmerston-north-flamingo-palmersto': msg(
    'Flamingo Palmerston North · bike share',
  ),
  'gbfs-flamingo-porirua-flamingo-porirua': msg(
    'Flamingo Porirua · bike share',
  ),
  'gbfs-flamingo-tauranga-flamingo-tauranga': msg(
    'Flamingo Tauranga · bike share',
  ),
  'gbfs-flamingo-waimakariri-flamingo-waimakari': msg(
    'Flamingo Waimakariri · bike share',
  ),
  'gbfs-flamingo-wellington-flamingo-wellingto': msg(
    'Flamingo Wellington · bike share',
  ),
  'gbfs-flinkster-flinkster-carshari': msg('Flinkster · bike share'),
  'gbfs-flux-bikesharing-nextbike-ev': msg('flux Bikesharing · bike share'),
  'gbfs-ford-carsharing-autohaus-albert-ford-carsharing-au': msg(
    'Ford Carsharing (Autohaus Albert) · bike share',
  ),
  'gbfs-ford-carsharing-autohaus-baur-ford-carsharing-au': msg(
    'Ford Carsharing (Autohaus Baur) · bike share',
  ),
  'gbfs-frelo-nextbike-df': msg('Frelo · bike share'),
  'gbfs-ganxeta-ganxeta-reus': msg('Ganxeta · bike share'),
  'gbfs-gothenburg-cargo-nextbike-zc': msg('Gothenburg Cargo · bike share'),
  'gbfs-graben-ready4green-nextbike-da': msg(
    'Graben - ready4green · bike share',
  ),
  'gbfs-grad-drnis-croatia-nextbike-gd': msg(
    'Grad Drniš (Croatia) · bike share',
  ),
  'gbfs-grad-ivanic-grad-croatia-nextbike-ig': msg(
    'Grad Ivanić-Grad (Croatia) · bike share',
  ),
  'gbfs-grad-karlovac-croatia-nextbike-kc': msg(
    'Grad Karlovac (Croatia) · bike share',
  ),
  'gbfs-grad-krizevci-croatia-nextbike-gk': msg(
    'Grad Križevci (Croatia) · bike share',
  ),
  'gbfs-grad-sisak-croatia-nextbike-cs': msg(
    'Grad Sisak (Croatia) · bike share',
  ),
  'gbfs-grad-slavonski-brod-croatia-nextbike-sb': msg(
    'Grad Slavonski Brod (Croatia) · bike share',
  ),
  'gbfs-grad-split-croatia-nextbike-gt': msg(
    'Grad Split (Croatia) · bike share',
  ),
  'gbfs-grad-velika-gorica-croatia-nextbike-cg': msg(
    'Grad Velika Gorica (Croatia) · bike share',
  ),
  'gbfs-grad-vinkovci-croatia-nextbike-cm': msg(
    'Grad Vinkovci (Croatia) · bike share',
  ),
  'gbfs-grad-vukovar-croatia-nextbike-vu': msg(
    'Grad Vukovar (Croatia) · bike share',
  ),
  'gbfs-grad-zadar-croatia-nextbike-zd': msg(
    'Grad Zadar (Croatia) · bike share',
  ),
  'gbfs-grad-zapresic-croatia-nextbike-sg': msg(
    'Grad Zaprešić (Croatia) · bike share',
  ),
  'gbfs-grad-sibenik-croatia-nextbike-bc': msg(
    'Grad Šibenik (Croatia) · bike share',
  ),
  'gbfs-greenbike-bcycle-greenbikesl': msg('GREENbike · bike share'),
  'gbfs-greenville-b-cycle-bcycle-greenville': msg(
    'Greenville B-cycle · bike share',
  ),
  'gbfs-gevaudan-mp-gevaudan': msg('Gévaudan · bike share'),
  'gbfs-gulf-das-gultsteiner-lastenrad-herrenberg-guelf': msg(
    'Gülf - das Gültsteiner Lastenrad · bike share',
  ),
  'gbfs-heartland-b-cycle-bcycle-heartland': msg(
    'Heartland B-cycle · bike share',
  ),
  'gbfs-helbi-kreis-soest-nextbike-hb': msg('HelBi (Kreis Soest) · bike share'),
  'gbfs-hello-cycling-hellocycling': msg('HELLO CYCLING · bike share'),
  'gbfs-hertlein-carsharing-hertlein-carsharin': msg(
    'HERTLEIN Carsharing · bike share',
  ),
  'gbfs-hibike-bike-share-hawaii': msg('HIBike · bike share'),
  'gbfs-hunedoara-hunedoara': msg('Hunedoara · bike share'),
  'gbfs-idecycle-pau-idecycle-pau': msg('IDEcycle (Pau) · bike share'),
  'gbfs-impulsyon-impulsyon': msg('Impulsyon · bike share'),
  'gbfs-indego-bcycle-indego': msg('Indego · bike share'),
  'gbfs-indy-pacers-bikeshare-bcycle-pacersbikes': msg(
    'Indy - Pacers Bikeshare · bike share',
  ),
  'gbfs-inter-bike-miamiunderline': msg('Inter Bike · bike share'),
  'gbfs-invia-bikeshare-nextbike-ms': msg('invia BikeShare · bike share'),
  'gbfs-jackson-county-bcycle-jacksoncoun': msg('Jackson County · bike share'),
  'gbfs-jastrebarsko-croatia-nextbike-cj': msg(
    'Jastrebarsko (Croatia) · bike share',
  ),
  'gbfs-jolt-hutt-valley-jolt-hutt-valley': msg(
    'JOLT Hutt Valley · bike share',
  ),
  'gbfs-jolt-new-plymouth-jolt-new-plymouth': msg(
    'JOLT New Plymouth · bike share',
  ),
  'gbfs-jolt-selwyn-jolt-selwyn': msg('JOLT Selwyn · bike share'),
  'gbfs-karu-velo-karu': msg("Karu'Vélo · bike share"),
  'gbfs-kvb-rad-nextbike-kg': msg('KVB Rad · bike share'),
  'gbfs-kvv-nextbike-nextbike-fg': msg('KVV.nextbike · bike share'),
  'gbfs-la-baule-labaule': msg('La Baule · bike share'),
  'gbfs-landkreis-nordsachsen-nextbike-lc': msg(
    'Landkreis Nordsachsen · bike share',
  ),
  'gbfs-lara-to-go-lara-to-go': msg('LaRa to go · bike share'),
  'gbfs-lastenkarle-karlsruhe-lastenkarle': msg(
    'Lastenkarle Karlsruhe · bike share',
  ),
  'gbfs-lastenvelo-freiburg-lastenvelo-fr': msg(
    'LastenVelo Freiburg · bike share',
  ),
  'gbfs-le-marcel-lemarcel': msg('Le Marcel · bike share'),
  'gbfs-le-velo-par-tbm-velo-tbm-bordeaux': msg('Le Vélo par TBM · bike share'),
  'gbfs-le-velo-star-le-velo-star': msg('LE vélo STAR · bike share'),
  'gbfs-les-petites-reines-petitesreines': msg(
    'Les Petites Reines · bike share',
  ),
  'gbfs-levelo-marseille-levelo-inurba-mars': msg(
    'levélo - Marseille · bike share',
  ),
  'gbfs-li-bia-velo-namur': msg('Li Bia Velo · bike share'),
  'gbfs-libike-nextbike-lh': msg('LiBike · bike share'),
  'gbfs-libelo-libelo': msg('Libélo · bike share'),
  'gbfs-liemobil-liechtenstein-liemobil-liechtens': msg(
    'LIEmobil Liechtenstein · bike share',
  ),
  'gbfs-lime-antony-lime-antony': msg('Lime Antony · bike share'),
  'gbfs-lime-arlington-lime-arlington': msg('Lime Arlington · bike share'),
  'gbfs-lime-atlanta-lime-atlanta': msg('Lime Atlanta · bike share'),
  'gbfs-lime-baltimore-lime-baltimore': msg('Lime Baltimore · bike share'),
  'gbfs-lime-brussels-lime-brussels': msg('Lime Brussels · bike share'),
  'gbfs-lime-calgary-lime-calgary': msg('Lime Calgary · bike share'),
  'gbfs-lime-chicago-lime-chicago': msg('Lime Chicago · bike share'),
  'gbfs-lime-cleveland-lime-cleveland': msg('Lime Cleveland · bike share'),
  'gbfs-lime-colorado-springs-lime-colorado-spri': msg(
    'Lime Colorado Springs · bike share',
  ),
  'gbfs-lime-detroit-lime-detroit': msg('Lime Detroit · bike share'),
  'gbfs-lime-dresden-lime-dresden': msg('Lime Dresden · bike share'),
  'gbfs-lime-edmonton-lime-edmonton': msg('Lime Edmonton · bike share'),
  'gbfs-lime-frankfurt-lime-frankfurt': msg('Lime Frankfurt · bike share'),
  'gbfs-lime-grand-rapids-lime-grand-rapids': msg(
    'Lime Grand Rapids · bike share',
  ),
  'gbfs-lime-kelowna-lime-kelowna': msg('Lime Kelowna · bike share'),
  'gbfs-lime-kortrijk-lime-kortrijk': msg('Lime Kortrijk · bike share'),
  'gbfs-lime-les-lilas-lime-leslilas': msg('Lime Les Lilas · bike share'),
  'gbfs-lime-lille-lime-lille': msg('Lime Lille · bike share'),
  'gbfs-lime-lincoln-lime-lincoln': msg('Lime Lincoln · bike share'),
  'gbfs-lime-louisville-lime-louisville': msg('Lime Louisville · bike share'),
  'gbfs-lime-marseille-lime-marseille': msg('Lime Marseille · bike share'),
  'gbfs-lime-mexico-city-lime-mexico-city': msg(
    'Lime Mexico City · bike share',
  ),
  'gbfs-lime-mississauga-lime-mississauga': msg(
    'Lime Mississauga · bike share',
  ),
  'gbfs-lime-new-york-lime-new-york': msg('Lime New York · bike share'),
  'gbfs-lime-nice-lime-nice': msg('Lime Nice · bike share'),
  'gbfs-lime-nogent-sur-marne-lime-nogent': msg(
    'Lime Nogent-sur-Marne · bike share',
  ),
  'gbfs-lime-oakland-lime-oakland': msg('Lime Oakland · bike share'),
  'gbfs-lime-opfikon-lime-opfikon': msg('Lime Opfikon · bike share'),
  'gbfs-lime-ottawa-lime-ottawa': msg('Lime Ottawa · bike share'),
  'gbfs-lime-paris-lime-paris': msg('Lime Paris · bike share'),
  'gbfs-lime-paris-saclay-lime-paris-saclay': msg(
    'Lime Paris Saclay · bike share',
  ),
  'gbfs-lime-paris-west-lime-paris-west': msg('Lime Paris West · bike share'),
  'gbfs-lime-san-francisco-lime-san-francisco': msg(
    'Lime San Francisco · bike share',
  ),
  'gbfs-lime-san-jose-lime-san-jose': msg('Lime San Jose · bike share'),
  'gbfs-lime-sceaux-lime-sceaux': msg('Lime Sceaux · bike share'),
  'gbfs-lime-seattle-lime-seattle': msg('Lime Seattle · bike share'),
  'gbfs-lime-sophia-antipolis-lime-casa': msg(
    'Lime Sophia Antipolis · bike share',
  ),
  'gbfs-lime-stuttgart-konstanz-lime-bw': msg(
    'Lime Stuttgart-Konstanz · bike share',
  ),
  'gbfs-lime-tel-aviv-lime-tel-aviv': msg('Lime Tel Aviv · bike share'),
  'gbfs-lime-uppsala-lime-uppsala': msg('Lime Uppsala · bike share'),
  'gbfs-lime-vancouver-lime-vancouver-bc': msg('Lime Vancouver · bike share'),
  'gbfs-lime-washington-dc-lime-washington-dc': msg(
    'Lime Washington DC · bike share',
  ),
  'gbfs-lime-wuppertal-lime-wuppertal': msg('Lime Wuppertal · bike share'),
  'gbfs-lime-zug-lime-zug': msg('Lime Zug · bike share'),
  'gbfs-long-beach-ca-bikeshare-long-beach-ca-bike': msg(
    'Long Beach CA Bikeshare · bike share',
  ),
  'gbfs-lovelo-libre-service-inurba-rouen': msg(
    'LOVELO Libre-service · bike share',
  ),
  'gbfs-lovesharing-canary-islands-nextbike-ls': msg(
    'Lovesharing (Canary Islands) · bike share',
  ),
  'gbfs-lundahoj-lund': msg('Lundahoj · bike share'),
  'gbfs-lvr-bike-nextbike-lr': msg('LVR Bike · bike share'),
  'gbfs-lyft-bike-lyft-bay': msg('Lyft Bike · bike share'),
  'gbfs-lyft-scooters-denver-lyft-den': msg(
    'Lyft Scooters Denver · bike share',
  ),
  'gbfs-madison-b-cycle-bcycle-madison': msg('Madison B-cycle · bike share'),
  'gbfs-marguerite-vehicule-en-libre-servi-marguerite-fr-nant': msg(
    'Marguerite - Véhicule en libre-service à Nantes · bike share',
  ),
  'gbfs-mbajk-maribor': msg('MBajk · bike share'),
  'gbfs-mein-konrad-nextbike-kk': msg('Mein konrad · bike share'),
  'gbfs-meinrad-nextbike-mz': msg('meinRad · bike share'),
  'gbfs-meinsiggi-nextbike-dg': msg('meinSiggi · bike share'),
  'gbfs-metro-bike-share-bcycle-lametro': msg('Metro Bike Share · bike share'),
  'gbfs-metrorower-nextbike-zz': msg('METROROWER · bike share'),
  'gbfs-mevo-inurba-gdansk': msg('MEVO · bike share'),
  'gbfs-mibici-guadalajara-mibici-guadalajara': msg(
    'Mibici Guadalajara · bike share',
  ),
  'gbfs-mibicitubici-biketobike': msg('MiBiciTuBici · bike share'),
  'gbfs-mikar-mikar': msg('Mikar · bike share'),
  'gbfs-milan-bikemi-milan-bikemi': msg('Milan Bikemi · bike share'),
  'gbfs-mobi-bike-share-mobibikes-ca-vanco': msg(
    'Mobi Bike Share · bike share',
  ),
  'gbfs-mobibike-nextbike-dx': msg('MOBIbike · bike share'),
  'gbfs-mobic-nextbike-re': msg('mobic · bike share'),
  'gbfs-mobility-mobility-ch': msg('Mobility · bike share'),
  'gbfs-mogo-detroit-mogo': msg('Mogo Detroit · bike share'),
  'gbfs-moin-mobil-achim-nextbike-am': msg('moin mobil Achim · bike share'),
  'gbfs-moinesti-moinesti': msg('Moinesti · bike share'),
  'gbfs-monabike-mona-bike': msg('MonaBike · bike share'),
  'gbfs-montenvelo-montenvelo-mont-bl': msg('MontenVélo · bike share'),
  'gbfs-movemix-bike-nextbike-mx': msg('movemix_bike · bike share'),
  'gbfs-moxsi-las-palmas-de-gran-canaria-nextbike-el': msg(
    'moxsi (Las Palmas de Gran Canaria) · bike share',
  ),
  'gbfs-mugibike-vitoria-mugibike-vitoria': msg(
    'MugiBIKE (Vitoria) · bike share',
  ),
  'gbfs-mv-rad-nextbike-um': msg('MV-Rad · bike share'),
  'gbfs-mybuxi-mybuxi-ch': msg('MyBuxi · bike share'),
  'gbfs-myradl-nextbike-ml': msg('MyRadl · bike share'),
  'gbfs-naolib-nantes': msg('Naolib · bike share'),
  'gbfs-naolib-micromob-chantrerie': msg("Naolib Micromob' · bike share"),
  'gbfs-nashville-bcycle-bcycle-nashville': msg(
    'Nashville BCycle · bike share',
  ),
  'gbfs-naturenergie-sharing-naturenergie-shari': msg(
    'Naturenergie sharing · bike share',
  ),
  'gbfs-nemovelo-nemovelo': msg('NemoVélo · bike share'),
  'gbfs-new-mobus-nextbike-nextbike-sn': msg('NEW MöBus nextbike · bike share'),
  'gbfs-nextbike-be-vlaamse-rand-nextbike-hf': msg(
    'nextbike BE Vlaamse Rand · bike share',
  ),
  'gbfs-nextbike-bergamo-nextbike-ib': msg('nextbike Bergamo · bike share'),
  'gbfs-nextbike-berlin-nextbike-bn': msg('nextbike Berlin · bike share'),
  'gbfs-nextbike-berounsko-nextbike-td': msg('nextbike Berounsko · bike share'),
  'gbfs-nextbike-bicilog-nextbike-ej': msg('nextbike BiciLOG · bike share'),
  'gbfs-nextbike-bih-nextbike-ba': msg('nextbike BIH · bike share'),
  'gbfs-nextbike-bratislava-nextbike-bi': msg(
    'nextbike Bratislava · bike share',
  ),
  'gbfs-nextbike-brno-nextbike-te': msg('nextbike Brno · bike share'),
  'gbfs-nextbike-croatia-nextbike-hr': msg('nextbike Croatia · bike share'),
  'gbfs-nextbike-cyprus-nextbike-cy': msg('nextbike Cyprus · bike share'),
  'gbfs-nextbike-dvur-kralove-nextbike-tf': msg(
    'nextbike Dvůr Králové · bike share',
  ),
  'gbfs-nextbike-dusseldorf-nextbike-dd': msg(
    'nextbike Düsseldorf · bike share',
  ),
  'gbfs-nextbike-frydek-mistek-nextbike-ts': msg(
    'nextbike Frýdek-Místek · bike share',
  ),
  'gbfs-nextbike-gieen-nextbike-ng': msg('nextbike Gießen · bike share'),
  'gbfs-nextbike-gutersloh-nextbike-dj': msg('nextbike Gütersloh · bike share'),
  'gbfs-nextbike-hannover-nextbike-dh': msg('nextbike Hannover · bike share'),
  'gbfs-nextbike-hodonin-nextbike-nh': msg('nextbike Hodonín · bike share'),
  'gbfs-nextbike-hradec-kralove-nextbike-tl': msg(
    'nextbike Hradec Králové · bike share',
  ),
  'gbfs-nextbike-hranice-nextbike-na': msg('nextbike Hranice · bike share'),
  'gbfs-nextbike-jicin-nextbike-nt': msg('nextbike Jičín · bike share'),
  'gbfs-nextbike-kassel-nextbike-dk': msg('nextbike Kassel · bike share'),
  'gbfs-nextbike-kladno-nextbike-tk': msg('nextbike Kladno · bike share'),
  'gbfs-nextbike-klagenfurt-austria-nextbike-ka': msg(
    'nextbike Klagenfurt Austria · bike share',
  ),
  'gbfs-nextbike-kolin-nextbike-ni': msg('nextbike Kolín · bike share'),
  'gbfs-nextbike-krnov-nextbike-tw': msg('nextbike Krnov · bike share'),
  'gbfs-nextbike-kyjov-nextbike-ky': msg('nextbike Kyjov · bike share'),
  'gbfs-nextbike-leipzig-nextbike-le': msg('nextbike Leipzig · bike share'),
  'gbfs-nextbike-leon-nextbike-sl': msg('nextbike León · bike share'),
  'gbfs-nextbike-lipnik-nad-becvou-nextbike-lb': msg(
    'nextbike Lipník nad Bečvou · bike share',
  ),
  'gbfs-nextbike-litovel-nextbike-nl': msg('nextbike Litovel · bike share'),
  'gbfs-nextbike-lovosice-nextbike-lo': msg('nextbike Lovosice · bike share'),
  'gbfs-nextbike-lv-nextbike-lv': msg('nextbike LV · bike share'),
  'gbfs-nextbike-marburg-nextbike-nm': msg('nextbike Marburg · bike share'),
  'gbfs-nextbike-mladoboleslavsko-nextbike-tq': msg(
    'nextbike Mladoboleslavsko · bike share',
  ),
  'gbfs-nextbike-moravska-trebova-nextbike-xc': msg(
    'nextbike Moravská Třebová · bike share',
  ),
  'gbfs-nextbike-most-nextbike-uo': msg('nextbike Most · bike share'),
  'gbfs-nextbike-neratovice-nextbike-ne': msg(
    'nextbike Neratovice · bike share',
  ),
  'gbfs-nextbike-niederosterreich-nextbike-la': msg(
    'nextbike Niederösterreich · bike share',
  ),
  'gbfs-nextbike-norderstedt-nextbike-nn': msg(
    'nextbike Norderstedt · bike share',
  ),
  'gbfs-nextbike-olomouc-nextbike-ti': msg('nextbike Olomouc · bike share'),
  'gbfs-nextbike-opava-nextbike-tj': msg('nextbike Opava · bike share'),
  'gbfs-nextbike-ostrava-nextbike-to': msg('nextbike Ostrava · bike share'),
  'gbfs-nextbike-otrokovice-nextbike-ot': msg(
    'nextbike Otrokovice · bike share',
  ),
  'gbfs-nextbike-praha-nextbike-tg': msg('nextbike Praha · bike share'),
  'gbfs-nextbike-prerov-nextbike-nr': msg('nextbike Přerov · bike share'),
  'gbfs-nextbike-roudnice-nad-labem-nextbike-rl': msg(
    'nextbike Roudnice nad Labem · bike share',
  ),
  'gbfs-nextbike-ruhrgebiet-nextbike-mr': msg(
    'nextbike Ruhrgebiet · bike share',
  ),
  'gbfs-nextbike-russelsheim-am-main-nextbike-do': msg(
    'nextbike Rüsselsheim am Main · bike share',
  ),
  'gbfs-nextbike-switzerland-nextbike-ch': msg(
    'nextbike Switzerland · bike share',
  ),
  'gbfs-nextbike-trebic-nextbike-tu': msg('nextbike Třebíč · bike share'),
  'gbfs-nextbike-uherske-hradiste-nextbike-tt': msg(
    'nextbike Uherské Hradiště · bike share',
  ),
  'gbfs-nextbike-unicov-nextbike-nu': msg('nextbike Uničov · bike share'),
  'gbfs-nextbike-valassko-nextbike-vm': msg('nextbike Valašsko · bike share'),
  'gbfs-nextbike-wiesbaden-nextbike-wn': msg('nextbike Wiesbaden · bike share'),
  'gbfs-nextbike-zlin-nextbike-tv': msg('nextbike Zlín · bike share'),
  'gbfs-nextbike-ceska-trebova-nextbike-nc': msg(
    'nextbike Česká Třebová · bike share',
  ),
  'gbfs-nextbike-sumperk-nextbike-ns': msg('nextbike Šumperk · bike share'),
  'gbfs-nextbike-zdar-nad-sazavou-nextbike-zs': msg(
    'nextbike Ždár nad Sázavou · bike share',
  ),
  'gbfs-nike-biketown-biketown-nike': msg('Nike Biketown · bike share'),
  'gbfs-nomago-bikes-ljubljana-in-medvode-nextbike-cc': msg(
    'Nomago Bikes -  LJUBLJANA in MEDVODE · bike share',
  ),
  'gbfs-nomago-bikes-go2go-nextbike-ce': msg(
    'Nomago Bikes - GO2GO · bike share',
  ),
  'gbfs-nomago-bikes-go2go-gorizia-nextbike-cd': msg(
    'Nomago Bikes - GO2GO Gorizia · bike share',
  ),
  'gbfs-nomago-bikes-kolesce-nextbike-cn': msg(
    'Nomago Bikes - KOLESCE · bike share',
  ),
  'gbfs-nomago-bikes-slovenia-nextbike-cx': msg(
    'Nomago Bikes - SLOVENIA · bike share',
  ),
  'gbfs-nomago-bikes-zanaprej-nextbike-cf': msg(
    'Nomago Bikes - ZANAPREJ · bike share',
  ),
  'gbfs-oberschwabenmobil-carsharing-oberschwabenmobil': msg(
    'OberSchwabenMobil CarSharing · bike share',
  ),
  'gbfs-ogalo-cyclette-ogalo': msg('Ogalo Cyclette · bike share'),
  'gbfs-oloron-mp-oloron': msg('OLORON · bike share'),
  'gbfs-optymo-belfort-optymo-fr-belfort': msg('Optymo Belfort · bike share'),
  'gbfs-optymo-belfort-auto-libre-service-optymo-belfort-als': msg(
    'Optymo Belfort Auto libre-service · bike share',
  ),
  'gbfs-opcina-brinje-croatia-nextbike-br': msg(
    'Općina Brinje (Croatia) · bike share',
  ),
  'gbfs-oslo-bysykkel-oslobysykkel': msg('Oslo Bysykkel · bike share'),
  'gbfs-pays-d-opale-mp-opale': msg("PAYS D'OPALE · bike share"),
  'gbfs-pays-de-l-arbresle-vel-par-mp-arbresle': msg(
    "PAYS DE L'ARBRESLE - VEL'PAR · bike share",
  ),
  'gbfs-pays-des-herbiers-mobilites-lesherbiers': msg(
    'Pays des Herbiers Mobilités · bike share',
  ),
  'gbfs-pays-du-coquelicot-mp-coquelicot': msg(
    'PAYS DU COQUELICOT · bike share',
  ),
  'gbfs-pbsc-hq-pbsn': msg('PBSC HQ · bike share'),
  'gbfs-peacehealth-rides-peacehealth-rides': msg(
    'PeaceHealth Rides · bike share',
  ),
  'gbfs-pickebike-aubonne-pickebike-aubonne': msg(
    'PickeBike Aubonne · bike share',
  ),
  'gbfs-pickebike-basel-pickebike-basel': msg('PickeBike Basel · bike share'),
  'gbfs-pickebike-fribourg-pickebike-fribourg': msg(
    'PickeBike Fribourg · bike share',
  ),
  'gbfs-pogoh-pittsburgh': msg('Pogoh · bike share'),
  'gbfs-pony-angers-pony-angers': msg('Pony Angers · bike share'),
  'gbfs-pony-basque-country-pony-basque-countr': msg(
    'Pony Basque Country · bike share',
  ),
  'gbfs-pony-beauvais-pony-beauvais': msg('Pony Beauvais · bike share'),
  'gbfs-pony-bordeaux-pony-bordeaux': msg('Pony Bordeaux · bike share'),
  'gbfs-pony-bourges-pony-bourges': msg('Pony Bourges · bike share'),
  'gbfs-pony-evry-pony-evry': msg('Pony Evry · bike share'),
  'gbfs-pony-herouville-pony-herouville': msg('Pony Herouville · bike share'),
  'gbfs-pony-limoges-pony-limoges': msg('Pony Limoges · bike share'),
  'gbfs-pony-lorient-pony-lorient': msg('Pony Lorient · bike share'),
  'gbfs-pony-marseille-pony-marseille': msg('Pony Marseille · bike share'),
  'gbfs-pony-nice-pony-nice': msg('Pony Nice · bike share'),
  'gbfs-pony-perpignan-pony-perpignan': msg('Pony Perpignan · bike share'),
  'gbfs-pony-poitiers-pony-poitiers': msg('Pony Poitiers · bike share'),
  'gbfs-porec-bike-share-croatia-nextbike-cv': msg(
    'Porec bike share (Croatia) · bike share',
  ),
  'gbfs-porte-de-vassiviere-mp-vassiviere': msg(
    'Porte de Vassivière · bike share',
  ),
  'gbfs-potsdam-rad-nextbike-dc': msg('Potsdam Rad · bike share'),
  'gbfs-prishtina-bike-kosovo-nextbike-gs': msg(
    'Prishtina bike (Kosovo) · bike share',
  ),
  'gbfs-perivelo-perivelo': msg('Périvélo · bike share'),
  'gbfs-redding-bikeshare-bcycle-redding': msg(
    'Redding Bikeshare · bike share',
  ),
  'gbfs-reddy-bikeshare-reddy-bikeshare': msg('Reddy Bikeshare · bike share'),
  'gbfs-regioradstuttgart-regiorad-stuttgart': msg(
    'RegioRadStuttgart · bike share',
  ),
  'gbfs-rhoule-rhoule': msg('Rhoule · bike share'),
  'gbfs-rivi-bike-rivi-bike': msg('Rivi Bike · bike share'),
  'gbfs-rlv-lib-rlvlib': msg("RLV'Lib · bike share"),
  'gbfs-roche-bike-nextbike-rr': msg('Roche - Bike · bike share'),
  'gbfs-roquebike-nextbike-ra': msg('Roquebike · bike share'),
  'gbfs-rtc-bike-share-bcycle-rtcbikeshar': msg('RTC Bike Share · bike share'),
  'gbfs-rubis-velo-beb': msg("Rubis'Velo · bike share"),
  'gbfs-san-antonio-b-cycle-bcycle-sanantonio': msg(
    'San Antonio B-cycle · bike share',
  ),
  'gbfs-santa-barbara-bcycle-bcycle-santabarbar': msg(
    'Santa Barbara BCycle · bike share',
  ),
  'gbfs-santa-cruz-bcycle-bcycle-santacruz': msg(
    'Santa Cruz BCycle · bike share',
  ),
  'gbfs-sap-walldorf-nextbike-ds': msg('SAP Walldorf · bike share'),
  'gbfs-sbu-wolf-ride-bike-share-sbu': msg(
    'SBU Wolf Ride Bike Share · bike share',
  ),
  'gbfs-seefahrer-e-carsharing-seefahrer-ecarshar': msg(
    'SEEFAHRER E-Carsharing · bike share',
  ),
  'gbfs-semo-velo-semo': msg('Semo Vélo · bike share'),
  'gbfs-senica-bajk-nextbike-av': msg('Senica bajk · bike share'),
  'gbfs-sevici-seville': msg('Sevici · bike share'),
  'gbfs-share-birrer-share-birrer-ch': msg('Share Birrer · bike share'),
  'gbfs-sharedmobility-ch-sharedmobility-ch': msg(
    'sharedmobility.ch · bike share',
  ),
  'gbfs-sibiu-bikecity-sibiu-bikecity': msg('Sibiu BikeCity · bike share'),
  'gbfs-slatina-velo-city-nextbike-rv': msg('Slatina Velo City · bike share'),
  'gbfs-slobozia-bike-city-nextbike-rw': msg('Slobozia Bike City · bike share'),
  'gbfs-sobi-hamilton-sobi-hamilton': msg('Sobi Hamilton · bike share'),
  'gbfs-stadtmobil-karlsruhe-stadtmobil-karlsru': msg(
    'Stadtmobil Karlsruhe · bike share',
  ),
  'gbfs-stadtmobil-rhein-neckar-stadtmobil-rhein-n': msg(
    'Stadtmobil Rhein-Neckar · bike share',
  ),
  'gbfs-stadtmobil-stuttgart-stadtmobil-stuttga': msg(
    'Stadtmobil Stuttgart · bike share',
  ),
  'gbfs-stadtrad-das-stadtnavi-lastenrad-herrenberg-stadtra': msg(
    'stadtRad - das stadtnavi Lastenrad · bike share',
  ),
  'gbfs-stadtrad-greifswald-nextbike-ug': msg(
    'StadtRad Greifswald · bike share',
  ),
  'gbfs-stadtrad-innsbruck-austria-nextbike-si': msg(
    'Stadtrad Innsbruck Austria · bike share',
  ),
  'gbfs-stadtrad-neustrelitz-nextbike-st': msg(
    'StadtRad Neustrelitz · bike share',
  ),
  'gbfs-stadtwerk-tauberfranken-stadtwerk-tauberfr': msg(
    'Stadtwerk Tauberfranken · bike share',
  ),
  'gbfs-styr-stall-sweden-goteborg-nextbike-zg': msg(
    'Styr & Ställ (Sweden, Göteborg) · bike share',
  ),
  'gbfs-swabi-augsburg-swabi': msg('swabi - augsburg · bike share'),
  'gbfs-szabo-mobility-szabo-mobility': msg('Szabo Mobility · bike share'),
  'gbfs-targu-mures-targumures': msg('Targu Mures · bike share'),
  'gbfs-teilauto-biberach-teilauto-biberach': msg(
    'TeilAuto Biberach · bike share',
  ),
  'gbfs-teilauto-neckar-alb-teilauto-neckar-al': msg(
    'TeilAuto Neckar-Alb · bike share',
  ),
  'gbfs-teilauto-schwabisch-hall-teilauto-schwaebis': msg(
    'TeilAuto Schwäbisch Hall · bike share',
  ),
  'gbfs-tempovelo-tempovelo': msg('Tempovelo · bike share'),
  'gbfs-ti-velo-ti-velo': msg('Ti Vélo · bike share'),
  'gbfs-tlp-mobilites-tlpmobilites': msg('TLP Mobilites · bike share'),
  'gbfs-topoloveni-bike-nextbike-rt': msg('Topoloveni Bike · bike share'),
  'gbfs-torrentbici-nextbike-en': msg('TORRENTBICI · bike share'),
  'gbfs-trinity-metro-bikes-fortworth': msg('Trinity Metro Bikes · bike share'),
  'gbfs-trondheim-bysykkel-trondheimbysykkel': msg(
    'Trondheim Bysykkel · bike share',
  ),
  'gbfs-tubabike-barcelos-nextbike-bx': msg('TubaBike (Barcelos) · bike share'),
  'gbfs-tuebici-nextbike-ek': msg('TUeBICI · bike share'),
  'gbfs-tugo-tugo': msg('Tugo · bike share'),
  'gbfs-twisto-velolib-twisto-velolib-cae': msg('Twisto Vélolib · bike share'),
  'gbfs-usedomrad-nextbike-ur': msg('UsedomRad · bike share'),
  'gbfs-v-lille-v-lille': msg("V'lille · bike share"),
  'gbfs-vag-rad-nextbike-dv': msg('VAG_Rad · bike share'),
  'gbfs-valenbisi-valence': msg('Valenbisi · bike share'),
  'gbfs-valentine-bike-share-bcycle-valentine': msg(
    'Valentine Bike Share · bike share',
  ),
  'gbfs-valladolid-biki-valladolid': msg('Valladolid · bike share'),
  'gbfs-vallee-d-ossau-mp-ossau': msg("VALLEE D'OSSAU · bike share"),
  'gbfs-vcd-carsharing-aschaffenburg-moqo-team-27706527': msg(
    'VCD Carsharing Aschaffenburg · bike share',
  ),
  'gbfs-vel-oh-luxembourg': msg("Vel'OH! · bike share"),
  'gbfs-velam-amiens': msg('Velam · bike share'),
  'gbfs-velect-in-calais': msg("Velect'in · bike share"),
  'gbfs-velo-antwerpen-cc-smartbike-antwe': msg('Velo Antwerpen · bike share'),
  'gbfs-velo-santana-santana-bikecity': msg('Velo Sântana · bike share'),
  'gbfs-velo-vezere-lascaux-mp-lascaux': msg(
    'VELO VEZERE LASCAUX · bike share',
  ),
  'gbfs-veloleo-nextbike-dn': msg('Veloleo · bike share'),
  'gbfs-velospot-velospot-ch': msg('Velospot · bike share'),
  'gbfs-velin-calais-velos': msg('Vel’in · bike share'),
  'gbfs-vernou-velo-vernouvelo': msg('Vernou Vélo · bike share'),
  'gbfs-verona-bike-verona-bike': msg('Verona Bike · bike share'),
  'gbfs-vertuose-vertuose': msg('Vertuose · bike share'),
  'gbfs-viavelo-viavelo': msg('Viavélo · bike share'),
  'gbfs-villo-bruxelles': msg('Villo · bike share'),
  'gbfs-vilvolt-vilvolt-epinal': msg('Vilvolt · bike share'),
  'gbfs-vivelo-vivelo': msg('Vivélo · bike share'),
  'gbfs-vmobil-rad-nextbike-vo': msg('VMOBIL Rad · bike share'),
  'gbfs-voi-voi-de': msg('Voi · bike share'),
  'gbfs-voi-antwerp-voi-antwerp': msg('VOI Antwerp · bike share'),
  'gbfs-voi-grand-paris-seine-et-oise-voi-grand-paris-se': msg(
    'Voi Grand Paris Seine et Oise · bike share',
  ),
  'gbfs-voi-grenoble-voi-grenoble': msg('Voi Grenoble · bike share'),
  'gbfs-voi-le-havre-voi-le-havre': msg('Voi Le Havre · bike share'),
  'gbfs-voi-lyon-voi-lyon': msg('Voi Lyon · bike share'),
  'gbfs-voi-marseille-voi-marseille': msg('Voi Marseille · bike share'),
  'gbfs-voi-nantes-voi-nantes': msg('Voi Nantes · bike share'),
  'gbfs-voi-paris-voi-paris': msg('Voi Paris · bike share'),
  'gbfs-voi-saint-quentin-en-yvelines-voi-sqy': msg(
    'Voi Saint-Quentin-en-Yvelines · bike share',
  ),
  'gbfs-voi-switzerland-voi-ch': msg('Voi Switzerland · bike share'),
  'gbfs-voi-v-lones-voi-v-lones': msg("Voi V'Lônes · bike share"),
  'gbfs-vrnnextbike-nextbike-vn': msg('VRNnextbike · bike share'),
  'gbfs-vvt-regiorad-tirol-nextbike-vt': msg('VVT REGIORAD Tirol · bike share'),
  'gbfs-velhop-strasbourg-nextbike-ae': msg('Vélhop - Strasbourg · bike share'),
  'gbfs-velib-metropole-paris': msg("Vélib' Metropole · bike share"),
  'gbfs-velibeo-velibeo': msg('Vélibéo · bike share'),
  'gbfs-velivert-velivert-saint-eti': msg('Vélivert · bike share'),
  'gbfs-velo-d-aqui-velodaqui': msg("Vélo d'Aqui · bike share"),
  'gbfs-velo-fluo-grand-est-grand-est': msg('Vélo Fluo Grand-Est · bike share'),
  'gbfs-velo-modalis-angouleme-velo-modalis-angou': msg(
    'Vélo Modalis Angoulême · bike share',
  ),
  'gbfs-velo-modalis-grand-cognac-velo-modalis': msg(
    'Vélo Modalis Grand Cognac · bike share',
  ),
  'gbfs-velo-modalis-royan-modalis-royan': msg(
    'Vélo Modalis Royan · bike share',
  ),
  'gbfs-velo-modalis-saintes-velo-modalis-saint': msg(
    'Vélo Modalis Saintes · bike share',
  ),
  'gbfs-velo-tanlib-tanlib': msg('Vélo Tanlib · bike share'),
  'gbfs-velo-baie-saintbrieuc': msg("Vélo'Baie · bike share"),
  'gbfs-velo-cite-velocite': msg("Vélo'Cité · bike share"),
  'gbfs-velo-v-lyon': msg("Vélo'v · bike share"),
  'gbfs-velo2-cergy': msg('VélO2 · bike share'),
  'gbfs-velo2-nextbike-ah': msg('VélO2 · bike share (2)'),
  'gbfs-velocite-besancon': msg('VéloCité · bike share'),
  'gbfs-velocite-mulhouse-nextbike-af': msg('VéloCité Mulhouse · bike share'),
  'gbfs-velomagg-velomagg-montpelli': msg('Vélomagg · bike share'),
  'gbfs-velomoove-velomoove-pompey': msg('VéloMoove · bike share'),
  'gbfs-velonecy-velonecy60minutes': msg('Vélonecy · bike share'),
  'gbfs-velopop-velopop': msg('Vélopop · bike share'),
  'gbfs-velostan-lib-nancy': msg("VélOstan'lib · bike share"),
  'gbfs-velozef-velozef': msg('VéloZef · bike share'),
  'gbfs-velyceo-velyceo': msg('VélYcéo · bike share'),
  'gbfs-velotoulouse-toulouse': msg('VélÔToulouse · bike share'),
  'gbfs-we-cycle-we-cycle': msg('WE-cycle · bike share'),
  'gbfs-welo-nextbike-wa': msg('welo · bike share'),
  'gbfs-westbike-nextbike-gh': msg('westBike · bike share'),
  'gbfs-westcargo-powered-by-nextbike-nextbike-we': msg(
    'WESTcargo powered by nextbike · bike share',
  ),
  'gbfs-white-bikes-whitebikes-bratisl': msg('White bikes · bike share'),
  'gbfs-wienmobil-rad-nextbike-wr': msg('WienMobil Rad · bike share'),
  'gbfs-winsenrad-nextbike-wd': msg('WinsenRad · bike share'),
  'gbfs-wrm-nextbike-poland-nextbike-pl': msg(
    'WRM nextbike Poland · bike share',
  ),
  'gbfs-wupsirad-leverkusen-nextbike-dw': msg(
    'wupsiRad Leverkusen · bike share',
  ),
  'gbfs-yoio-gottingen-9': msg('Yoio Göttingen · bike share'),
  'gbfs-zebullo-zebullo': msg('Zebullo · bike share'),
  'gbfs-zenica-nextbike-bz': msg('Zenica · bike share'),
  'gbfs-zeo-carsharing-zeo-bruchsal': msg('zeo Carsharing · bike share'),
  'gbfs-avelo-avelo-quebec': msg('àVélo · bike share'),
  'gtfsrt-actv-automobilistico-busone-3546': msg(
    'ACTV Automobilistico - BusOne · trip updates',
  ),
  'gtfsrt-actv-navigazione-busone-3549': msg(
    'ACTV Navigazione - BusOne · trip updates',
  ),
  'gtfsrt-adelaide-metro-1773': msg('Adelaide Metro · trip updates'),
  'gtfsrt-adelaide-metro-1774': msg('Adelaide Metro · service alerts'),
  'gtfsrt-amtab-busone-3580': msg('AMTAB - BusOne · trip updates'),
  'gtfsrt-arlington-transit-1372': msg('Arlington Transit · trip updates'),
  'gtfsrt-asociatia-de-dezvoltare-intercomun-2103': msg(
    'Asociația de Dezvoltare Intercomunitară pentru Transport Public București – Ilfov (TPBI) · trip updates',
  ),
  'gtfsrt-asociatia-de-dezvoltare-intercomun-2105': msg(
    'Asociația de Dezvoltare Intercomunitară pentru Transport Public București – Ilfov (TPBI) · service alerts',
  ),
  'gtfsrt-azienda-del-consorzio-trasporti-ve-3423': msg(
    'Azienda del Consorzio Trasporti Veneziano (ACTV) Automobilistico · trip updates',
  ),
  'gtfsrt-azienda-del-consorzio-trasporti-ve-3421': msg(
    'Azienda del Consorzio Trasporti Veneziano (ACTV) Navigazione · trip updates',
  ),
  'gtfsrt-barrie-transit-1384': msg('Barrie Transit · trip updates'),
  'gtfsrt-bc-transit-bulkley-nechako-prince-2512': msg(
    'BC Transit (Bulkley-Nechako | Prince George) · trip updates',
  ),
  'gtfsrt-bc-transit-campbell-river-transit-1377': msg(
    'BC Transit (Campbell River Transit) · trip updates',
  ),
  'gtfsrt-bc-transit-central-fraser-valley-c-2507': msg(
    'BC Transit (Central Fraser Valley| Chilliwack| Agassiz-Harrison | Hope) · service alerts',
  ),
  'gtfsrt-bc-transit-central-fraser-valley-c-2516': msg(
    'BC Transit (Central Fraser Valley| Chilliwack| Agassiz-Harrison | Hope) · trip updates',
  ),
  'gtfsrt-bc-transit-comox-valley-transit-sy-2525': msg(
    'BC Transit (Comox Valley Transit System) · service alerts',
  ),
  'gtfsrt-bc-transit-comox-valley-transit-sy-2526': msg(
    'BC Transit (Comox Valley Transit System) · trip updates',
  ),
  'gtfsrt-bc-transit-cowichan-valley-regiona-1380': msg(
    'BC Transit (Cowichan Valley Regional Transit System) · service alerts',
  ),
  'gtfsrt-bc-transit-cowichan-valley-regiona-1381': msg(
    'BC Transit (Cowichan Valley Regional Transit System) · trip updates',
  ),
  'gtfsrt-bc-transit-hazelton-kitimat-terrac-2478': msg(
    'BC Transit (Hazelton | Kitimat | Terrace) · trip updates',
  ),
  'gtfsrt-bc-transit-hazelton-kitimat-terrac-2479': msg(
    'BC Transit (Hazelton | Kitimat | Terrace) · service alerts',
  ),
  'gtfsrt-bc-transit-kamloops-transit-system-2552': msg(
    'BC Transit (Kamloops Transit System) · service alerts',
  ),
  'gtfsrt-bc-transit-kamloops-transit-system-2553': msg(
    'BC Transit (Kamloops Transit System) · trip updates',
  ),
  'gtfsrt-bc-transit-kelowna-regional-transi-2556': msg(
    'BC Transit (Kelowna Regional Transit System) · service alerts',
  ),
  'gtfsrt-bc-transit-kelowna-regional-transi-2557': msg(
    'BC Transit (Kelowna Regional Transit System) · trip updates',
  ),
  'gtfsrt-bc-transit-merritt-2502': msg('BC Transit (Merritt) · trip updates'),
  'gtfsrt-bc-transit-nanaimo-2474': msg(
    'BC Transit (Nanaimo) · service alerts',
  ),
  'gtfsrt-bc-transit-nanaimo-2475': msg('BC Transit (Nanaimo) · trip updates'),
  'gtfsrt-bc-transit-pemberton-valley-2498': msg(
    'BC Transit (Pemberton Valley) · service alerts',
  ),
  'gtfsrt-bc-transit-pemberton-valley-2499': msg(
    'BC Transit (Pemberton Valley) · trip updates',
  ),
  'gtfsrt-bc-transit-powell-river-2531': msg(
    'BC Transit (Powell River) · trip updates',
  ),
  'gtfsrt-bc-transit-quesnel-2481': msg('BC Transit (Quesnel) · trip updates'),
  'gtfsrt-bc-transit-revelstoke-2484': msg(
    'BC Transit (Revelstoke) · trip updates',
  ),
  'gtfsrt-bc-transit-salt-spring-island-2487': msg(
    'BC Transit (Salt Spring Island) · trip updates',
  ),
  'gtfsrt-bc-transit-shuswap-vernon-2534': msg(
    'BC Transit (Shuswap | Vernon) · trip updates',
  ),
  'gtfsrt-bc-transit-south-okanagan-similkam-2560': msg(
    'BC Transit (South Okanagan-Similkameen) · service alerts',
  ),
  'gtfsrt-bc-transit-south-okanagan-similkam-2561': msg(
    'BC Transit (South Okanagan-Similkameen) · trip updates',
  ),
  'gtfsrt-bc-transit-squamish-2564': msg(
    'BC Transit (Squamish) · service alerts',
  ),
  'gtfsrt-bc-transit-squamish-2565': msg(
    'BC Transit (Squamish) · trip updates',
  ),
  'gtfsrt-bc-transit-sunshine-coast-transit-2569': msg(
    'BC Transit (Sunshine Coast Transit System) · trip updates',
  ),
  'gtfsrt-bc-transit-victoria-regional-trans-2572': msg(
    'BC Transit (Victoria Regional Transit System) · service alerts',
  ),
  'gtfsrt-bc-transit-victoria-regional-trans-2573': msg(
    'BC Transit (Victoria Regional Transit System) · trip updates',
  ),
  'gtfsrt-bc-transit-west-coast-2577': msg(
    'BC Transit (West Coast) · trip updates',
  ),
  'gtfsrt-bc-transit-west-kootenay-transit-s-2580': msg(
    'BC Transit (West Kootenay Transit System) · service alerts',
  ),
  'gtfsrt-bc-transit-west-kootenay-transit-s-2581': msg(
    'BC Transit (West Kootenay Transit System) · trip updates',
  ),
  'gtfsrt-bc-transit-whistler-2585': msg(
    'BC Transit (Whistler) · trip updates',
  ),
  'gtfsrt-bc-transit-williams-lake-2589': msg(
    'BC Transit (Williams Lake) · trip updates',
  ),
  'gtfsrt-beach-cities-transit-1564': msg(
    'Beach Cities Transit · trip updates',
  ),
  'gtfsrt-belgium-national-gtfs-3686': msg(
    'Belgium National GTFS · trip updates',
  ),
  'gtfsrt-belgium-national-gtfs-3688': msg(
    'Belgium National GTFS · service alerts',
  ),
  'gtfsrt-ben-franklin-transit-2123': msg(
    'Ben Franklin Transit · service alerts',
  ),
  'gtfsrt-ben-franklin-transit-2124': msg(
    'Ben Franklin Transit · trip updates',
  ),
  'gtfsrt-big-blue-bus-1437': msg('Big Blue Bus · service alerts'),
  'gtfsrt-big-blue-bus-1438': msg('Big Blue Bus · trip updates'),
  'gtfsrt-broward-county-transit-3476': msg(
    'Broward County Transit · service alerts',
  ),
  'gtfsrt-broward-county-transit-3524': msg(
    'Broward County Transit · trip updates',
  ),
  'gtfsrt-burlington-transit-1418': msg('Burlington Transit · service alerts'),
  'gtfsrt-burlington-transit-1419': msg('Burlington Transit · trip updates'),
  'gtfsrt-butte-regional-transit-b-line-2427': msg(
    'Butte Regional Transit (B-Line) · trip updates',
  ),
  'gtfsrt-butte-regional-transit-b-line-2429': msg(
    'Butte Regional Transit (B-Line) · service alerts',
  ),
  'gtfsrt-capital-district-transportation-au-2701': msg(
    'Capital District Transportation Authority · service alerts',
  ),
  'gtfsrt-capital-metro-1429': msg('Capital Metro · trip updates'),
  'gtfsrt-carris-metropolitana-2029': msg(
    'Carris Metropolitana · service alerts',
  ),
  'gtfsrt-champaign-urbana-mass-transit-dist-2887': msg(
    'Champaign-Urbana Mass Transit District · service alerts',
  ),
  'gtfsrt-champaign-urbana-mass-transit-dist-2888': msg(
    'Champaign-Urbana Mass Transit District · trip updates',
  ),
  'gtfsrt-cincinnati-metro-1488': msg('Cincinnati Metro · trip updates'),
  'gtfsrt-cincinnati-metro-1490': msg('Cincinnati Metro · service alerts'),
  'gtfsrt-clackco-connects-clackamas-county-2742': msg(
    'ClackCo Connects (Clackamas County) · service alerts',
  ),
  'gtfsrt-clackco-connects-clackamas-county-2743': msg(
    'ClackCo Connects (Clackamas County) · trip updates',
  ),
  'gtfsrt-clovis-transit-2896': msg('Clovis Transit · trip updates'),
  'gtfsrt-commerce-municipal-bus-lines-1795': msg(
    'Commerce Municipal Bus Lines · trip updates',
  ),
  'gtfsrt-community-transit-1449': msg('Community Transit · service alerts'),
  'gtfsrt-community-transit-1450': msg('Community Transit · trip updates'),
  'gtfsrt-community-transit-1535': msg(
    'Community Transit · service alerts (2)',
  ),
  'gtfsrt-community-transit-1536': msg('Community Transit · trip updates (2)'),
  'gtfsrt-compania-de-transport-public-cluj-2612': msg(
    'Compania de Transport Public Cluj-Napoca · trip updates',
  ),
  'gtfsrt-compania-de-transport-public-iasi-2117': msg(
    'Compania de Transport Public Iași · trip updates',
  ),
  'gtfsrt-connecticut-transit-2423': msg('Connecticut Transit · trip updates'),
  'gtfsrt-cotral-busone-3388': msg('Cotral - BusOne · trip updates'),
  'gtfsrt-des-moines-area-regional-transit-a-1769': msg(
    'Des Moines Area Regional Transit Authority (DART) · service alerts',
  ),
  'gtfsrt-des-moines-area-regional-transit-a-1770': msg(
    'Des Moines Area Regional Transit Authority (DART) · trip updates',
  ),
  'gtfsrt-duluth-transit-1463': msg('Duluth Transit · trip updates'),
  'gtfsrt-durham-region-transit-1467': msg(
    'Durham Region Transit · service alerts',
  ),
  'gtfsrt-durham-region-transit-1468': msg(
    'Durham Region Transit · trip updates',
  ),
  'gtfsrt-edmonton-transit-system-1497': msg(
    'Edmonton Transit System · service alerts',
  ),
  'gtfsrt-edmonton-transit-system-1498': msg(
    'Edmonton Transit System · trip updates',
  ),
  'gtfsrt-el-paso-transportation-authority-3203': msg(
    'El Paso Transportation Authority · trip updates',
  ),
  'gtfsrt-emery-go-round-2226': msg('Emery Go-Round · trip updates'),
  'gtfsrt-empresa-municipal-de-transportes-d-2401': msg(
    'Empresa Municipal de Transportes de Fuenlabrada (EMTF) · trip updates',
  ),
  'gtfsrt-empresa-municipal-de-transportes-d-2403': msg(
    'Empresa Municipal de Transportes de Fuenlabrada (EMTF) · service alerts',
  ),
  'gtfsrt-everett-transit-3073': msg('Everett Transit · trip updates'),
  'gtfsrt-foothill-transit-2228': msg('Foothill Transit · service alerts'),
  'gtfsrt-foothill-transit-2230': msg('Foothill Transit · trip updates'),
  'gtfsrt-frederick-county-transit-3069': msg(
    'Frederick County TransIT · trip updates',
  ),
  'gtfsrt-greater-cleveland-regional-transit-3411': msg(
    'Greater Cleveland Regional Transit Authority (GCRTA) · trip updates',
  ),
  'gtfsrt-greater-cleveland-regional-transit-3413': msg(
    'Greater Cleveland Regional Transit Authority (GCRTA) · service alerts',
  ),
  'gtfsrt-gruppo-torinese-trasporti-2705': msg(
    'Gruppo Torinese Trasporti · service alerts',
  ),
  'gtfsrt-guelph-transit-2593': msg('Guelph Transit · service alerts'),
  'gtfsrt-guelph-transit-2594': msg('Guelph Transit · trip updates'),
  'gtfsrt-halifax-transit-1605': msg('Halifax Transit · trip updates'),
  'gtfsrt-halifax-transit-1606': msg('Halifax Transit · service alerts'),
  'gtfsrt-hamilton-street-railway-1459': msg(
    'Hamilton Street Railway · service alerts',
  ),
  'gtfsrt-hamilton-street-railway-1460': msg(
    'Hamilton Street Railway · trip updates',
  ),
  'gtfsrt-helsingin-seudun-liikenne-3227': msg(
    'Helsingin seudun liikenne · service alerts',
  ),
  'gtfsrt-helsingin-seudun-liikenne-3228': msg(
    'Helsingin seudun liikenne · trip updates',
  ),
  'gtfsrt-intercity-transit-1538': msg('Intercity Transit · service alerts'),
  'gtfsrt-intercity-transit-1539': msg('Intercity Transit · trip updates'),
  'gtfsrt-king-county-metro-1540': msg('King County Metro · trip updates'),
  'gtfsrt-king-county-metro-1541': msg('King County Metro · service alerts'),
  'gtfsrt-kingston-transit-1434': msg('Kingston Transit · service alerts'),
  'gtfsrt-kingston-transit-1435': msg('Kingston Transit · trip updates'),
  'gtfsrt-knoxville-area-transit-kat-3514': msg(
    'Knoxville Area Transit (KAT) · trip updates',
  ),
  'gtfsrt-massachusetts-bay-transportation-a-1603': msg(
    'Massachusetts Bay Transportation Authority (MBTA) · service alerts',
  ),
  'gtfsrt-massachusetts-bay-transportation-a-1604': msg(
    'Massachusetts Bay Transportation Authority (MBTA) · trip updates',
  ),
  'gtfsrt-merced-county-transit-the-bus-1507': msg(
    'Merced County Transit (The Bus) · service alerts',
  ),
  'gtfsrt-metro-bilbao-3057': msg('Metro Bilbao · trip updates'),
  'gtfsrt-metro-st-louis-1415': msg('Metro St. Louis · service alerts'),
  'gtfsrt-metro-st-louis-1416': msg('Metro St. Louis · trip updates'),
  'gtfsrt-metro-transit-1681': msg('Metro Transit · trip updates'),
  'gtfsrt-metro-transit-1682': msg('Metro Transit · service alerts'),
  'gtfsrt-metro-transit-city-of-madison-2095': msg(
    'Metro Transit - City of Madison · service alerts',
  ),
  'gtfsrt-metro-transit-city-of-madison-2096': msg(
    'Metro Transit - City of Madison · trip updates',
  ),
  'gtfsrt-metropolitan-atlanta-rapid-transit-1600': msg(
    'Metropolitan Atlanta Rapid Transit Authority (MARTA) · trip updates',
  ),
  'gtfsrt-metropolitan-transit-authority-mta-1625': msg(
    'Metropolitan Transit Authority (MTA) · service alerts',
  ),
  'gtfsrt-metropolitan-transit-authority-mta-1626': msg(
    'Metropolitan Transit Authority (MTA) · service alerts (2)',
  ),
  'gtfsrt-metropolitan-transit-authority-mta-1628': msg(
    'Metropolitan Transit Authority (MTA) · service alerts (3)',
  ),
  'gtfsrt-metropolitan-transit-authority-mta-1629': msg(
    'Metropolitan Transit Authority (MTA) · service alerts (4)',
  ),
  'gtfsrt-milwaukee-county-transit-system-mc-2128': msg(
    'Milwaukee County Transit System (MCTS) · trip updates',
  ),
  'gtfsrt-milwaukee-county-transit-system-mc-2129': msg(
    'Milwaukee County Transit System (MCTS) · service alerts',
  ),
  'gtfsrt-miway-1611': msg('MiWay · trip updates'),
  'gtfsrt-monroe-county-transportation-autho-3435': msg(
    'Monroe County Transportation Authority (MCTA) · trip updates',
  ),
  'gtfsrt-montebello-bus-lines-2217': msg(
    'Montebello Bus Lines · service alerts',
  ),
  'gtfsrt-montebello-bus-lines-2219': msg(
    'Montebello Bus Lines · trip updates',
  ),
  'gtfsrt-mountain-line-transit-1981': msg(
    'Mountain Line Transit · trip updates',
  ),
  'gtfsrt-mountain-line-transit-1982': msg(
    'Mountain Line Transit · service alerts',
  ),
  'gtfsrt-mountain-view-transportation-manag-2109': msg(
    'Mountain View Transportation Management Association (MVgo) · trip updates',
  ),
  'gtfsrt-ny-waterway-3198': msg('NY Waterway · trip updates'),
  'gtfsrt-ny-waterway-3200': msg('NY Waterway · trip updates (2)'),
  'gtfsrt-oslo-region-ruter-1799': msg('Oslo region (Ruter) · service alerts'),
  'gtfsrt-ovapi-1644': msg('OVapi · trip updates'),
  'gtfsrt-ovapi-1645': msg('OVapi · service alerts'),
  'gtfsrt-port-alberni-1407': msg('Port Alberni · trip updates'),
  'gtfsrt-port-authority-of-allegheny-county-1712': msg(
    'Port Authority of Allegheny County · trip updates',
  ),
  'gtfsrt-port-authority-of-allegheny-county-1713': msg(
    'Port Authority of Allegheny County · service alerts',
  ),
  'gtfsrt-port-authority-of-allegheny-county-1714': msg(
    'Port Authority of Allegheny County · vehicle positions',
  ),
  'gtfsrt-port-authority-of-allegheny-county-1715': msg(
    'Port Authority of Allegheny County · trip updates (2)',
  ),
  'gtfsrt-port-authority-of-allegheny-county-1716': msg(
    'Port Authority of Allegheny County · service alerts (2)',
  ),
  'gtfsrt-prazska-integrovana-doprava-pid-2388': msg(
    'Prazska integrovana doprava (PID) · service alerts',
  ),
  'gtfsrt-prazska-integrovana-doprava-pid-2392': msg(
    'Prazska integrovana doprava (PID) · trip updates',
  ),
  'gtfsrt-regia-transport-electric-chisinau-2344': msg(
    'Regia Transport Electric Chișinău, Î.M. Parcul Urban de Autobuze · service alerts',
  ),
  'gtfsrt-regional-transportation-district-r-1676': msg(
    'Regional Transportation District (RTD) · trip updates',
  ),
  'gtfsrt-regional-transportation-district-r-1677': msg(
    'Regional Transportation District (RTD) · service alerts',
  ),
  'gtfsrt-renfe-commuter-trains-cercanias-2833': msg(
    'Renfe commuter trains (Cercanias) · service alerts',
  ),
  'gtfsrt-renfe-commuter-trains-cercanias-2834': msg(
    'Renfe commuter trains (Cercanias) · trip updates',
  ),
  'gtfsrt-riverside-transit-agency-1663': msg(
    'Riverside Transit Agency · trip updates',
  ),
  'gtfsrt-riverside-transit-agency-1664': msg(
    'Riverside Transit Agency · service alerts',
  ),
  'gtfsrt-rogue-valley-transportation-distri-3457': msg(
    'Rogue Valley Transportation District · trip updates',
  ),
  'gtfsrt-roma-servizi-per-la-mobilita-1777': msg(
    'Roma Servizi per la Mobilità · service alerts',
  ),
  'gtfsrt-roma-servizi-per-la-mobilita-1778': msg(
    'Roma Servizi per la Mobilità · trip updates',
  ),
  'gtfsrt-sandy-area-metro-2745': msg('Sandy Area Metro · service alerts'),
  'gtfsrt-sandy-area-metro-2746': msg('Sandy Area Metro · trip updates'),
  'gtfsrt-santa-cruz-metro-scmtd-1911': msg(
    'Santa Cruz Metro (SCMTD) · trip updates',
  ),
  'gtfsrt-santa-cruz-metro-scmtd-1912': msg(
    'Santa Cruz Metro (SCMTD) · service alerts',
  ),
  'gtfsrt-shore-transit-3442': msg('Shore Transit · trip updates'),
  'gtfsrt-south-bend-public-transportation-c-3076': msg(
    'South Bend Public Transportation Corporation · trip updates',
  ),
  'gtfsrt-south-florida-regional-transportat-3672': msg(
    'South Florida Regional Transportation Authority (Tri-Rail) · trip updates',
  ),
  'gtfsrt-south-metro-area-regional-transit-2697': msg(
    'South Metro Area Regional Transit (SMART) · trip updates',
  ),
  'gtfsrt-southeastern-pennsylvania-transpor-2409': msg(
    'Southeastern Pennsylvania Transportation Authority (SEPTA) · service alerts',
  ),
  'gtfsrt-southeastern-pennsylvania-transpor-2410': msg(
    'Southeastern Pennsylvania Transportation Authority (SEPTA) · service alerts (2)',
  ),
  'gtfsrt-southeastern-pennsylvania-transpor-3061': msg(
    'Southeastern Pennsylvania Transportation Authority (SEPTA) · trip updates',
  ),
  'gtfsrt-southeastern-pennsylvania-transpor-3062': msg(
    'Southeastern Pennsylvania Transportation Authority (SEPTA) · trip updates (2)',
  ),
  'gtfsrt-spirit-bus-2220': msg('Spirit Bus · trip updates'),
  'gtfsrt-springfield-mass-transit-district-1780': msg(
    'Springfield Mass Transit District (SMTD) · trip updates',
  ),
  'gtfsrt-sta-busone-3574': msg('STA - BusOne · trip updates'),
  'gtfsrt-stanislaus-regional-transit-author-1615': msg(
    'Stanislaus Regional Transit Authority (StanRTA) · service alerts',
  ),
  'gtfsrt-si-susisiekimo-paslaugos-2382': msg(
    "SĮ 'Susisiekimo paslaugos' · trip updates",
  ),
  'gtfsrt-tompkins-consolidated-area-transit-1647': msg(
    'Tompkins Consolidated Area Transit (TCAT) · trip updates',
  ),
  'gtfsrt-tompkins-consolidated-area-transit-1648': msg(
    'Tompkins Consolidated Area Transit (TCAT) · service alerts',
  ),
  'gtfsrt-towson-loop-1785': msg('Towson Loop · trip updates'),
  'gtfsrt-transbus-buzau-2112': msg('Transbus Buzău · trip updates'),
  'gtfsrt-transit-authority-of-river-city-ta-2663': msg(
    'Transit Authority of River City (TARC) · service alerts',
  ),
  'gtfsrt-transit-authority-of-river-city-ta-2664': msg(
    'Transit Authority of River City (TARC) · trip updates',
  ),
  'gtfsrt-translink-south-east-queensland-tr-1699': msg(
    'TransLink South East Queensland (TransLink SEQ) · service alerts',
  ),
  'gtfsrt-translink-south-east-queensland-tr-1701': msg(
    'TransLink South East Queensland (TransLink SEQ) · trip updates',
  ),
  'gtfsrt-translink-sunbus-cairns-1702': msg(
    'TransLink Sunbus Cairns · trip updates',
  ),
  'gtfsrt-translink-sunbus-cairns-1703': msg(
    'TransLink Sunbus Cairns · service alerts',
  ),
  'gtfsrt-transports-bordeaux-metropole-tbm-2623': msg(
    'Transports Bordeaux Métropole (TBM) · service alerts',
  ),
  'gtfsrt-transports-bordeaux-metropole-tbm-2624': msg(
    'Transports Bordeaux Métropole (TBM) · trip updates',
  ),
  'gtfsrt-university-of-georgia-2617': msg(
    'University of Georgia · trip updates',
  ),
  'gtfsrt-university-of-minnesota-3527': msg(
    'University of Minnesota · trip updates',
  ),
  'gtfsrt-urban-mobility-center-sofia-traffi-2849': msg(
    'Urban Mobility Center - Sofia Traffic · service alerts',
  ),
  'gtfsrt-urban-mobility-center-sofia-traffi-2850': msg(
    'Urban Mobility Center - Sofia Traffic · trip updates',
  ),
  'gtfsrt-valley-metro-1720': msg('Valley Metro · trip updates'),
  'gtfsrt-valley-metro-1721': msg('Valley Metro · service alerts'),
  'gtfsrt-valley-regional-transit-2452': msg(
    'Valley Regional Transit · service alerts',
  ),
  'gtfsrt-valley-regional-transit-2453': msg(
    'Valley Regional Transit · trip updates',
  ),
  'gtfsrt-via-mobility-2397': msg('Via Mobility · trip updates'),
  'gtfsrt-york-region-transit-1749': msg('York Region Transit · trip updates'),
  'gtfsrt-zarzad-drog-i-transportu-miejskieg-1966': msg(
    'Zarząd Dróg i Transportu Miejskiego (ZDiTM) · trip updates',
  ),
  'gtfsrt-zarzad-drog-i-transportu-miejskieg-1967': msg(
    'Zarząd Dróg i Transportu Miejskiego (ZDiTM) · service alerts',
  ),
  'gtfsrt-zarzad-transportu-miejskiego-pozna-2334': msg(
    'Zarząd Transportu Miejskiego Poznań (ZTM Poznań) · trip updates',
  ),
  'gtfsrt-zarzad-transportu-publicznego-w-kr-2339': msg(
    'Zarząd Transportu Publicznego w Krakowie (ZTP Kraków) · trip updates',
  ),
  'gtfsrt-zarzad-transportu-publicznego-w-kr-2600': msg(
    'Zarząd Transportu Publicznego w Krakowie (ZTP Kraków) · trip updates (2)',
  ),
  'gtfsrt-zarzad-transportu-publicznego-w-kr-2601': msg(
    'Zarząd Transportu Publicznego w Krakowie (ZTP Kraków) · vehicle positions',
  ),
  'gtfsrt-area-metropolitana-de-barcelona-am-2369': msg(
    'Àrea Metropolitana de Barcelona (AMB) · service alerts',
  ),
  'gtfsrt-ile-de-france-mobilites-3472': msg(
    'Île-de-France Mobilités · service alerts',
  ),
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
