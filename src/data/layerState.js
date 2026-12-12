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
 * Per-layer representation and its heat measure, carried by the layer state and
 * by share links. The measure is a snapshot field name (`cloud_cover`,
 * `stan_wody`…), so the grammar stays a lowercase snake_case identifier: it is
 * spellable inside a link, and a free-form string can never enter the state.
 * A key this source does not publish falls back to the density in the layer
 * itself; the state simply refuses to carry a key no field could have produced.
 */
export const HEAT_MEASURE_PARAM = 'lm';
// Second field of a bivariate crossing, in its own field so links written
// before the crossing existed keep decoding exactly as they did (no `lmb` =
// mono-measure) and older readers can ignore an unknown parameter.
export const HEAT_MEASURE_B_PARAM = 'lmb';
export const HEAT_MEASURE_KEY_GRAMMAR = /^[a-z][a-z0-9_]{0,31}$/;
const MAX_LAYER_DISPLAY_CHARS = 2_048;
const LAYER_DISPLAY_MODE_TO_SHARE = Object.freeze({ points: 'p', heat: 'h' });
const SHARE_MODE_TO_LAYER_DISPLAY = Object.freeze({ p: 'points', h: 'heat' });

/** Canonical measure key, or '' when the value could not name a field. */
export function normalizeHeatMeasureKey(value) {
  if (typeof value !== 'string') return '';
  const key = value.trim();
  return HEAT_MEASURE_KEY_GRAMMAR.test(key) ? key : '';
}

/** Only `heat` draws a measure; anything else is the plain point map. */
export function normalizeLayerDisplayMode(value) {
  return value === 'heat' ? 'heat' : 'points';
}

function normalizeLayerDisplayState(candidate) {
  const input = candidate && typeof candidate === 'object' ? candidate : {};
  const display = {};
  for (const id of REGISTERED_LAYER_IDS) {
    const raw = input[id];
    if (!raw || typeof raw !== 'object') continue;
    const mode = normalizeLayerDisplayMode(raw.mode);
    const measure = normalizeHeatMeasureKey(raw.measure);
    const requestedB = normalizeHeatMeasureKey(raw.measureB);
    // A crossing needs two distinct, spellable fields in heat mode. Anything
    // else is the single-measure default, never a half state.
    const measureB =
      mode === 'heat' && measure && requestedB && requestedB !== measure
        ? requestedB
        : '';
    // Points with no measure is the default: carrying it would only grow every
    // link and every stored state without describing anything.
    if (mode === 'points' && !measure) continue;
    display[id] = measureB ? { mode, measure, measureB } : { mode, measure };
  }
  return display;
}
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
      ['none', 'speed', 'temperature', 'pressure', 'clouds'],
      { none: 'n', speed: 's', temperature: 't', pressure: 'p', clouds: 'c' },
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
/**
 * Tokens of the per-operator feeds folded into the four world layers.
 *
 * The panels used to carry 672 GBFS systems and 424 GTFS-RT feeds as separate
 * layers, so links and stored state published before the merge name them one by
 * one. Those tokens are retired — never reallocated — but still resolve here to
 * the world layer that now carries their data, so an old link opens the merged
 * layer instead of nothing.
 */
