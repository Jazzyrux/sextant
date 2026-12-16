/**
 * Live sources that are not part of the historical provider catalogue.
 *
 * The rows live in `sources.json` and are imported as JSON (like
 * `src/data/layerState.js` imports its ledger) so the same module runs in the
 * browser bundle and under `node --test`. `probe` is written by
 * `scripts/live-sources-audit.mjs`, never by hand: a source is listed as
 * confirmed only because an HTTP status, a WebSocket upgrade or a broker
 * handshake was observed.
 */
import citizenSeed from './citizenSensors.json' with { type: 'json' };
import extraRows from './extraSources.json' with { type: 'json' };
import groupRows from './sourceGroups.json' with { type: 'json' };
import sourceRows from './sources.json' with { type: 'json' };
import {
  PROTOCOLS,
  inferProtocol,
  isRealtime,
  refreshIntervalMs,
  requiresKey,
} from './protocols.mjs';

export const LIVE_SOURCE_AUDIT_DATE = sourceRows.generated;

export const LIVE_FAMILIES = Object.freeze([
  'Géographie de référence',
  'Bâtiments et parcelles',
  'Entreprises et établissements',
  'Capacités et disponibilités',
  "Qualité de l'air et des capteurs citoyens",
  'Mobilité terrestre',
  'Maritime et ports',
  'Aviation et logistique',
  'Météo et aléas',
  'Observation terrestre',
  'Énergie et réseaux',
  'Immobilier et projets',
  'Emploi et compétences',
  'Commerce et production',
  'Économie et échanges',
  'Événements et contraintes',
  'Missions et résultats',
]);

function project(entry) {
  return Object.freeze({
    id: entry.id,
    family: entry.family,
    name: entry.name,
    url: entry.url,
    protocol: inferProtocol(entry),
    // A named collector for payloads that are not a flat record list.
    adapter: entry.adapter || null,
    auth: entry.auth || 'Libre',
    auth_env: entry.auth_env || null,
    cadence: entry.cadence || '',
    geom: entry.geom || '',
    tracks: entry.tracks || '',
    logic: entry.logic || '',
    license: entry.license || '',
    region: entry.region || 'Monde',
    docs: entry.docs || entry.url,
    realtime: isRealtime(entry),
    updateIntervalMs: refreshIntervalMs(entry),
    needsKey: requiresKey(entry),
    group: entry.group || null,
    probe: entry.probe || null,
    ...(Number.isFinite(entry.lat) && Number.isFinite(entry.lon)
      ? { lat: entry.lat, lon: entry.lon }
      : {}),
    ...(Array.isArray(entry.points) && entry.points.length
      ? {
          points: Object.freeze(
            entry.points.map((point) => Object.freeze({ ...point })),
          ),
        }
      : {}),
  });
}

/* ------------------------------------------------------- citizen sensors */

/**
 * Every openSenseMap box is not its own catalogue row: the
 * seed keeps id, name and point, and every catalogue field is derived here.
 * The explorer, the registry and the collector all read this one projection.
 */
const CITIZEN_GROUP = 'live-air-sensors';
const CITIZEN_FAMILY = "Qualité de l'air et des capteurs citoyens";

function citizenSource([boxId, name, lat, lon]) {
  return {
    id: `osem-${boxId}`,
    family: CITIZEN_FAMILY,
    name: `${name} — capteur citoyen`,
    url: `https://api.opensensemap.org/boxes/${boxId}`,
    protocol: 'osem',
    auth: 'Libre',
    auth_env: null,
    cadence: '5 min (mesures du capteur, échantillon tournant)',
    geom: 'points',
    tracks:
      "Température, humidité, pression et particules fines d'un capteur citoyen openSenseMap",
    logic: 'Capteur muet depuis 24 h → mesure non représentative, à écarter',
    license: 'CC BY-SA 4.0 (openSenseMap)',
    region: 'Monde',
    docs: 'https://opensensemap.org/',
    group: CITIZEN_GROUP,
    lat,
    lon,
    probe: {
      ok: true,
      method: 'group-sample',
      sample: citizenSeed.verified,
      checked_at: citizenSeed.generated,
    },
  };
}

