/**
 * Presentation rules for the live layers.
 *
 * A live layer is only useful once its snapshot reaches the globe: these
 * helpers turn a collected snapshot into the small, stable set of points the
 * layer draws, without importing Cesium. They are pure so the rules (colour per
 * family, which features are drawable, how many are plotted) are testable
 * without a viewer.
 */

/** One accent per catalogue family, so two layers never share a colour. */
export const LIVE_FAMILY_COLORS = Object.freeze({
  'Géographie de référence': '#8fa3b8',
  'Bâtiments et parcelles': '#b08968',
  'Entreprises et établissements': '#e0a458',
  'Capacités et disponibilités': '#7cc6a1',
  "Qualité de l'air et des capteurs citoyens": '#6be8ff',
  'Mobilité terrestre': '#ffd84d',
  'Maritime et ports': '#4fa3ff',
  'Aviation et logistique': '#9ad0ff',
  'Météo et aléas': '#ff8a5c',
  'Observation terrestre': '#7ee787',
  'Énergie et réseaux': '#f2c14e',
  'Immobilier et projets': '#c8a2c8',
  'Emploi et compétences': '#a3d9a5',
  'Commerce et production': '#f4a261',
  'Économie et échanges': '#e9c46a',
  'Événements et contraintes': '#ff5d73',
  'Missions et résultats': '#b8b8ff',
});

const FALLBACK_COLOR = '#9ca6b0';

/** The accent a layer's points and legend use. */
export function liveLayerColor(entry) {
  return LIVE_FAMILY_COLORS[entry?.family] || FALLBACK_COLOR;
}

/** Every snapshot the panel can draw is bounded: a poll may return a lot. */
export const LIVE_RENDER_LIMIT = 4_000;

/**
 * With many live layers on at once (the "show everything" view), a per-layer
 * cap of 4 000 would put tens of thousands of clamped points on the globe. The
 * budget shrinks as more layers become visible: a single layer keeps all the
 * detail, a world view stays readable and fluid.
 */
let activeLiveLayers = 0;

export function noteLiveLayerActive(delta) {
  activeLiveLayers = Math.max(0, activeLiveLayers + delta);
  return activeLiveLayers;
}

export function activeLiveLayerCount() {
  return activeLiveLayers;
}

export function liveRenderLimit() {
  if (activeLiveLayers > 20) return 400;
  if (activeLiveLayers > 8) return 1_000;
  return LIVE_RENDER_LIMIT;
}

/** A feature is drawable when its point is a real coordinate. */
export function featureCoordinates(feature) {
  // Number(null) is 0: a missing coordinate must not become the Gulf of Guinea.
  if (feature?.lat === null || feature?.lat === undefined || feature.lat === '')
    return null;
  if (feature?.lon === null || feature?.lon === undefined || feature.lon === '')
    return null;
  const lat = Number(feature.lat);
  const lon = Number(feature.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat, lon };
}

const TITLE_KEYS = [
  'name',
  'station',
  'shortname',
  'longname',
  'title',
  'anm',
  'en_anm',
];
const SKIPPED_DETAIL_KEYS = new Set([
  ...TITLE_KEYS,
  'id',
  'titles',
  'sensors',
  // The label card already carries the point's position.
  'lat',
  'lon',
  'latitude',
  'longitude',
  'at',
  'timestamp',
  'time',
  'updated',
]);

function firstText(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') return '';
  return String(value).trim();
}

/** A readable title for one feature, from the fields collectors publish. */
export function featureTitle(entry, feature) {
  const props = feature?.props || {};
  for (const key of TITLE_KEYS) {
    const text = firstText(props[key]);
    if (text) return text;
  }
  return String(feature?.id || entry?.name || '');
}

/** Two to four short key/value lines for the label card. */
export function featureDetails(entry, feature, { limit = 4 } = {}) {
  const props = feature?.props || {};
  const lines = [];
  for (const [key, value] of Object.entries(props)) {
    if (lines.length >= limit) break;
    if (SKIPPED_DETAIL_KEYS.has(key)) continue;
    const text = firstText(value);
    if (!text) continue;
    lines.push(`${key}: ${text.length > 60 ? `${text.slice(0, 57)}…` : text}`);
  }
  if (!lines.length && feature?.at) lines.push(String(feature.at));
  return lines;
}

