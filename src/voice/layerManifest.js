/**
 * Voice manifest for every data layer the application catalog constructs.
 *
 * One plain-data entry per layer declares each voice capability separately:
 * the spoken aliases the action runner accepts, `toggle` (set_layer_visibility),
 * `context` (registers in-view entity context), `track` (track_entity), and
 * `query` — the analyst_query fields with type and unit — or `noQuery`, the
 * reason it has none. No layer has a voice timeline yet.
 *
 * Both the server tool builder (`actionSchemas.js` → the Realtime tool JSON)
 * and the browser runner (`gevActions.js`) derive their layer enums and alias
 * tables from here, so a new layer is reachable by voice as soon as it has an
 * entry. `layerManifest.test.mjs` fails when a catalog layer is neither listed
 * nor named in `VOICE_OFF_LAYERS`.
 *
 * Pure data: no Cesium, DOM or Node imports (the server imports this module).
 * @module voice/layerManifest
 */

/**
 * Field type shorthands: n = number, t = text, f = flag (boolean),
 * ms = epoch-milliseconds time (filters also accept ISO strings).
 * A second array element is the unit.
 */
const AIRCRAFT_FIELDS = {
  altitudeM: ['n', 'm'],
  speedMps: ['n', 'm/s'],
  verticalRateMps: ['n', 'm/s'],
  heading: ['n', 'deg'],
  callsign: ['t'],
  icao24: ['t'],
  originCountry: ['t'],
  operator: ['t'],
  aircraftClass: ['t'],
  military: ['f'],
  onGround: ['f'],
  squawk: ['t'],
  emergency: ['f'],
  emergencyKind: ['t'],
  emergencySource: ['t'],
  emergencyBroadcast: ['t'],
  lastContactAtMs: ['ms'],
};

