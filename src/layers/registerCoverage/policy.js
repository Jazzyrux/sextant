/**
 * World register coverage, as a map layer.
 *
 * One dot per jurisdiction, coloured by how its register can be read — not by how
 * many companies are in it. The point of the layer is to show, at a glance, where
 * a collector can pull data and where it has to ask.
 */

export const REGISTER_COVERAGE_LAYER_ID = 'register-coverage';

export const ACCESS_COLORS = Object.freeze({
  'open-bulk': '#57e0a0',
  'open-api': '#7fe3ff',
  search: '#ffd166',
  paid: '#ff8f6b',
  fragmented: '#b79cff',
});

export const ACCESS_ORDER = Object.freeze([
  'open-bulk',
  'open-api',
  'search',
  'paid',
  'fragmented',
]);

export function accessColor(access) {
  return ACCESS_COLORS[access] || '#9ca6b0';
}

/** A blocked register is drawn hollow; an open one is filled. */
export function accessSize(access, book = 0) {
  const base =
    { 'open-bulk': 13, 'open-api': 11, search: 8, paid: 8, fragmented: 7 }[
      access
    ] || 8;
  const weight = Math.log10(Number(book) + 1) * 3;
  return Math.round(Math.max(7, Math.min(20, base + weight)));
}

/** Legend rows, in the order the coverage matters to a collector. */
export function accessLegend(byAccess = {}) {
  return ACCESS_ORDER.map((access) => ({
    access,
    color: accessColor(access),
    count: Number(byAccess[access] || 0),
  }));
}

/**
 * Where the book has records and the register offers no machine access: these
 * are the dots the layer draws as a warning, and the ones the unlock flow targets.
 */
export function priorityGaps(countries = [], limit = 12) {
  return countries
    .filter((country) => country.book > 0 && country.blocked)
    .sort((left, right) => right.book - left.book)
    .slice(0, limit);
}
