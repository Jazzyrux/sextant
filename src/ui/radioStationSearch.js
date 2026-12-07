/**
 * Pure search over the Radio panel's published station directory. The panel
 * renders what RadioControls presents; this module only matches and orders
 * those rows, so it stays testable without Vue, the store or the globe.
 */

/**
 * Normalize text for a case- and accent-insensitive station search.
 * @param {unknown} text
 * @returns {string}
 */
export function normalizeRadioSearch(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * One station's searchable text: name, place, protocol, country and tags.
 * @param {object} station
 * @returns {string}
 */
export function radioStationHaystack(station) {
  const fields = [
    station?.name,
    station?.place,
    station?.protocol,
    station?.countryCode,
    ...(Array.isArray(station?.tags) ? station.tags : []),
  ];
  return normalizeRadioSearch(fields.filter(Boolean).join(' '));
}

/**
 * Whether a station matches every word of the query.
 * @param {object} station
 * @param {string} query
 * @returns {boolean}
 */
export function radioStationMatches(station, query) {
  const needle = normalizeRadioSearch(query);
  if (!needle) return true;
  const haystack = radioStationHaystack(station);
  return needle.split(' ').every((word) => haystack.includes(word));
}

/**
 * Filter the published directory, preserving catalog order.
 * @param {ReadonlyArray<object>} stations
 * @param {string} query
 * @param {number} [limit] Maximum rows to return.
 * @returns {object[]}
 */
export function filterRadioStations(stations, query, limit = Infinity) {
  const list = Array.isArray(stations) ? stations : [];
  const bounded = Number.isFinite(limit)
    ? Math.max(0, Math.floor(limit))
    : Infinity;
  const matches = [];
  for (const station of list) {
    if (!radioStationMatches(station, query)) continue;
    matches.push(station);
    if (matches.length >= bounded) break;
  }
  return matches;
}

/**
 * Move a list cursor with wrap-around.
 * @param {number} index Current index (-1 when nothing is selected).
 * @param {number} delta Direction: 1 moves down, -1 moves up.
 * @param {number} length Number of rows.
 * @returns {number} The next index, or -1 for an empty list.
 */
export function moveRadioStationCursor(index, delta, length) {
  const count = Math.max(0, Math.floor(Number(length) || 0));
  if (!count) return -1;
  const step = Number(delta) < 0 ? -1 : 1;
  const current = Math.min(
    count - 1,
    Math.max(-1, Math.floor(Number(index) || 0)),
  );
  const next = current + step;
  if (next < 0) return count - 1;
  if (next >= count) return 0;
  return next;
}

/**
 * Clamp a cursor to a list that shrank after a new query.
 * @param {number} index
 * @param {number} length
 * @returns {number} A valid index, or -1 for an empty list.
 */
export function clampRadioStationCursor(index, length) {
  const count = Math.max(0, Math.floor(Number(length) || 0));
  if (!count) return -1;
  return Math.min(count - 1, Math.max(0, Math.floor(Number(index) || 0)));
}
