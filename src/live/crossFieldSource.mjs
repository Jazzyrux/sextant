/**
 * Extension point for a per-zone dataset that is not a point feed.
 *
 * The bivariate engine is generic: it crosses any two numeric fields published
 * by the same features, and draws the 3×3 class grid from their real quantiles.
 * A future "GDP per postal code × businesses per sector" source therefore does
 * not need any engine or legend change. It only has to produce one feature per
 * zone, with both readings in `props`:
 *
 *   {
 *     id: '75001',                    // postal code (stable zone id)
 *     lat: 48.862, lon: 2.336,        // centroid used to place the zone
 *     props: { gdp: 84213, businesses: 1240 }
 *   }
 *
 * `createCrossFieldSource` is that adapter contract: give it a loader that
 * joins the two upstream datasets by postal code and returns rows, and it
 * returns a live-source descriptor whose `features()` is the snapshot feature
 * list. Register the descriptor as a live layer entry (id, name, family) and
 * the existing layer module paints it, the panel lists it, and selecting
 * `gdp` + `businesses` in the two "Mesure / Croiser avec" selects shows the
 * crossing — with no change to `layer.mjs`, `presentation.mjs` or the legend.
 *
 * The loader is the only place that knows about the upstream flux (CSV, API,
 * postal-code polygons → centroids). Keeping it here means a real polygon
 * choropleth can later replace the centroids without touching the crossing
 * engine, which only ever reads `props`.
 */
import { msg } from '../i18n/marker.js';

export const CROSS_FIELD_SOURCE_EXAMPLE = Object.freeze({
  id: 'gdp-businesses-postal',
  name: 'PIB × entreprises par code postal',
  family: 'Économie et échanges',
  fields: Object.freeze({
    a: Object.freeze({ key: 'gdp', label: msg('PIB'), unit: '€' }),
    b: Object.freeze({
      key: 'businesses',
      label: msg('Entreprises'),
      unit: '',
    }),
  }),
});

/**
 * Normalize joined rows into live features. Rows missing a coordinate or one
 * of the two readings are dropped: a zone without both axes has no place in a
 * crossing, and inventing a zero would put it in the wrong cell.
 *
 * @param {Array<object>} rows Joined rows, one per zone.
 * @param {{a: {key: string}, b: {key: string}, idKey?: string, latKey?: string, lonKey?: string, labelKey?: string}} fields
 * @returns {Array<{id: string, lat: number, lon: number, props: Record<string, string|number>}>}
 */
export function normalizeCrossFieldRows(
  rows,
  {
    a,
    b,
    idKey = 'id',
    latKey = 'lat',
    lonKey = 'lon',
    labelKey = 'label',
  } = {},
) {
  if (!a?.key || !b?.key || a.key === b.key) {
    throw new TypeError('A cross-field source needs two distinct field keys');
  }
  const list = Array.isArray(rows) ? rows : [];
  const features = [];
  for (const row of list) {
    if (!row || typeof row !== 'object') continue;
    const id = String(row[idKey] ?? '').trim();
    const lat = Number(row[latKey]);
    const lon = Number(row[lonKey]);
    const valueA = Number(row[a.key]);
    const valueB = Number(row[b.key]);
    if (!id || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
    if (!Number.isFinite(valueA) || !Number.isFinite(valueB)) continue;
    const props = { [a.key]: valueA, [b.key]: valueB };
    const label = String(row[labelKey] ?? '').trim();
    if (label) props.label = label;
    features.push({ id, lat, lon, props });
  }
  return features;
}

/**
 * Build a live-source descriptor from a loader and a pair of field labels.
 *
 * The descriptor is deliberately minimal and Cesium-free; it is the seam a
 * future PIB/entreprises flux plugs into. Test it, add it to the live registry
 * with `id`/`name`/`family`, and the crossing controls pick it up through the
 * normal measure catalog.
 *
 * @param {{id: string, name?: string, family?: string, fields: {a: {key: string, label?: string, unit?: string}, b: {key: string, label?: string, unit?: string}}, load: (options?: {signal?: AbortSignal}) => Promise<Array<object>>}} spec
 */
export function createCrossFieldSource({
  id,
  name = id,
  family = 'Économie et échanges',
  fields,
  load,
} = {}) {
  if (typeof id !== 'string' || !id.trim()) {
    throw new TypeError('A cross-field source requires an id');
  }
  if (typeof load !== 'function') {
    throw new TypeError('A cross-field source requires a load(rows) function');
  }
  if (!fields?.a?.key || !fields?.b?.key || fields.a.key === fields.b.key) {
    throw new TypeError('A cross-field source needs two distinct field keys');
  }
  const spec = {
    id: id.trim(),
    name,
    family,
    fields: {
      a: { ...fields.a },
      b: { ...fields.b },
    },
  };
  return Object.freeze({
    ...spec,
    /**
     * Snapshot features for the existing live module. Add a `fetchedAt` if the
     * loader knows when the upstream data was published.
     */
    async features({ signal } = {}) {
      const rows = await load({ signal });
      return normalizeCrossFieldRows(rows, {
        a: fields.a,
        b: fields.b,
      });
    },
  });
}