export const RETIRED_LAYER_STATE_TOKENS = Object.freeze({
  '0a': 'live-transit-alerts',
  '0x': 'live-transit-alerts',
  11: 'live-transit-alerts',
  19: 'live-transit-vehicles',
  '1a': 'live-transit-vehicles',
  '1b': 'live-transit-vehicles',
  '1c': 'live-transit-vehicles',
  '1d': 'live-transit-vehicles',
  '1e': 'live-transit-vehicles',
  '1f': 'live-transit-vehicles',
  '1g': 'live-transit-vehicles',
  '1h': 'live-transit-vehicles',
  '1i': 'live-transit-vehicles',
  '1j': 'live-transit-vehicles',
  '1k': 'live-transit-vehicles',
  '1l': 'live-transit-vehicles',
  '1m': 'live-transit-vehicles',
  '1n': 'live-transit-vehicles',
  '1o': 'live-transit-vehicles',
  '1p': 'live-transit-vehicles',
  '1q': 'live-transit-vehicles',
  '1r': 'live-transit-vehicles',
  '1s': 'live-transit-vehicles',
  '1t': 'live-transit-vehicles',
  '1u': 'live-transit-vehicles',
  '1v': 'live-transit-vehicles',
  '1w': 'live-transit-vehicles',
  '1x': 'live-transit-vehicles',
  '1y': 'live-transit-vehicles',
  '1z': 'live-transit-vehicles',
  20: 'live-transit-vehicles',
  21: 'live-transit-vehicles',
  22: 'live-transit-vehicles',
  23: 'live-transit-vehicles',
  24: 'live-transit-vehicles',
  25: 'live-transit-vehicles',
  26: 'live-transit-vehicles',
  27: 'live-transit-vehicles',
  28: 'live-transit-vehicles',
  29: 'live-transit-vehicles',
  '2a': 'live-transit-vehicles',
  '2b': 'live-transit-vehicles',
  '2c': 'live-transit-vehicles',
  '2d': 'live-transit-vehicles',
  '2e': 'live-transit-vehicles',
  '2f': 'live-transit-vehicles',
  '2g': 'live-transit-vehicles',
  '2h': 'live-transit-vehicles',
  '2i': 'live-transit-vehicles',
  '2j': 'live-transit-vehicles',
  '2k': 'live-transit-vehicles',
  '2l': 'live-transit-vehicles',
  '2m': 'live-transit-vehicles',
  '2n': 'live-transit-vehicles',
  '2o': 'live-transit-vehicles',
  '2p': 'live-transit-vehicles',
  '2q': 'live-transit-vehicles',
  '2r': 'live-transit-vehicles',
  '2s': 'live-transit-vehicles',
  '2t': 'live-transit-vehicles',
  '2u': 'live-transit-vehicles',
  '2v': 'live-transit-vehicles',
  '2w': 'live-transit-alerts',
  '2x': 'live-transit-vehicles',
  '2y': 'live-transit-vehicles',
  '2z': 'live-transit-vehicles',
  30: 'live-transit-vehicles',
  31: 'live-transit-vehicles',
  32: 'live-bikeshare-stations',
  33: 'live-transit-vehicles',
  34: 'live-bikeshare-stations',
  35: 'live-bikeshare-stations',
  36: 'live-transit-vehicles',
  37: 'live-transit-vehicles',
  38: 'live-transit-vehicles',
  39: 'live-transit-vehicles',
  '3a': 'live-transit-vehicles',
  '3b': 'live-bikeshare-stations',
  '3c': 'live-bikeshare-stations',
  '3d': 'live-transit-vehicles',
  '3e': 'live-transit-alerts',
  '3f': 'live-transit-vehicles',
  '3g': 'live-transit-vehicles',
  '3h': 'live-transit-vehicles',
  '3i': 'live-transit-vehicles',
  '3j': 'live-transit-vehicles',
  '3k': 'live-transit-vehicles',
  '3l': 'live-transit-vehicles',
  '3m': 'live-transit-vehicles',
  '3n': 'live-transit-vehicles',
  '3o': 'live-transit-vehicles',
  '3p': 'live-transit-vehicles',
  '3q': 'live-transit-vehicles',
  '3r': 'live-transit-vehicles',
  '3s': 'live-bikeshare-stations',
  '3t': 'live-transit-delays',
  '3u': 'live-transit-vehicles',
  '3v': 'live-transit-vehicles',
  '3w': 'live-transit-vehicles',
  '3x': 'live-transit-vehicles',
  '3y': 'live-transit-vehicles',
  '3z': 'live-transit-vehicles',
  40: 'live-transit-vehicles',
  41: 'live-transit-vehicles',
  42: 'live-transit-alerts',
  43: 'live-transit-vehicles',
  44: 'live-transit-vehicles',
  45: 'live-transit-vehicles',
  46: 'live-transit-vehicles',
  47: 'live-transit-vehicles',
  48: 'live-transit-alerts',
  49: 'live-transit-vehicles',
  '4a': 'live-transit-vehicles',
  '4b': 'live-transit-vehicles',
  '4c': 'live-transit-delays',
  '4d': 'live-transit-vehicles',
  '4e': 'live-transit-vehicles',
  '4f': 'live-transit-vehicles',
  '4g': 'live-transit-vehicles',
  '4h': 'live-transit-vehicles',
  '4i': 'live-transit-alerts',
  '4j': 'live-transit-delays',
  '4k': 'live-transit-vehicles',
  '4l': 'live-transit-delays',
  '4m': 'live-transit-delays',
  '4n': 'live-transit-vehicles',
  '4o': 'live-transit-vehicles',
  '4p': 'live-transit-vehicles',
  '4q': 'live-transit-alerts',
  '4r': 'live-transit-delays',
  '4s': 'live-transit-vehicles',
  '4t': 'live-transit-vehicles',
  '4u': 'live-bikeshare-stations',
  '4v': 'live-transit-vehicles',
  '4w': 'live-transit-alerts',
  '4x': 'live-transit-vehicles',
  '4y': 'live-transit-vehicles',
  '4z': 'live-transit-vehicles',
  50: 'live-transit-vehicles',
  51: 'live-transit-vehicles',
  52: 'live-transit-vehicles',
  53: 'live-transit-vehicles',
  54: 'live-transit-vehicles',
  55: 'live-transit-alerts',
  56: 'live-transit-vehicles',
  57: 'live-transit-vehicles',
  58: 'live-transit-vehicles',
  59: 'live-transit-vehicles',
  '5a': 'live-transit-vehicles',
  '5b': 'live-transit-vehicles',
  '5c': 'live-transit-vehicles',
  '5d': 'live-transit-vehicles',
  '5e': 'live-transit-vehicles',
  '5f': 'live-bikeshare-stations',
  '5g': 'live-transit-alerts',
  '5h': 'live-transit-vehicles',
  '5i': 'live-transit-delays',
  '5j': 'live-transit-delays',
  '5k': 'live-transit-vehicles',
  '5l': 'live-transit-delays',
  '5m': 'live-transit-vehicles',
  '5n': 'live-transit-vehicles',
  '5o': 'live-transit-vehicles',
  '5p': 'live-transit-vehicles',
  '5q': 'live-transit-vehicles',
  '5r': 'live-transit-vehicles',
  '5s': 'live-transit-vehicles',
  '5t': 'live-transit-vehicles',
  '5u': 'live-transit-vehicles',
  '5v': 'live-transit-vehicles',
  '5w': 'live-transit-vehicles',
  '5x': 'live-transit-vehicles',
  '5y': 'live-transit-vehicles',
  '5z': 'live-transit-vehicles',
  60: 'live-transit-vehicles',
  61: 'live-transit-vehicles',
  62: 'live-transit-vehicles',
  63: 'live-transit-vehicles',
  64: 'live-transit-vehicles',
  65: 'live-transit-vehicles',
  66: 'live-transit-vehicles',
  67: 'live-transit-vehicles',
  68: 'live-transit-vehicles',
  69: 'live-transit-vehicles',
  '6a': 'live-transit-vehicles',
  '6b': 'live-transit-vehicles',
  '6c': 'live-transit-vehicles',
  '6d': 'live-transit-vehicles',
  '6e': 'live-transit-vehicles',
  '6f': 'live-transit-vehicles',
  '6g': 'live-transit-vehicles',
  '6h': 'live-transit-vehicles',
  '6i': 'live-transit-vehicles',
  '6j': 'live-transit-vehicles',
  '6k': 'live-transit-alerts',
  '6l': 'live-bikeshare-stations',
  '6m': 'live-transit-vehicles',
  '6n': 'live-transit-vehicles',
  '6o': 'live-transit-vehicles',
  '6p': 'live-transit-vehicles',
  '6q': 'live-transit-vehicles',
  '6r': 'live-transit-vehicles',
  '6s': 'live-transit-vehicles',
  '6t': 'live-transit-vehicles',
  '6u': 'live-transit-vehicles',
  '6v': 'live-transit-delays',
  '6w': 'live-transit-delays',
  '6x': 'live-transit-delays',
  '6y': 'live-transit-vehicles',
  '6z': 'live-transit-vehicles',
  70: 'live-transit-vehicles',
  71: 'live-transit-vehicles',
  72: 'live-transit-vehicles',
  73: 'live-transit-delays',
  74: 'live-transit-delays',
  75: 'live-transit-vehicles',
  76: 'live-transit-vehicles',
  77: 'live-transit-vehicles',
  78: 'live-transit-vehicles',
  79: 'live-transit-alerts',
  '7a': 'live-transit-vehicles',
  '7b': 'live-transit-vehicles',
  '7c': 'live-transit-vehicles',
  '7d': 'live-transit-vehicles',
  '7e': 'live-transit-vehicles',
  '7f': 'live-transit-delays',
  '7g': 'live-transit-delays',
  '7h': 'live-bikeshare-stations',
  '7i': 'live-bikeshare-stations',
  '7j': 'live-bikeshare-stations',
  '7k': 'live-bikeshare-stations',
  '7l': 'live-bikeshare-stations',
  '7m': 'live-bikeshare-stations',
  '7n': 'live-bikeshare-stations',
  '7o': 'live-bikeshare-stations',
  '7p': 'live-bikeshare-stations',
  '7q': 'live-bikeshare-stations',
  '7r': 'live-bikeshare-stations',
  '7s': 'live-bikeshare-stations',
  '7t': 'live-bikeshare-stations',
  '7u': 'live-bikeshare-stations',
  '7v': 'live-bikeshare-stations',
  '7w': 'live-bikeshare-stations',
  '7x': 'live-bikeshare-stations',
  '7y': 'live-bikeshare-stations',
  '7z': 'live-bikeshare-stations',
  80: 'live-bikeshare-stations',
  81: 'live-bikeshare-stations',
  82: 'live-bikeshare-stations',
  83: 'live-bikeshare-stations',
  84: 'live-bikeshare-stations',
  85: 'live-bikeshare-stations',
  86: 'live-bikeshare-stations',
  87: 'live-bikeshare-stations',
  88: 'live-bikeshare-stations',
  89: 'live-bikeshare-stations',
  '8a': 'live-bikeshare-stations',
  '8b': 'live-bikeshare-stations',
  '8c': 'live-bikeshare-stations',
  '8d': 'live-bikeshare-stations',
  '8e': 'live-bikeshare-stations',
  '8f': 'live-bikeshare-stations',
  '8g': 'live-bikeshare-stations',
  '8h': 'live-bikeshare-stations',
  '8i': 'live-bikeshare-stations',
  '8j': 'live-bikeshare-stations',
  '8k': 'live-bikeshare-stations',
  '8l': 'live-bikeshare-stations',
  '8m': 'live-bikeshare-stations',
  '8n': 'live-bikeshare-stations',
  '8o': 'live-bikeshare-stations',
  '8p': 'live-bikeshare-stations',
  '8q': 'live-bikeshare-stations',
  '8r': 'live-bikeshare-stations',
  '8s': 'live-bikeshare-stations',
  '8t': 'live-bikeshare-stations',
  '8u': 'live-bikeshare-stations',
  '8v': 'live-bikeshare-stations',
  '8w': 'live-bikeshare-stations',
  '8x': 'live-bikeshare-stations',
  '8y': 'live-bikeshare-stations',
  '8z': 'live-bikeshare-stations',
  90: 'live-bikeshare-stations',
  91: 'live-bikeshare-stations',
  92: 'live-bikeshare-stations',
  93: 'live-bikeshare-stations',
  94: 'live-bikeshare-stations',
  95: 'live-bikeshare-stations',
  96: 'live-bikeshare-stations',
  97: 'live-bikeshare-stations',
  98: 'live-bikeshare-stations',
  99: 'live-bikeshare-stations',
  '9a': 'live-bikeshare-stations',
  '9b': 'live-bikeshare-stations',
  '9c': 'live-bikeshare-stations',
  '9d': 'live-bikeshare-stations',
  '9e': 'live-bikeshare-stations',
  '9f': 'live-bikeshare-stations',
  '9g': 'live-bikeshare-stations',
  '9h': 'live-bikeshare-stations',
  '9i': 'live-bikeshare-stations',
  '9j': 'live-bikeshare-stations',
  '9k': 'live-bikeshare-stations',
  '9l': 'live-bikeshare-stations',
  '9m': 'live-bikeshare-stations',
  '9n': 'live-bikeshare-stations',
  '9o': 'live-bikeshare-stations',
  '9p': 'live-bikeshare-stations',
  '9q': 'live-bikeshare-stations',
  '9r': 'live-bikeshare-stations',
  '9s': 'live-bikeshare-stations',
  '9t': 'live-bikeshare-stations',
  '9u': 'live-bikeshare-stations',
  '9v': 'live-bikeshare-stations',
  '9w': 'live-bikeshare-stations',
  '9x': 'live-bikeshare-stations',
  '9y': 'live-bikeshare-stations',
  '9z': 'live-bikeshare-stations',
  a0: 'live-bikeshare-stations',
  a1: 'live-bikeshare-stations',
  a2: 'live-bikeshare-stations',
  a3: 'live-bikeshare-stations',
  a4: 'live-bikeshare-stations',
  a5: 'live-bikeshare-stations',
  a6: 'live-bikeshare-stations',
  a7: 'live-bikeshare-stations',
  a8: 'live-bikeshare-stations',
  a9: 'live-bikeshare-stations',
  aa: 'live-bikeshare-stations',
  ab: 'live-bikeshare-stations',
  ac: 'live-bikeshare-stations',
  ad: 'live-bikeshare-stations',
  ae: 'live-bikeshare-stations',
  af: 'live-bikeshare-stations',
  ag: 'live-bikeshare-stations',
  ah: 'live-bikeshare-stations',
  ai: 'live-bikeshare-stations',
  aj: 'live-bikeshare-stations',
  ak: 'live-bikeshare-stations',
  al: 'live-bikeshare-stations',
  am: 'live-bikeshare-stations',
  an: 'live-bikeshare-stations',
  ao: 'live-bikeshare-stations',
  ap: 'live-bikeshare-stations',
  aq: 'live-bikeshare-stations',
  ar: 'live-bikeshare-stations',
  as: 'live-bikeshare-stations',
  at: 'live-bikeshare-stations',
  au: 'live-bikeshare-stations',
  av: 'live-bikeshare-stations',
  aw: 'live-bikeshare-stations',
  ax: 'live-bikeshare-stations',
  ay: 'live-bikeshare-stations',
  az: 'live-bikeshare-stations',
  b0: 'live-bikeshare-stations',
  b1: 'live-bikeshare-stations',
  b2: 'live-bikeshare-stations',
  b3: 'live-bikeshare-stations',
  b4: 'live-bikeshare-stations',
  b5: 'live-bikeshare-stations',
  b6: 'live-bikeshare-stations',
  b7: 'live-bikeshare-stations',
  b8: 'live-bikeshare-stations',
  b9: 'live-bikeshare-stations',
  ba: 'live-bikeshare-stations',
  bb: 'live-bikeshare-stations',
  bc: 'live-bikeshare-stations',
  bd: 'live-bikeshare-stations',
  be: 'live-bikeshare-stations',
  bf: 'live-bikeshare-stations',
  bg: 'live-bikeshare-stations',
  bh: 'live-bikeshare-stations',
  bi: 'live-bikeshare-stations',
  bj: 'live-bikeshare-stations',
  bk: 'live-bikeshare-stations',
  bl: 'live-bikeshare-stations',
  bm: 'live-bikeshare-stations',
  bn: 'live-bikeshare-stations',
  bo: 'live-bikeshare-stations',
  bp: 'live-bikeshare-stations',
  bq: 'live-bikeshare-stations',
  br: 'live-bikeshare-stations',
  bs: 'live-bikeshare-stations',
  bt: 'live-bikeshare-stations',
  bu: 'live-bikeshare-stations',
  bv: 'live-bikeshare-stations',
  bw: 'live-bikeshare-stations',
  bx: 'live-bikeshare-stations',
  by: 'live-bikeshare-stations',
  bz: 'live-bikeshare-stations',
  c0: 'live-bikeshare-stations',
  c1: 'live-bikeshare-stations',
  c2: 'live-bikeshare-stations',
  c3: 'live-bikeshare-stations',
  c4: 'live-bikeshare-stations',
  c5: 'live-bikeshare-stations',
  c6: 'live-bikeshare-stations',
  c7: 'live-bikeshare-stations',
  c8: 'live-bikeshare-stations',
  c9: 'live-bikeshare-stations',
  ca: 'live-bikeshare-stations',
  cb: 'live-bikeshare-stations',
  cc: 'live-bikeshare-stations',
  cd: 'live-bikeshare-stations',
  ce: 'live-bikeshare-stations',
  cf: 'live-bikeshare-stations',
  cg: 'live-bikeshare-stations',
  ch: 'live-bikeshare-stations',
  ci: 'live-bikeshare-stations',
  cj: 'live-bikeshare-stations',
  ck: 'live-bikeshare-stations',
  cl: 'live-bikeshare-stations',
  cm: 'live-bikeshare-stations',
  cn: 'live-bikeshare-stations',
  co: 'live-bikeshare-stations',
  cp: 'live-bikeshare-stations',
  cq: 'live-bikeshare-stations',
  cr: 'live-bikeshare-stations',
  cs: 'live-bikeshare-stations',
  ct: 'live-bikeshare-stations',
  cu: 'live-bikeshare-stations',
  cv: 'live-bikeshare-stations',
  cw: 'live-bikeshare-stations',
  cx: 'live-bikeshare-stations',
  cy: 'live-bikeshare-stations',
  cz: 'live-bikeshare-stations',
  d0: 'live-bikeshare-stations',
  d1: 'live-bikeshare-stations',
  d2: 'live-bikeshare-stations',
  d3: 'live-bikeshare-stations',
  d4: 'live-bikeshare-stations',
  d5: 'live-bikeshare-stations',
  d6: 'live-bikeshare-stations',
  d7: 'live-bikeshare-stations',
  d8: 'live-bikeshare-stations',
  d9: 'live-bikeshare-stations',
  da: 'live-bikeshare-stations',
  db: 'live-bikeshare-stations',
  dc: 'live-bikeshare-stations',
  dd: 'live-bikeshare-stations',
  de: 'live-bikeshare-stations',
  df: 'live-bikeshare-stations',
  dg: 'live-bikeshare-stations',
  dh: 'live-bikeshare-stations',
  di: 'live-bikeshare-stations',
  dj: 'live-bikeshare-stations',
  dk: 'live-bikeshare-stations',
  dl: 'live-bikeshare-stations',
  dm: 'live-bikeshare-stations',
  dn: 'live-bikeshare-stations',
  do: 'live-bikeshare-stations',
  dp: 'live-bikeshare-stations',
  dq: 'live-bikeshare-stations',
  dr: 'live-bikeshare-stations',
  ds: 'live-bikeshare-stations',
  dt: 'live-bikeshare-stations',
  du: 'live-bikeshare-stations',
  dv: 'live-bikeshare-stations',
  dw: 'live-bikeshare-stations',
  dx: 'live-bikeshare-stations',
  dy: 'live-bikeshare-stations',
  dz: 'live-bikeshare-stations',
  e0: 'live-bikeshare-stations',
  e1: 'live-bikeshare-stations',
  e2: 'live-bikeshare-stations',
  e3: 'live-bikeshare-stations',
  e4: 'live-bikeshare-stations',
  e5: 'live-bikeshare-stations',
  e6: 'live-bikeshare-stations',
  e7: 'live-bikeshare-stations',
  e8: 'live-bikeshare-stations',
  e9: 'live-bikeshare-stations',
  ea: 'live-bikeshare-stations',
  eb: 'live-bikeshare-stations',
  ec: 'live-bikeshare-stations',
  ed: 'live-bikeshare-stations',
  ee: 'live-bikeshare-stations',
  ef: 'live-bikeshare-stations',
  eg: 'live-bikeshare-stations',
  eh: 'live-bikeshare-stations',
  ei: 'live-bikeshare-stations',
  ej: 'live-bikeshare-stations',
  ek: 'live-bikeshare-stations',
  el: 'live-bikeshare-stations',
  em: 'live-bikeshare-stations',
  en: 'live-bikeshare-stations',
  eo: 'live-bikeshare-stations',
  ep: 'live-bikeshare-stations',
  eq: 'live-bikeshare-stations',
  er: 'live-bikeshare-stations',
  es: 'live-bikeshare-stations',
  et: 'live-bikeshare-stations',
  eu: 'live-bikeshare-stations',
  ev: 'live-bikeshare-stations',
  ew: 'live-bikeshare-stations',
  ex: 'live-bikeshare-stations',
  ey: 'live-bikeshare-stations',
  ez: 'live-bikeshare-stations',
  f0: 'live-bikeshare-stations',
  f1: 'live-bikeshare-stations',
  f2: 'live-bikeshare-stations',
  f3: 'live-bikeshare-stations',
  f4: 'live-bikeshare-stations',
  f5: 'live-bikeshare-stations',
  f6: 'live-bikeshare-stations',
  f7: 'live-bikeshare-stations',
  f8: 'live-bikeshare-stations',
  f9: 'live-bikeshare-stations',
  fa: 'live-bikeshare-stations',
  fb: 'live-bikeshare-stations',
  fc: 'live-bikeshare-stations',
  fd: 'live-bikeshare-stations',
  fe: 'live-bikeshare-stations',
  ff: 'live-bikeshare-stations',
  fg: 'live-bikeshare-stations',
  fh: 'live-bikeshare-stations',
  fi: 'live-bikeshare-stations',
  fj: 'live-bikeshare-stations',
  fk: 'live-bikeshare-stations',
  fl: 'live-bikeshare-stations',
  fm: 'live-bikeshare-stations',
  fn: 'live-bikeshare-stations',
  fo: 'live-bikeshare-stations',
  fp: 'live-bikeshare-stations',
  fq: 'live-bikeshare-stations',
  fr: 'live-bikeshare-stations',
  fs: 'live-bikeshare-stations',
  ft: 'live-bikeshare-stations',
  fu: 'live-bikeshare-stations',
  fv: 'live-bikeshare-stations',
  fw: 'live-bikeshare-stations',
  fx: 'live-bikeshare-stations',
  fy: 'live-bikeshare-stations',
  fz: 'live-bikeshare-stations',
  g0: 'live-bikeshare-stations',
  g1: 'live-bikeshare-stations',
  g2: 'live-bikeshare-stations',
  g3: 'live-bikeshare-stations',
  g4: 'live-bikeshare-stations',
  g5: 'live-bikeshare-stations',
  g6: 'live-bikeshare-stations',
  g7: 'live-bikeshare-stations',
  g8: 'live-bikeshare-stations',
  g9: 'live-bikeshare-stations',
  ga: 'live-bikeshare-stations',
  gb: 'live-bikeshare-stations',
  gc: 'live-bikeshare-stations',
  gd: 'live-bikeshare-stations',
  ge: 'live-bikeshare-stations',
  gf: 'live-bikeshare-stations',
  gg: 'live-bikeshare-stations',
  gh: 'live-bikeshare-stations',
  gi: 'live-bikeshare-stations',
  gj: 'live-bikeshare-stations',
  gk: 'live-bikeshare-stations',
  gl: 'live-bikeshare-stations',
  gm: 'live-bikeshare-stations',
  gn: 'live-bikeshare-stations',
  go: 'live-bikeshare-stations',
  gp: 'live-bikeshare-stations',
  gq: 'live-bikeshare-stations',
  gr: 'live-bikeshare-stations',
  gs: 'live-bikeshare-stations',
  gt: 'live-bikeshare-stations',
  gu: 'live-bikeshare-stations',
  gv: 'live-bikeshare-stations',
  gw: 'live-bikeshare-stations',
  gx: 'live-bikeshare-stations',
  gy: 'live-bikeshare-stations',
  gz: 'live-bikeshare-stations',
  h0: 'live-bikeshare-stations',
  h1: 'live-bikeshare-stations',
  h2: 'live-bikeshare-stations',
  h3: 'live-bikeshare-stations',
  h4: 'live-bikeshare-stations',
  h5: 'live-bikeshare-stations',
  h6: 'live-bikeshare-stations',
  h7: 'live-bikeshare-stations',
  h8: 'live-bikeshare-stations',
  h9: 'live-bikeshare-stations',
  ha: 'live-bikeshare-stations',
  hb: 'live-bikeshare-stations',
  hc: 'live-bikeshare-stations',
  hd: 'live-bikeshare-stations',
  he: 'live-bikeshare-stations',
  hf: 'live-bikeshare-stations',
  hg: 'live-bikeshare-stations',
  hh: 'live-bikeshare-stations',
  hi: 'live-bikeshare-stations',
  hj: 'live-bikeshare-stations',
  hk: 'live-bikeshare-stations',
  hl: 'live-bikeshare-stations',
  hm: 'live-bikeshare-stations',
  hn: 'live-bikeshare-stations',
  ho: 'live-bikeshare-stations',
  hp: 'live-bikeshare-stations',
  hq: 'live-bikeshare-stations',
  hr: 'live-bikeshare-stations',
  hs: 'live-bikeshare-stations',
  ht: 'live-bikeshare-stations',
  hu: 'live-bikeshare-stations',
  hv: 'live-bikeshare-stations',
  hw: 'live-bikeshare-stations',
  hx: 'live-bikeshare-stations',
  hy: 'live-bikeshare-stations',
  hz: 'live-bikeshare-stations',
  i0: 'live-bikeshare-stations',
  i1: 'live-bikeshare-stations',
  i2: 'live-bikeshare-stations',
  i3: 'live-bikeshare-stations',
  i4: 'live-bikeshare-stations',
  i5: 'live-bikeshare-stations',
  i6: 'live-bikeshare-stations',
  i7: 'live-bikeshare-stations',
  i8: 'live-bikeshare-stations',
  i9: 'live-bikeshare-stations',
  ia: 'live-bikeshare-stations',
  ib: 'live-bikeshare-stations',
  ic: 'live-bikeshare-stations',
  id: 'live-bikeshare-stations',
  ie: 'live-bikeshare-stations',
  if: 'live-bikeshare-stations',
  ig: 'live-bikeshare-stations',
  ih: 'live-bikeshare-stations',
  ii: 'live-bikeshare-stations',
  ij: 'live-bikeshare-stations',
  ik: 'live-bikeshare-stations',
  il: 'live-bikeshare-stations',
  im: 'live-bikeshare-stations',
  in: 'live-bikeshare-stations',
  io: 'live-bikeshare-stations',
  ip: 'live-bikeshare-stations',
  iq: 'live-bikeshare-stations',
  ir: 'live-bikeshare-stations',
  is: 'live-bikeshare-stations',
  it: 'live-bikeshare-stations',
  iu: 'live-bikeshare-stations',
  iv: 'live-bikeshare-stations',
  iw: 'live-bikeshare-stations',
  ix: 'live-bikeshare-stations',
  iy: 'live-bikeshare-stations',
  iz: 'live-bikeshare-stations',
  j0: 'live-bikeshare-stations',
  j1: 'live-bikeshare-stations',
  j2: 'live-bikeshare-stations',
  j3: 'live-bikeshare-stations',
  j4: 'live-bikeshare-stations',
  j5: 'live-bikeshare-stations',
  j6: 'live-bikeshare-stations',
  j7: 'live-bikeshare-stations',
  j8: 'live-bikeshare-stations',
  j9: 'live-bikeshare-stations',
  ja: 'live-bikeshare-stations',
  jb: 'live-bikeshare-stations',
  jc: 'live-bikeshare-stations',
  jd: 'live-bikeshare-stations',
  je: 'live-bikeshare-stations',
  jf: 'live-bikeshare-stations',
  jg: 'live-bikeshare-stations',
  jh: 'live-bikeshare-stations',
  ji: 'live-bikeshare-stations',
  jj: 'live-bikeshare-stations',
  jk: 'live-bikeshare-stations',
  jl: 'live-bikeshare-stations',
  jm: 'live-bikeshare-stations',
  jn: 'live-bikeshare-stations',
  jo: 'live-bikeshare-stations',
  jp: 'live-bikeshare-stations',
  jq: 'live-bikeshare-stations',
  jr: 'live-bikeshare-stations',
  js: 'live-bikeshare-stations',
  jt: 'live-bikeshare-stations',
  ju: 'live-bikeshare-stations',
  jv: 'live-bikeshare-stations',
  jw: 'live-bikeshare-stations',
  jx: 'live-bikeshare-stations',
  jy: 'live-bikeshare-stations',
  jz: 'live-bikeshare-stations',
  k0: 'live-bikeshare-stations',
  k1: 'live-bikeshare-stations',
  k2: 'live-bikeshare-stations',
  k3: 'live-bikeshare-stations',
  k4: 'live-bikeshare-stations',
  k5: 'live-bikeshare-stations',
  k6: 'live-bikeshare-stations',
  k7: 'live-bikeshare-stations',
  k8: 'live-bikeshare-stations',
  k9: 'live-bikeshare-stations',
  ka: 'live-bikeshare-stations',
  kb: 'live-bikeshare-stations',
  kc: 'live-bikeshare-stations',
  kd: 'live-bikeshare-stations',
  ke: 'live-bikeshare-stations',
  kf: 'live-bikeshare-stations',
  kg: 'live-bikeshare-stations',
  kh: 'live-bikeshare-stations',
  ki: 'live-bikeshare-stations',
  kj: 'live-bikeshare-stations',
  kk: 'live-bikeshare-stations',
  kl: 'live-bikeshare-stations',
  km: 'live-bikeshare-stations',
  kn: 'live-bikeshare-stations',
  ko: 'live-bikeshare-stations',
  kp: 'live-bikeshare-stations',
  kq: 'live-bikeshare-stations',
  kr: 'live-bikeshare-stations',
  ks: 'live-bikeshare-stations',
  kt: 'live-bikeshare-stations',
  ku: 'live-bikeshare-stations',
  kv: 'live-bikeshare-stations',
  kw: 'live-bikeshare-stations',
  kx: 'live-bikeshare-stations',
  ky: 'live-bikeshare-stations',
  kz: 'live-bikeshare-stations',
  l0: 'live-bikeshare-stations',
  l1: 'live-bikeshare-stations',
  l2: 'live-bikeshare-stations',
  l3: 'live-bikeshare-stations',
  l4: 'live-bikeshare-stations',
  l5: 'live-bikeshare-stations',
  l6: 'live-bikeshare-stations',
  l7: 'live-bikeshare-stations',
  l8: 'live-bikeshare-stations',
  l9: 'live-bikeshare-stations',
  la: 'live-bikeshare-stations',
  lb: 'live-bikeshare-stations',
  lc: 'live-bikeshare-stations',
  ld: 'live-bikeshare-stations',
  le: 'live-bikeshare-stations',
  lf: 'live-bikeshare-stations',
  lg: 'live-bikeshare-stations',
  lh: 'live-bikeshare-stations',
  li: 'live-bikeshare-stations',
  lj: 'live-bikeshare-stations',
  lk: 'live-bikeshare-stations',
  ll: 'live-bikeshare-stations',
  lm: 'live-bikeshare-stations',
  ln: 'live-bikeshare-stations',
  lo: 'live-bikeshare-stations',
  lp: 'live-bikeshare-stations',
  lq: 'live-bikeshare-stations',
  lr: 'live-bikeshare-stations',
  ls: 'live-bikeshare-stations',
  lt: 'live-bikeshare-stations',
  lu: 'live-bikeshare-stations',
  lv: 'live-bikeshare-stations',
  lw: 'live-bikeshare-stations',
  lx: 'live-bikeshare-stations',
  ly: 'live-bikeshare-stations',
  lz: 'live-bikeshare-stations',
  m0: 'live-bikeshare-stations',
  m1: 'live-bikeshare-stations',
  m2: 'live-bikeshare-stations',
  m3: 'live-bikeshare-stations',
  m4: 'live-bikeshare-stations',
  m5: 'live-bikeshare-stations',
  m6: 'live-bikeshare-stations',
  m7: 'live-bikeshare-stations',
  m8: 'live-bikeshare-stations',
  m9: 'live-bikeshare-stations',
  ma: 'live-bikeshare-stations',
  mb: 'live-bikeshare-stations',
  mc: 'live-bikeshare-stations',
  md: 'live-bikeshare-stations',
  me: 'live-bikeshare-stations',
  mf: 'live-bikeshare-stations',
  mg: 'live-bikeshare-stations',
  mh: 'live-bikeshare-stations',
  mi: 'live-bikeshare-stations',
  mj: 'live-bikeshare-stations',
  mk: 'live-bikeshare-stations',
  ml: 'live-bikeshare-stations',
  mm: 'live-bikeshare-stations',
  mn: 'live-bikeshare-stations',
  mo: 'live-bikeshare-stations',
  mp: 'live-bikeshare-stations',
  mq: 'live-bikeshare-stations',
  mr: 'live-bikeshare-stations',
  ms: 'live-bikeshare-stations',
  mt: 'live-bikeshare-stations',
  mu: 'live-bikeshare-stations',
  mv: 'live-bikeshare-stations',
  mw: 'live-bikeshare-stations',
  mx: 'live-bikeshare-stations',
  my: 'live-bikeshare-stations',
  mz: 'live-bikeshare-stations',
  n0: 'live-bikeshare-stations',
  n1: 'live-bikeshare-stations',
  n2: 'live-bikeshare-stations',
  n3: 'live-bikeshare-stations',
  n4: 'live-bikeshare-stations',
  n5: 'live-bikeshare-stations',
  n6: 'live-bikeshare-stations',
  n7: 'live-bikeshare-stations',
  n8: 'live-bikeshare-stations',
  n9: 'live-bikeshare-stations',
  na: 'live-bikeshare-stations',
  nb: 'live-bikeshare-stations',
  nc: 'live-bikeshare-stations',
  nd: 'live-bikeshare-stations',
  ne: 'live-bikeshare-stations',
  nf: 'live-bikeshare-stations',
  ng: 'live-bikeshare-stations',
  nh: 'live-bikeshare-stations',
  ni: 'live-bikeshare-stations',
  nj: 'live-bikeshare-stations',
  nk: 'live-bikeshare-stations',
  nl: 'live-bikeshare-stations',
  nm: 'live-bikeshare-stations',
  nn: 'live-bikeshare-stations',
  no: 'live-bikeshare-stations',
  np: 'live-bikeshare-stations',
  nq: 'live-bikeshare-stations',
  nr: 'live-bikeshare-stations',
  ns: 'live-bikeshare-stations',
  nt: 'live-bikeshare-stations',
  nu: 'live-bikeshare-stations',
  nv: 'live-bikeshare-stations',
  nw: 'live-bikeshare-stations',
  nx: 'live-bikeshare-stations',
  ny: 'live-bikeshare-stations',
  nz: 'live-bikeshare-stations',
  o0: 'live-bikeshare-stations',
  o1: 'live-bikeshare-stations',
  o2: 'live-bikeshare-stations',
  o3: 'live-bikeshare-stations',
  o4: 'live-bikeshare-stations',
  o5: 'live-bikeshare-stations',
  o6: 'live-bikeshare-stations',
  o7: 'live-bikeshare-stations',
  o8: 'live-bikeshare-stations',
  o9: 'live-bikeshare-stations',
  oa: 'live-bikeshare-stations',
  ob: 'live-bikeshare-stations',
  oc: 'live-bikeshare-stations',
  od: 'live-bikeshare-stations',
  oe: 'live-bikeshare-stations',
  of: 'live-bikeshare-stations',
  og: 'live-bikeshare-stations',
  oh: 'live-bikeshare-stations',
  oi: 'live-bikeshare-stations',
  oj: 'live-bikeshare-stations',
  ok: 'live-bikeshare-stations',
  ol: 'live-bikeshare-stations',
  om: 'live-bikeshare-stations',
  on: 'live-bikeshare-stations',
  oo: 'live-bikeshare-stations',
  op: 'live-bikeshare-stations',
  oq: 'live-bikeshare-stations',
  or: 'live-bikeshare-stations',
  os: 'live-bikeshare-stations',
  ot: 'live-bikeshare-stations',
  ou: 'live-bikeshare-stations',
  ov: 'live-bikeshare-stations',
  ow: 'live-bikeshare-stations',
  ox: 'live-bikeshare-stations',
  oy: 'live-bikeshare-stations',
  oz: 'live-bikeshare-stations',
  p0: 'live-bikeshare-stations',
  p1: 'live-bikeshare-stations',
  p2: 'live-bikeshare-stations',
  p3: 'live-bikeshare-stations',
  p4: 'live-bikeshare-stations',
  p5: 'live-bikeshare-stations',
  p6: 'live-bikeshare-stations',
  p7: 'live-bikeshare-stations',
  p8: 'live-bikeshare-stations',
  p9: 'live-bikeshare-stations',
  pa: 'live-bikeshare-stations',
  pb: 'live-bikeshare-stations',
  pc: 'live-bikeshare-stations',
  pd: 'live-bikeshare-stations',
  pe: 'live-bikeshare-stations',
  pf: 'live-bikeshare-stations',
  pg: 'live-bikeshare-stations',
  ph: 'live-bikeshare-stations',
  pi: 'live-bikeshare-stations',
  pj: 'live-bikeshare-stations',
  pk: 'live-bikeshare-stations',
  pl: 'live-bikeshare-stations',
  pm: 'live-bikeshare-stations',
  pn: 'live-bikeshare-stations',
  po: 'live-bikeshare-stations',
  pp: 'live-bikeshare-stations',
  pq: 'live-bikeshare-stations',
  pr: 'live-bikeshare-stations',
  ps: 'live-bikeshare-stations',
  pt: 'live-bikeshare-stations',
  pu: 'live-bikeshare-stations',
  pv: 'live-bikeshare-stations',
  pw: 'live-transit-delays',
  px: 'live-transit-delays',
  py: 'live-transit-delays',
  pz: 'live-transit-alerts',
  q0: 'live-transit-delays',
  q1: 'live-transit-delays',
  q2: 'live-transit-delays',
  q3: 'live-transit-alerts',
  q4: 'live-transit-delays',
  q5: 'live-transit-delays',
  q6: 'live-transit-delays',
  q7: 'live-transit-delays',
  q8: 'live-transit-delays',
  q9: 'live-transit-alerts',
  qa: 'live-transit-delays',
  qb: 'live-transit-alerts',
  qc: 'live-transit-delays',
  qd: 'live-transit-alerts',
  qe: 'live-transit-delays',
  qf: 'live-transit-delays',
  qg: 'live-transit-alerts',
  qh: 'live-transit-alerts',
  qi: 'live-transit-delays',
  qj: 'live-transit-alerts',
  qk: 'live-transit-delays',
  ql: 'live-transit-delays',
  qm: 'live-transit-alerts',
  qn: 'live-transit-delays',
  qo: 'live-transit-alerts',
  qp: 'live-transit-delays',
  qq: 'live-transit-delays',
  qr: 'live-transit-delays',
  qs: 'live-transit-delays',
  qt: 'live-transit-delays',
  qu: 'live-transit-delays',
  qv: 'live-transit-alerts',
  qw: 'live-transit-delays',
  qx: 'live-transit-alerts',
  qy: 'live-transit-delays',
  qz: 'live-transit-delays',
  r0: 'live-transit-alerts',
  r1: 'live-transit-delays',
  r2: 'live-transit-delays',
  r3: 'live-transit-alerts',
  r4: 'live-transit-delays',
  r5: 'live-transit-delays',
  r6: 'live-transit-delays',
  r7: 'live-transit-delays',
  r8: 'live-transit-delays',
  r9: 'live-transit-alerts',
  ra: 'live-transit-alerts',
  rb: 'live-transit-delays',
  rc: 'live-transit-alerts',
  rd: 'live-transit-delays',
  re: 'live-transit-alerts',
  rf: 'live-transit-delays',
  rg: 'live-transit-alerts',
  rh: 'live-transit-delays',
  ri: 'live-transit-delays',
  rj: 'live-transit-alerts',
  rm: 'live-transit-alerts',
  rn: 'live-transit-delays',
  ro: 'live-transit-alerts',
  rr: 'live-transit-alerts',
  rs: 'live-transit-delays',
  rt: 'live-transit-delays',
  ru: 'live-transit-alerts',
  rv: 'live-transit-alerts',
  rw: 'live-transit-delays',
  rx: 'live-transit-delays',
  ry: 'live-transit-delays',
  rz: 'live-transit-alerts',
  s0: 'live-transit-delays',
  s1: 'live-transit-alerts',
  s2: 'live-transit-delays',
  s3: 'live-transit-delays',
  s4: 'live-transit-delays',
  s5: 'live-transit-delays',
  s6: 'live-transit-delays',
  s7: 'live-transit-alerts',
  s8: 'live-transit-delays',
  s9: 'live-transit-delays',
  sa: 'live-transit-alerts',
  sb: 'live-transit-delays',
  sc: 'live-transit-alerts',
  sd: 'live-transit-delays',
  se: 'live-transit-delays',
  sf: 'live-transit-delays',
  sg: 'live-transit-delays',
  sh: 'live-transit-alerts',
  si: 'live-transit-delays',
  sj: 'live-transit-alerts',
  sk: 'live-transit-delays',
  sl: 'live-transit-delays',
  sm: 'live-transit-delays',
  sn: 'live-transit-alerts',
  so: 'live-transit-alerts',
  sp: 'live-transit-alerts',
  sq: 'live-transit-delays',
  sr: 'live-transit-delays',
  ss: 'live-transit-alerts',
  st: 'live-transit-alerts',
  su: 'live-transit-delays',
  sv: 'live-transit-alerts',
  sw: 'live-transit-delays',
  sx: 'live-transit-alerts',
  sy: 'live-transit-delays',
  sz: 'live-transit-delays',
  t0: 'live-transit-alerts',
  t1: 'live-transit-alerts',
  t2: 'live-transit-delays',
  t3: 'live-transit-delays',
  t6: 'live-transit-alerts',
  t7: 'live-transit-delays',
  t8: 'live-transit-alerts',
  t9: 'live-transit-delays',
  ta: 'live-transit-alerts',
  tb: 'live-transit-delays',
  tc: 'live-transit-delays',
  td: 'live-transit-alerts',
  te: 'live-transit-alerts',
  tf: 'live-transit-delays',
  tg: 'live-transit-delays',
  th: 'live-transit-alerts',
  ti: 'live-transit-alerts',
  tj: 'live-transit-alerts',
  tk: 'live-transit-alerts',
  tl: 'live-transit-delays',
  tm: 'live-transit-alerts',
  tn: 'live-transit-delays',
  to: 'live-transit-delays',
  tp: 'live-transit-alerts',
  tq: 'live-transit-delays',
  tr: 'live-transit-delays',
  ts: 'live-transit-alerts',
  tt: 'live-transit-delays',
  tw: 'live-transit-delays',
  tx: 'live-transit-delays',
  ty: 'live-transit-alerts',
  tz: 'live-transit-delays',
  u0: 'live-transit-alerts',
  u1: 'live-transit-delays',
  u2: 'live-transit-delays',
  u3: 'live-transit-alerts',
  u4: 'live-transit-vehicles',
  u5: 'live-transit-delays',
  u6: 'live-transit-alerts',
  u7: 'live-transit-alerts',
  u8: 'live-transit-delays',
  u9: 'live-transit-alerts',
  ua: 'live-transit-delays',
  ub: 'live-transit-alerts',
  uc: 'live-transit-alerts',
  ud: 'live-transit-delays',
  ue: 'live-transit-delays',
  uf: 'live-transit-alerts',
  ug: 'live-transit-delays',
  uh: 'live-transit-alerts',
  ui: 'live-transit-delays',
  uj: 'live-transit-alerts',
  uk: 'live-transit-delays',
  ul: 'live-transit-delays',
  um: 'live-transit-alerts',
  un: 'live-transit-delays',
  uo: 'live-transit-delays',
  up: 'live-transit-delays',
  uq: 'live-transit-delays',
  ur: 'live-transit-alerts',
  us: 'live-transit-alerts',
  ut: 'live-transit-delays',
  uu: 'live-transit-delays',
  uv: 'live-transit-delays',
  uw: 'live-transit-delays',
  ux: 'live-transit-delays',
  uy: 'live-transit-alerts',
  uz: 'live-transit-delays',
  v2: 'live-transit-delays',
  v3: 'live-transit-alerts',
  v4: 'live-transit-delays',
  v5: 'live-transit-delays',
  v6: 'live-transit-alerts',
  v7: 'live-transit-delays',
  v8: 'live-transit-alerts',
  v9: 'live-transit-delays',
  va: 'live-transit-delays',
  vb: 'live-transit-alerts',
  vc: 'live-transit-alerts',
  vd: 'live-transit-delays',
  ve: 'live-transit-delays',
  vf: 'live-transit-delays',
  vg: 'live-transit-alerts',
  vh: 'live-transit-delays',
  vi: 'live-transit-delays',
  vj: 'live-transit-alerts',
  vk: 'live-transit-alerts',
  vl: 'live-transit-delays',
  vm: 'live-transit-delays',
  vn: 'live-transit-delays',
  vo: 'live-transit-delays',
  vp: 'live-transit-alerts',
  vq: 'live-transit-delays',
  vr: 'live-transit-delays',
  vs: 'live-transit-delays',
  vt: 'live-transit-vehicles',
  vu: 'live-transit-alerts',
  vv: 'live-transit-alerts',
});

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
  Object.freeze({ id: 'conflits', token: 'v1', disposition: 'enabled-only' }),
  Object.freeze({ id: 'cyber', token: 'vw', disposition: 'enabled-only' }),
  Object.freeze({
    id: 'deplacements',
    token: 'vy',
    disposition: 'enabled-only',
  }),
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
  Object.freeze({ id: 'energie', token: 'vz', disposition: 'enabled-only' }),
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
    id: 'gnss-integrity',
    token: '3',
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
  Object.freeze({
    id: 'indice-pays',
    token: 'w0',
    disposition: 'enabled-only',
  }),
  Object.freeze({ id: 'inpe-deter', token: '0f', disposition: 'enabled-only' }),
  Object.freeze({
    id: 'investissements',
    token: 'w1',
    disposition: 'enabled-only',
  }),
  Object.freeze({ id: 'irail', token: '0g', disposition: 'enabled-only' }),
  Object.freeze({ id: 'jma-amedas', token: '0h', disposition: 'enabled-only' }),
  Object.freeze({
    id: 'live-air-sensors',
    token: 't4',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'live-bikeshare-stations',
    token: 'rk',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'live-jma',
    token: 'tu',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'live-transit-alerts',
    token: 'rq',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'live-transit-delays',
    token: 'rp',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'live-transit-vehicles',
    token: 'rl',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'live-wis2',
    token: 'tv',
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
  Object.freeze({
    id: 'matieres-premieres',
    token: 'w2',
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
  Object.freeze({ id: 'nucleaire', token: 'w3', disposition: 'enabled-only' }),
  Object.freeze({
    id: 'open-meteo-cities',
    token: 't5',
    disposition: 'enabled-only',
  }),
  Object.freeze({ id: 'pannes', token: 'w4', disposition: 'enabled-only' }),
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
  Object.freeze({ id: 'pipelines', token: 'w5', disposition: 'enabled-only' }),
  Object.freeze({
    id: 'places-financieres',
    token: 'wb',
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
  Object.freeze({ id: 'reservoirs', token: 'w6', disposition: 'enabled-only' }),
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
  Object.freeze({ id: 'sanctions', token: 'wa', disposition: 'enabled-only' }),
  Object.freeze({ id: 'sante', token: 'w7', disposition: 'enabled-only' }),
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
  Object.freeze({ id: 'snotel', token: '0y', disposition: 'enabled-only' }),
  Object.freeze({
    id: 'societe-positive',
    token: 'w8',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'spatioports',
    token: 'wc',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'street-level',
    token: '0',
    disposition: 'enabled+options',
    optionOwner: 'street-level',
  }),
  Object.freeze({ id: 'tech', token: 'w9', disposition: 'enabled-only' }),
  Object.freeze({
    id: 'telegeography-submarine-cables',
    token: 'u',
    disposition: 'enabled-only',
  }),
  Object.freeze({ id: 'tfl-cycles', token: '0z', disposition: 'enabled-only' }),
  Object.freeze({ id: 'tfl-road', token: '10', disposition: 'enabled-only' }),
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
    id: 'wind-field',
    token: 'v00',
    disposition: 'enabled-only',
  }),
  Object.freeze({
    id: 'world-feeds',
    token: 'v0',
    disposition: 'enabled-only',
  }),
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
    layerDisplay: {},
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
    layerDisplay: normalizeLayerDisplayState(input.layerDisplay),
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
    layerDisplay: Object.fromEntries(
      Object.entries(normalized.layerDisplay).map(([id, display]) => [
        id,
        { ...display },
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
  // One entry per layer that draws a measure (or remembers one in points), in
  // registry order so the same state always spells the same link. A layer that
  // never left the default writes nothing, and a link without `lm` keeps
  // meaning "density everywhere".
  const encodedDisplay = [];
  for (const entry of LAYER_STATE_REGISTRY) {
    const display = normalized.layerDisplay[entry.id];
    if (!display) continue;
    const mode = LAYER_DISPLAY_MODE_TO_SHARE[display.mode];
    encodedDisplay.push(
      display.measure
        ? `${entry.token}.${mode}.${display.measure}`
        : `${entry.token}.${mode}`,
    );
  }
  if (encodedDisplay.length)
    params.set(HEAT_MEASURE_PARAM, encodedDisplay.join(','));
  else params.delete(HEAT_MEASURE_PARAM);
  // The crossing's second field travels separately: an old reader drops the
  // unknown `lmb` and still restores the heat layer and its first measure.
  const encodedDisplayB = [];
  for (const entry of LAYER_STATE_REGISTRY) {
    const display = normalized.layerDisplay[entry.id];
    if (!display?.measureB) continue;
    encodedDisplayB.push(`${entry.token}.${display.measureB}`);
  }
  if (encodedDisplayB.length)
    params.set(HEAT_MEASURE_B_PARAM, encodedDisplayB.join(','));
  else params.delete(HEAT_MEASURE_B_PARAM);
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
  // A retired per-operator token still names its data: resolve it to the world
  // layer that carries the same feed today. Unknown tokens stay fatal.
  const layerIdForToken = (token) =>
    REGISTRY_BY_TOKEN.get(token)?.id ||
    RETIRED_LAYER_STATE_TOKENS[token] ||
    null;
  if (
    layerTokens.some((token) => !token || !layerIdForToken(token)) ||
    new Set(layerTokens).size !== layerTokens.length
  )
    return null;
  // Several retired tokens of one merged layer collapse into that layer once.
  const enabledLayerIds = [...new Set(layerTokens.map(layerIdForToken))];
  // A measure the decoder cannot read is dropped, never fatal: the layer keeps
  // its default measure instead of losing the whole share.
  const layerDisplay = {};
  const rawDisplayField = String(params.get(HEAT_MEASURE_PARAM) || '');
  if (rawDisplayField.length > MAX_LAYER_DISPLAY_CHARS) return null;
  for (const member of rawDisplayField.split(',')) {
    if (!member) continue;
    const [layerToken, modeCode, encodedMeasure, ...extra] = member.split('.');
    if (extra.length) continue;
    const layerId = layerIdForToken(layerToken);
    if (!layerId) continue;
    const mode = SHARE_MODE_TO_LAYER_DISPLAY[modeCode];
    if (!mode) continue;
    const measure = encodedMeasure
      ? normalizeHeatMeasureKey(encodedMeasure)
      : '';
    // A key the grammar cannot spell is the default, not a half state: the layer
    // restores its points map instead of "heat with no measure".
    if (encodedMeasure && !measure) continue;
    if (mode === 'points' && !measure) continue;
    layerDisplay[layerId] = { mode, measure };
  }
  // Bivariate second fields, in their own parameter: absent means every layer
  // keeps the single-measure rendering, which is what old links mean.
  const rawDisplayBField = String(params.get(HEAT_MEASURE_B_PARAM) || '');
  if (rawDisplayBField.length > MAX_LAYER_DISPLAY_CHARS) return null;
  for (const member of rawDisplayBField.split(',')) {
    if (!member) continue;
    const [layerToken, encodedMeasureB, ...extra] = member.split('.');
    if (extra.length) continue;
    const layerId = layerIdForToken(layerToken);
    const display = layerId ? layerDisplay[layerId] : null;
    const measureB = encodedMeasureB
      ? normalizeHeatMeasureKey(encodedMeasureB)
      : '';
    if (!display || display.mode !== 'heat' || !display.measure) continue;
    if (!measureB || measureB === display.measure) continue;
    display.measureB = measureB;
  }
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
  return normalizeLayerState({
    enabledLayerIds,
    options: rawOptions,
    layerDisplay,
  });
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
    d: normalized.layerDisplay,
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
      layerDisplay: parsed.d,
    });
  } catch {
    return null;
  }
}

/**
 * Runtime parameters that restore one layer's representation: the same two
 * keys the row control and the heat panel write, so a link, a reload and a
 * click all land on the module's own setParams.
 */
export function layerDisplayForRestore(state, layerId) {
  const display = normalizeLayerState(state).layerDisplay[layerId];
  if (!display) return null;
  // `heatMeasureB: ''` is explicit: restoring an older state or link without a
  // crossing must clear any crossing the running app still had.
  return {
    displayMode: display.mode,
    heatMeasure: display.measure,
    heatMeasureB: display.measureB || '',
  };
}

/** Return sanitized options to apply to one registered module. */
export function layerOptionsForRestore(state, layerId) {
  const entry = REGISTRY_BY_ID.get(layerId);
  if (!entry?.optionOwner) return null;
  return { ...normalizeLayerState(state).options[entry.optionOwner] };
}
