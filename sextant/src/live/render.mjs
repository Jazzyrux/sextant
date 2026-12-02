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