const layers = [
  {
    id: 'gnss-integrity',
    aliases: [
      'gnss integrity',
      'navigation integrity',
      'low navigation accuracy',
      'gnss interference',
      'gps interference',
      'gps jamming',
      'gnss',
    ],
    context: false,
    noQuery: 'navigation-integrity cells; no countable analyst records',
  },
  {
    id: 's2-ghostmaps',
    aliases: [
      's2 ghostmaps',
      'ghost maps',
      'ghostmaps',
      's2 underground',
      's2 intel',
      'intel picture',
      'common intelligence picture',
    ],
    context: false,
    noQuery: 'published third-party intel placemarks; not analyst records',
  },
  {
    id: 'sea-marks',
    aliases: ['seamarks', 'nautical charts', 'buoys', 'openseamap'],
    context: false,
    noQuery: 'raster tile overlay; no countable records',
  },
  {
    id: 'ski-pistes',
    aliases: ['ski slopes', 'ski runs', 'snow map', 'opensnowmap'],
    context: false,
    noQuery: 'raster tile overlay; no countable records',
  },
  {
    id: 'flights',
    track: true,
    aliases: ['planes', 'aircraft', 'air traffic'],
    context: false,
    query: {
      fields: {
        ...AIRCRAFT_FIELDS,
        routeOrigin: ['t'],
        routeDestination: ['t'],
      },
      viewportLoaded: true,
    },
  },
  {
    id: 'military',
    track: true,
    aliases: ['military flights', 'military aircraft', 'military planes'],
    context: false,
    query: { fields: AIRCRAFT_FIELDS },
  },
  {
    id: 'local-adsb',
    aliases: [
      'my receiver',
      'local adsb',
      'local ads-b',
      'my antenna',
      'my sdr',
    ],
    context: true,
    query: {
      fields: {
        altitudeM: ['n', 'm'],
        speedKts: ['n', 'kn'],
        heading: ['n', 'deg'],
        callsign: ['t'],
        icao24: ['t'],
        onGround: ['f'],
      },
    },
  },
  {
    id: 'ais-live-vessels',
    track: true,
    aliases: ['ships', 'vessels', 'boats', 'ais', 'live vessels'],
    context: true,
    query: {
      fields: {
        speedKts: ['n', 'kn'],
        courseDeg: ['n', 'deg'],
        name: ['t'],
        mmsi: ['t'],
        shipType: ['t'],
        destination: ['t'],
      },
    },
  },
  {
    id: 'satellites',
    track: true,
    aliases: ['satellite', 'sats'],
    context: false,
    query: {
      fields: {
        altitudeM: ['n', 'm'],
        speedMps: ['n', 'm/s'],
        name: ['t'],
        noradId: ['t'],
        satelliteClass: ['t'],
        group: ['t'],
      },
      caveat: 'distance is ground distance, not overhead',
    },
  },
  {
    id: 'rocket-launches',
    aliases: [
      'rocket launches',
      'launches',
      'space missions',
      'space mission',
      'missions',
    ],
    context: false,
    query: {
      fields: {
        name: ['t'],
        provider: ['t'],
        status: ['t'],
        launchSite: ['t'],
        missionName: ['t'],
        launchTimeMs: ['ms'],
        hoursUntil: ['n', 'h'],
      },
      window: 'past 30 d and upcoming',
    },
  },
  {
    id: 'earthquakes',
    aliases: ['quakes', 'seismic'],
    context: false,
    query: {
      fields: {
        magnitude: ['n'],
        depthKm: ['n', 'km'],
        place: ['t'],
        timeMs: ['ms'],
      },
      timeField: 'timeMs',
      window: 'last 24 h',
    },
  },
  {
    id: 'local-firms',
    aliases: ['fires', 'wildfires', 'active fires', 'firms'],
    context: true,
    query: {
      fields: {
        frp: ['n', 'MW'],
        confidence: ['n', '0-1'],
        satellite: ['t'],
        sensor: ['t'],
        acqTime: ['ms'],
      },
      timeField: 'acqTime',
      window: 'last 24 h',
    },
  },
  {
    id: 'fire-perimeters',
    aliases: [
      'fire perimeters',
      'wildfire perimeters',
      'burn areas',
      'perimeters',
    ],
    context: false,
    query: {
      fields: {
        acres: ['n', 'acres'],
        containedPct: ['n', '%'],
        personnel: ['n'],
        costToDate: ['n', 'USD'],
        name: ['t'],
        state: ['t'],
        county: ['t'],
        cause: ['t'],
        behavior: ['t'],
        complexity: ['t'],
        discoveredTime: ['ms'],
      },
      timeField: 'discoveredTime',
    },
  },
  {
    id: 'weather-cyclones',
    aliases: ['cyclones', 'hurricanes', 'typhoons', 'tropical storms'],
    context: false,
    query: {
      fields: {
        name: ['t'],
        classification: ['t'],
        basin: ['t'],
        windKt: ['n', 'kn'],
        pressureHpa: ['n', 'hPa'],
      },
    },
  },
  {
    id: 'weather-radar',
    aliases: ['weather radar', 'radar', 'rain', 'weather'],
    context: false,
    noQuery: 'map overlay; no countable records',
  },
  {
    id: 'weather-satellite',
    aliases: ['weather satellite', 'clouds', 'cloud imagery'],
    context: false,
    noQuery: 'map overlay; no countable records',
  },
  {
    id: 'weather-lightning',
    aliases: ['lightning', 'lightning strikes'],
    context: false,
    noQuery: 'map overlay; no countable records',
  },
  {
    id: 'wind',
    aliases: ['winds', 'wind map'],
    context: false,
    noQuery: 'map overlay; no countable records',
  },
  {
    id: 'wind-field',
    aliases: ['wind field', 'isolines', 'isobars', 'field'],
    context: false,
    noQuery: 'map overlay; no countable records',
  },
  {
    id: 'air-quality',
    aliases: ['air quality', 'aqhi', 'smog', 'air pollution'],
    context: false,
    query: {
      fields: {
        value: ['n', 'AQHI'],
        band: ['t'],
        scale: ['t'],
        provider: ['t'],
        name: ['t'],
        zone: ['t'],
        risk: ['t'],
        observedMs: ['ms'],
      },
      timeField: 'observedMs',
    },
  },
  {
    id: 'traffic',
    aliases: ['street traffic', 'road traffic', 'congestion'],
    context: false,
    noQuery: 'road-speed overlay; no countable records',
  },
  {
    id: 'transit',
    aliases: ['buses', 'trains', 'public transit', 'trams', 'subway'],
    context: false,
    query: {
      fields: {
        mode: ['t'],
        routeId: ['t'],
        speedMps: ['n', 'm/s'],
        courseDeg: ['n', 'deg'],
        status: ['t'],
        occupancy: ['t'],
      },
    },
  },
  {
    id: 'bikeshare',
    aliases: ['bike share', 'bikes', 'bike stations'],
    context: false,
    query: {
      fields: {
        bikesAvailable: ['n'],
        docksAvailable: ['n'],
        capacity: ['n'],
        name: ['t'],
        city: ['t'],
        renting: ['f'],
      },
    },
  },
  {
    id: 'cctv',
    aliases: ['traffic cameras', 'cameras', 'webcams'],
    context: false,
    noQuery: 'use control_cctv',
  },
  {
    id: 'alpr-cameras',
    aliases: [
      'flock cameras',
      'license plate readers',
      'alpr',
      'alpr cameras',
      'license plate cameras',
      'plate readers',
    ],
    context: true,
    query: {
      fields: {
        operator: ['t'],
        manufacturer: ['t'],
        cameraType: ['t'],
        directionDeg: ['n', 'deg'],
      },
    },
  },
  {
    id: 'radio',
    aliases: ['internet radio', 'radio stations'],
    context: false,
    noQuery: 'use control_radio',
  },
  {
    id: 'street-level',
    aliases: [
      'street level',
      'street-level imagery',
      'mapillary',
      'street view',
    ],
    context: false,
    noQuery: 'street-level imagery; no countable records',
  },
  {
    id: 'recent-imagery',
    aliases: [
      'recent satellite imagery',
      'recent imagery',
      'latest imagery',
      'new imagery',
    ],
    context: false,
    noQuery: 'imagery tiles; no countable records',
  },
  {
    id: 'directions',
    aliases: ['driving directions', 'directions panel'],
    context: false,
    noQuery: 'use annotate_map type=route',
  },
  {
    id: 'military-installations',
    aliases: ['military bases', 'bases', 'installations'],
    context: true,
    query: { fields: { name: ['t'], class: ['t'], kind: ['t'] } },
  },
  {
    id: 'local-datacenters',
    aliases: ['datacenters', 'data centers', 'data centres'],
    context: true,
    query: {
      fields: { name: ['t'], operator: ['t'], capacity: ['t'] },
    },
  },
  {
    id: 'local-dams',
    aliases: ['dams'],
    context: true,
    query: {
      fields: {
        name: ['t'],
        operator: ['t'],
        river: ['t'],
        output: ['t'],
      },
    },
  },
  {
    id: 'telegeography-submarine-cables',
    aliases: ['submarine cables', 'undersea cables', 'cables', 'telegeography'],
    context: false,
    noQuery: 'cable records are not loaded for queries',
  },
  {
    // Results of the last osm_query ("hospitals in Kathmandu").
    id: 'osm-places',
    aliases: ['osm places', 'map search results', 'search results'],
    context: false,
    query: {
      fields: {
        name: ['t'],
        kind: ['t'],
        operator: ['t'],
        emergency: ['t'],
        wheelchair: ['t'],
        openingHours: ['t'],
        city: ['t'],
      },
    },
  },
  {
    // Global Context owns this layer; voice reaches it through
    // set_context_mode, never a bare toggle.
    id: 'military-awareness',
    aliases: [],
    toggle: false,
    context: false,
    noQuery: 'use set_context_mode contacts',
  },
];