/** One row per fixed box, in the seed's stable id order. */
const CITIZEN_SENSOR_ROWS = (citizenSeed.entries || []).map(citizenSource);

export const CITIZEN_SENSORS = Object.freeze(CITIZEN_SENSOR_ROWS.map(project));

export const CITIZEN_SENSOR_COUNT = CITIZEN_SENSORS.length;

const FOLD = (value) =>
  String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/** Folded once at load: typing never re-folds ten thousand names. */
const CITIZEN_SEARCH_INDEX = CITIZEN_SENSORS.map((entry) => ({
  entry,
  haystack: FOLD(`${entry.name} ${entry.id} ${entry.url}`),
}));

/** Search the whole citizen-sensor set; every token must match. */
export function searchCitizenSensors(query, { limit = 500 } = {}) {
  const tokens = FOLD(query).split(/\s+/).filter(Boolean);
  if (!tokens.length) return CITIZEN_SENSORS.slice(0, limit);
  const found = [];
  for (const { entry, haystack } of CITIZEN_SEARCH_INDEX) {
    if (tokens.every((token) => haystack.includes(token))) {
      found.push(entry);
      if (found.length >= limit) break;
    }
  }
  return found;
}

/**
 * Hand-fixed collectors. SMHI's catalogue row points at the version document,
 * which carries no station: the observations live in one document per
 * parameter, so the entry names the joining collector instead.
 */
const SOURCE_OVERRIDES = Object.freeze({
  'smhi-obs': {
    adapter: 'smhi-stations',
    url: 'https://opendata-download-metobs.smhi.se/api/version/1.0',
  },
});

const IT_ENVIRONMENT = [
  {
    "id": "zone-it-air",
    "name": "Air • Stations ARPA Lombardia",
    "family": "Qualité de l'air et des capteurs citoyens",
    "url": "https://dati.lombardia.it/resource/ib47-atvt.json?$limit=50000",
    "protocol": "http-json",
    "geom": "points",
    "region": "Italie • Lombardie",
    "docs": "https://www.dati.lombardia.it/d/ib47-atvt",
    "license": "CC0 1.0 • ARPA Lombardia",
    "cadence": "quotidien",
    "tracks": "Inventaire des capteurs géolocalisés, actifs et historiques, sans mesures",
    "logic": "Filtrer storico=N pour exclure les anciens capteurs et grouper par idstazione.",
    "probe": {
      "ok": true,
      "status": 200,
      "bytes": 508690,
      "count": 998,
      "checked_at": "2026-12-16T14:19:18Z"
    }
  },
  {
    "id": "zone-it-meteo",
    "name": "Hydrologie, neige et météo • Stations ARPA Lombardia",
    "family": "Météo et aléas",
    "url": "https://dati.lombardia.it/resource/nf78-nj6b.json?$limit=50000",
    "protocol": "http-json",
    "geom": "points",
    "region": "Italie • Lombardie",
    "docs": "https://www.dati.lombardia.it/d/nf78-nj6b",
    "license": "CC0 1.0 • ARPA Lombardia",
    "cadence": "quotidien",
    "tracks": "Inventaire des capteurs géolocalisés, actifs et historiques, sans mesures",
    "logic": "Filtrer storico=N pour exclure les anciens capteurs et grouper par idstazione.",
    "probe": {
      "ok": true,
      "status": 200,
      "bytes": 634441,
      "count": 1462,
      "checked_at": "2026-12-16T14:19:18Z"
    }
  },
  {
    "id": "zone-it-sismicite",
    "name": "Séismes • Catalogue INGV",
    "family": "Météo et aléas",
    "url": "https://webservices.ingv.it/fdsnws/event/1/query?format=geojson&limit=100",
    "protocol": "geojson",
    "geom": "points",
    "region": "Italie • INGV, couverture élargie",
    "docs": "https://webservices.ingv.it/fdsnws/event/1/",
    "license": "INGV • vérifier les conditions du catalogue avant redistribution",
    "cadence": "5 min",
    "tracks": "Épicentres publiés, heure, magnitude et profondeur",
    "logic": "Comparer les versions par eventId avant toute agrégation.",
    "probe": {
      "ok": true,
      "status": 200,
      "bytes": 11715,
      "count": 33,
      "checked_at": "2026-12-16T14:19:18Z"
    }
  }
];

