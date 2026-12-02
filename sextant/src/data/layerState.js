// Restore labels are marked with msg(); ui/shareRestoration.js translates them.
// Local, not i18n/marker.js: the token-ledger tests run this file in isolation.
const msg = (text) => text;
import { normalizeIdSwitches, patchRequestedIdSwitches } from './idSwitches.js';
import { normalizeSatelliteClassMask } from './satelliteClassMask.js';
import reservationRows from './layerStateTokenReservations.json' with { type: 'json' };

const VALID_DISPOSITIONS = new Set([
  'enabled-only',
  'enabled+options',
  'enabled+mirrored-options',
]);

export const LAYER_STATE_VERSION = 2;
export const LAYER_STATE_TOKEN_ALPHABET =
  '0123456789abcdefghijklmnopqrstuvwxyz';
const LAYER_STATE_TOKEN_PATTERN = /^[a-z0-9]{1,3}$/;
const NEW_SINGLE_CHARACTER_TOKEN_PATTERN = /^[0-9]$/;
/**
 * A tracking ID is a transponder address, not free text: 6 hex digits for an
 * ICAO24, with slack for TIS-B (`~abc123`) and similar prefixed forms. Bounding
 * it at the codec keeps an arbitrarily long string out of durable state, the
 * generated URL, and local storage. Identity is never TRUNCATED to fit — an
 * out-of-grammar ID is rejected outright, because half an address is a
 * DIFFERENT aircraft, not a shorter name for the same one.
 */
export const TRACKING_ID_GRAMMAR = /^[0-9a-z~_-]{1,16}$/;
/**
 * Ceilings for the untrusted v2 layer fields. The layer ceiling covers the
 * complete reserved one-character space plus every two-character base-36
 * allocation, while the option ceiling covers a dozen short assignments.
 * Reject the WHOLE payload, matching the unknown-token rule — never salvage a
 * prefix.
 */
const MAX_ENABLED_LAYERS_CHARS = 65_536;
const MAX_LAYER_OPTIONS_CHARS = 512;
export const LAYER_STATE_STORAGE_KEY = 'gev:layer-state:v2';
export const LAYER_RESTORE_ORIGINS = Object.freeze({
  share: 'share-restore',
  local: 'local-restore',
});

const RADIO_FILTER_CODES = Object.freeze({
  all: 'a',
  news: 'n',
  talk: 't',
  weather: 'w',
  'public-safety': 'p',
  'aviation-marine': 'v',
  'traffic-transit': 'x',
  music: 'm',
  other: 'o',
});
const RADIO_CODE_FILTERS = Object.freeze(
  Object.fromEntries(
    Object.entries(RADIO_FILTER_CODES).map(([key, value]) => [value, key]),
  ),
);

function normalizeBoolean(value) {
  return typeof value === 'boolean' ? value : null;
}

function normalizeEnum(values, value) {
  return values.includes(value) ? value : null;
}

export function normalizeRadioFilter(value) {
  const normalized = String(value || '')
    .trim()
    .toLowerCase();
  if (Object.hasOwn(RADIO_FILTER_CODES, normalized)) return normalized;
  if (/^genre:[a-z0-9][a-z0-9 &-]{0,31}$/.test(normalized)) return normalized;
  return null;
}

function encodeRadioFilter(value) {
  return RADIO_FILTER_CODES[value] || `g-${value.slice('genre:'.length)}`;
}

function decodeRadioFilter(value) {
  if (Object.hasOwn(RADIO_CODE_FILTERS, value))
    return RADIO_CODE_FILTERS[value];
  if (/^g-[a-z0-9][a-z0-9 &-]{0,31}$/.test(value))
    return `genre:${value.slice(2)}`;
  return null;
}

function normalizeVolume(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return null;
  return Math.round(Math.max(0, Math.min(1, numeric)) * 100) / 100;
}

function booleanOption(
  key,
  token,
  defaultValue,
  { absentValue = defaultValue } = {},
) {
  return Object.freeze({
    key,
    token,
    defaultValue,
    absentValue,
    normalize: normalizeBoolean,
    encode: (value) => (value ? '1' : '0'),
    decode: (value) => (value === '1' ? true : value === '0' ? false : null),
  });
}

/**
 * What an ABSENT token means for this option inside the CURRENT schema version.
 *
 * Usually that is simply the default: the encoder omits default-valued fields to
 * keep the URL short and the decoder fills the default back in. But a DEFAULT CAN
 * MOVE while the schema version does not, and every link already in the wild was
 * authored under the old one. `absentValue` is that frozen historical meaning —
 * what an omitted token meant when links like it were being written — so a
 * default flip cannot silently rewrite what an existing link SAYS. A share link
 * is authored state; the only honest reading of `v=2&l=f` is the one its author
 * saw.
 *
 * The consequence is not cosmetic: once `absentValue` and `defaultValue` differ,
 * the NEW default has to be emitted EXPLICITLY, or one omission would mean two
 * different things inside a single schema version. Both sides of the codec read
 * this function so they cannot disagree about which it is.
 *
 * (This is the same rule `scf` follows in sharelink.js by hand. `models3d` is the
 * first option in THIS codec to need it — flipped to default-ON on 2026-08-22.)
 */
function absentTokenValue(spec) {
  return Object.hasOwn(spec, 'absentValue')
    ? spec.absentValue
    : spec.defaultValue;
}

function trackingIdOption(key, token, defaultValue = null) {
  const bounded = (candidate) => {
    if (candidate === null || candidate === undefined) return null;
    const raw =
      typeof candidate === 'number' && Number.isFinite(candidate)
        ? String(candidate)
        : typeof candidate === 'string'
          ? candidate
          : null;
    if (raw === null) return null;
    const normalized = raw.trim().toLowerCase();
    return TRACKING_ID_GRAMMAR.test(normalized) ? normalized : null;
  };
  return Object.freeze({
    key,
    token,
    defaultValue,
    normalize: bounded,
    encode: (value) => String(value),
    decode: bounded,
  });
}

function enumOption(
  key,
  token,
  defaultValue,
  values,
  codes,
  { absentValue = defaultValue } = {},
) {
  const reverse = Object.fromEntries(
    Object.entries(codes).map(([name, code]) => [code, name]),
  );
  return Object.freeze({
    key,
    token,
    defaultValue,
    absentValue,
    normalize: (value) => normalizeEnum(values, value),
    encode: (value) => codes[value],
    decode: (value) => reverse[value] || null,
  });
}

function integerOption(key, token, defaultValue) {
  return Object.freeze({
    key,
    token,
    defaultValue,
    normalize: (value) => {
      if (typeof value === 'number' && Number.isInteger(value) && value > 0)
        return value;
      const candidate = typeof value === 'string' ? value.trim() : '';
      const parsed = Number(candidate);
      if (!candidate || !Number.isInteger(parsed) || parsed <= 0) return null;
      return parsed;
    },
    encode: (value) => String(Math.trunc(value)),
    decode: (value) => {
      const candidate = Number(value);
      if (!Number.isInteger(candidate) || candidate <= 0) return null;
      return candidate;
    },
  });
}

/**
 * A share-link-only option: the whole-state codec carries it, but the stored
 * local blob always holds its default.
 */
function shareOnlyOption(spec) {
  return Object.freeze({ ...spec, shareOnly: true });
}

/**
 * A signed integer in `[min, max]`, rejected (never clamped) outside it: a
 * clamped box edge would be a different box, not a shorter spelling.
 */
function boundedIntegerOption(key, token, defaultValue, { min, max }) {
  const parse = (value) => {
    const number =
      typeof value === 'number'
        ? value
        : /^-?\d{1,9}$/.test(String(value).trim())
          ? Number(String(value).trim())
          : NaN;
    return Number.isInteger(number) && number >= min && number <= max
      ? number
      : null;
  };
  return Object.freeze({
    key,
    token,
    defaultValue,
    normalize: parse,
    encode: (value) => String(value),
    decode: parse,
  });
}

/**
 * Recent Imagery day: runtime key `S30:2026-09-18`, URL form `S20260918`.
 * The calendar is checked both ways, and "today" is never consulted, so a
 * link decodes the same whenever it is opened.
 */
const IMAGERY_LETTERS = Object.freeze({ S30: 'S', L30: 'L', VIIRS: 'V' });
const IMAGERY_PRODUCTS = Object.freeze({ S: 'S30', L: 'L30', V: 'VIIRS' });

function imageryKey(product, year, month, day) {
  const time = Date.UTC(Number(year), Number(month) - 1, Number(day));
  const iso = Number.isFinite(time)
    ? new Date(time).toISOString().slice(0, 10)
    : '';
  return product && iso === `${year}-${month}-${day}`
    ? `${product}:${iso}`
    : null;
}

function imageryPinOption(key, token) {
  return Object.freeze({
    key,
    token,
    defaultValue: null,
    normalize: (value) => {
      const match = /^(S30|L30|VIIRS):(\d{4})-(\d{2})-(\d{2})$/.exec(
        typeof value === 'string' ? value.trim() : '',
      );
      return match ? imageryKey(match[1], match[2], match[3], match[4]) : null;
    },
    encode: (value) => {
      const [product, day] = value.split(':');
      return `${IMAGERY_LETTERS[product]}${day.replaceAll('-', '')}`;
    },
    decode: (value) => {
      const match = /^([SLV])(\d{4})(\d{2})(\d{2})$/.exec(
        typeof value === 'string' ? value : '',
      );
      return match
        ? imageryKey(IMAGERY_PRODUCTS[match[1]], match[2], match[3], match[4])
        : null;
    },
  });
}

function satelliteFilterOption() {
  const percentage = boundedIntegerOption('infrared', 'i', 100, {
    min: 0,
    max: 100,
  });
  return Object.freeze({
    ...percentage,
    normalize: (value) =>
      value === 'filtered'
        ? 100
        : value === 'full'
          ? 0
          : percentage.normalize(value),
    decode: (value) =>
      value === 'f' ? 100 : value === 'a' ? 0 : percentage.decode(value),
  });
}

const OPTION_GROUPS = Object.freeze({
  // Active Fires intensity filter (HAL-676). `minFrp` is whole megawatts on
  // the codec side; the panel's log slider rounds to it. Both default to
  // "show everything": many of the strongest fires are rated low confidence.
  // The bounds and modes mirror MIN_FRP_MW_MAX / FIRMS_CONFIDENCE_MODES in
  // firmsIntensity.js (pinned by layerState.test); spelled out here because
  // this file runs in isolation in the token-ledger tests.
  'local-firms': Object.freeze([
    boundedIntegerOption('minFrp', 'f', 0, { min: 0, max: 10000 }),
    enumOption('confidence', 'c', 'all', ['all', 'nominal', 'high'], {
      all: 'a',
      nominal: 'n',
      high: 'h',
    }),
  ]),
  rail: Object.freeze([
    booleanOption('transit', 't', true),
    booleanOption('local', 'l', true),
    booleanOption('regional', 'r', true),
    booleanOption('national', 'n', true),
    booleanOption('international', 'i', true),
  ]),
  'wildlife-sightings': Object.freeze([
    booleanOption('confirmed', 'c', false),
    enumOption(
      'taxa',
      't',
      'all',
      ['all', 'Aves', 'Mammalia', 'whales', 'Insecta', 'Plantae'],
      {
        all: 'a',
        Aves: 'b',
        Mammalia: 'm',
        whales: 'w',
        Insecta: 'i',
        Plantae: 'p',
      },
    ),
  ]),
  traffic: Object.freeze([
    enumOption('roadMode', 'r', null, ['tomtom', 'osm', 'hybrid'], {
      tomtom: 't',
      osm: 'o',
      hybrid: 'h',
    }),
    // Street Traffic row toggles: flow-colored road lines, moving dots.
    booleanOption('lines', 'l', false),
    booleanOption('dots', 'd', true),
  ]),
  'weather-lightning': Object.freeze([
    enumOption('opacity', 'o', 'strong', ['light', 'strong'], {
      light: 'l',
      strong: 's',
    }),
  ]),
  'weather-radar': Object.freeze([
    enumOption('opacity', 'o', 'strong', ['light', 'strong'], {
      light: 'l',
      strong: 's',
    }),
  ]),
  'weather-satellite': Object.freeze([
    satelliteFilterOption(),
    enumOption('opacity', 'o', 'strong', ['light', 'strong'], {
      light: 'l',
      strong: 's',
    }),
    enumOption(
      'product',
      'p',
      'clouds-regional',
      ['clouds', 'clouds-regional'],
      { clouds: 'g', 'clouds-regional': 'r' },
    ),
  ]),
  wind: Object.freeze([
    enumOption('model', 'm', 'gfs', ['gfs', 'ifs'], { gfs: 'g', ifs: 'i' }),
    enumOption(
      'overlay',
      'o',
      'none',
      ['none', 'speed', 'temperature', 'pressure'],
      { none: 'n', speed: 's', temperature: 't', pressure: 'p' },
      { absentValue: 'speed' },
    ),
    enumOption('units', 'u', 'km/h', ['km/h', 'm/s', 'mph'], {
      'km/h': 'k',
      'm/s': 'm',
      mph: 'i',
    }),
    booleanOption('paused', 'p', false),
  ]),
  flights: Object.freeze([
    // Owner directive 2026-08-22: the fleet's 3D models are DEFAULT-ON in
    // PROXIMITY mode. Proximity is itself the altitude/count gate — models only
    // materialize once the camera is close enough and only for the nearest
    // contacts in view — so "on" costs nothing at globe scale, and an operator
    // who wants every in-view plane still opts into `all` deliberately.
    // This default must stay in lockstep with `_models3dEnabled` in BOTH flight
    // layers, `this._models3dEnabled` in ui.js, and the `active` / `visible`
    // classes in index.html: the fresh-boot path skips restoration entirely (see
    // `start()` below), so nothing ever pushes this value into the layers — those
    // four initializers ARE the agreement, and they are pinned together in
    // layerState.test.mjs.
    //
    // `absentValue: false` is what keeps the flip out of links already in the
    // wild. Schema v2 shipped with OFF as the omitted default, so `v=2&l=f`
    // MEANS off — and it has to keep meaning that. Moving the default without
    // this would have silently turned 3D on for every existing v2 link, and
    // `v=2&l=f&lo=f.m.a` (an OFF link that remembered mode All) would have come
    // back as ON+All. The price is that ON is now written explicitly (`f.e.1`)
    // instead of ridden in on the omission; see `absentTokenValue`.
    booleanOption('models3d', 'e', true, { absentValue: false }),
    enumOption('models3dMode', 'm', 'proximity', ['proximity', 'all'], {
      proximity: 'p',
      all: 'a',
    }),
    trackingIdOption('selectedFlightsTrackingId', 't', null),
    trackingIdOption('selectedMilitaryTrackingId', 'u', null),
  ]),
  satellites: Object.freeze([
    enumOption('catalog', 'c', 'core', ['core', 'dense'], {
      core: 'c',
      dense: 'd',
    }),
    integerOption('selectedSatTrackingId', 't', null),
    // Every class but Starlink shows by default (satellites/classes.js).
    Object.freeze({
      key: 'classes',
      token: 'k',
      defaultValue: 'sitpd',
      normalize: normalizeSatelliteClassMask,
      encode: (value) => value,
      decode: (value) =>
        typeof value === 'string' ? normalizeSatelliteClassMask(value) : null,
    }),
  ]),
  cctv: Object.freeze([
    enumOption('coverageMode', 'c', 'on', ['off', 'on', 'viewshed'], {
      off: '0',
      on: '1',
      viewshed: 'v',
    }),
    booleanOption('showProjection', 'p', true),
    booleanOption('autoHop', 'a', false),
  ]),
  'recent-imagery': Object.freeze([
    // Box edges in degrees × 100000; latitudes stop at the Web-Mercator limit.
    boundedIntegerOption('west', 'w', null, { min: -18000000, max: 18000000 }),
    boundedIntegerOption('south', 's', null, { min: -8505110, max: 8505110 }),
    boundedIntegerOption('east', 'e', null, { min: -18000000, max: 18000000 }),
    boundedIntegerOption('north', 'n', null, { min: -8505110, max: 8505110 }),
    imageryPinOption('a', 'a'),
    imageryPinOption('b', 'b'),
    // 0 one image, 1 image against the basemap, 2 two images A / B.
    boundedIntegerOption('mode', 'm', 0, { min: 0, max: 2 }),
    // The swipe position is one comparison's framing, not a preference: a
    // stored split resurfaced in the next session's first comparison.
    shareOnlyOption(
      boundedIntegerOption('split', 'p', 50, { min: 0, max: 100 }),
    ),
    booleanOption('viirs', 'v', false),
  ]),
  'street-level': Object.freeze([
    // Preserve the published Mapillary token; custom switches use stable IDs.
    booleanOption('mapillary', 'm', true),
    Object.freeze({
      key: 'providerSwitches',
      patchRequested: patchRequestedIdSwitches,
      token: 'r',
      defaultValue: '',
      normalize: (value) => normalizeIdSwitches(value, ['mapillary']),
      encode: normalizeIdSwitches,
      decode: (value) => normalizeIdSwitches(value, ['mapillary']),
    }),
    enumOption('pano', 'p', 'all', ['all', 'pano', 'flat'], {
      all: 'a',
      pano: 'p',
      flat: 'f',
    }),
    // Relative days, so a link means the same next year. The max matches
    // MAX_SINCE_DAYS in streetLevel/policy.js (pinned by layerState.test).
    boundedIntegerOption('sinceDays', 's', 0, { min: 0, max: 36500 }),
  ]),
  radio: Object.freeze([
    Object.freeze({
      key: 'filter',
      token: 'f',
      defaultValue: 'all',
      normalize: normalizeRadioFilter,
      encode: encodeRadioFilter,
      decode: decodeRadioFilter,
    }),
    Object.freeze({
      key: 'volume',
      token: 'v',
      defaultValue: 0.8,
      normalize: normalizeVolume,
      encode: (value) => String(Math.round(value * 100)),
      decode: (value) =>
        /^\d{1,3}$/.test(value) ? normalizeVolume(Number(value) / 100) : null,
    }),
  ]),
});

