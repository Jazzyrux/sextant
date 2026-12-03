/**
 * One point shape for every layer, whatever produced it.
 *
 * The map does not care whether a row came from an MCP server, a CKAN portal,
 * a national register or a census file: it draws a position, a name and a
 * measured value. This module is that common shape.
 *
 * `population` was the only channel a point could carry, so a company register
 * — which publishes companies, not inhabitants — could be integrated and still
 * never reach the globe. It is no longer the only channel: a point declares
 * `metric` and `value`, and the layer sizes and labels all of them the same
 * way. `population` stays as an alias for the sources that already publish it,
 * so no existing snapshot changes meaning.
 *
 * Nothing here invents a measurement: a point without a value keeps
 * `value: null`, and the layer draws it small and neutral.
 */

export const LAYER_METRICS = Object.freeze({
  population: Object.freeze({ key: 'population', label: 'habitants', short: 'hab.' }),
  companies: Object.freeze({ key: 'companies', label: 'entreprises', short: 'entreprises' }),
  establishments: Object.freeze({
    key: 'establishments',
    label: 'établissements',
    short: 'établissements',
  }),
  records: Object.freeze({ key: 'records', label: 'lignes', short: 'lignes' }),
});

/** The metric a point carries, with its measured value when there is one. */
export function metricOf(point) {
  const declared = String(point?.metric || point?.metricKey || '').toLowerCase();
  if (LAYER_METRICS[declared]) {
    const value = finite(point?.value);
    return {
      ...LAYER_METRICS[declared],
      value: value !== null ? value : finite(point?.population),
    };
  }
  const population = finite(point?.population);
  if (population !== null) return { ...LAYER_METRICS.population, value: population };
  const value = finite(point?.value);
  if (value !== null) return { ...LAYER_METRICS.records, value };
  return { key: 'none', label: null, short: null, value: null };
}

/**
 * Flatten a source point onto the common shape. Idempotent, so a snapshot can
 * be normalised at write time and read time without drifting.
 */
export function normalizeLayerPoint(point) {
  if (!point || typeof point !== 'object') return null;
  const metric = metricOf(point);
  return {
    ...point,
    metric: metric.key,
    metricLabel: metric.label,
    value: metric.value,
    population:
      metric.key === 'population' ? metric.value : finite(point.population),
  };
}

/** What the layer is actually showing: one line per metric, measured apart. */
export function layerMetrics(points = []) {
  const metrics = {};
  for (const point of points) {
    const metric = metricOf(point);
    const entry =
      metrics[metric.key] ||
      (metrics[metric.key] = {
        key: metric.key,
        label: metric.label,
        points: 0,
        measured: 0,
        sum: 0,
      });
    entry.points += 1;
    if (metric.value !== null) {
      entry.measured += 1;
      entry.sum += metric.value;
    }
  }
  return { total: points.length, metrics };
}

function finite(value) {
  if (value === null || value === undefined || value === '') return null;
  const numeric = Number(String(value).replace(',', '.'));
  return Number.isFinite(numeric) ? numeric : null;
}
