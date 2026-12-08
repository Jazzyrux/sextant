/**
 * @module viz/colorRamp
 * @description A value → colour ramp, shared by every thematic layer.
 *
 * The layers each carry their own hand-written palettes, and two of them
 * (FIRMS intensity, GDP levels) also had to re-derive their break points from
 * the data on every refresh. This module is the one implementation: parse the
 * colours the app already uses, interpolate between stops, cut the domain into
 * classes from the values themselves, and publish a legend a canvas or a DOM
 * element can paint.
 *
 * PURE: no Cesium, no DOM, no i18n. Labels are the caller's business, so a
 * legend can be translated without this module knowing a language.
 */

/** Stops are `{ at: 0..1, color: <css> }`, in any order. */
const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const RGB = /^rgba?\(([^)]+)\)$/i;

/**
 * Parse a CSS colour into `[r, g, b, a]` with alpha in 0..1.
 * An unknown colour returns null rather than black: a mis-typed palette entry
 * must be visible in a test, not silently paint an ocean black.
 * @param {string} css
 * @returns {[number, number, number, number]|null}
 */
export function parseColor(css) {
  const text = String(css ?? '').trim();
  const hex = text.match(HEX);
  if (hex) {
    const digits = hex[1];
    if (digits.length === 3) {
      const [r, g, b] = digits
        .split('')
        .map((digit) => Number.parseInt(`${digit}${digit}`, 16));
      return [r, g, b, 1];
    }
    const value = Number.parseInt(digits.slice(0, 6), 16);
    const alpha =
      digits.length === 8
        ? Math.round((Number.parseInt(digits.slice(6, 8), 16) / 255) * 1000) /
          1000
        : 1;
    return [(value >> 16) & 255, (value >> 8) & 255, value & 255, alpha];
  }
  const rgb = text.match(RGB);
  if (rgb) {
    // Keep the raw tokens: the alpha slot is either a 0..1 number or a CSS
    // percentage, and parsing first would erase the `%` that tells them apart.
    const tokens = rgb[1].split(/[,/\s]+/).filter(Boolean);
    const parts = tokens.map((token) => Number.parseFloat(token));
    if (parts.length < 3 || !parts.slice(0, 3).every(Number.isFinite))
      return null;
    const rgbParts = parts
      .slice(0, 3)
      .map((part) => Math.max(0, Math.min(255, part)));
    const alphaToken = tokens[3];
    const rawAlpha = Number.parseFloat(alphaToken ?? '1');
    const alpha = String(alphaToken ?? '').includes('%')
      ? Math.max(0, Math.min(1, rawAlpha / 100))
      : Math.max(0, Math.min(1, Number.isFinite(rawAlpha) ? rawAlpha : 1));
    return [...rgbParts, alpha];
  }
  return null;
}

/** `[r, g, b, a]` back to a CSS colour every renderer accepts. */
export function cssColor([r, g, b, a = 1]) {
  const channel = (value) => Math.max(0, Math.min(255, Math.round(value)));
  const alpha = Math.max(0, Math.min(1, Number(a)));
  return `rgba(${channel(r)}, ${channel(g)}, ${channel(b)}, ${alpha})`;
}

/** Palette presets, all readable on a dark globe. */
export const RAMP_PRESETS = Object.freeze({
  thermal: Object.freeze([
    { at: 0, color: '#0d2137' },
    { at: 0.35, color: '#c2410c' },
    { at: 0.7, color: '#f59e0b' },
    { at: 1, color: '#fef3c7' },
  ]),
  ice: Object.freeze([
    { at: 0, color: '#0b2545' },
    { at: 0.5, color: '#38bdf8' },
    { at: 1, color: '#e0f2fe' },
  ]),
  viridis: Object.freeze([
    { at: 0, color: '#440154' },
    { at: 0.25, color: '#3b528b' },
    { at: 0.5, color: '#21918c' },
    { at: 0.75, color: '#5ec962' },
    { at: 1, color: '#fde725' },
  ]),
  diverging: Object.freeze([
    { at: 0, color: '#2166ac' },
    { at: 0.5, color: '#f7f7f7' },
    { at: 1, color: '#b2182b' },
  ]),
});

/**
 * Normalise stops: parsed colours, clamped positions, ascending order, and a
 * first stop at 0 plus a last at 1 so a value outside the data still lands on
 * the ramp's ends instead of on `undefined`.
 * @param {Array<{at:number,color:string}>} stops
 * @returns {Array<{at:number, rgba:[number,number,number,number]}>}
 */
export function normalizeStops(stops) {
  const parsed = [];
  for (const stop of Array.isArray(stops) ? stops : []) {
    const rgba = parseColor(stop?.color);
    if (!rgba) continue;
    const at = Number(stop?.at);
    if (!Number.isFinite(at)) continue;
    parsed.push({ at: Math.max(0, Math.min(1, at)), rgba });
  }
  parsed.sort((left, right) => left.at - right.at);
  if (!parsed.length) throw new TypeError('A ramp needs at least one colour');
  if (parsed[0].at > 0) parsed.unshift({ at: 0, rgba: parsed[0].rgba });
  const last = parsed[parsed.length - 1];
  if (last.at < 1) parsed.push({ at: 1, rgba: last.rgba });
  return parsed;
}

/**
 * Interpolate a normalised ramp. Alpha interpolates too, so a ramp can fade
 * from transparent to solid without a second parameter.
 * @param {Array<{at:number, rgba:number[]}>} normalized
 * @param {number} t
 * @returns {string} CSS colour
 */