export const SHARE_TRACKING_RESTORE_POLICIES = Object.freeze({
  flights: Object.freeze({
    optionOwner: 'flights',
    optionKey: 'selectedFlightsTrackingId',
    expiryWindowMs: 90_000,
    label: msg('flight'),
  }),
  military: Object.freeze({
    optionOwner: 'flights',
    optionKey: 'selectedMilitaryTrackingId',
    expiryWindowMs: 45_000,
    label: msg('military flight'),
  }),
  satellites: Object.freeze({
    optionOwner: 'satellites',
    optionKey: 'selectedSatTrackingId',
    expiryWindowMs: 300_000,
    label: msg('satellite'),
  }),
});

/**
 * The original single-character assignments are a closed compatibility set.
 * Keep their exact mapping pinned by the independent snapshot in the tests.
 */
export const LEGACY_LAYER_STATE_TOKENS = Object.freeze({
  'ais-live-vessels': 'a',
  'alpr-cameras': 'p',
  'bhote-koshi-2026': 'h',
  'bhote-koshi-locator': 'z',
  bikeshare: 'b',
  cctv: 'c',
  directions: 'n',
  earthquakes: 'e',
  'fire-perimeters': '2',
  flights: 'f',
  'local-dams': 'q',
  'local-datacenters': 'd',
  'local-firms': 'w',
  military: 'm',
  'military-awareness': 'g',
  'military-installations': 'i',
  radio: 'r',
  'recent-imagery': '1',
  'rocket-launches': 'x',
  satellites: 's',
  'telegeography-submarine-cables': 'u',
  traffic: 't',
  transit: 'j',
  'weather-cyclones': 'y',
  'weather-lightning': 'l',
  'weather-radar': 'v',
  'weather-satellite': 'o',
  wind: 'k',
});

/**
 * Permanent token ownership. Existing share links are public authored state,
 * so an allocation stays here even if its layer is later removed. The JSON
 * ledger is also read directly from the published Git base by the checker.
 */
export function parseLayerStateTokenReservations(rows) {
  if (!Array.isArray(rows)) {
    throw new Error('Layer-state token ledger must be an array');
  }
  const reservations = Object.create(null);
  const reservedIdsByToken = new Map();
  for (const row of rows) {
    if (
      !Array.isArray(row) ||
      row.length !== 2 ||
      typeof row[0] !== 'string' ||
      typeof row[1] !== 'string'
    ) {
      throw new Error('Invalid layer-state token ledger row');
    }
    const [id, token] = row;
    if (!/^[a-z0-9-]+$/.test(id) || !LAYER_STATE_TOKEN_PATTERN.test(token)) {
      throw new Error(`Invalid layer-state token reservation: ${id}`);
    }
    if (Object.hasOwn(reservations, id)) {
      throw new Error(`Duplicate layer-state token reservation id: ${id}`);
    }
    if (reservedIdsByToken.has(token)) {
      throw new Error(`Duplicate layer-state token reservation: ${token}`);
    }
    if (
      (Object.hasOwn(LEGACY_LAYER_STATE_TOKENS, id) &&
        token !== LEGACY_LAYER_STATE_TOKENS[id]) ||
      (token.length === 1 &&
        !NEW_SINGLE_CHARACTER_TOKEN_PATTERN.test(token) &&
        LEGACY_LAYER_STATE_TOKENS[id] !== token)
    ) {
      throw new Error(`Legacy layer-state token is immutable: ${id}`);
    }
    reservations[id] = token;
    reservedIdsByToken.set(token, id);
  }
  for (const [id, token] of Object.entries(LEGACY_LAYER_STATE_TOKENS)) {
    if (reservations[id] !== token) {
      throw new Error(`Missing or changed legacy layer-state token: ${id}`);
    }
  }
  return Object.freeze(reservations);
}

export const LAYER_STATE_TOKEN_RESERVATIONS =
  parseLayerStateTokenReservations(reservationRows);

/**
 * Canonical serialization registry. Its order, not runtime registration order,
 * owns stable URL ordering.
 */