/**
 * Catalog layers deliberately outside voice, with the reason. The Bhote Koshi
 * pair belong to a scripted scene and are driven by `control_scene`.
 */
const CONSOLIDATED_LAYER_REASON =
  'consolidated layer; read in the panel, and the prompt budget is at its ceiling';

// Live feeds added by src/layers/liveSources: the panel draws them and reads
// their records; the Realtime prompt has no room for 42 more toggles yet.
const LIVE_SOURCE_REASON =
  'live feed layer; drawn on the globe, no voice toggle yet';

export const VOICE_OFF_LAYERS = Object.freeze({
  // Seven linear layers publish geometry, not analyst records: a voice filter
  // would have no field to select. They stay drawn on the globe.
  'lignes-rivers': 'line geometry; no analyst record fields to filter by voice',
  'lignes-lakes': 'line geometry; no analyst record fields to filter by voice',
  'lignes-canals': 'line geometry; no analyst record fields to filter by voice',
  'lignes-france-waterways':
    'line geometry; no analyst record fields to filter by voice',
  'lignes-france-lakes':
    'line geometry; no analyst record fields to filter by voice',
  'lignes-france-roads':
    'line geometry; no analyst record fields to filter by voice',
  'lignes-france-limites':
    'line geometry; no analyst record fields to filter by voice',
  'lignes-france-limites-regions':
    'line geometry; no analyst record fields to filter by voice',
  'lignes-france-limites-epci':
    'line geometry; no analyst record fields to filter by voice',
  'lignes-france-limites-communes':
    'line geometry; no analyst record fields to filter by voice',
  'lignes-france-rail':
    'line geometry; no analyst record fields to filter by voice',
  'lignes-france-risques':
    'polygon geometry; no analyst record fields to filter by voice',
  'lignes-trajets': 'line geometry; no analyst record fields to filter by voice',
  // The five French layers publish points, but their fiches declare no analyst
  // record fields (name, category, notes): a voice filter would have nothing
  // to select. Naming them in the manifest would also push the Realtime
  // prompt past its size budget. They stay drawn on the map, not addressable.
  addresses: 'published points; no analyst record fields to filter by voice',
  'property-sales': 'published sale rows; no analyst record fields to filter by voice',
  'cadastral-parcels': 'published parcels; no analyst record fields to filter by voice',
  'natural-hazards': 'commune risk lists; no analyst record fields to filter by voice',
  'transit-vehicles': 'live vehicle positions; no analyst record fields to filter by voice',
  // Grouped world layers aggregate hundreds of operator feeds; the voice dock
  // addresses the layer as a whole, not each city's feed.
  // The catalogue layer draws whichever entry the panel selected; a voice
  // command would have to name that entry, which the manifest does not carry.
  'world-feeds':
    'catalogue layer; the entry it draws is chosen in the panel, not by name',
  // The 15 catalogue layers draw a fixed set of entries, not a named one.
  conflits:
    'fixed catalogue entry set; the entries it draws are not named by voice',
  // Records, not points: the sanctions list publishes no coordinates, so a
  // voice command has no place to fly to.
  sanctions: 'records without coordinates; the layer draws nothing to fly to',
  nucleaire:
    'fixed catalogue entry set; the entries it draws are not named by voice',
  'matieres-premieres':
    'fixed catalogue entry set; the entries it draws are not named by voice',
  tech: 'fixed catalogue entry set; the entries it draws are not named by voice',
  'indice-pays':
    'fixed catalogue entry set; the entries it draws are not named by voice',
  'places-financieres':
    'fixed catalogue entry set; the entries it draws are not named by voice',
  spatioports:
    'fixed catalogue entry set; the entries it draws are not named by voice',
  energie:
    'fixed catalogue entry set; the entries it draws are not named by voice',
  'societe-positive':
    'fixed catalogue entry set; the entries it draws are not named by voice',
  pipelines:
    'fixed catalogue entry set; the entries it draws are not named by voice',
  deplacements:
    'fixed catalogue entry set; the entries it draws are not named by voice',
  pannes:
    'fixed catalogue entry set; the entries it draws are not named by voice',
  cyber:
    'fixed catalogue entry set; the entries it draws are not named by voice',
  reservoirs:
    'fixed catalogue entry set; the entries it draws are not named by voice',
  investissements:
    'fixed catalogue entry set; the entries it draws are not named by voice',
  sante:
    'fixed catalogue entry set; the entries it draws are not named by voice',
  'live-jma': LIVE_SOURCE_REASON,
  'live-wis2': LIVE_SOURCE_REASON,
  'live-air-sensors':
    'grouped openSenseMap world layer; the sensors it aggregates are not separately named',
  'live-bikeshare-stations':
    'grouped GBFS world layer; the feeds it aggregates are not separately named',
  'live-transit-vehicles':
    'grouped GTFS-RT world layer; the feeds it aggregates are not separately named',
  'live-transit-delays':
    'grouped GTFS-RT world layer; the feeds it aggregates are not separately named',
  'live-transit-alerts':
    'grouped GTFS-RT world layer; the feeds it aggregates are not separately named',
  'bhote-koshi-2026': 'scene-driven event layer (control_scene)',
  'bhote-koshi-locator': 'scene-driven event layer (control_scene)',
  // The Realtime prompt is at its 55,500-character budget; voice toggle and
  // query for this layer wait until there is room.
  'drone-airspace':
    'informational airspace layer; no room in the prompt budget',
  // Same budget: a historical wreck archive waits for room too.
  shipwrecks: 'historical shipwreck archive; no room in the prompt budget',
  // The agents' company book is driven by the Business Intelligence chat, which
  // cross-references sectors rather than counting records; the Realtime prompt
  // has no room for a second commercial surface.
  'business-intel':
    'agent-collected companies; the business intelligence chat answers about them',
  'market-cells':
    'sectorisation grid; the business intelligence chat answers about it',
  'market-routes':
    'planned route over the book; the business intelligence chat plans it',
  'market-reference': 'book versus reference series; the chat compares them',
  macro: 'public France/China macro points; no voice query yet',
  gdp: 'consolidated GDP points; no voice query yet',
  defibrillators: 'CKAN defibrillator layer; no voice query yet',
  libraries: 'CKAN libraries layer; no voice query yet',
  pharmacies: 'CKAN pharmacies layer; no voice query yet',
  'register-coverage':
    'world register directory; the chat answers access questions from it',
  // The Australia geography layers are drawn on the globe and read in the
  // panel; voice carries no toggle or query for them yet.
  'au-states': 'Australian states and territories; read in the panel, no voice query yet',
  'au-cities': 'Australian cities above the population threshold; read in the panel, no voice query yet',
  'au-mines': 'USGS MRDS sites in Australia; read in the panel, no voice query yet',
  'au-ports':
    'selection of the world ports layer for Australia; read in the panel, no voice query yet',
  // The four Australia layers carry a dated measurement (2026-12-09), not a
  // live feed: the panel reads their fiches, and the prompt budget stays full.
  'au-asic-companies':
    'dated ASIC register snapshot; read in the panel, no voice query yet',
  'au-abn-bulk':
    'dated ABN bulk extract snapshot; read in the panel, no voice query yet',
  'au-abn-lookup': 'dated ABN Lookup fiche; read in the panel, no voice query yet',
  'au-asic-gazette':
    'dated ASIC Gazette snapshot; read in the panel, no voice query yet',
  news: 'browsed in the News panel; voice tools are a later step',
  'wildlife-sightings':
    'community observation layer; no room in the prompt budget',
  rail: 'train layer; no room in the prompt budget, and "trains" still names transit',
  // The consolidated place layers the catalog gained afterwards. They follow the
  // rule the CKAN layers above already set: a layer is drawn on the globe and
  // its records are read in the panel, so voice carries neither a toggle nor a
  // query for it until the prompt has room and the fields are worth asking for.
  hospitals: CONSOLIDATED_LAYER_REASON,
  'fire-stations': CONSOLIDATED_LAYER_REASON,
  'gp-practices': CONSOLIDATED_LAYER_REASON,
  dentists: CONSOLIDATED_LAYER_REASON,
  'care-homes': CONSOLIDATED_LAYER_REASON,
  'mental-health-services': CONSOLIDATED_LAYER_REASON,
  schools: CONSOLIDATED_LAYER_REASON,
  'ev-charging': CONSOLIDATED_LAYER_REASON,
  'bus-stops': CONSOLIDATED_LAYER_REASON,
  'food-banks': CONSOLIDATED_LAYER_REASON,
  'places-of-worship': CONSOLIDATED_LAYER_REASON,
  'sports-clubs': CONSOLIDATED_LAYER_REASON,
  'green-space-access': CONSOLIDATED_LAYER_REASON,
  'public-parking': CONSOLIDATED_LAYER_REASON,
  'waste-dumps': CONSOLIDATED_LAYER_REASON,
  graffiti: CONSOLIDATED_LAYER_REASON,
  'microclimate-stations': CONSOLIDATED_LAYER_REASON,
  'public-properties': CONSOLIDATED_LAYER_REASON,
  'waste-collection-points': CONSOLIDATED_LAYER_REASON,
  'planning-applications': CONSOLIDATED_LAYER_REASON,
  'water-quality': CONSOLIDATED_LAYER_REASON,
  'transit-equipment': CONSOLIDATED_LAYER_REASON,
  'bike-parking': CONSOLIDATED_LAYER_REASON,
  'speed-limits': CONSOLIDATED_LAYER_REASON,
  'cultural-venues': CONSOLIDATED_LAYER_REASON,
  'unfinished-housing': CONSOLIDATED_LAYER_REASON,
  'bike-share': CONSOLIDATED_LAYER_REASON,
  'bike-repair': CONSOLIDATED_LAYER_REASON,
  advertising: CONSOLIDATED_LAYER_REASON,
  'park-entrances': CONSOLIDATED_LAYER_REASON,
  'accessible-parks': CONSOLIDATED_LAYER_REASON,
  'petrol-stations': CONSOLIDATED_LAYER_REASON,
  'administrative-areas': CONSOLIDATED_LAYER_REASON,
  'urban-projects': CONSOLIDATED_LAYER_REASON,
  'air-quality-observations': CONSOLIDATED_LAYER_REASON,
  'carbon-storage-licences': CONSOLIDATED_LAYER_REASON,
  'petroleum-licences': CONSOLIDATED_LAYER_REASON,
  'street-performers': CONSOLIDATED_LAYER_REASON,
  roadworks: CONSOLIDATED_LAYER_REASON,
  geosites: CONSOLIDATED_LAYER_REASON,
  population: CONSOLIDATED_LAYER_REASON,
  'bathing-temperature': CONSOLIDATED_LAYER_REASON,
  'resident-parking': CONSOLIDATED_LAYER_REASON,
  'parking-rules': CONSOLIDATED_LAYER_REASON,
  'mineral-sites': CONSOLIDATED_LAYER_REASON,
  'water-catchments': CONSOLIDATED_LAYER_REASON,
  'community-actors': CONSOLIDATED_LAYER_REASON,
  'zoning-plan': CONSOLIDATED_LAYER_REASON,
  'asthma-prevalence': CONSOLIDATED_LAYER_REASON,
  'tree-canopy': CONSOLIDATED_LAYER_REASON,
  'statistical-observations': CONSOLIDATED_LAYER_REASON,
  blitzortung: LIVE_SOURCE_REASON,
  'canada-wateroffice': LIVE_SOURCE_REASON,
  'cbp-border-wait': LIVE_SOURCE_REASON,
  'cdec-reservoirs': LIVE_SOURCE_REASON,
  celestrak: LIVE_SOURCE_REASON,
  'digitraffic-marine': LIVE_SOURCE_REASON,
  'digitraffic-road': LIVE_SOURCE_REASON,
  'fmi-wfs': LIVE_SOURCE_REASON,
  'hko-warning': LIVE_SOURCE_REASON,
  'hubeau-hydrometrie': LIVE_SOURCE_REASON,
  'imgw-hydro': LIVE_SOURCE_REASON,
  'inpe-deter': LIVE_SOURCE_REASON,
  irail: LIVE_SOURCE_REASON,
  'jma-amedas': LIVE_SOURCE_REASON,
  'madrid-traffic': LIVE_SOURCE_REASON,
  meteoalarm: LIVE_SOURCE_REASON,
  'ndw-road-traffic': LIVE_SOURCE_REASON,
  'nifc-wildfires': LIVE_SOURCE_REASON,
  'nina-bbk': LIVE_SOURCE_REASON,
  'noaa-swpc-l1': LIVE_SOURCE_REASON,
  'open-meteo-cities': LIVE_SOURCE_REASON,
  'paris-bike-counters': LIVE_SOURCE_REASON,
  pegelonline: LIVE_SOURCE_REASON,
  'ptwc-tsunami': LIVE_SOURCE_REASON,
  'seattle-fire911': LIVE_SOURCE_REASON,
  'sensor-community': LIVE_SOURCE_REASON,
  'singapore-nea': LIVE_SOURCE_REASON,
  'smhi-obs': LIVE_SOURCE_REASON,
  snotel: LIVE_SOURCE_REASON,
  'tfl-cycles': LIVE_SOURCE_REASON,
  'tfl-road': LIVE_SOURCE_REASON,
  'uk-ea-flood': LIVE_SOURCE_REASON,
  'usgs-geomag': LIVE_SOURCE_REASON,
  vatsim: LIVE_SOURCE_REASON,
  'waterinfo-vmm': LIVE_SOURCE_REASON,
  'wikimedia-eventstreams': LIVE_SOURCE_REASON,
});