/**
 * Deduplicated drawable features, in the snapshot's order.
 *
 * Member collectors merge many endpoints, so the same id can appear twice (two
 * operators serving one station). Keeping the first occurrence is deterministic
 * and keeps entity ids stable across refreshes.
 * @param {{features?: Array<object>}} snapshot Collected snapshot.
 * @param {{limit?: number}} [options] Render bound.
 * @returns {{points: Array<object>, total: number, truncated: boolean}} Plan.
 */
export function plottableFeatures(
  snapshot,
  { limit = LIVE_RENDER_LIMIT } = {},
) {
  const features = Array.isArray(snapshot?.features) ? snapshot.features : [];
  const seen = new Set();
  const points = [];
  let total = 0;
  for (const feature of features) {
    const coordinates = featureCoordinates(feature);
    if (!coordinates) continue;
    total += 1;
    const key = String(feature.id ?? `feature-${total}`);
    if (seen.has(key)) continue;
    seen.add(key);
    if (points.length >= limit) continue;
    points.push({ ...feature, ...coordinates, key });
  }
  return { points, total, truncated: total > points.length };
}

/**
 * The plotted feature behind an entity id, so a globe click can open the same
 * card the panel would. Keys are the ones `plottableFeatures` assigned, which
 * makes the lookup exact even when a merged snapshot repeats an id.
 * @param {{features?: Array<object>}} snapshot Collected snapshot.
 * @param {string} key Entity key (`<layerId>:<key>` suffix).
 * @returns {object|null}
 */
export function findPlottedFeature(snapshot, key) {
  const wanted = String(key ?? '');
  if (!wanted) return null;
  const plan = plottableFeatures(snapshot, { limit: Number.POSITIVE_INFINITY });
  return plan.points.find((point) => point.key === wanted) || null;
}

/**
 * Heat mode can paint any numeric field a collector publishes, not only point
 * density: weather stations carry cloud cover or precipitation, bike systems
 * carry capacity and free bikes, hydrology gauges carry a water level. These
 * helpers discover those fields and read one value out of a feature, so every
 * layer gets the same measure vocabulary without a per-source table.
 */

const MEASURE_LABELS = Object.freeze({
  value: 'Valeur',
  capacity: 'Capacité',
  bikes: 'Vélos disponibles',
  docks: 'Bornes libres',
  disabled: 'Indisponible',
  resultat_obs: "Niveau d'eau",
  stan_wody: "Niveau d'eau",
  stan_alarmowy: "Seuil d'alarme",
  stan_ostrzegawczy: "Seuil d'alerte",
  temperatura_wody: "Température de l'eau",
  speed: 'Vitesse',
  temperature: 'Température',
  precipitation: 'Précipitations',
  precipitation_rate: 'Intensité des précipitations',
  cloudcover: 'Couverture nuageuse',
  cloud_cover: 'Couverture nuageuse',
  cloud_cover: 'Couverture nuageuse',
  clouds: 'Couverture nuageuse',
  humidity: 'Humidité',
  pressure: 'Pression',
  wind: 'Vent',
  windspeed: 'Vitesse du vent',
  pm1: 'PM1',
  pm25: 'PM2.5',
  pm10: 'PM10',
  temperature_6h: 'Température à 6 h',
  precipitation_6h: 'Précipitations à 6 h',
  sensors: 'Capteurs',
  charge: 'Charge',
  occupancy: 'Occupation',
  free: 'Places libres',
  available: 'Disponibles',
  magnitude: 'Magnitude',
  depth: 'Profondeur',
  snow: 'Neige',
  flow: 'Débit',
  level: 'Niveau',
  height: 'Hauteur',
});