export const LAYER_STATE_REGISTRY = Object.freeze([
  Object.freeze({
    id: 'air-quality',
    token: '4',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'ais-live-vessels',
    token: 'a',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'alpr-cameras',
    token: 'p',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'bhote-koshi-2026',
    token: 'h',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'bhote-koshi-locator',
    token: 'z',
    disposition: 'enabled-only',
  }),
  Object.freeze({ id: 'bikeshare', token: 'b', disposition: 'enabled-only' }),
  Object.freeze({
    id: 'blitzortung',
    token: '03',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'canada-wateroffice',
    token: '04',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'cbp-border-wait',
    token: '05',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'cctv',
    token: 'c',
    disposition: 'enabled+options',
    optionOwner: 'cctv',
  }),
  Object.freeze({
    id: 'cdec-reservoirs',
    token: '06',
    disposition: 'enabled-only',
  }),
  Object.freeze({ id: 'celestrak', token: '07', disposition: 'enabled-only' }),
  Object.freeze({
    id: 'digitraffic-marine',
    token: '08',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'digitraffic-road',
    token: '09',
    disposition: 'enabled-only',
  }),
  Object.freeze({ id: 'directions', token: 'n', disposition: 'enabled-only' }),
  Object.freeze({
    id: 'drone-airspace',
    token: '8',
    disposition: 'enabled-only',
  }),
  Object.freeze({ id: 'earthquakes', token: 'e', disposition: 'enabled-only' }),
  Object.freeze({
    id: 'entur-gtfsrt',
    token: '0a',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'fire-perimeters',
    token: '2',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'flights',
    token: 'f',
    disposition: 'enabled+options',
    optionOwner: 'flights',
  }),
  Object.freeze({ id: 'fmi-wfs', token: '0b', disposition: 'enabled-only' }),
  Object.freeze({
    id: 'gbfs-7-vallees-velo-7vallees',
    token: '32',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-aar-bike-linka-aar-bike',
    token: '34',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-ab-mit-lara-5534922f6997f4d861',
    token: '35',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-acces-velo-saguenay-bike',
    token: '3b',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-alba-iulia-velocity-nextbike-ai',
    token: '3c',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-alf-das-affstatter-lastenfahrrad-herrenberg-alf',
    token: '3s',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-altervelo-libre-service-altervelo',
    token: '4u',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-ambici-nextbike-bs',
    token: '5f',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-aqta-auray-quiberon',
    token: '6l',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-arriva-bike-nextbike-as',
    token: '7h',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-auch-velo-c-auchveloc',
    token: '7i',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-auto-en-velay-auto-en-velay',
    token: '7j',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-avelo-avelo-quebec',
    token: 'pv',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-aventura-bcycle-bcycle-aventura',
    token: '7k',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-aw-bike-nextbike-rh',
    token: '7l',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bajk-trnavskej-zupy-nextbike-zu',
    token: '7m',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bajs-zagreb-croatia-nextbike-hd',
    token: '7n',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bentonville-bcycle-bcycle-bentonville',
    token: '7o',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bergen-city-bike-bergen-city-bike',
    token: '7p',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bergisches-e-bike-nextbike-ac',
    token: '7q',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-beryl-bcp-beryl-bcp',
    token: '7r',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-beryl-belfast-beryl-belfast',
    token: '8e',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-beryl-bradford-beryl-bradford',
    token: '7s',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-beryl-brighton-beryl-brighton',
    token: '7t',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-beryl-canterbury-beryl-canterbury',
    token: '7u',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-beryl-cornwall-beryl-cornwall',
    token: '7v',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-beryl-eastleigh-beryl-eastleigh',
    token: '7w',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-beryl-greater-manchester-beryl-greater-manc',
    token: '7x',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-beryl-guildford-beryl-guildford',
    token: '7y',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-beryl-hackney-cargo-bike-beryl-hackney-carg',
    token: '7z',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-beryl-hereford-beryl-hereford',
    token: '80',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-beryl-hertsmere-beryl-hertsmere',
    token: '81',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-beryl-isle-of-wight-beryl-isle-of-wigh',
    token: '82',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-beryl-leeds-beryl-leeds',
    token: '83',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-beryl-norwich-beryl-norwich',
    token: '84',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-beryl-plymouth-beryl-plymouth',
    token: '85',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-beryl-portsmouth-beryl-portsmouth',
    token: '86',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-beryl-southampton-beryl-southampton',
    token: '87',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-beryl-stevenage-beryl-stevenage',
    token: '88',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-beryl-watford-beryl-watford',
    token: '89',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-beryl-west-midlands-beryl-west-midland',
    token: '8a',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-beryl-weymouth-beryl-weymouth',
    token: '8b',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-beryl-wool-beryl-wool',
    token: '8c',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-beryl-worcester-beryl-worcester',
    token: '8d',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bibo-nextbike-by',
    token: '8f',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-biciarteixo-nextbike-aa',
    token: '8g',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bicicoruna-acoruna',
    token: '8h',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bicikelj-ljubljana',
    token: '8i',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bicimad-bicimad-madrid',
    token: '8j',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bicimislata-nextbike-ad',
    token: '8k',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bicing-bike-barcelona',
    token: '8l',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bicinrivas-rivas',
    token: '8m',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bicipalma-nextbike-ea',
    token: '8n',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bike-brasilia-bike-brasilia',
    token: '8o',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bike-chattanooga-bike-chattanooga',
    token: '8p',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bike-estacio-curitiba',
    token: '8q',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bike-itau-pernambuco-bike-pe',
    token: '8r',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bike-itau-rio-bike-rio',
    token: '8s',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bike-itau-salvador-bike-salvador',
    token: '8t',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bike-itau-sampa-bike-sampa',
    token: '8u',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bike-itau-santiago-bike-santiago',
    token: '8v',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bike-nordelta-bike-nordelta',
    token: '8w',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bike-porto-alegre-bike-poa',
    token: '8x',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bike-share-lanterna-croatia-nextbike-ma',
    token: '8y',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bike-share-toronto-bike-share-toronto',
    token: '8z',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bike-sharing-alimos-nextbike-gv',
    token: '90',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bike-sharing-elliniko-argyroupoli-nextbike-gu',
    token: '91',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bike-sharing-glyfada-nextbike-gx',
    token: '92',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bike-sharing-palaio-faliro-nextbike-gy',
    token: '93',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bikecity-campia-turzii-nextbike-rc',
    token: '94',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bikekia-nextbike-ak',
    token: '95',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bikelnk-bcycle-bikelnk',
    token: '96',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bikesharing-amprion-nextbike-wp',
    token: '97',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-biketown-biketown-pdx',
    token: '98',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-biki-go-biki',
    token: '99',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bilbao-bizi-bilbao',
    token: '9a',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bird-adeje-bird-adeje',
    token: '9b',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bird-ajaccio-bird-ajaccio',
    token: '9c',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bird-barcelona-bird-barcelona',
    token: '9d',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bird-blois-provider-null-bloi',
    token: '9e',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bird-bordeaux-bird-bordeaux',
    token: '9f',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bird-cascais-bird-cascais',
    token: '9g',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bird-gap-bird-gap',
    token: '9h',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bird-halifax-bird-halifax',
    token: '9i',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bird-laval-bird-laval',
    token: '9j',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bird-lisbon-bikr-lisbon',
    token: '9k',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bird-matosinhos-bird-matosinhos',
    token: '9l',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bird-ottawa-bird-ottawa',
    token: '9m',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bird-porto-bird-porto',
    token: '9n',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bird-schaffhausen-bird-schaffhausen',
    token: '9o',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bird-vaughan-bird-vaughan',
    token: '9p',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bird-vichy-bird-vichy',
    token: '9q',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bixi-montreal-bixi-mtl',
    token: '9r',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bizi-zaragoza',
    token: '9s',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bizkaibizi-4-0-nextbike-bk',
    token: '9u',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bizkaibizi-spain-nextbike-bw',
    token: '9t',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bl-bike-nextbike-bj',
    token: '9v',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-blue-bike-bluebike',
    token: '9x',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-blue-bikes-bluebikes',
    token: '9w',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bogota-bogota-bike',
    token: '9y',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bolt-liverpool-bolteu-liverpool',
    token: '9z',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bolt-technology-ou-bolt-basel',
    token: 'a3',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bolt-technology-ou-bolt-karlsruhe',
    token: 'a4',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bolt-technology-ou-bolt-stuttgart',
    token: 'a5',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bolt-technology-ou-bolt-zurich',
    token: 'a6',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bolt-technology-ou-bolteu-austin',
    token: 'a0',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bolt-technology-ou-bolteu-brussels',
    token: 'a1',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bolt-technology-ou-bolteu-washington',
    token: 'a2',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bora-bora-viseu',
    token: 'a7',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-boulder-bcycle-bcycle-boulder',
    token: 'a8',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bre-bike-nextbike-bq',
    token: 'a9',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-breizhgo-breizhgo',
    token: 'aa',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-brennus-a-velo-sens-brennus-a-velo-sen',
    token: 'ab',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bubi-3-0-inurba-budapest',
    token: 'ac',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bublr-bikes-bcycle-bublr',
    token: 'ad',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-buzau-velocity-nextbike-bv',
    token: 'ae',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bycor-mp-tarare',
    token: 'af',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-bysykkel-lillestrom',
    token: 'ag',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-c-velo-cvelo-fr-clermont',
    token: 'ah',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-calivelo-calivelo',
    token: 'ai',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-call-a-bike-callabike',
    token: 'aj',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-campus-berlin-buch-nextbike-cb',
    token: 'ak',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-capcotentin-capcotentin',
    token: 'al',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-capital-bike-share-cabi',
    token: 'am',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-capmetro-austin',
    token: 'an',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-car-ship-car-ship',
    token: 'ao',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-careem-bike-careem-bike',
    token: 'ap',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-carsharing-in-wertheim-stadtwerke-werthei',
    token: 'aq',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-carsharing-renningen-oekostadt-renninge',
    token: 'ar',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-carvelo-ecargo-bike-sharing-carvelo2go-ch',
    token: 'as',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-chatellerault-mp-chatellerault',
    token: 'at',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-choletbus-2-roues-choletbus',
    token: 'au',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-cincy-red-bike-bcycle-cincyredbik',
    token: 'av',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-cite-cycle-citecycle',
    token: 'be',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-citedia-services-citedia-services',
    token: 'bf',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-citi-bike-lyft-nyc',
    token: 'aw',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-citiz-alpes-loire-citiz-alpes-loire',
    token: 'ax',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-citiz-angers-citiz-angers',
    token: 'ay',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-citiz-aupa-aupa',
    token: 'az',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-citiz-bfc-citiz-bfc',
    token: 'b0',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-citiz-developpement-citiz-developpemen',
    token: 'b1',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-citiz-gironde-citiz-gironde',
    token: 'b2',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-citiz-grand-est-citiz-grand-est',
    token: 'b3',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-citiz-grand-poitiers-citiz-grand-poitie',
    token: 'b4',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-citiz-la-rochelle-citiz-la-rochelle',
    token: 'b5',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-citiz-lille-arras-citiz-lille-arras',
    token: 'b6',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-citiz-metropole-lyon-citiz-metropole-ly',
    token: 'b7',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-citiz-nantes-citiz-nantes',
    token: 'b8',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-citiz-occitanie-citiz-occitanie',
    token: 'b9',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-citiz-provence-citiz-provence',
    token: 'ba',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-citiz-rennes-metropole-citiz-rennes-metro',
    token: 'bb',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-city-bike-linz-nextbike-al',
    token: 'bc',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-city-bikes-helsinki-citybikes-helsinki',
    token: 'bd',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-clem-clem-france',
    token: 'bg',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-clemson-bikeshare-bcycle-clemson',
    token: 'bh',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-compte-mobilite-mulhouse',
    token: 'bi',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-conficars-conficars-ulm',
    token: 'bj',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-cycl-am-cyclam',
    token: 'bk',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-cyclocity-toyama',
    token: 'bl',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-cyclocity-vilnius',
    token: 'bm',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-cyclolibre-cyclolibre',
    token: 'bn',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-cyclovis-cyclovis',
    token: 'bo',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-cykl-ckl',
    token: 'bp',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dalmacija-croatia-nextbike-se',
    token: 'bq',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dbizi-sansebastian',
    token: 'br',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-deer-deer',
    token: 'bs',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dej-velo-city-dej-bikecity',
    token: 'bt',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-des-moines-b-cycle-bcycle-desmoines',
    token: 'bu',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-die-grune-flotte-gruene-flotte-frei',
    token: 'bv',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-divvy-lyft-chi',
    token: 'bw',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-docomo-bike-share-service-docomo-cycle',
    token: 'bx',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-docomo-bike-share-service-docomo-cycle-tokyo',
    token: 'by',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-donkey-epfl-lausanne-epfl-lausanne',
    token: 'bz',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-donkey-ergolding-ergolding',
    token: 'c0',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-donkey-kelheim-kelheim',
    token: 'c1',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-donkey-kielregion-smile24-donkey-kielsmile',
    token: 'c2',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-donkey-neutraubling-neutraubling',
    token: 'c3',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-donkey-obertraubling-obertraubling',
    token: 'c4',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-donkey-ochtrup-donkey-ochtrup',
    token: 'c5',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-donkey-regensburg-donkey-regensburg',
    token: 'c6',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-donkey-republic-aarhus-donkey-aarhus',
    token: 'c7',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-donkey-republic-amsterdam-donkey-am',
    token: 'c8',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-donkey-republic-antwerp-donkey-antwerp',
    token: 'c9',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-donkey-republic-augsburg-augsburg',
    token: 'ca',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-donkey-republic-barcelona-donkey-barcelona',
    token: 'cb',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-donkey-republic-bayern-komplett-bayern-komplett',
    token: 'cc',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-donkey-republic-cirencester-donkey-cirencester',
    token: 'cd',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-donkey-republic-copenhagen-donkey-copenhagen',
    token: 'ce',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-donkey-republic-den-haag-donkey-den-haag',
    token: 'cf',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-donkey-republic-dordrecht-donkey-dordrecht',
    token: 'cg',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-donkey-republic-geneva-donkey-ge',
    token: 'ch',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-donkey-republic-ghent-donkey-gh',
    token: 'ci',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-donkey-republic-gorinchem-donkey-gorinchem',
    token: 'cj',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-donkey-republic-hannover-donkey-hannover',
    token: 'ck',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-donkey-republic-helsinki-donkey-helsinki',
    token: 'cl',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-donkey-republic-hillerd-donkey-hillerod',
    token: 'cm',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-donkey-republic-iisalmi-donkey-iisalmi',
    token: 'cn',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-donkey-republic-imatra-donkey-imatra',
    token: 'co',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-donkey-republic-katwijk-donkey-katwijk',
    token: 'cp',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-donkey-republic-kiel-donkey-kiel',
    token: 'cq',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-donkey-republic-kotka-donkey-kotka',
    token: 'cr',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-donkey-republic-kouvola-donkey-kouvola',
    token: 'cs',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-donkey-republic-kreuzlingen-donkey-kreuzlingen',
    token: 'ct',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-donkey-republic-lappeenranta-donkey-lappeenrant',
    token: 'cu',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-donkey-republic-mantsala-donkey-maentsaelae',
    token: 'cx',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-donkey-republic-mikkeli-donkey-mikkeli',
    token: 'cv',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-donkey-republic-munich-donkey-munich',
    token: 'cw',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-donkey-republic-neuchatel-donkey-neuchatel',
    token: 'cy',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-donkey-republic-oxford-donkey-oxford',
    token: 'cz',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-donkey-republic-qbuzz-donkey-qbuzz',
    token: 'd0',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-donkey-republic-raasepori-donkey-raasepori',
    token: 'd1',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-donkey-republic-regensburg-donkey-regensburg',
    token: 'd2',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-donkey-republic-riihimaki-donkey-riihimaki',
    token: 'd3',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-donkey-republic-rivierenland-donkey-rivierenlan',
    token: 'd4',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-donkey-republic-schleswig-donkey-schleswig',
    token: 'd5',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-donkey-republic-store-heddinge-donkey-store-heddi',
    token: 'd6',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-donkey-republic-thun-donkey-thun',
    token: 'd7',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-donkey-republic-turku-donkey-turku',
    token: 'd8',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-donkey-republic-valenciennes-valenciennes',
    token: 'd9',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-donkey-republic-westhoek-donkey-westhoek',
    token: 'da',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-donkey-republic-worthing-donkey-worthing',
    token: 'db',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-donkey-republic-yverdon-les-bains-donkey-yverdon-les',
    token: 'dc',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-aachen-dott-aachen',
    token: 'dd',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-abu-dhabi-dott-abu-dhabi',
    token: 'de',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-basel-dott-basel',
    token: 'df',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-bath-dott-bath',
    token: 'dg',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-berlin-dott-berlin',
    token: 'dh',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-bochum-dott-bochum',
    token: 'di',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-bordeaux-dott-bordeaux',
    token: 'dj',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-bourgoin-jallieu-dott-bourgoin-jall',
    token: 'dk',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-bristol-dott-bristol',
    token: 'dl',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-brunel-university-dott-brunel-univer',
    token: 'dm',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-brussels-dott-brussels',
    token: 'dn',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-charleroi-dott-charleroi',
    token: 'do',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-colchester-dott-colchester',
    token: 'dp',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-cologne-dott-cologne',
    token: 'dq',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-copenhagen-dott-copenhagen',
    token: 'dr',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-dubai-dott-dubai',
    token: 'ds',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-dubai-hills-dott-dubai-hills',
    token: 'dt',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-dusseldorf-dott-dusseldorf',
    token: 'du',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-essen-dott-essen',
    token: 'dv',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-friedrichshafen-dott-friedrichshaf',
    token: 'dw',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-ghent-dott-ghent',
    token: 'dx',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-hannover-dott-hannover',
    token: 'dy',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-heidelberg-dott-heidelberg',
    token: 'dz',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-heilbronn-dott-heilbronn',
    token: 'e0',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-kaiserslautern-dott-kaiserslauter',
    token: 'e1',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-karlsruhe-dott-karlsruhe',
    token: 'e2',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-langenfeld-dott-langenfeld',
    token: 'e3',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-leipzig-dott-leipzig',
    token: 'e4',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-liege-dott-liege',
    token: 'e5',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-ludwigsburg-dott-ludwigsburg',
    token: 'e6',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-lyon-dott-lyon',
    token: 'e7',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-milton-keynes-dott-milton-keynes',
    token: 'e8',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-mons-dott-mons',
    token: 'e9',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-munich-dott-munich',
    token: 'ea',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-munster-dott-munster',
    token: 'eb',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-nottingham-dott-nottingham',
    token: 'ec',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-ol-vallee-dott-ol-vallee',
    token: 'ed',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-paris-dott-paris',
    token: 'ee',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-potsdam-dott-potsdam',
    token: 'ef',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-ras-al-khaimah-dott-ras-al-khaima',
    token: 'eg',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-region-hovedstaden-dott-region-h',
    token: 'eh',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-riyadh-dott-riyadh',
    token: 'ei',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-romanshorn-dott-romanshorn',
    token: 'ej',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-rorschach-dott-rorschach',
    token: 'ek',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-roskilde-dott-roskilde',
    token: 'el',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-sbf-dott-sbf',
    token: 'em',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-sharjah-dott-sharjah',
    token: 'en',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-siemu-dott-siemu',
    token: 'eo',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-st-gallen-dott-st-gallen',
    token: 'ep',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-stuttgart-dott-stuttgart',
    token: 'eq',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-tel-aviv-dott-tel-aviv',
    token: 'er',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-versailles-grand-parc-dott-versailles-gr',
    token: 'es',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dott-zurich-dott-zurich',
    token: 'et',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-dublinbikes-dublin',
    token: 'eu',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-ecobici-bike-buenosaires',
    token: 'ew',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-ecobici-mex',
    token: 'ev',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-edeka-grunheide-nextbike-ed',
    token: 'ex',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-edrive-carsharing-edrivecarsharing-c',
    token: 'ey',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-eifel-e-bike-nextbike-eb',
    token: 'ez',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-einfach-unterwegs-einfach-unterwegs',
    token: 'f0',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-einfachmobil-nextbike-eh',
    token: 'f1',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-el-paso-b-cycle-bcycle-elpaso',
    token: 'f2',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-emobi-croatia-nextbike-em',
    token: 'f3',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-estrees-saint-denis-mp-estrees',
    token: 'f4',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-euregiobike-nextbike-an',
    token: 'f5',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-eventbike-austria-nextbike-eq',
    token: 'f6',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-explore-bike-share-bcycle-memphis',
    token: 'f7',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-fa-mo-se-nextbike-fa',
    token: 'f8',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-fare-das-bananologen-lastenrad-herrenberg-fare',
    token: 'f9',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-flamingo-auckland-flamingo-auckland',
    token: 'fa',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-flamingo-christchurch-flamingo-christchu',
    token: 'fb',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-flamingo-dunedin-flamingo-dunedin',
    token: 'fc',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-flamingo-palmerston-north-flamingo-palmersto',
    token: 'fd',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-flamingo-porirua-flamingo-porirua',
    token: 'fe',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-flamingo-tauranga-flamingo-tauranga',
    token: 'ff',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-flamingo-waimakariri-flamingo-waimakari',
    token: 'fg',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-flamingo-wellington-flamingo-wellingto',
    token: 'fh',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-flinkster-flinkster-carshari',
    token: 'fi',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-flux-bikesharing-nextbike-ev',
    token: 'fj',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-ford-carsharing-autohaus-albert-ford-carsharing-au',
    token: 'fk',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-ford-carsharing-autohaus-baur-ford-carsharing-au',
    token: 'fl',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-frelo-nextbike-df',
    token: 'fm',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-ganxeta-ganxeta-reus',
    token: 'fn',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-gevaudan-mp-gevaudan',
    token: 'g5',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-gothenburg-cargo-nextbike-zc',
    token: 'fo',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-graben-ready4green-nextbike-da',
    token: 'fp',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-grad-drnis-croatia-nextbike-gd',
    token: 'fq',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-grad-ivanic-grad-croatia-nextbike-ig',
    token: 'fr',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-grad-karlovac-croatia-nextbike-kc',
    token: 'fs',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-grad-krizevci-croatia-nextbike-gk',
    token: 'ft',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-grad-sibenik-croatia-nextbike-bc',
    token: 'g2',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-grad-sisak-croatia-nextbike-cs',
    token: 'fu',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-grad-slavonski-brod-croatia-nextbike-sb',
    token: 'fv',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-grad-split-croatia-nextbike-gt',
    token: 'fw',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-grad-velika-gorica-croatia-nextbike-cg',
    token: 'fx',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-grad-vinkovci-croatia-nextbike-cm',
    token: 'fy',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-grad-vukovar-croatia-nextbike-vu',
    token: 'fz',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-grad-zadar-croatia-nextbike-zd',
    token: 'g0',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-grad-zapresic-croatia-nextbike-sg',
    token: 'g1',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-greenbike-bcycle-greenbikesl',
    token: 'g3',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-greenville-b-cycle-bcycle-greenville',
    token: 'g4',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-gulf-das-gultsteiner-lastenrad-herrenberg-guelf',
    token: 'g6',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-heartland-b-cycle-bcycle-heartland',
    token: 'g7',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-helbi-kreis-soest-nextbike-hb',
    token: 'g8',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-hello-cycling-hellocycling',
    token: 'g9',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-hertlein-carsharing-hertlein-carsharin',
    token: 'ga',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-hibike-bike-share-hawaii',
    token: 'gb',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-hunedoara-hunedoara',
    token: 'gc',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-idecycle-pau-idecycle-pau',
    token: 'gd',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-impulsyon-impulsyon',
    token: 'ge',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-indego-bcycle-indego',
    token: 'gf',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-indy-pacers-bikeshare-bcycle-pacersbikes',
    token: 'gg',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-inter-bike-miamiunderline',
    token: 'gh',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-invia-bikeshare-nextbike-ms',
    token: 'gi',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-jackson-county-bcycle-jacksoncoun',
    token: 'gj',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-jastrebarsko-croatia-nextbike-cj',
    token: 'gk',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-jolt-hutt-valley-jolt-hutt-valley',
    token: 'gl',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-jolt-new-plymouth-jolt-new-plymouth',
    token: 'gm',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-jolt-selwyn-jolt-selwyn',
    token: 'gn',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-karu-velo-karu',
    token: 'go',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-kvb-rad-nextbike-kg',
    token: 'gp',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-kvv-nextbike-nextbike-fg',
    token: 'gq',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-la-baule-labaule',
    token: 'gr',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-landkreis-nordsachsen-nextbike-lc',
    token: 'gs',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lara-to-go-lara-to-go',
    token: 'gt',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lastenkarle-karlsruhe-lastenkarle',
    token: 'gu',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lastenvelo-freiburg-lastenvelo-fr',
    token: 'gv',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-le-marcel-lemarcel',
    token: 'gw',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-le-velo-par-tbm-velo-tbm-bordeaux',
    token: 'gx',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-le-velo-star-le-velo-star',
    token: 'gy',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-les-petites-reines-petitesreines',
    token: 'gz',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-levelo-marseille-levelo-inurba-mars',
    token: 'h0',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-li-bia-velo-namur',
    token: 'h1',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-libelo-libelo',
    token: 'h3',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-libike-nextbike-lh',
    token: 'h2',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-liemobil-liechtenstein-liemobil-liechtens',
    token: 'h4',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lime-antony-lime-antony',
    token: 'h5',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lime-arlington-lime-arlington',
    token: 'h6',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lime-atlanta-lime-atlanta',
    token: 'h7',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lime-baltimore-lime-baltimore',
    token: 'h8',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lime-brussels-lime-brussels',
    token: 'h9',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lime-calgary-lime-calgary',
    token: 'ha',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lime-chicago-lime-chicago',
    token: 'hb',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lime-cleveland-lime-cleveland',
    token: 'hc',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lime-colorado-springs-lime-colorado-spri',
    token: 'hd',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lime-detroit-lime-detroit',
    token: 'he',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lime-dresden-lime-dresden',
    token: 'hf',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lime-edmonton-lime-edmonton',
    token: 'hg',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lime-frankfurt-lime-frankfurt',
    token: 'hh',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lime-grand-rapids-lime-grand-rapids',
    token: 'hi',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lime-kelowna-lime-kelowna',
    token: 'hj',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lime-kortrijk-lime-kortrijk',
    token: 'hk',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lime-les-lilas-lime-leslilas',
    token: 'hl',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lime-lille-lime-lille',
    token: 'hm',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lime-lincoln-lime-lincoln',
    token: 'hn',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lime-louisville-lime-louisville',
    token: 'ho',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lime-marseille-lime-marseille',
    token: 'hp',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lime-mexico-city-lime-mexico-city',
    token: 'hq',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lime-mississauga-lime-mississauga',
    token: 'hr',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lime-new-york-lime-new-york',
    token: 'hs',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lime-nice-lime-nice',
    token: 'ht',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lime-nogent-sur-marne-lime-nogent',
    token: 'hu',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lime-oakland-lime-oakland',
    token: 'hv',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lime-opfikon-lime-opfikon',
    token: 'hw',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lime-ottawa-lime-ottawa',
    token: 'hx',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lime-paris-lime-paris',
    token: 'hy',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lime-paris-saclay-lime-paris-saclay',
    token: 'hz',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lime-paris-west-lime-paris-west',
    token: 'i0',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lime-san-francisco-lime-san-francisco',
    token: 'i1',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lime-san-jose-lime-san-jose',
    token: 'i2',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lime-sceaux-lime-sceaux',
    token: 'i3',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lime-seattle-lime-seattle',
    token: 'i4',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lime-sophia-antipolis-lime-casa',
    token: 'i5',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lime-stuttgart-konstanz-lime-bw',
    token: 'i6',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lime-tel-aviv-lime-tel-aviv',
    token: 'i7',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lime-uppsala-lime-uppsala',
    token: 'i8',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lime-vancouver-lime-vancouver-bc',
    token: 'i9',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lime-washington-dc-lime-washington-dc',
    token: 'ia',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lime-wuppertal-lime-wuppertal',
    token: 'ib',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lime-zug-lime-zug',
    token: 'ic',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-long-beach-ca-bikeshare-long-beach-ca-bike',
    token: 'id',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lovelo-libre-service-inurba-rouen',
    token: 'ie',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lovesharing-canary-islands-nextbike-ls',
    token: 'if',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lundahoj-lund',
    token: 'ig',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lvr-bike-nextbike-lr',
    token: 'ih',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lyft-bike-lyft-bay',
    token: 'ii',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-lyft-scooters-denver-lyft-den',
    token: 'ij',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-madison-b-cycle-bcycle-madison',
    token: 'ik',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-marguerite-vehicule-en-libre-servi-marguerite-fr-nant',
    token: 'il',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-mbajk-maribor',
    token: 'im',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-mein-konrad-nextbike-kk',
    token: 'in',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-meinrad-nextbike-mz',
    token: 'io',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-meinsiggi-nextbike-dg',
    token: 'ip',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-metro-bike-share-bcycle-lametro',
    token: 'iq',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-metrorower-nextbike-zz',
    token: 'ir',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-mevo-inurba-gdansk',
    token: 'is',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-mibici-guadalajara-mibici-guadalajara',
    token: 'it',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-mibicitubici-biketobike',
    token: 'iu',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-mikar-mikar',
    token: 'iv',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-milan-bikemi-milan-bikemi',
    token: 'iw',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-mobi-bike-share-mobibikes-ca-vanco',
    token: 'ix',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-mobibike-nextbike-dx',
    token: 'iy',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-mobic-nextbike-re',
    token: 'iz',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-mobility-mobility-ch',
    token: 'j0',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-mogo-detroit-mogo',
    token: 'j1',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-moin-mobil-achim-nextbike-am',
    token: 'j2',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-moinesti-moinesti',
    token: 'j3',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-monabike-mona-bike',
    token: 'j4',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-montenvelo-montenvelo-mont-bl',
    token: 'j5',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-movemix-bike-nextbike-mx',
    token: 'j6',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-moxsi-las-palmas-de-gran-canaria-nextbike-el',
    token: 'j7',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-mugibike-vitoria-mugibike-vitoria',
    token: 'j8',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-mv-rad-nextbike-um',
    token: 'j9',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-mybuxi-mybuxi-ch',
    token: 'ja',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-myradl-nextbike-ml',
    token: 'jb',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-naolib-micromob-chantrerie',
    token: 'jd',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-naolib-nantes',
    token: 'jc',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nashville-bcycle-bcycle-nashville',
    token: 'je',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-naturenergie-sharing-naturenergie-shari',
    token: 'jf',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nemovelo-nemovelo',
    token: 'jg',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-new-mobus-nextbike-nextbike-sn',
    token: 'jh',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-be-vlaamse-rand-nextbike-hf',
    token: 'ji',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-bergamo-nextbike-ib',
    token: 'jj',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-berlin-nextbike-bn',
    token: 'jk',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-berounsko-nextbike-td',
    token: 'jl',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-bicilog-nextbike-ej',
    token: 'jm',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-bih-nextbike-ba',
    token: 'jn',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-bratislava-nextbike-bi',
    token: 'jo',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-brno-nextbike-te',
    token: 'jp',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-ceska-trebova-nextbike-nc',
    token: 'l1',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-croatia-nextbike-hr',
    token: 'jq',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-cyprus-nextbike-cy',
    token: 'jr',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-dusseldorf-nextbike-dd',
    token: 'jt',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-dvur-kralove-nextbike-tf',
    token: 'js',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-frydek-mistek-nextbike-ts',
    token: 'ju',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-gieen-nextbike-ng',
    token: 'jv',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-gutersloh-nextbike-dj',
    token: 'jw',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-hannover-nextbike-dh',
    token: 'jx',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-hodonin-nextbike-nh',
    token: 'jy',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-hradec-kralove-nextbike-tl',
    token: 'jz',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-hranice-nextbike-na',
    token: 'k0',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-jicin-nextbike-nt',
    token: 'k1',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-kassel-nextbike-dk',
    token: 'k2',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-kladno-nextbike-tk',
    token: 'k3',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-klagenfurt-austria-nextbike-ka',
    token: 'k4',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-kolin-nextbike-ni',
    token: 'k5',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-krnov-nextbike-tw',
    token: 'k6',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-kyjov-nextbike-ky',
    token: 'k7',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-leipzig-nextbike-le',
    token: 'k8',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-leon-nextbike-sl',
    token: 'k9',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-lipnik-nad-becvou-nextbike-lb',
    token: 'ka',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-litovel-nextbike-nl',
    token: 'kb',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-lovosice-nextbike-lo',
    token: 'kc',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-lv-nextbike-lv',
    token: 'kd',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-marburg-nextbike-nm',
    token: 'ke',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-mladoboleslavsko-nextbike-tq',
    token: 'kf',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-moravska-trebova-nextbike-xc',
    token: 'kg',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-most-nextbike-uo',
    token: 'kh',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-neratovice-nextbike-ne',
    token: 'ki',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-niederosterreich-nextbike-la',
    token: 'kj',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-norderstedt-nextbike-nn',
    token: 'kk',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-olomouc-nextbike-ti',
    token: 'kl',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-opava-nextbike-tj',
    token: 'km',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-ostrava-nextbike-to',
    token: 'kn',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-otrokovice-nextbike-ot',
    token: 'ko',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-praha-nextbike-tg',
    token: 'kp',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-prerov-nextbike-nr',
    token: 'kq',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-roudnice-nad-labem-nextbike-rl',
    token: 'kr',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-ruhrgebiet-nextbike-mr',
    token: 'ks',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-russelsheim-am-main-nextbike-do',
    token: 'kt',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-sumperk-nextbike-ns',
    token: 'l2',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-switzerland-nextbike-ch',
    token: 'ku',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-trebic-nextbike-tu',
    token: 'kv',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-uherske-hradiste-nextbike-tt',
    token: 'kw',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-unicov-nextbike-nu',
    token: 'kx',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-valassko-nextbike-vm',
    token: 'ky',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-wiesbaden-nextbike-wn',
    token: 'kz',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-zdar-nad-sazavou-nextbike-zs',
    token: 'l3',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nextbike-zlin-nextbike-tv',
    token: 'l0',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nike-biketown-biketown-nike',
    token: 'l4',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nomago-bikes-go2go-gorizia-nextbike-cd',
    token: 'l7',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nomago-bikes-go2go-nextbike-ce',
    token: 'l6',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nomago-bikes-kolesce-nextbike-cn',
    token: 'l8',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nomago-bikes-ljubljana-in-medvode-nextbike-cc',
    token: 'l5',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nomago-bikes-slovenia-nextbike-cx',
    token: 'l9',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-nomago-bikes-zanaprej-nextbike-cf',
    token: 'la',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-oberschwabenmobil-carsharing-oberschwabenmobil',
    token: 'lb',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-ogalo-cyclette-ogalo',
    token: 'lc',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-oloron-mp-oloron',
    token: 'ld',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-opcina-brinje-croatia-nextbike-br',
    token: 'lg',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-optymo-belfort-auto-libre-service-optymo-belfort-als',
    token: 'lf',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-optymo-belfort-optymo-fr-belfort',
    token: 'le',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-oslo-bysykkel-oslobysykkel',
    token: 'lh',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-pays-d-opale-mp-opale',
    token: 'li',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-pays-de-l-arbresle-vel-par-mp-arbresle',
    token: 'lj',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-pays-des-herbiers-mobilites-lesherbiers',
    token: 'lk',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-pays-du-coquelicot-mp-coquelicot',
    token: 'll',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-pbsc-hq-pbsn',
    token: 'lm',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-peacehealth-rides-peacehealth-rides',
    token: 'ln',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-perivelo-perivelo',
    token: 'm9',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-pickebike-aubonne-pickebike-aubonne',
    token: 'lo',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-pickebike-basel-pickebike-basel',
    token: 'lp',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-pickebike-fribourg-pickebike-fribourg',
    token: 'lq',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-pogoh-pittsburgh',
    token: 'lr',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-pony-angers-pony-angers',
    token: 'ls',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-pony-basque-country-pony-basque-countr',
    token: 'lt',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-pony-beauvais-pony-beauvais',
    token: 'lu',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-pony-bordeaux-pony-bordeaux',
    token: 'lv',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-pony-bourges-pony-bourges',
    token: 'lw',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-pony-evry-pony-evry',
    token: 'lx',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-pony-herouville-pony-herouville',
    token: 'ly',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-pony-limoges-pony-limoges',
    token: 'lz',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-pony-lorient-pony-lorient',
    token: 'm0',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-pony-marseille-pony-marseille',
    token: 'm1',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-pony-nice-pony-nice',
    token: 'm2',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-pony-perpignan-pony-perpignan',
    token: 'm3',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-pony-poitiers-pony-poitiers',
    token: 'm4',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-porec-bike-share-croatia-nextbike-cv',
    token: 'm5',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-porte-de-vassiviere-mp-vassiviere',
    token: 'm6',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-potsdam-rad-nextbike-dc',
    token: 'm7',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-prishtina-bike-kosovo-nextbike-gs',
    token: 'm8',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-redding-bikeshare-bcycle-redding',
    token: 'ma',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-reddy-bikeshare-reddy-bikeshare',
    token: 'mb',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-regioradstuttgart-regiorad-stuttgart',
    token: 'mc',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-rhoule-rhoule',
    token: 'md',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-rivi-bike-rivi-bike',
    token: 'me',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-rlv-lib-rlvlib',
    token: 'mf',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-roche-bike-nextbike-rr',
    token: 'mg',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-roquebike-nextbike-ra',
    token: 'mh',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-rtc-bike-share-bcycle-rtcbikeshar',
    token: 'mi',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-rubis-velo-beb',
    token: 'mj',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-san-antonio-b-cycle-bcycle-sanantonio',
    token: 'mk',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-santa-barbara-bcycle-bcycle-santabarbar',
    token: 'ml',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-santa-cruz-bcycle-bcycle-santacruz',
    token: 'mm',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-sap-walldorf-nextbike-ds',
    token: 'mn',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-sbu-wolf-ride-bike-share-sbu',
    token: 'mo',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-seefahrer-e-carsharing-seefahrer-ecarshar',
    token: 'mp',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-semo-velo-semo',
    token: 'mq',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-senica-bajk-nextbike-av',
    token: 'mr',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-sevici-seville',
    token: 'ms',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-share-birrer-share-birrer-ch',
    token: 'mt',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-sharedmobility-ch-sharedmobility-ch',
    token: 'mu',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-sibiu-bikecity-sibiu-bikecity',
    token: 'mv',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-slatina-velo-city-nextbike-rv',
    token: 'mw',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-slobozia-bike-city-nextbike-rw',
    token: 'mx',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-sobi-hamilton-sobi-hamilton',
    token: 'my',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-stadtmobil-karlsruhe-stadtmobil-karlsru',
    token: 'mz',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-stadtmobil-rhein-neckar-stadtmobil-rhein-n',
    token: 'n0',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-stadtmobil-stuttgart-stadtmobil-stuttga',
    token: 'n1',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-stadtrad-das-stadtnavi-lastenrad-herrenberg-stadtra',
    token: 'n2',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-stadtrad-greifswald-nextbike-ug',
    token: 'n3',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-stadtrad-innsbruck-austria-nextbike-si',
    token: 'n4',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-stadtrad-neustrelitz-nextbike-st',
    token: 'n5',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-stadtwerk-tauberfranken-stadtwerk-tauberfr',
    token: 'n6',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-styr-stall-sweden-goteborg-nextbike-zg',
    token: 'n7',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-swabi-augsburg-swabi',
    token: 'n8',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-szabo-mobility-szabo-mobility',
    token: 'n9',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-targu-mures-targumures',
    token: 'na',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-teilauto-biberach-teilauto-biberach',
    token: 'nb',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-teilauto-neckar-alb-teilauto-neckar-al',
    token: 'nc',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-teilauto-schwabisch-hall-teilauto-schwaebis',
    token: 'nd',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-tempovelo-tempovelo',
    token: 'ne',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-ti-velo-ti-velo',
    token: 'nf',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-tlp-mobilites-tlpmobilites',
    token: 'ng',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-topoloveni-bike-nextbike-rt',
    token: 'nh',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-torrentbici-nextbike-en',
    token: 'ni',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-trinity-metro-bikes-fortworth',
    token: 'nj',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-trondheim-bysykkel-trondheimbysykkel',
    token: 'nk',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-tubabike-barcelos-nextbike-bx',
    token: 'nl',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-tuebici-nextbike-ek',
    token: 'nm',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-tugo-tugo',
    token: 'nn',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-twisto-velolib-twisto-velolib-cae',
    token: 'no',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-usedomrad-nextbike-ur',
    token: 'np',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-v-lille-v-lille',
    token: 'nq',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-vag-rad-nextbike-dv',
    token: 'nr',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-valenbisi-valence',
    token: 'ns',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-valentine-bike-share-bcycle-valentine',
    token: 'nt',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-valladolid-biki-valladolid',
    token: 'nu',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-vallee-d-ossau-mp-ossau',
    token: 'nv',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-vcd-carsharing-aschaffenburg-moqo-team-27706527',
    token: 'nw',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-vel-oh-luxembourg',
    token: 'nx',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-velam-amiens',
    token: 'ny',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-velect-in-calais',
    token: 'nz',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-velhop-strasbourg-nextbike-ae',
    token: 'os',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-velib-metropole-paris',
    token: 'ot',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-velibeo-velibeo',
    token: 'ou',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-velin-calais-velos',
    token: 'o5',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-velivert-velivert-saint-eti',
    token: 'ov',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-velo-antwerpen-cc-smartbike-antwe',
    token: 'o0',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-velo-baie-saintbrieuc',
    token: 'p3',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-velo-cite-velocite',
    token: 'p4',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-velo-d-aqui-velodaqui',
    token: 'ow',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-velo-fluo-grand-est-grand-est',
    token: 'ox',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-velo-modalis-angouleme-velo-modalis-angou',
    token: 'oy',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-velo-modalis-grand-cognac-velo-modalis',
    token: 'oz',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-velo-modalis-royan-modalis-royan',
    token: 'p0',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-velo-modalis-saintes-velo-modalis-saint',
    token: 'p1',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-velo-santana-santana-bikecity',
    token: 'o1',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-velo-tanlib-tanlib',
    token: 'p2',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-velo-v-lyon',
    token: 'p5',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-velo-vezere-lascaux-mp-lascaux',
    token: 'o2',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-velo2-cergy',
    token: 'p6',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-velo2-nextbike-ah',
    token: 'p7',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-velocite-besancon',
    token: 'p8',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-velocite-mulhouse-nextbike-af',
    token: 'p9',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-veloleo-nextbike-dn',
    token: 'o3',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-velomagg-velomagg-montpelli',
    token: 'pa',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-velomoove-velomoove-pompey',
    token: 'pb',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-velonecy-velonecy60minutes',
    token: 'pc',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-velopop-velopop',
    token: 'pd',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-velospot-velospot-ch',
    token: 'o4',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-velostan-lib-nancy',
    token: 'pe',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-velotoulouse-toulouse',
    token: 'ph',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-velozef-velozef',
    token: 'pf',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-velyceo-velyceo',
    token: 'pg',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-vernou-velo-vernouvelo',
    token: 'o6',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-verona-bike-verona-bike',
    token: 'o7',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-vertuose-vertuose',
    token: 'o8',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-viavelo-viavelo',
    token: 'o9',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-villo-bruxelles',
    token: 'oa',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-vilvolt-vilvolt-epinal',
    token: 'ob',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-vivelo-vivelo',
    token: 'oc',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-vmobil-rad-nextbike-vo',
    token: 'od',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-voi-antwerp-voi-antwerp',
    token: 'of',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-voi-grand-paris-seine-et-oise-voi-grand-paris-se',
    token: 'og',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-voi-grenoble-voi-grenoble',
    token: 'oh',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-voi-le-havre-voi-le-havre',
    token: 'oi',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-voi-lyon-voi-lyon',
    token: 'oj',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-voi-marseille-voi-marseille',
    token: 'ok',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-voi-nantes-voi-nantes',
    token: 'ol',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-voi-paris-voi-paris',
    token: 'om',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-voi-saint-quentin-en-yvelines-voi-sqy',
    token: 'on',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-voi-switzerland-voi-ch',
    token: 'oo',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-voi-v-lones-voi-v-lones',
    token: 'op',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-voi-voi-de',
    token: 'oe',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-vrnnextbike-nextbike-vn',
    token: 'oq',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-vvt-regiorad-tirol-nextbike-vt',
    token: 'or',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-we-cycle-we-cycle',
    token: 'pi',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-welo-nextbike-wa',
    token: 'pj',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-westbike-nextbike-gh',
    token: 'pk',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-westcargo-powered-by-nextbike-nextbike-we',
    token: 'pl',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-white-bikes-whitebikes-bratisl',
    token: 'pm',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-wienmobil-rad-nextbike-wr',
    token: 'pn',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-winsenrad-nextbike-wd',
    token: 'po',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-wrm-nextbike-poland-nextbike-pl',
    token: 'pp',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-wupsirad-leverkusen-nextbike-dw',
    token: 'pq',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-yoio-gottingen-9',
    token: 'pr',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-zebullo-zebullo',
    token: 'ps',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-zenica-nextbike-bz',
    token: 'pt',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gbfs-zeo-carsharing-zeo-bruchsal',
    token: 'pu',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gnss-integrity',
    token: '3',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-acadia-national-park-island-explorer-3214',
    token: '19',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-actv-automobilistico-busone-3546',
    token: 'pw',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-actv-automobilistico-busone-3547',
    token: '1a',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-actv-navigazione-busone-3549',
    token: 'px',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-actv-navigazione-busone-3550',
    token: '1b',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-adelaide-metro-1772',
    token: '1c',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-adelaide-metro-1773',
    token: 'py',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-adelaide-metro-1774',
    token: 'pz',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-amtab-busone-3580',
    token: 'q0',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-amtab-busone-3581',
    token: '1d',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-area-metropolitana-de-barcelona-am-2369',
    token: 'vu',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-area-metropolitana-de-barcelona-amb-2368',
    token: '7f',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-arlington-transit-1372',
    token: 'q1',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-arlington-transit-1790',
    token: '1e',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-asociatia-de-dezvoltare-intercomun-2103',
    token: 'q2',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-asociatia-de-dezvoltare-intercomun-2105',
    token: 'q3',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-asociatia-de-dezvoltare-intercomunit-2104',
    token: '1f',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-aucorsa-autobuses-de-cordoba-s-a-3625',
    token: '1g',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-autolinee-federico-3118',
    token: '1h',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-autolinee-toscane-busone-3565',
    token: '1i',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-azienda-del-consorzio-trasporti-ve-3421',
    token: 'q5',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-azienda-del-consorzio-trasporti-ve-3423',
    token: 'q4',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-azienda-del-consorzio-trasporti-vene-3422',
    token: '1k',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-azienda-del-consorzio-trasporti-vene-3424',
    token: '1j',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-barrie-transit-1382',
    token: '1l',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-barrie-transit-1384',
    token: 'q6',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bas-my-alor-setar-3168',
    token: '1m',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bas-my-johor-bahru-3174',
    token: '1n',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bas-my-kangar-3167',
    token: '1o',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bas-my-kota-bharu-3169',
    token: '1p',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bas-my-kuala-terengganu-3170',
    token: '1q',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bas-my-kuching-3152',
    token: '1r',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bas-my-melaka-3173',
    token: '1s',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bas-my-seremban-a-3171',
    token: '1t',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bas-my-seremban-b-3172',
    token: '1u',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-100-mile-house-2497',
    token: '1v',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-ashcroft-cache-creek-clin-2494',
    token: '1w',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-bulkley-nechako-prince-2512',
    token: 'q7',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-bulkley-nechako-prince-ge-2513',
    token: '1x',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-campbell-river-transit-1377',
    token: 'q8',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-campbell-river-transit-1378',
    token: '1y',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-central-fraser-valley-c-2507',
    token: 'q9',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-central-fraser-valley-c-2516',
    token: 'qa',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-central-fraser-valley-chi-2517',
    token: '1z',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-clearwater-2518',
    token: '20',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-columbia-valley-cranbrook-2523',
    token: '21',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-comox-valley-transit-sy-2525',
    token: 'qb',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-comox-valley-transit-sy-2526',
    token: 'qc',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-comox-valley-transit-syst-2527',
    token: '22',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-cowichan-valley-regiona-1380',
    token: 'qd',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-cowichan-valley-regiona-1381',
    token: 'qe',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-cowichan-valley-regional-1379',
    token: '23',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-creston-valley-2539',
    token: '24',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-dawson-creek-2542',
    token: '25',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-fort-st-john-2550',
    token: '26',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-hazelton-kitimat-terrac-2478',
    token: 'qf',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-hazelton-kitimat-terrac-2479',
    token: 'qg',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-hazelton-kitimat-terrace-2477',
    token: '27',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-kamloops-transit-system-2552',
    token: 'qh',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-kamloops-transit-system-2553',
    token: 'qi',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-kamloops-transit-system-2554',
    token: '28',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-kelowna-regional-transi-2556',
    token: 'qj',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-kelowna-regional-transi-2557',
    token: 'qk',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-kelowna-regional-transit-2558',
    token: '29',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-merritt-2502',
    token: 'ql',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-merritt-2503',
    token: '2a',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-mount-waddington-2491',
    token: '2b',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-nanaimo-2474',
    token: 'qm',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-nanaimo-2475',
    token: 'qn',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-nanaimo-2476',
    token: '2c',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-pemberton-valley-2498',
    token: 'qo',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-pemberton-valley-2499',
    token: 'qp',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-pemberton-valley-2500',
    token: '2d',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-port-edward-prince-rupert-2546',
    token: '2e',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-powell-river-2531',
    token: 'qq',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-powell-river-2559',
    token: '2f',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-quesnel-2481',
    token: 'qr',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-quesnel-2482',
    token: '2g',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-revelstoke-2484',
    token: 'qs',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-revelstoke-2485',
    token: '2h',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-salt-spring-island-2487',
    token: 'qt',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-salt-spring-island-2488',
    token: '2i',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-shuswap-vernon-2534',
    token: 'qu',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-shuswap-vernon-2535',
    token: '2j',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-smithers-2465',
    token: '2k',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-south-okanagan-similkam-2560',
    token: 'qv',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-south-okanagan-similkam-2561',
    token: 'qw',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-south-okanagan-similkamee-2562',
    token: '2l',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-squamish-2564',
    token: 'qx',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-squamish-2565',
    token: 'qy',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-squamish-2566',
    token: '2m',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-sunshine-coast-transit-2569',
    token: 'qz',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-sunshine-coast-transit-sy-2570',
    token: '2n',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-victoria-regional-trans-2572',
    token: 'r0',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-victoria-regional-trans-2573',
    token: 'r1',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-victoria-regional-transit-2574',
    token: '2o',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-west-coast-2577',
    token: 'r2',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-west-coast-2578',
    token: '2p',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-west-kootenay-transit-s-2580',
    token: 'r3',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-west-kootenay-transit-s-2581',
    token: 'r4',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-west-kootenay-transit-sys-2582',
    token: '2q',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-whistler-2585',
    token: 'r5',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-whistler-2586',
    token: '2r',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-williams-lake-2589',
    token: 'r6',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-bc-transit-williams-lake-2590',
    token: '2s',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-beach-cities-transit-1564',
    token: 'r7',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-beach-cities-transit-1566',
    token: '2t',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-belgium-national-gtfs-3686',
    token: 'r8',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-belgium-national-gtfs-3687',
    token: '2u',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-belgium-national-gtfs-3688',
    token: 'r9',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-ben-franklin-transit-2123',
    token: 'ra',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-ben-franklin-transit-2124',
    token: 'rb',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-ben-franklin-transit-2125',
    token: '2v',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-benton-area-transportation-1762',
    token: '2w',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-big-blue-bus-1436',
    token: '2x',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-big-blue-bus-1437',
    token: 'rc',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-big-blue-bus-1438',
    token: 'rd',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-broward-county-transit-3475',
    token: '2y',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-broward-county-transit-3476',
    token: 're',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-broward-county-transit-3524',
    token: 'rf',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-burlington-transit-1417',
    token: '2z',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-burlington-transit-1418',
    token: 'rg',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-burlington-transit-1419',
    token: 'rh',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-busitalia-veneto-busone-3586',
    token: '30',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-butte-regional-transit-b-line-2427',
    token: 'ri',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-butte-regional-transit-b-line-2428',
    token: '31',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-butte-regional-transit-b-line-2429',
    token: 'rj',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-canberra-metro-operations-1423',
    token: '33',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-capital-district-transportation-au-2701',
    token: 'rm',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-capital-metro-1427',
    token: '36',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-capital-metro-1429',
    token: 'rn',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-car-jaune-2459',
    token: '37',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-carris-2058',
    token: '38',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-carris-metropolitana-2028',
    token: '39',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-carris-metropolitana-2029',
    token: 'ro',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-cecil-transit-3080',
    token: '3a',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-champaign-urbana-mass-transit-dist-2887',
    token: 'rr',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-champaign-urbana-mass-transit-dist-2888',
    token: 'rs',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-champaign-urbana-mass-transit-distri-2889',
    token: '3d',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-charleston-area-regional-transportat-1736',
    token: '3e',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-cincinnati-metro-1488',
    token: 'rt',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-cincinnati-metro-1489',
    token: '3f',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-cincinnati-metro-1490',
    token: 'ru',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-city-line-trolley-city-of-kokomo-3431',
    token: '3g',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-clackco-connects-clackamas-county-2742',
    token: 'rv',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-clackco-connects-clackamas-county-2743',
    token: 'rw',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-clackco-connects-clackamas-county-2744',
    token: '3h',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-clovis-transit-2896',
    token: 'rx',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-clovis-transit-2897',
    token: '3i',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-cobblinc-3195',
    token: '3j',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-commerce-municipal-bus-lines-1794',
    token: '3k',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-commerce-municipal-bus-lines-1795',
    token: 'ry',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-community-transit-1448',
    token: '3l',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-community-transit-1449',
    token: 'rz',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-community-transit-1450',
    token: 's0',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-community-transit-1535',
    token: 's1',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-community-transit-1536',
    token: 's2',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-compania-de-transport-public-cluj-2612',
    token: 's3',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-compania-de-transport-public-cluj-na-2614',
    token: '3m',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-compania-de-transport-public-iasi-2117',
    token: 's4',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-compania-de-transport-public-iasi-2118',
    token: '3n',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-connecticut-transit-2422',
    token: '3o',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-connecticut-transit-2423',
    token: 's5',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-cotral-busone-3387',
    token: '3p',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-cotral-busone-3388',
    token: 's6',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-dbus-donostiabus-3066',
    token: '3q',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-des-moines-area-regional-transit-a-1769',
    token: 's7',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-des-moines-area-regional-transit-a-1770',
    token: 's8',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-des-moines-area-regional-transit-aut-1771',
    token: '3r',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-druskininkai-3438',
    token: '3t',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-duluth-transit-1461',
    token: '3u',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-duluth-transit-1463',
    token: 's9',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-durham-region-transit-1466',
    token: '3v',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-durham-region-transit-1467',
    token: 'sa',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-durham-region-transit-1468',
    token: 'sb',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-edmonton-transit-system-1496',
    token: '3w',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-edmonton-transit-system-1497',
    token: 'sc',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-edmonton-transit-system-1498',
    token: 'sd',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-el-paso-transportation-authority-3203',
    token: 'se',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-el-paso-transportation-authority-3204',
    token: '3x',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-elron-3418',
    token: '3y',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-emery-go-round-2226',
    token: 'sf',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-emery-go-round-2227',
    token: '3z',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-empresa-malaguena-de-transportes-emt-2213',
    token: '40',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-empresa-municipal-de-transportes-d-2401',
    token: 'sg',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-empresa-municipal-de-transportes-d-2403',
    token: 'sh',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-empresa-municipal-de-transportes-de-2402',
    token: '41',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-empresa-municipal-de-transportes-de-3102',
    token: '42',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-everett-transit-3073',
    token: 'si',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-everett-transit-3074',
    token: '43',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-flexcom-kommunikacios-kft-3484',
    token: '44',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-foothill-transit-2228',
    token: 'sj',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-foothill-transit-2229',
    token: '45',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-foothill-transit-2230',
    token: 'sk',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-frederick-county-transit-3069',
    token: 'sl',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-frederick-county-transit-3070',
    token: '46',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-go-ahead-1797',
    token: '47',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-grand-river-transit-3447',
    token: '48',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-greater-cleveland-regional-transit-3411',
    token: 'sm',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-greater-cleveland-regional-transit-3413',
    token: 'sn',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-greater-cleveland-regional-transit-a-3410',
    token: '49',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-greater-portland-metro-bus-2645',
    token: '4a',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-gruppo-torinese-trasporti-2696',
    token: '4b',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-gruppo-torinese-trasporti-2705',
    token: 'so',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-gtfs-de-delfi-realtime-data-3101',
    token: '4c',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-gtt-busone-3589',
    token: '4d',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-guelph-transit-2592',
    token: '4e',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-guelph-transit-2593',
    token: 'sp',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-guelph-transit-2594',
    token: 'sq',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-halifax-transit-1605',
    token: 'sr',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-halifax-transit-1606',
    token: 'ss',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-halifax-transit-1607',
    token: '4f',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-hamilton-street-railway-1458',
    token: '4g',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-hamilton-street-railway-1459',
    token: 'st',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-hamilton-street-railway-1460',
    token: 'su',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-helsingin-seudun-liikenne-3227',
    token: 'sv',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-helsingin-seudun-liikenne-3228',
    token: 'sw',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-helsingin-seudun-liikenne-3229',
    token: '4h',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-humboldt-transit-1494',
    token: '4i',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-ile-de-france-mobilites-3471',
    token: '7g',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-ile-de-france-mobilites-3472',
    token: 'vv',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-ilevia-metropole-europeenne-de-lille-1792',
    token: '4j',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-intercity-transit-1537',
    token: '4k',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-intercity-transit-1538',
    token: 'sx',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-intercity-transit-1539',
    token: 'sy',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-italo-busone-3572',
    token: '4l',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-jsp-skopje-3067',
    token: '4m',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-kecskemeti-kisvasut-3449',
    token: '4n',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-king-county-metro-1540',
    token: 'sz',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-king-county-metro-1541',
    token: 't0',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-king-county-metro-1542',
    token: '4o',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-kingston-transit-1433',
    token: '4p',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-kingston-transit-1434',
    token: 't1',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-kingston-transit-1435',
    token: 't2',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-kitsap-transit-2694',
    token: '4q',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-klaipedos-keleivinis-transportas-3440',
    token: '4r',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-knoxville-area-transit-kat-3513',
    token: '4s',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-knoxville-area-transit-kat-3514',
    token: 't3',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-lanka-metro-transit-3489',
    token: '4t',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-lvivavtodor-2376',
    token: '4v',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-madera-county-connection-1757',
    token: '4w',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-marne-bois-bateau-bus-3468',
    token: '4x',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-maryland-transit-administration-1619',
    token: '4y',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-massachusetts-bay-transportation-a-1603',
    token: 't6',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-massachusetts-bay-transportation-a-1604',
    token: 't7',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-massachusetts-bay-transportation-aut-1602',
    token: '4z',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-merced-county-transit-the-bus-1506',
    token: '50',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-merced-county-transit-the-bus-1507',
    token: 't8',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-metro-bilbao-3057',
    token: 't9',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-metro-bilbao-3058',
    token: '51',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-metro-st-louis-1414',
    token: '52',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-metro-st-louis-1415',
    token: 'ta',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-metro-st-louis-1416',
    token: 'tb',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-metro-transit-1610',
    token: '53',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-metro-transit-1681',
    token: 'tc',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-metro-transit-1682',
    token: 'td',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-metro-transit-city-of-madison-2095',
    token: 'te',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-metro-transit-city-of-madison-2096',
    token: 'tf',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-metro-transit-city-of-madison-2097',
    token: '54',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-metrolink-2891',
    token: '55',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-metropolitan-atlanta-rapid-transit-1600',
    token: 'tg',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-metropolitan-atlanta-rapid-transit-a-1601',
    token: '56',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-metropolitan-transit-authority-mta-1624',
    token: '57',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-metropolitan-transit-authority-mta-1625',
    token: 'th',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-metropolitan-transit-authority-mta-1626',
    token: 'ti',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-metropolitan-transit-authority-mta-1628',
    token: 'tj',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-metropolitan-transit-authority-mta-1629',
    token: 'tk',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-middletown-area-transit-2271',
    token: '58',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-milwaukee-county-transit-system-mc-2128',
    token: 'tl',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-milwaukee-county-transit-system-mc-2129',
    token: 'tm',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-milwaukee-county-transit-system-mcts-2130',
    token: '59',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-miway-1611',
    token: 'tn',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-miway-1612',
    token: '5a',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-monroe-county-transportation-autho-3435',
    token: 'to',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-monroe-county-transportation-authori-3436',
    token: '5b',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-montebello-bus-lines-2217',
    token: 'tp',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-montebello-bus-lines-2218',
    token: '5c',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-montebello-bus-lines-2219',
    token: 'tq',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-mountain-line-transit-1980',
    token: '5d',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-mountain-line-transit-1981',
    token: 'tr',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-mountain-line-transit-1982',
    token: 'ts',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-mountain-view-transportation-manag-2109',
    token: 'tt',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-mountain-view-transportation-managem-2110',
    token: '5e',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-nassau-inter-county-express-nice-bus-1623',
    token: '5g',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-ny-waterway-3198',
    token: 'tw',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-ny-waterway-3199',
    token: '5h',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-ny-waterway-3200',
    token: 'tx',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-nyc-ferry-1638',
    token: '5i',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-oslo-region-ruter-1798',
    token: '5j',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-oslo-region-ruter-1799',
    token: 'ty',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-ovapi-1644',
    token: 'tz',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-ovapi-1645',
    token: 'u0',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-ovapi-1646',
    token: '5k',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-pasadena-transit-1655',
    token: '5l',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-pks-w-rzeszowie-s-a-3428',
    token: '5m',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-port-alberni-1405',
    token: '5n',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-port-alberni-1407',
    token: 'u1',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-port-authority-of-allegheny-county-1711',
    token: '5o',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-port-authority-of-allegheny-county-1712',
    token: 'u2',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-port-authority-of-allegheny-county-1713',
    token: 'u3',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-port-authority-of-allegheny-county-1714',
    token: 'u4',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-port-authority-of-allegheny-county-1715',
    token: 'u5',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-port-authority-of-allegheny-county-1716',
    token: 'u6',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-prazska-integrovana-doprava-pid-2388',
    token: 'u7',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-prazska-integrovana-doprava-pid-2391',
    token: '5p',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-prazska-integrovana-doprava-pid-2392',
    token: 'u8',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-regia-transport-electric-chisinau-2344',
    token: 'u9',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-regia-transport-electric-chisinau-i-2342',
    token: '5q',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-regional-transportation-district-r-1676',
    token: 'ua',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-regional-transportation-district-r-1677',
    token: 'ub',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-regional-transportation-district-rtd-1678',
    token: '5r',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-renfe-commuter-trains-cercanias-2833',
    token: 'uc',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-renfe-commuter-trains-cercanias-2834',
    token: 'ud',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-renfe-commuter-trains-cercanias-2835',
    token: '5s',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-reseau-urbain-cap-cotentin-1841',
    token: '5y',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-riverside-transit-agency-1663',
    token: 'ue',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-riverside-transit-agency-1664',
    token: 'uf',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-riverside-transit-agency-1665',
    token: '5t',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-rlv-mobilites-2405',
    token: '5u',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-rogue-valley-transportation-distri-3457',
    token: 'ug',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-rogue-valley-transportation-district-3458',
    token: '5v',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-roma-servizi-per-la-mobilita-1776',
    token: '5w',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-roma-servizi-per-la-mobilita-1777',
    token: 'uh',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-roma-servizi-per-la-mobilita-1778',
    token: 'ui',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-rzeszowski-transport-miejski-3429',
    token: '5x',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-sandy-area-metro-2745',
    token: 'uj',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-sandy-area-metro-2746',
    token: 'uk',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-sandy-area-metro-2747',
    token: '5z',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-santa-cruz-metro-scmtd-1910',
    token: '60',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-santa-cruz-metro-scmtd-1911',
    token: 'ul',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-santa-cruz-metro-scmtd-1912',
    token: 'um',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-seta-modena-busone-3556',
    token: '61',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-seta-piacenza-busone-3562',
    token: '62',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-seta-reggio-emilia-busone-3559',
    token: '63',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-shore-transit-3442',
    token: 'un',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-shore-transit-3443',
    token: '64',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-si-susisiekimo-paslaugos-2382',
    token: 'uz',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-si-susisiekimo-paslaugos-2383',
    token: '6h',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-societe-de-transport-collectif-de-pi-2380',
    token: '65',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-south-bend-public-transportation-c-3076',
    token: 'uo',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-south-bend-public-transportation-cor-3077',
    token: '66',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-south-florida-regional-transportat-3672',
    token: 'up',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-south-florida-regional-transportatio-3674',
    token: '67',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-south-metro-area-regional-transit-2697',
    token: 'uq',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-south-metro-area-regional-transit-sm-2707',
    token: '68',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-southeastern-pennsylvania-transpor-2409',
    token: 'ur',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-southeastern-pennsylvania-transpor-2410',
    token: 'us',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-southeastern-pennsylvania-transpor-3061',
    token: 'ut',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-southeastern-pennsylvania-transpor-3062',
    token: 'uu',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-southeastern-pennsylvania-transporta-3060',
    token: '69',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-spirit-bus-2220',
    token: 'uv',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-spirit-bus-2221',
    token: '6a',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-springfield-mass-transit-district-1780',
    token: 'uw',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-springfield-mass-transit-district-sm-1781',
    token: '6b',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-sta-busone-3574',
    token: 'ux',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-sta-busone-3575',
    token: '6c',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-stanislaus-regional-transit-author-1615',
    token: 'uy',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-stanislaus-regional-transit-authorit-1614',
    token: '6d',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-start-romagna-busone-3578',
    token: '6e',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-staten-island-railway-1637',
    token: '6f',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-stc-societa-trasporti-cerignola-3662',
    token: '6g',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-tep-busone-3553',
    token: '6i',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-tep-parma-3452',
    token: '6j',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-thousand-oaks-transit-1689',
    token: '6k',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-tompkins-consolidated-area-transit-1647',
    token: 'v2',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-tompkins-consolidated-area-transit-1648',
    token: 'v3',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-tompkins-consolidated-area-transit-t-1649',
    token: '6m',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-toronto-transit-commission-ttc-2140',
    token: '6n',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-towson-loop-1785',
    token: 'v4',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-towson-loop-1787',
    token: '6o',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-tpl-fvg-busone-3568',
    token: '6p',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-transbus-buzau-2112',
    token: 'v5',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-transbus-buzau-2113',
    token: '6q',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-transit-authority-of-river-city-ta-2663',
    token: 'v6',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-transit-authority-of-river-city-ta-2664',
    token: 'v7',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-transit-authority-of-river-city-tarc-2665',
    token: '6r',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-translink-south-east-queensland-tr-1699',
    token: 'v8',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-translink-south-east-queensland-tr-1701',
    token: 'v9',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-translink-south-east-queensland-tran-1700',
    token: '6s',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-translink-sunbus-cairns-1702',
    token: 'va',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-translink-sunbus-cairns-1703',
    token: 'vb',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-translink-sunbus-cairns-1704',
    token: '6t',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-transports-bordeaux-metropole-tbm-2623',
    token: 'vc',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-transports-bordeaux-metropole-tbm-2624',
    token: 'vd',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-transports-bordeaux-metropole-tbm-2625',
    token: '6u',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-trenitalia-busone-3570',
    token: '6v',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-trentino-trasporti-busone-3583',
    token: '6w',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-trolleybus-transport-pleven-2120',
    token: '6x',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-university-of-georgia-2617',
    token: 've',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-university-of-georgia-2619',
    token: '6y',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-university-of-minnesota-3527',
    token: 'vf',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-university-of-minnesota-3528',
    token: '6z',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-urban-mobility-center-sofia-traffi-2849',
    token: 'vg',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-urban-mobility-center-sofia-traffi-2850',
    token: 'vh',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-urban-mobility-center-sofia-traffic-2847',
    token: '70',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-valley-metro-1720',
    token: 'vi',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-valley-metro-1721',
    token: 'vj',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-valley-metro-1722',
    token: '71',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-valley-regional-transit-2452',
    token: 'vk',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-valley-regional-transit-2453',
    token: 'vl',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-valley-regional-transit-2454',
    token: '72',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-verkehrsverbund-berlin-brandenburg-v-2378',
    token: '73',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-verkehrsverbund-rhein-neckar-3531',
    token: '74',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-via-mobility-2397',
    token: 'vm',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-via-mobility-2398',
    token: '75',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-votran-1740',
    token: '76',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-vy-buss-se-1801',
    token: '77',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-vy-express-1803',
    token: '78',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-washington-park-shuttle-1745',
    token: '79',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-west-hollywood-3656',
    token: '7a',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-york-region-transit-1749',
    token: 'vn',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-york-region-transit-1750',
    token: '7b',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-zarzad-drog-i-transportu-miejskieg-1966',
    token: 'vo',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-zarzad-drog-i-transportu-miejskieg-1967',
    token: 'vp',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-zarzad-drog-i-transportu-miejskiego-1968',
    token: '7c',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-zarzad-transportu-miejskiego-pozna-2334',
    token: 'vq',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-zarzad-transportu-miejskiego-poznan-2335',
    token: '7d',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-zarzad-transportu-publicznego-w-kr-2339',
    token: 'vr',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-zarzad-transportu-publicznego-w-kr-2600',
    token: 'vs',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-zarzad-transportu-publicznego-w-kr-2601',
    token: 'vt',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'gtfsrt-zarzad-transportu-publicznego-w-krak-2340',
    token: '7e',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'hko-warning',
    token: '0c',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'hubeau-hydrometrie',
    token: '0d',
    disposition: 'enabled-only',
  }),
  Object.freeze({ id: 'imgw-hydro', token: '0e', disposition: 'enabled-only' }),
  Object.freeze({ id: 'inpe-deter', token: '0f', disposition: 'enabled-only' }),
  Object.freeze({ id: 'irail', token: '0g', disposition: 'enabled-only' }),
  Object.freeze({ id: 'jma-amedas', token: '0h', disposition: 'enabled-only' }),
  Object.freeze({ id: 'jma-quake', token: '0i', disposition: 'enabled-only' }),
  Object.freeze({
    id: 'jma-warning',
    token: '0j',
    disposition: 'enabled-only',
  }),
  Object.freeze({ id: 'local-dams', token: 'q', disposition: 'enabled-only' }),
  Object.freeze({
    id: 'local-datacenters',
    token: 'd',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'local-firms',
    token: 'w',
    disposition: 'enabled+options',
    optionOwner: 'local-firms',
  }),
  Object.freeze({
    id: 'madrid-traffic',
    token: '0k',
    disposition: 'enabled-only',
  }),
  Object.freeze({ id: 'meteoalarm', token: '0l', disposition: 'enabled-only' }),
  Object.freeze({
    id: 'military',
    token: 'm',
    disposition: 'enabled+mirrored-options',
    optionOwner: 'flights',
  }),
  Object.freeze({
    id: 'military-awareness',
    token: 'g',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'military-installations',
    token: 'i',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'ndw-road-traffic',
    token: '0m',
    disposition: 'enabled-only',
  }),
  Object.freeze({ id: 'news', token: '00', disposition: 'enabled-only' }),
  Object.freeze({
    id: 'nifc-wildfires',
    token: '0n',
    disposition: 'enabled-only',
  }),
  Object.freeze({ id: 'nina-bbk', token: '0o', disposition: 'enabled-only' }),
  Object.freeze({
    id: 'noaa-swpc-l1',
    token: '0p',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'paris-bike-counters',
    token: '0q',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'pegelonline',
    token: '0r',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'ptwc-tsunami',
    token: '0s',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'radio',
    token: 'r',
    disposition: 'enabled+options',
    optionOwner: 'radio',
  }),
  Object.freeze({
    id: 'rail',
    token: '02',
    disposition: 'enabled+options',
    optionOwner: 'rail',
  }),
  Object.freeze({
    id: 'recent-imagery',
    token: '1',
    disposition: 'enabled+options',
    optionOwner: 'recent-imagery',
  }),
  Object.freeze({
    id: 'rocket-launches',
    token: 'x',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 's2-ghostmaps',
    token: '5',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'satellites',
    token: 's',
    disposition: 'enabled+options',
    optionOwner: 'satellites',
  }),
  Object.freeze({ id: 'sea-marks', token: '6', disposition: 'enabled-only' }),
  Object.freeze({
    id: 'seattle-fire911',
    token: '0t',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'sensor-community',
    token: '0u',
    disposition: 'enabled-only',
  }),
  Object.freeze({ id: 'shipwrecks', token: '01', disposition: 'enabled-only' }),
  Object.freeze({
    id: 'singapore-nea',
    token: '0v',
    disposition: 'enabled-only',
  }),
  Object.freeze({ id: 'ski-pistes', token: '7', disposition: 'enabled-only' }),
  Object.freeze({ id: 'smhi-obs', token: '0w', disposition: 'enabled-only' }),
  Object.freeze({
    id: 'sncf-gtfsrt',
    token: '0x',
    disposition: 'enabled-only',
  }),
  Object.freeze({ id: 'snotel', token: '0y', disposition: 'enabled-only' }),
  Object.freeze({
    id: 'street-level',
    token: '0',
    disposition: 'enabled+options',
    optionOwner: 'street-level',
  }),
  Object.freeze({
    id: 'telegeography-submarine-cables',
    token: 'u',
    disposition: 'enabled-only',
  }),
  Object.freeze({ id: 'tfl-cycles', token: '0z', disposition: 'enabled-only' }),
  Object.freeze({ id: 'tfl-road', token: '10', disposition: 'enabled-only' }),
  Object.freeze({
    id: 'tisseo-gtfsrt',
    token: '11',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'traffic',
    token: 't',
    disposition: 'enabled+options',
    optionOwner: 'traffic',
  }),
  Object.freeze({ id: 'transit', token: 'j', disposition: 'enabled-only' }),
  Object.freeze({
    id: 'uk-ea-flood',
    token: '12',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'usgs-geomag',
    token: '13',
    disposition: 'enabled-only',
  }),
  Object.freeze({ id: 'vatsim', token: '14', disposition: 'enabled-only' }),
  Object.freeze({
    id: 'waterinfo-vmm',
    token: '15',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'weather-cyclones',
    token: 'y',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'weather-lightning',
    token: 'l',
    disposition: 'enabled+options',
    optionOwner: 'weather-lightning',
  }),
  Object.freeze({
    id: 'weather-radar',
    token: 'v',
    disposition: 'enabled+options',
    optionOwner: 'weather-radar',
  }),
  Object.freeze({
    id: 'weather-satellite',
    token: 'o',
    disposition: 'enabled+options',
    optionOwner: 'weather-satellite',
  }),
  Object.freeze({
    id: 'wikimedia-eventstreams',
    token: '16',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'wildlife-sightings',
    token: '9',
    disposition: 'enabled+options',
    optionOwner: 'wildlife-sightings',
  }),
  Object.freeze({
    id: 'wind',
    token: 'k',
    disposition: 'enabled+options',
    optionOwner: 'wind',
  }),
  Object.freeze({
    id: 'wis2-meteofrance',
    token: '17',
    disposition: 'enabled-only',
  }),
  Object.freeze({ id: 'wis2-noaa', token: '18', disposition: 'enabled-only' }),
]);