const TYPE_NAMES = Object.freeze({
  n: 'number',
  t: 'text',
  f: 'flag',
  ms: 'time',
});

function normalizeEntry(entry) {
  const fields = entry.query
    ? Object.fromEntries(
        Object.entries(entry.query.fields).map(([name, [type, unit]]) => [
          name,
          Object.freeze({
            type: TYPE_NAMES[type],
            ...(unit ? { unit } : {}),
          }),
        ]),
      )
    : null;
  return Object.freeze({
    id: entry.id,
    aliases: Object.freeze([...entry.aliases]),
    toggle: entry.toggle !== false,
    context: entry.context === true,
    track: entry.track === true,
    noQuery: entry.noQuery || null,
    query: fields
      ? Object.freeze({
          fields: Object.freeze(fields),
          timeField: entry.query.timeField || null,
          window: entry.query.window || null,
          caveat: entry.query.caveat || null,
          viewportLoaded: entry.query.viewportLoaded === true,
        })
      : null,
  });
}

/** Every voice-reachable layer, in the order the tool enums list them. */
export const VOICE_LAYER_MANIFEST = Object.freeze(layers.map(normalizeEntry));

const byId = new Map(VOICE_LAYER_MANIFEST.map((entry) => [entry.id, entry]));

/**
 * The manifest entry for one layer id.
 * @param {string} id Layer id.
 * @returns {object|null} Entry, or null for an unknown or voice-off layer.
 */