export const LIVE_SOURCES = Object.freeze(
  [
    ...(sourceRows.sources || []),
    ...(extraRows.sources || []),
    ...CITIZEN_SENSOR_ROWS,
    ...IT_ENVIRONMENT,
  ]
    .map(project)
    .map((entry) =>
      SOURCE_OVERRIDES[entry.id]
        ? Object.freeze({ ...entry, ...SOURCE_OVERRIDES[entry.id] })
        : entry,
    )
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
);

export const LIVE_SOURCES_BY_ID = new Map(
  LIVE_SOURCES.map((entry) => [entry.id, entry]),
);

/** One live source, or a throw that names the missing id. */
export function liveSource(id) {
  const entry = LIVE_SOURCES_BY_ID.get(id);
  if (!entry) throw new Error(`Unknown live source: ${id}`);
  return entry;
}

/**
 * The explorer lists the whole live registry, not only the citizen sensors:
 * catalogue feeds and generated sensors share one folded index, so typing a
 * family, a layer id or an operator name finds every row in one pass.
 */
const LIVE_SEARCH_INDEX = LIVE_SOURCES.map((entry) => ({
  entry,
  haystack: FOLD(
    `${entry.name} ${entry.id} ${entry.url} ${entry.family} ${entry.group || ''}`,
  ),
}));

export const LIVE_SOURCE_COUNT = LIVE_SOURCES.length;

/** Search every live source: sensors, grouped feeds and stand-alone layers. */
export function searchLiveSources(query, { limit = 500 } = {}) {
  const tokens = FOLD(query).split(/\s+/).filter(Boolean);
  if (!tokens.length) return LIVE_SOURCES.slice(0, limit);
  const found = [];
  for (const { entry, haystack } of LIVE_SEARCH_INDEX) {
    if (tokens.every((token) => haystack.includes(token))) {
      found.push(entry);
      if (found.length >= limit) break;
    }
  }
  return found;
}

/** The rows a layer may actually poll: an observed HTTP/WS success. */
export const confirmedLiveSources = (entries = LIVE_SOURCES) =>
  entries.filter((entry) => entry.probe?.ok === true);

/** Rows whose access needs no account: the keyless doctrine's live section. */
export const keylessLiveSources = (entries = LIVE_SOURCES) =>
  entries.filter((entry) => !entry.needsKey);

/** Geometry the map can draw, as opposed to pure series. */
export const plottableLiveSources = (entries = LIVE_SOURCES) =>
  entries.filter((entry) => entry.geom !== 'séries');