export const REGISTERED_LAYER_IDS = Object.freeze(
  LAYER_STATE_REGISTRY.map((entry) => entry.id),
);

/**
 * The permanent number of a token: one character is its index in the base-36
 * alphabet, two characters extend it by 36 (36…1331) and three by 1332
 * (1332…46655). Numbers never move, so a published token keeps its meaning
 * however long the registry grows.
 */
export function layerTokenNumber(token) {
  if (typeof token !== 'string' || !token) return -1;
  let number = 0;
  for (const character of token) {
    const digit = LAYER_STATE_TOKEN_ALPHABET.indexOf(character);
    if (digit < 0) return -1;
    number = number * LAYER_STATE_TOKEN_ALPHABET.length + digit;
  }
  const base = LAYER_STATE_TOKEN_ALPHABET.length;
  if (token.length === 1) return number;
  if (token.length === 2) return base + number;
  if (token.length === 3) return base + base * base + number;
  return -1;
}

/** The token for a permanent number, or null outside the three widths. */
export function layerTokenFromNumber(number) {
  const base = LAYER_STATE_TOKEN_ALPHABET.length;
  const digits = (value, width) => {
    let out = '';
    for (let index = width - 1; index >= 0; index -= 1) {
      out +=
        LAYER_STATE_TOKEN_ALPHABET[Math.floor(value / base ** index) % base];
    }
    return out;
  };
  if (!Number.isInteger(number) || number < 0) return null;
  if (number < base) return LAYER_STATE_TOKEN_ALPHABET[number];
  if (number < base + base * base) return digits(number - base, 2);
  if (number < base + base * base + base ** 3)
    return digits(number - base - base * base, 3);
  return null;
}