const MEASURE_UNITS = Object.freeze({
  capacity: 'places',
  bikes: '',
  docks: '',
  resultat_obs: 'mm',
  stan_wody: 'cm',
  stan_alarmowy: 'cm',
  stan_ostrzegawczy: 'cm',
  temperatura_wody: '°C',
  temperature: '°C',
  precipitation: 'mm',
  precipitation_rate: 'mm/h',
  clouds: '%',
  cloudcover: '%',
  cloud_cover: '%',
  humidity: '%',
  pressure: 'hPa',
  wind: 'km/h',
  windspeed: 'km/h',
  pm1: 'µg/m³',
  pm25: 'µg/m³',
  pm10: 'µg/m³',
  temperature_6h: '°C',
  precipitation_6h: 'mm',
  magnitude: 'M',
  depth: 'm',
  snow: 'mm',
  flow: 'm³/s',
  level: 'm',
  height: 'm',
  speed: 'km/h',
  sensors: '',
});

/** A readable label for a numeric field key, without a per-source table. */
export function measureLabel(key) {
  const clean = String(key ?? '').trim();
  if (!clean) return 'Mesure';
  const known = MEASURE_LABELS[clean.toLowerCase()];
  if (known) return known;
  const words = clean
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .trim();
  return words ? words[0].toUpperCase() + words.slice(1) : 'Mesure';
}

/** The unit a field is published in: the feature's own `unit`, else a guess. */
export function measureUnit(key, props) {
  if (key === 'value' && typeof props?.unit === 'string' && props.unit.trim())
    return props.unit.trim();
  return MEASURE_UNITS[String(key ?? '').toLowerCase()] || '';
}

// Identifiers, coordinates and dates are numbers too, but they are not a
// measure: offering them would bury "Niveau d'eau" under "Lat" and "Lon".
// `ordinal` is an ordering index some feeds attach to every row (TfL disruptions
// number their records 1…n): a number, but not a reading. Counting it would
// offer a meaningless "measure" whose distribution just restates the row order.
const MEASURE_NOISE =
  /(^|_)(id|ids|uuid|lat|lon|latitude|longitude|code|codes|rok|year|date|time|timestamp|created|updated|hash|key)(_|$)|^(id|lat|lon|latitude|longitude|ordinal)$/i;

export function isMeasureKey(key) {
  return !MEASURE_NOISE.test(String(key ?? ''));
}

/** One numeric reading out of a feature, or null when the field is absent. */
export function measureValue(props, key) {
  const raw = props?.[key];
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw === 'string' && raw.trim() !== '') {
    const number = Number(raw);
    return Number.isFinite(number) ? number : null;
  }
  return null;
}

/**
 * Every numeric field present in a set of features, commonest first, with the
 * coverage and the range that make a useful heat scale.
 */
export function measureCatalog(features = []) {
  const catalog = new Map();
  for (const feature of Array.isArray(features) ? features : []) {
    const props = feature?.props || {};
    for (const key of Object.keys(props)) {
      if (!isMeasureKey(key)) continue;
      const value = measureValue(props, key);
      if (value === null) continue;
      const entry = catalog.get(key) || {
        key,
        label: measureLabel(key),
        unit: measureUnit(key, props),
        count: 0,
        min: value,
        max: value,
        values: [],
      };
      entry.count += 1;
      entry.values.push(value);
      entry.min = Math.min(entry.min, value);
      entry.max = Math.max(entry.max, value);
      catalog.set(key, entry);
    }
  }
  return [...catalog.values()]
    .map(({ values, ...entry }) => ({ ...entry, bins: histogramBins(values) }))
    .sort(
      (left, right) =>
        right.count - left.count || left.key.localeCompare(right.key),
    );
}

/**
 * Bivariate crossing: three classes per measure, taken from the quantiles of
 * the very readings the layer draws. No thresholds are invented: the class
 * breaks are actual data values, so a skewed field still fills its three
 * classes with points.
 */
export const BIVARIATE_CLASSES = 3;

/** Row = class of measure A (low→high), column = class of measure B. */
export const BIVARIATE_COLORS = Object.freeze([
  '#e6e6e6',
  '#b8d4e9',
  '#5f9fd0',
  '#e7b8d0',
  '#a8a9cc',
  '#5c6f9c',
  '#c9659f',
  '#8b5790',
  '#3d3d78',
]);

export function quantileBreaks(values, classes = BIVARIATE_CLASSES) {
  const numbers = (Array.isArray(values) ? values : [])
    .map(Number)
    .filter((value) => Number.isFinite(value))
    .sort((left, right) => left - right);
  const count = Math.max(2, Math.min(9, Math.floor(classes) || 3));
  if (!numbers.length) return [];
  const breaks = [];
  for (let index = 1; index < count; index += 1) {
    const at = Math.min(
      numbers.length - 1,
      Math.floor((index * numbers.length) / count),
    );
    breaks.push(numbers[at]);
  }
  return breaks;
}