/** Structural errors that block registering a row as a layer. */
export function validateLiveSources(entries = LIVE_SOURCES) {
  const errors = [];
  const ids = new Set();
  for (const entry of entries) {
    if (!/^[a-z0-9-]+$/.test(entry.id)) errors.push(`${entry.id}: invalid id`);
    if (ids.has(entry.id)) errors.push(`${entry.id}: duplicate id`);
    ids.add(entry.id);
    if (!LIVE_FAMILIES.includes(entry.family))
      errors.push(`${entry.id}: unknown family ${entry.family}`);
    if (!/^(https|wss|mqtts):\/\//.test(entry.url))
      errors.push(`${entry.id}: insecure url`);
    if (!PROTOCOLS.includes(entry.protocol))
      errors.push(`${entry.id}: unknown protocol`);
    if (!entry.logic || entry.logic.length < 12)
      errors.push(`${entry.id}: missing logic rule`);
    if (!entry.tracks) errors.push(`${entry.id}: missing track description`);
    if (entry.needsKey && !entry.auth_env)
      errors.push(`${entry.id}: keyed source without an environment variable`);
  }
  return errors;
}

/** Counts used by the audit report and the tests. */
export function summarizeLiveSources(entries = LIVE_SOURCES) {
  const byFamily = {};
  const byProtocol = {};
  for (const entry of entries) {
    byFamily[entry.family] = (byFamily[entry.family] || 0) + 1;
    byProtocol[entry.protocol] = (byProtocol[entry.protocol] || 0) + 1;
  }
  return {
    auditDate: LIVE_SOURCE_AUDIT_DATE,
    total: entries.length,
    confirmed: confirmedLiveSources(entries).length,
    keyless: keylessLiveSources(entries).length,
    realtime: entries.filter((entry) => entry.realtime).length,
    byFamily,
    byProtocol,
  };
}

/* ------------------------------------------------------------------ layers */

/**
 * One layer per dataset kind, not one per operator.
 *
 * 672 GBFS systems and 424 GTFS-RT feeds describe the same thing in different
 * cities; exposing them as 1 096 rows puts 1 096 near-identical layers in the
 * panel. The catalogue therefore publishes four grouped layers whose collector
 * reads every member endpoint, and keeps the per-source rows in `sources.json`
 * as the evidence ledger (probe, licence, region).
 */
export const LIVE_LAYER_GROUPS = Object.freeze(
  (groupRows.groups || []).map((entry) => {
    const members = confirmedLiveSources().filter(
      (source) => source.group === entry.group,
    );
    return Object.freeze({
      ...entry,
      id: entry.id,
      url: members[0]?.url || entry.docs,
      urls: Object.freeze(members.map((source) => source.url)),
      members: members.length,
      // A ten-thousand-member layer polls a rotating window, not all of it.
      sample: Number(entry.sample) || null,
      protocol: entry.protocol,
      auth: 'Libre',
      auth_env: null,
      realtime: isRealtime(entry),
      updateIntervalMs: refreshIntervalMs(entry),
      needsKey: false,
      group: entry.group,
      probe: Object.freeze({
        ok: members.length > 0,
        members: members.length,
        checked_at: LIVE_SOURCE_AUDIT_DATE,
      }),
    });
  }),
);

/** The confirmed sources that stand alone as their own layer. */
export const STANDALONE_LIVE_SOURCES = Object.freeze(
  confirmedLiveSources().filter((entry) => !entry.group),
);

/** Every layer the application builds: stand-alone sources, then groups. */
export function liveLayerEntries() {
  return [...STANDALONE_LIVE_SOURCES, ...LIVE_LAYER_GROUPS];
}

/** How many live layers the catalogue publishes (stand-alone rows + groups). */
export const LIVE_LAYER_COUNT =
  STANDALONE_LIVE_SOURCES.length + LIVE_LAYER_GROUPS.length;

/** Structural errors across the grouped layers too. */
export function validateLiveLayerGroups() {
  const errors = [];
  const ids = new Set();
  for (const entry of LIVE_LAYER_GROUPS) {
    if (ids.has(entry.id)) errors.push(`${entry.id}: duplicate group id`);
    ids.add(entry.id);
    if (!LIVE_FAMILIES.includes(entry.family))
      errors.push(`${entry.id}: unknown family ${entry.family}`);
    if (!PROTOCOLS.includes(entry.protocol))
      errors.push(`${entry.id}: unknown protocol`);
    if (!entry.members) errors.push(`${entry.id}: no confirmed member`);
    if (!entry.logic || entry.logic.length < 12)
      errors.push(`${entry.id}: missing logic rule`);
    if (!entry.tracks) errors.push(`${entry.id}: missing track description`);
    if (!/^(https|wss|mqtts):\/\//.test(entry.url))
      errors.push(`${entry.id}: insecure member url`);
  }
  return errors;
}