/**
 * Consume unreserved digits, then the two-character base-36 space, then the
 * three-character one: 46 692 layer tokens before the namespace is exhausted.
 */
export function nextLayerStateToken(
  reservations = LAYER_STATE_TOKEN_RESERVATIONS,
) {
  const occupied = new Set(Object.values(reservations || {}));
  for (const digit of '0123456789') {
    if (!occupied.has(digit)) return digit;
  }
  const widths = [2, 3];
  for (const width of widths) {
    if (width === 2) {
      for (const first of LAYER_STATE_TOKEN_ALPHABET) {
        for (const second of LAYER_STATE_TOKEN_ALPHABET) {
          const candidate = `${first}${second}`;
          if (!occupied.has(candidate)) return candidate;
        }
      }
      continue;
    }
    for (const first of LAYER_STATE_TOKEN_ALPHABET) {
      for (const second of LAYER_STATE_TOKEN_ALPHABET) {
        for (const third of LAYER_STATE_TOKEN_ALPHABET) {
          const candidate = `${first}${second}${third}`;
          if (!occupied.has(candidate)) return candidate;
        }
      }
    }
  }
  throw new Error('Layer-state token namespace exhausted');
}

function allocationRank(token) {
  const number = layerTokenNumber(token);
  return number < 0 ? Infinity : number;
}