/** Class index (0…classes-1) of one reading against real quantile breaks. */
export function bivariateClass(value, breaks) {
  let index = 0;
  for (const edge of Array.isArray(breaks) ? breaks : []) {
    if (Number(value) > edge) index += 1;
  }
  return Math.min(BIVARIATE_CLASSES - 1, Math.max(0, index));
}

/**
 * A finer density grid than the 3×3 crossing: equal-width bins over the real
 * min–max of each field. Six by six is small enough to read in the legend and
 * fine enough to show structure the nine classes hide.
 */
export const BIVARIATE_DENSITY_SIZE = 6;

/** Row/column of one reading in the density grid, clamped to the last bin. */
export function bivariateDensityIndex(
  value,
  min,
  max,
  size = BIVARIATE_DENSITY_SIZE,
) {
  if (value === null || value === undefined || value === '') return -1;
  const number = Number(value);
  const low = Number(min);
  const high = Number(max);
  if (
    !Number.isFinite(number) ||
    !Number.isFinite(low) ||
    !Number.isFinite(high)
  )
    return -1;
  if (!(high > low)) return 0;
  const bin = Math.floor(((number - low) / (high - low)) * size);
  return Math.min(size - 1, Math.max(0, bin));
}

/** Explicit edges and labels for one axis of the density grid. */
export function bivariateDensityBins(min, max, size = BIVARIATE_DENSITY_SIZE) {
  const low = Number(min);
  const high = Number(max);
  const count = Math.max(1, Number(size) | 0);
  const span = Number.isFinite(low) && Number.isFinite(high) ? high - low : 0;
  return Array.from({ length: count }, (_, index) => ({
    index,
    from: span ? low + (span * index) / count : low,
    to: span ? low + (span * (index + 1)) / count : high,
  }));
}

/** Cell index of a class pair, row-major: A low → high, B low → high. */
export function bivariateCell(aClass, bClass) {
  const row = Math.min(BIVARIATE_CLASSES - 1, Math.max(0, Number(aClass) | 0));
  const column = Math.min(
    BIVARIATE_CLASSES - 1,
    Math.max(0, Number(bClass) | 0),
  );
  return row * BIVARIATE_CLASSES + column;
}

/**
 * The distribution of a measure over equal-width bins, from the same readings
 * the range is built from. `bins` is the count per bin, left to right; a flat
 * field (min === max) is one bin holding every reading.
 */
export function histogramBins(values, requested = 8) {
  const numbers = (Array.isArray(values) ? values : []).filter((value) =>
    Number.isFinite(Number(value)),
  );
  if (!numbers.length) return [];
  const min = Math.min(...numbers);
  const max = Math.max(...numbers);
  const binCount = Math.max(1, Math.min(12, Math.floor(requested) || 8));
  if (max === min) return [{ from: min, to: max, count: numbers.length }];
  const step = (max - min) / binCount;
  const bins = Array.from({ length: binCount }, (_, index) => ({
    from: min + index * step,
    to: index === binCount - 1 ? max : min + (index + 1) * step,
    count: 0,
  }));
  for (const value of numbers) {
    const index = Math.min(
      binCount - 1,
      Math.max(0, Math.floor((value - min) / step)),
    );
    bins[index].count += 1;
  }
  return bins;
}

/** Range, coverage and distribution of one measure across the drawn points. */
export function measureRange(features = [], key, { bins = 8 } = {}) {
  let count = 0;
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  let unit = '';
  const values = [];
  for (const feature of Array.isArray(features) ? features : []) {
    const props = feature?.props || {};
    const value = measureValue(props, key);
    if (value === null) continue;
    count += 1;
    values.push(value);
    min = Math.min(min, value);
    max = Math.max(max, value);
    if (!unit) unit = measureUnit(key, props);
  }
  if (!count) return null;
  return {
    key,
    label: measureLabel(key),
    unit,
    count,
    min,
    max,
    bins: histogramBins(values, bins),
  };
}