export function voiceLayer(id) {
  return byId.get(id) || null;
}

/** Layer ids `set_layer_visibility` and `show_data_layers_menu` accept. */
export const VOICE_TOGGLE_LAYER_IDS = Object.freeze(
  VOICE_LAYER_MANIFEST.filter((entry) => entry.toggle).map((entry) => entry.id),
);

/** Layers that register in-view entity context (`get_entity_context.layerId`). */
export const VOICE_CONTEXT_LAYER_IDS = Object.freeze(
  VOICE_LAYER_MANIFEST.filter((entry) => entry.context).map(
    (entry) => entry.id,
  ),
);

/** Layers `analyst_query` can count, filter and rank. */
export const VOICE_QUERY_LAYER_IDS = Object.freeze(
  VOICE_LAYER_MANIFEST.filter((entry) => entry.query).map((entry) => entry.id),
);

/**
 * Spoken name → layer id, for the browser runner. Ids map to themselves and
 * each alias to its layer; the first layer to claim an alias keeps it.
 * @returns {Map<string, string>} Lower-case phrase → layer id.
 */
export function voiceLayerAliasMap() {
  const map = new Map();
  for (const entry of VOICE_LAYER_MANIFEST) {
    map.set(entry.id, entry.id);
    map.set(entry.id.replace(/-/g, ' '), entry.id);
  }
  for (const entry of VOICE_LAYER_MANIFEST) {
    for (const alias of entry.aliases) {
      const key = alias.toLowerCase();
      if (!map.has(key)) map.set(key, entry.id);
    }
  }
  return map;
}