/** Check a proposed ledger against the published merge-time base. */
export function validateLayerStateAllocations(
  baseReservations,
  reservations = LAYER_STATE_TOKEN_RESERVATIONS,
) {
  if (!baseReservations || typeof baseReservations !== 'object') {
    throw new Error('Base layer-state token reservations are required');
  }
  for (const [id, token] of Object.entries(baseReservations)) {
    if (reservations[id] !== token) {
      throw new Error(`Published layer-state token changed or removed: ${id}`);
    }
  }
  const newlyReserved = Object.entries(reservations)
    .filter(([id]) => !Object.hasOwn(baseReservations, id))
    .sort((left, right) => allocationRank(left[1]) - allocationRank(right[1]));
  const occupied = { ...baseReservations };
  for (const [id, token] of newlyReserved) {
    const expected = nextLayerStateToken(occupied);
    if (token !== expected) {
      throw new Error(
        `Layer-state token for ${id} must be the next free token ${expected}`,
      );
    }
    occupied[id] = token;
  }
  return true;
}

export const REGISTRY_BY_ID = new Map(
  LAYER_STATE_REGISTRY.map((entry) => [entry.id, entry]),
);
const REGISTRY_BY_TOKEN = new Map(
  LAYER_STATE_REGISTRY.map((entry) => [entry.token, entry]),
);
const OPTION_OWNER_IDS = Object.freeze([
  ...new Set(
    LAYER_STATE_REGISTRY.map((entry) => entry.optionOwner).filter(Boolean),
  ),
]);

