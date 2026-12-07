/**
 * How the macro layer reads on the globe.
 *
 * A point declares what it measures — inhabitants from a census, companies
 * from a national register, rows from a table — and the layer treats them the
 * same way: size follows the measured value, the label names the metric, colour
 * says where the point comes from. A point without a measurement stays small
 * and neutral: missing is not zero.
 *
 * The metric keys are the ones `server/agents/layerItems.js` writes, so a
 * snapshot built by any protocol (MCP, CKAN, udata, register) reads here
 * without a per-source branch.
 */
import { msg } from '../../i18n/marker.js';

export const MACRO_LAYER_ID = 'macro';

export const LAYER_METRICS = Object.freeze({
  population: Object.freeze({
    key: 'population',
    label: msg('habitants'),
    short: msg('hab.'),
  }),
  companies: Object.freeze({
    key: 'companies',
    label: msg('entreprises'),
    short: msg('entreprises'),
  }),
  establishments: Object.freeze({
    key: 'establishments',
    label: msg('établissements'),
    short: msg('établissements'),
  }),
  records: Object.freeze({
    key: 'records',
    label: msg('lignes'),
    short: msg('lignes'),
  }),
});

export const MACRO_COLORS = Object.freeze({
  FR: '#7fe3ff',
  CN: '#ffb14e',
  unknown: '#9ca6b0',
});

// World Bank regions give every country a stable colour without pretending it
// has a fine-grained source. The point's `granularity` still says `country`.
export const MACRO_REGION_COLORS = Object.freeze({
  ECS: '#7fe3ff',
  NAC: '#b79cff',
  LCN: '#57e0a0',
  MEA: '#ffd166',
  SAS: '#ff8f6b',
  SSF: '#9ce37d',
  EAS: '#63c5ff',
  unknown: '#9ca6b0',
});

// A register point is not a population point wearing another label: it gets
// its own colour so a company layer never reads as a census one.
export const MACRO_METRIC_COLORS = Object.freeze({
  companies: '#ffd166',
  establishments: '#ffb14e',
  records: '#9ca6b0',
});

function finite(value) {
  if (value === null || value === undefined || value === '') return null;
  const numeric = Number(String(value).replace(',', '.'));
  return Number.isFinite(numeric) ? numeric : null;
}

/** The metric a point carries, with its measured value when there is one. */
export function macroMetric(point) {
  const declared = String(
    point?.metric || point?.metricKey || '',
  ).toLowerCase();
  if (LAYER_METRICS[declared]) {
    const value = finite(point?.value);
    return {
      ...LAYER_METRICS[declared],
      value: value !== null ? value : finite(point?.population),
    };
  }
  const population = finite(point?.population);
  if (population !== null)
    return { ...LAYER_METRICS.population, value: population };
  const value = finite(point?.value);
  if (value !== null) return { ...LAYER_METRICS.records, value };
  return { key: 'none', label: null, short: null, value: null };
}

export function macroColor(country, region, metric) {
  const measured = String(metric || '').toLowerCase();
  if (MACRO_METRIC_COLORS[measured]) return MACRO_METRIC_COLORS[measured];
  const code = String(country || '').toUpperCase();
  if (MACRO_COLORS[code] && code !== 'unknown') return MACRO_COLORS[code];
  return (
    MACRO_REGION_COLORS[String(region || '').toUpperCase()] ||
    MACRO_REGION_COLORS.unknown
  );
}

/** Size from the point's own measurement; a number is still accepted. */
export function macroSize(point) {
  const value =
    typeof point === 'object' && point !== null
      ? macroMetric(point).value
      : Number(point);
  if (!Number.isFinite(value) || value <= 0) return 5;
  return Math.max(5, Math.min(18, Math.round(4 + Math.log10(value + 1) * 2)));
}

export function macroLabel(point) {
  const name = point?.name || point?.postalCode || 'Sans nom';
  const metric = macroMetric(point);
  if (
    metric.value !== null &&
    metric.key !== 'population' &&
    metric.key !== 'none'
  ) {
    const formatted = new Intl.NumberFormat('fr-FR', {
      maximumFractionDigits: 0,
    }).format(metric.value);
    return `${name} · ${formatted} ${metric.label}`;
  }
  if (Number.isFinite(point?.population)) {
    const formatted = new Intl.NumberFormat('fr-FR', {
      maximumFractionDigits: 0,
    }).format(point.population);
    return `${name} · ${formatted} hab.`;
  }
  if (point?.postalCode) return `${name} · ${point.postalCode}`;
  return name;
}

/** Counts per metric, for the layer's status line. */
export function macroMetrics(points = []) {
  const totals = {};
  for (const point of points) {
    const key =
      point?.metric ||
      (Number.isFinite(point?.population) ? 'population' : 'none');
    totals[key] = (totals[key] || 0) + 1;
  }
  return totals;
}
