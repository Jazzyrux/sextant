/**
 * View state for the live-sources panel.
 *
 * The panel renders 13 847 registry rows: what the bar says, in which order
 * the rows appear and where the keyboard is must stay readable while the data
 * itself does not change. Everything here is pure, so the panel can keep
 * rendering the catalogue while each rule is tested without Cesium or a DOM.
 */
import { msg } from '../../i18n/marker.js';

/** Sort orders offered by the panel, in display order. */
export const LIVE_SOURCE_SORTS = Object.freeze([
  Object.freeze({ id: 'catalogue', label: msg('Catalogue') }),
  Object.freeze({ id: 'name', label: msg('Nom') }),
  Object.freeze({ id: 'family', label: msg('Famille') }),
  Object.freeze({ id: 'freshness', label: msg('Fraîcheur') }),
]);

export const DEFAULT_SOURCE_SORT = 'catalogue';

/** Panel-local preference; it is a reading choice, not application state. */
export const SOURCE_SORT_STORAGE_KEY = 'gev:live-sources:sort:v1';

const SORT_IDS = new Set(LIVE_SOURCE_SORTS.map((entry) => entry.id));

/**
 * A stored or published value reduced to one offered order.
 * @param {unknown} value
 * @returns {'catalogue'|'name'|'family'|'freshness'}
 */
export function normalizeSourceSort(value) {
  const id = String(value ?? '');
  return SORT_IDS.has(id) ? id : DEFAULT_SOURCE_SORT;
}

/**
 * Read the panel's remembered order. A missing, stale or unreadable entry
 * falls back to the catalogue order instead of throwing (private browsing and
 * a full quota both make `getItem` throw).
 * @param {{getItem?: Function}} [storage]
 */
export function readSourceSort(storage) {
  try {
    return normalizeSourceSort(storage?.getItem?.(SOURCE_SORT_STORAGE_KEY));
  } catch {
    return DEFAULT_SOURCE_SORT;
  }
}

/**
 * Remember the panel's order and return the value that was stored.
 * @param {{setItem?: Function}} [storage]
 * @param {unknown} sort
 */
export function writeSourceSort(storage, sort) {
  const value = normalizeSourceSort(sort);
  try {
    storage?.setItem?.(SOURCE_SORT_STORAGE_KEY, value);
  } catch {
    // A refused write only loses the preference; the panel keeps working.
  }
  return value;
}

/**
 * Which filters currently narrow the registry, for the bar's counter and its
 * clear button. A blank query is not a filter.
 * @param {{query?: string, family?: string, protocol?: string, drawingOnly?: boolean}} [filters]
 */
export function liveSourceFilterState({
  query = '',
  family = '',
  protocol = '',
  drawingOnly = false,
} = {}) {
  const kinds = [];
  if (String(query ?? '').trim()) kinds.push('query');
  if (family) kinds.push('family');
  if (protocol) kinds.push('protocol');
  if (drawingOnly) kinds.push('drawing');
  return { count: kinds.length, active: kinds.length > 0, kinds };
}

/** The layer a registry entry draws through, in the panel's vocabulary. */
export function layerIdOfSource(entry) {
  return String(entry?.group || entry?.id || '');
}

const FOLD = (value) =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const byName = (left, right) =>
  FOLD(left?.name || left?.id).localeCompare(FOLD(right?.name || right?.id)) ||
  String(left?.id ?? '').localeCompare(String(right?.id ?? ''));

/**
 * Order the filtered registry without mutating it.
 *
 * `catalogue` keeps the registry/search order; `name` and `family` fold
 * accents so "Énergie" sorts with "Energie"; `freshness` puts the layer that
 * reported most recently first and layers that never reported last, read from
 * the panel's own layer rows (a source carries no timestamp of its own).
 *
 * @param {Array<object>} entries
 * @param {unknown} sort
 * @param {{freshness?: Map<string, number>}} [options]
 */
export function sortLiveSources(entries, sort, { freshness = new Map() } = {}) {
  const list = Array.isArray(entries) ? [...entries] : [];
  const mode = normalizeSourceSort(sort);
  if (mode === 'catalogue') return list;
  if (mode === 'name') return list.sort(byName);
  if (mode === 'family') {
    return list.sort(
      (left, right) =>
        FOLD(left?.family).localeCompare(FOLD(right?.family)) ||
        byName(left, right),
    );
  }
  const ageMs = (entry) => Number(freshness.get(layerIdOfSource(entry))) || 0;
  return list.sort(
    (left, right) => ageMs(right) - ageMs(left) || byName(left, right),
  );
}

const ABSOLUTE_URL = /\bhttps?:\/\/([^\s/]+)([^\s]*)/g;

/**
 * One error as the panel shows it: a single line, no absolute URL, and never
 * long enough to push the card's actions off screen.
 *
 * Adapters report `HTTP 503 http://host/api/...`; the host and the path say
 * what failed, the protocol and the query string do not.
 *
 * @param {unknown} text
 * @param {{maxLength?: number}} [options]
 */
export function readableFeedError(text, { maxLength = 140 } = {}) {
  if (typeof text !== 'string') return '';
  const collapsed = text.replace(/\s+/g, ' ').trim();
  if (!collapsed) return '';
  const withoutOrigin = collapsed.replace(
    ABSOLUTE_URL,
    (_, host, rest) => `${host}${String(rest || '').split('?')[0]}`,
  );
  const limit = Math.max(16, Math.trunc(Number(maxLength) || 140));
  if (withoutOrigin.length <= limit) return withoutOrigin;
  const head = withoutOrigin.slice(0, limit - 1);
  const space = head.lastIndexOf(' ');
  return `${(space > limit / 2 ? head.slice(0, space) : head).trimEnd()}…`;
}

/** What a key press asks the list to do, if anything. */
export const SOURCE_KEY_ACTIONS = Object.freeze({
  ArrowDown: 'move',
  ArrowUp: 'move',
  Home: 'move',
  End: 'move',
  Enter: 'activate',
  Escape: 'exit',
});

/**
 * @param {string} key
 * @returns {'move'|'activate'|'exit'|null}
 */
export function sourceKeyAction(key) {
  return SOURCE_KEY_ACTIONS[key] || null;
}

/**
 * The row a movement key lands on. `current` is the active row index, or a
 * negative number when the list has none yet: ArrowDown then enters the list
 * from the top and ArrowUp from the bottom.
 *
 * @param {string} key
 * @param {number} current
 * @param {number} total
 * @returns {number|null} `null` when the list is empty or the key is not a
 *   movement key.
 */
export function nextSourceIndex(key, current, total) {
  const count = Math.max(0, Math.trunc(Number(total) || 0));
  if (!count) return null;
  const from = Number.isInteger(current) && current >= 0 ? current : -1;
  if (key === 'ArrowDown') return Math.min(from + 1, count - 1);
  if (key === 'ArrowUp') return Math.max(from - 1, 0);
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return null;
}

/**
 * A stable DOM id for one row, so the listbox can point at its active row
 * with `aria-activedescendant`. Registry ids carry `:` and `/`; the id keeps
 * only characters an HTML id can hold.
 * @param {unknown} id
 */
export function sourceRowDomId(id) {
  const safe = String(id ?? '')
    .trim()
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `ls-source-row-${safe || 'source'}`;
}