export function optionSpecs(ownerId) {
  return OPTION_GROUPS[ownerId] || [];
}

function defaultsForOwner(ownerId) {
  return Object.fromEntries(
    optionSpecs(ownerId).map((spec) => [spec.key, spec.defaultValue]),
  );
}

function normalizeOwnerOptions(ownerId, candidate = {}) {
  const input = candidate && typeof candidate === 'object' ? candidate : {};
  const normalized = {};
  for (const spec of optionSpecs(ownerId)) {
    const value = Object.hasOwn(input, spec.key)
      ? spec.normalize(input[spec.key])
      : null;
    normalized[spec.key] = value === null ? spec.defaultValue : value;
  }
  return normalized;
}

/** Return whether an event origin represents durable direct intent. */
export function isExplicitLayerStateOrigin(origin) {
  return origin === 'user' || origin === 'voice' || origin === 'tool';
}

/** Validate the static registry itself before it is used to seal a manager. */
export function validateLayerStateRegistry(
  registry = LAYER_STATE_REGISTRY,
  reservations = LAYER_STATE_TOKEN_RESERVATIONS,
) {
  if (!Array.isArray(registry) || registry.length === 0) {
    throw new Error('Layer-state registry must be a non-empty array');
  }
  if (
    !reservations ||
    typeof reservations !== 'object' ||
    Array.isArray(reservations)
  ) {
    throw new Error('Layer-state token reservations must be an object');
  }
  const reservedIdsByToken = new Map();
  for (const [id, token] of Object.entries(reservations)) {
    if (!/^[a-z0-9-]+$/.test(id) || !LAYER_STATE_TOKEN_PATTERN.test(token)) {
      throw new Error(`Invalid layer-state token reservation: ${id}`);
    }
    if (
      (Object.hasOwn(LEGACY_LAYER_STATE_TOKENS, id) &&
        token !== LEGACY_LAYER_STATE_TOKENS[id]) ||
      (token.length === 1 &&
        !NEW_SINGLE_CHARACTER_TOKEN_PATTERN.test(token) &&
        LEGACY_LAYER_STATE_TOKENS[id] !== token)
    ) {
      throw new Error(`Legacy layer-state token is immutable: ${id}`);
    }
    if (reservedIdsByToken.has(token)) {
      throw new Error(`Duplicate layer-state token reservation: ${token}`);
    }
    reservedIdsByToken.set(token, id);
  }
  const ids = new Set();
  const tokens = new Set();
  for (const entry of registry) {
    if (!entry || typeof entry.id !== 'string' || !entry.id)
      throw new Error('Layer-state entry missing id');
    if (!/^[a-z0-9-]+$/.test(entry.id))
      throw new Error(`Invalid layer-state id: ${entry.id}`);
    if (ids.has(entry.id))
      throw new Error(`Duplicate layer-state id: ${entry.id}`);
    ids.add(entry.id);
    if (!LAYER_STATE_TOKEN_PATTERN.test(entry.token || ''))
      throw new Error(`Invalid layer-state token: ${entry.id}`);
    if (reservations[entry.id] !== entry.token) {
      throw new Error(`Unreserved layer-state token: ${entry.id}`);
    }
    if (reservedIdsByToken.get(entry.token) !== entry.id) {
      throw new Error(`Layer-state token reservation mismatch: ${entry.token}`);
    }
    if (tokens.has(entry.token))
      throw new Error(`Duplicate layer-state token: ${entry.token}`);
    tokens.add(entry.token);
    if (!VALID_DISPOSITIONS.has(entry.disposition)) {
      throw new Error(`Invalid layer-state disposition: ${entry.id}`);
    }
    if (entry.disposition !== 'enabled-only') {
      if (!entry.optionOwner || optionSpecs(entry.optionOwner).length === 0) {
        throw new Error(`Layer-state option owner missing: ${entry.id}`);
      }
    } else if (entry.optionOwner) {
      throw new Error(`Enabled-only layer cannot own options: ${entry.id}`);
    }
  }
  return true;
}