/** Plain-word ids the model already maps from speech without a hint. */
const SELF_EVIDENT_IDS = new Set([
  'flights',
  'military',
  'satellites',
  'earthquakes',
  'traffic',
  'radio',
  'wind',
  'directions',
]);

/** Lower case with spaces and hyphens removed: "Data centers" → "datacenters". */
const spelled = (text) => text.toLowerCase().replace(/[\s-]+/g, '');

/**
 * Compact model-facing alias hint: "alias/alias→id; …" for toggleable layers
 * whose id is not already the spoken word. At most two aliases per layer keep
 * the tool JSON small; the runner accepts the full alias list. Of those two,
 * an alias the id already spells ("dams"→local-dams, "weather radar"→
 * weather-radar) is left out, and a layer with neither left gets no hint.
 * @returns {string} One line for the layerId description.
 */
export function voiceLayerAliasHint() {
  return VOICE_LAYER_MANIFEST.filter(
    (entry) => entry.toggle && !SELF_EVIDENT_IDS.has(entry.id),
  )
    .map((entry) => ({
      id: entry.id,
      aliases: entry.aliases
        .slice(0, 2)
        .filter((alias) => !spelled(entry.id).includes(spelled(alias))),
    }))
    .filter((entry) => entry.aliases.length)
    .map((entry) => `${entry.aliases.join('/')}→${entry.id}`)
    .join(';');
}