export function rampColorAt(normalized, t) {
  const value = Math.max(0, Math.min(1, Number(t) || 0));
  for (let index = 0; index < normalized.length - 1; index += 1) {
    const left = normalized[index];
    const right = normalized[index + 1];
    if (value > right.at) continue;
    const span = right.at - left.at;
    const progress = span <= 0 ? 0 : (value - left.at) / span;
    return cssColor([
      left.rgba[0] + (right.rgba[0] - left.rgba[0]) * progress,
      left.rgba[1] + (right.rgba[1] - left.rgba[1]) * progress,
      left.rgba[2] + (right.rgba[2] - left.rgba[2]) * progress,
      left.rgba[3] + (right.rgba[3] - left.rgba[3]) * progress,
    ]);
  }
  return cssColor(normalized[normalized.length - 1].rgba);
}

/** Ascending, unique break points from the values actually measured. */
export function quantileBreaks(values, count = 5) {
  const numbers = (Array.isArray(values) ? values : [])
    // A blank cell is missing data; counting it as 0 would pull every break
    // towards a value nobody measured.
    .filter((value) => value !== null && value !== undefined && value !== '')
    .map((value) => Number(value))
    .filter(Number.isFinite)
    .sort((left, right) => left - right);
  if (!numbers.length) return [];
  const classes = Math.max(1, Math.min(9, Math.floor(Number(count) || 5)));
  const breaks = [];
  for (let index = 1; index <= classes; index += 1) {
    const position = (index / classes) * (numbers.length - 1);
    const low = Math.floor(position);
    const high = Math.ceil(position);
    const value =
      numbers[low] + (numbers[high] - numbers[low]) * (position - low);
    if (!breaks.length || value > breaks[breaks.length - 1]) breaks.push(value);
  }
  return breaks;
}

/** Equal-interval breaks, for a domain whose spacing is already meaningful. */
export function equalBreaks(min, max, count = 5) {
  const low = Number(min);
  const high = Number(max);
  if (!Number.isFinite(low) || !Number.isFinite(high) || high <= low) return [];
  const classes = Math.max(1, Math.min(9, Math.floor(Number(count) || 5)));
  const step = (high - low) / classes;
  return Array.from({ length: classes }, (_, index) =>
    index === classes - 1 ? high : low + step * (index + 1),
  );
}

/**
 * Build a scale: values → class → colour, with the legend rows the panel needs.
 *
 * `breaks` may be given directly (a published classification) or derived from
 * the values (quantiles). A value outside the domain clamps into the end class;
 * there is no "wrap around", which on a map reads as a data error.
 *
 * @param {object} options
 * @param {Array<number>} [options.values]
 * @param {Array<number>} [options.breaks]
 * @param {Array<{at:number,color:string}>|string} [options.stops]
 * @param {number} [options.count]
 * @param {string} [options.noDataColor]
 * @returns {{
 *   stops: Array<object>,
 *   breaks: number[],
 *   domain: {min:number,max:number}|null,
 *   colorFor: (value:number)=>string|null,
 *   classOf: (value:number)=>number,
 *   legend: (format?:(value:number)=>string)=>Array<object>,
 * }}
 */
export function createRampScale({
  values = [],
  breaks = null,
  stops = RAMP_PRESETS.thermal,
  count = 5,
  noDataColor = 'rgba(120, 132, 146, 0.28)',
} = {}) {
  const normalized = normalizeStops(
    typeof stops === 'string' ? RAMP_PRESETS[stops] : stops,
  );
  const cuts =
    Array.isArray(breaks) && breaks.length
      ? breaks
          .map((value) => Number(value))
          .filter(Number.isFinite)
          .sort((left, right) => left - right)
      : quantileBreaks(values, count);
  const numbers = (Array.isArray(values) ? values : [])
    .filter((value) => value !== null && value !== undefined && value !== '')
    .map((value) => Number(value))
    .filter(Number.isFinite)
    .sort((left, right) => left - right);
  const min = cuts.length ? Math.min(numbers[0] ?? cuts[0], cuts[0]) : null;
  const max = cuts.length
    ? Math.max(numbers[numbers.length - 1] ?? cuts.at(-1), cuts.at(-1))
    : null;
  const domain = cuts.length ? { min, max } : null;

  function classOf(value) {
    // `Number(null)` is 0: a blank cell must not land in the coldest class.
    if (value === null || value === undefined || value === '') return -1;
    const number = Number(value);
    if (!Number.isFinite(number) || !cuts.length) return -1;
    for (let index = 0; index < cuts.length; index += 1)
      if (number <= cuts[index]) return index;
    return cuts.length - 1;
  }

  function colorFor(value) {
    const index = classOf(value);
    if (index < 0) return null;
    const classes = cuts.length;
    // Class 0 starts at the domain minimum, so a scale of n cuts paints n
    // bands, not n+1: the ramp's `at` is the band's own centre.
    const t = classes <= 1 ? 0.5 : (index + 0.5) / classes;
    return rampColorAt(normalized, t);
  }

  function legend(format = (value) => String(value)) {
    return cuts.map((cut, index) => ({
      from: index === 0 ? (domain ? domain.min : cut) : cuts[index - 1],
      to: cut,
      color: colorFor(cut),
      label: `${format(index === 0 ? (domain ? domain.min : cut) : cuts[index - 1])} – ${format(cut)}`,
    }));
  }

  return {
    stops: normalized,
    breaks: cuts,
    domain,
    noDataColor,
    colorFor,
    classOf,
    legend,
  };
}