validateLayerStateRegistry();

/** Produce the complete durable default state. */
export function createDefaultLayerState() {
  return {
    version: LAYER_STATE_VERSION,
    enabledLayerIds: [],
    options: Object.fromEntries(
      OPTION_OWNER_IDS.map((ownerId) => [ownerId, defaultsForOwner(ownerId)]),
    ),
  };
}

/** Sanitize and canonicalize an externally supplied layer-state object. */
export function normalizeLayerState(candidate) {
  const input = candidate && typeof candidate === 'object' ? candidate : {};
  const requestedEnabled = new Set(
    Array.isArray(input.enabledLayerIds)
      ? input.enabledLayerIds.map(String)
      : [],
  );
  const enabledLayerIds = REGISTERED_LAYER_IDS.filter((id) =>
    requestedEnabled.has(id),
  );
  const enabled = new Set(enabledLayerIds);
  const options = Object.fromEntries(
    OPTION_OWNER_IDS.map((ownerId) => [
      ownerId,
      normalizeOwnerOptions(ownerId, input.options?.[ownerId]),
    ]),
  );
  // A selected entity cannot outlive an explicitly disabled owner layer.
  // Keeping these IDs would resurrect tracking when that layer is enabled
  // later, even though OFF was newer explicit intent.
  if (!enabled.has('flights')) options.flights.selectedFlightsTrackingId = null;
  if (!enabled.has('military'))
    options.flights.selectedMilitaryTrackingId = null;
  if (!enabled.has('satellites'))
    options.satellites.selectedSatTrackingId = null;
  // The codec has no cross-family recency field, so multiple tracking IDs are
  // ambiguous rather than an ordered handoff. Fail closed instead of letting
  // asynchronous feed arrival decide which tracker and camera owner wins.
  const trackingSelectionCount = [
    options.flights.selectedFlightsTrackingId,
    options.flights.selectedMilitaryTrackingId,
    options.satellites.selectedSatTrackingId,
  ].filter((value) => value !== null).length;
  if (trackingSelectionCount > 1) {
    options.flights.selectedFlightsTrackingId = null;
    options.flights.selectedMilitaryTrackingId = null;
    options.satellites.selectedSatTrackingId = null;
  }
  return {
    version: LAYER_STATE_VERSION,
    enabledLayerIds,
    options,
  };
}

export function cloneLayerState(state) {
  const normalized = normalizeLayerState(state);
  return {
    ...normalized,
    enabledLayerIds: [...normalized.enabledLayerIds],
    options: Object.fromEntries(
      Object.entries(normalized.options).map(([id, options]) => [
        id,
        { ...options },
      ]),
    ),
  };
}

/** Append the compact v2 layer fields to an existing URLSearchParams object. */
export function encodeLayerStateParams(params, state) {
  const normalized = normalizeLayerState(state);
  const enabled = new Set(normalized.enabledLayerIds);
  // Consecutive token numbers collapse into a `first-last` run: a link that
  // enables thousands of layers stays a few hundred characters. Single tokens
  // keep their published one-per-layer spelling, so older decoders still read
  // a link whose runs they do not understand as long as it has none.
  const numbers = LAYER_STATE_REGISTRY.filter((entry) => enabled.has(entry.id))
    .map((entry) => layerTokenNumber(entry.token))
    .filter((number) => number >= 0)
    .sort((left, right) => left - right);
  const members = [];
  let index = 0;
  while (index < numbers.length) {
    let end = index;
    while (end + 1 < numbers.length && numbers[end + 1] === numbers[end] + 1) {
      end += 1;
    }
    const run = end - index + 1;
    const first = layerTokenFromNumber(numbers[index]);
    if (run >= 3)
      members.push(`${first}-${layerTokenFromNumber(numbers[end])}`);
    else
      for (let step = index; step <= end; step += 1)
        members.push(layerTokenFromNumber(numbers[step]));
    index = end + 1;
  }
  params.set('l', members.join('.'));
  const encodedOptions = [];
  for (const ownerId of OPTION_OWNER_IDS) {
    const ownerEntry = REGISTRY_BY_ID.get(ownerId);
    const ownerOptions = normalized.options[ownerId];
    for (const spec of optionSpecs(ownerId)) {
      // Omit against what an ABSENT token means to a DECODER, not against the
      // current default — those are the same thing for every option whose
      // default never moved, and deliberately different for one whose did.
      if (ownerOptions[spec.key] === absentTokenValue(spec)) continue;
      encodedOptions.push(
        `${ownerEntry.token}.${spec.token}.${spec.encode(ownerOptions[spec.key])}`,
      );
    }
  }
  if (encodedOptions.length) params.set('lo', encodedOptions.join('_'));
  else params.delete('lo');
  return params;
}

/** Decode v2 fields. Null means that the layer payload is absent. */
export function decodeLayerStateParams(params) {
  const layerFields = params.getAll('l');
  if (
    params.get('v') !== String(LAYER_STATE_VERSION) ||
    layerFields.length !== 1
  )
    return null;
  const rawLayers = layerFields[0];
  const rawOptionsField = String(params.get('lo') || '');
  // Fail closed on an oversized payload rather than decoding a truncated one.
  if (rawLayers.length > MAX_ENABLED_LAYERS_CHARS) return null;
  if (rawOptionsField.length > MAX_LAYER_OPTIONS_CHARS) return null;
  // `first-last` runs are the compact spelling; a plain token is unchanged.
  const members = rawLayers ? rawLayers.split('.') : [];
  const layerTokens = [];
  for (const member of members) {
    if (!member.includes('-')) {
      layerTokens.push(member);
      continue;
    }
    const [first, last, ...extra] = member.split('-');
    if (extra.length || !first || !last) return null;
    const start = layerTokenNumber(first);
    const stop = layerTokenNumber(last);
    if (start < 0 || stop < start) return null;
    if (stop - start + 1 > LAYER_STATE_REGISTRY.length) return null;
    for (let number = start; number <= stop; number += 1) {
      const token = layerTokenFromNumber(number);
      if (!token) return null;
      layerTokens.push(token);
    }
  }
  // `l=` is the one valid explicit-empty representation. Reject repeated
  // fields, empty members, duplicate members, or unknown members; silently
  // removing one would turn a malformed share into a different state.
  if (
    layerTokens.some((token) => !token || !REGISTRY_BY_TOKEN.has(token)) ||
    new Set(layerTokens).size !== layerTokens.length
  )
    return null;
  const enabledLayerIds = layerTokens.map(
    (token) => REGISTRY_BY_TOKEN.get(token).id,
  );
  const rawOptions = {};
  for (const assignment of rawOptionsField.split('_')) {
    if (!assignment) continue;
    const [layerToken, optionToken, encodedValue, ...extra] =
      assignment.split('.');
    if (extra.length) continue;
    const entry = REGISTRY_BY_TOKEN.get(layerToken);
    const ownerId = entry?.optionOwner || null;
    if (!ownerId) continue;
    const spec = optionSpecs(ownerId).find(
      (candidate) => candidate.token === optionToken,
    );
    if (!spec) continue;
    const decoded = spec.decode(encodedValue);
    if (decoded === null) continue;
    if (!rawOptions[ownerId]) rawOptions[ownerId] = {};
    rawOptions[ownerId][spec.key] = decoded;
  }
  // Fill every token the link did NOT carry with its absent-meaning before
  // normalization, which would otherwise substitute the CURRENT default. For all
  // but one option those are identical and this is a no-op; for `models3d` it is
  // the whole point — an omitted `e` is a v2 author saying OFF, not a v2 author
  // saying "whatever the default happens to be today". See `absentTokenValue`.
  for (const ownerId of OPTION_OWNER_IDS) {
    for (const spec of optionSpecs(ownerId)) {
      if (rawOptions[ownerId] && Object.hasOwn(rawOptions[ownerId], spec.key))
        continue;
      if (!rawOptions[ownerId]) rawOptions[ownerId] = {};
      rawOptions[ownerId][spec.key] = absentTokenValue(spec);
    }
  }
  return normalizeLayerState({ enabledLayerIds, options: rawOptions });
}

/** Options with share-link-only values reset to their defaults. */
function withoutShareOnlyOptions(options) {
  const out = {};
  for (const ownerId of OPTION_OWNER_IDS) {
    out[ownerId] = { ...(options?.[ownerId] || {}) };
    for (const spec of optionSpecs(ownerId)) {
      if (spec.shareOnly) out[ownerId][spec.key] = spec.defaultValue;
    }
  }
  return out;
}

/**
 * Stable local-storage representation (full IDs for debuggability), with
 * share-link-only options at their defaults.
 */
export function serializeStoredLayerState(state) {
  const normalized = normalizeLayerState(state);
  return JSON.stringify({
    v: LAYER_STATE_VERSION,
    l: normalized.enabledLayerIds,
    o: withoutShareOnlyOptions(normalized.options),
  });
}

export function parseStoredLayerState(raw) {
  if (typeof raw !== 'string' || !raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed?.v !== LAYER_STATE_VERSION || !Array.isArray(parsed.l))
      return null;
    return normalizeLayerState({
      enabledLayerIds: parsed.l,
      options: withoutShareOnlyOptions(parsed.o),
    });
  } catch {
    return null;
  }
}

/** Return sanitized options to apply to one registered module. */
export function layerOptionsForRestore(state, layerId) {
  const entry = REGISTRY_BY_ID.get(layerId);
  if (!entry?.optionOwner) return null;
  return { ...normalizeLayerState(state).options[entry.optionOwner] };
}