/** Field names that already carry their unit (altitudeM, speedKts, …). */
const UNIT_SUFFIX = /(M|Mps|Kts|Kt|Km|Deg|Hpa)$/;

/**
 * Compact field list for the analyst_query description:
 * "flights: altitudeM,speedMps,…,confidence(0-1)". Units appear only where
 * the field name does not already say them.
 * @returns {string} One clause per queryable layer.
 */
export function voiceQueryFieldHint() {
  const printed = [];
  return VOICE_LAYER_MANIFEST.filter((entry) => entry.query)
    .map((entry) => {
      const names = Object.keys(entry.query.fields);
      // A layer whose fields are a subset of an earlier one's points at it.
      const parent = printed.find((prior) =>
        names.every((name) => prior.names.includes(name)),
      );
      printed.push({ id: entry.id, names });
      if (parent) {
        const minus = parent.names.filter((name) => !names.includes(name));
        return `${entry.id}: as ${parent.id}${minus.length ? ` minus ${minus.join(',')}` : ''}`;
      }
      const fields = Object.entries(entry.query.fields)
        .map(([name, spec]) =>
          spec.unit && !UNIT_SUFFIX.test(name) ? `${name}(${spec.unit})` : name,
        )
        .join(',');
      return `${entry.id}: ${fields}`;
    })
    .join('; ');
}
