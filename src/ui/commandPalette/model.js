/**
 * Command palette model: pure search, ranking, grouping and keyboard-index
 * math. It imports nothing and touches no DOM; the view renders it and asks
 * the application to run the command it picked.
 *
 * A command is `{ id, group, label, icon?, keywords?, run }`. Labels are the
 * text a locale translates; the remaining fields are presentation data.
 *
 * @module ui/commandPalette/model
 */

/** Groups in the order the list shows them. */
export const COMMAND_GROUPS = Object.freeze(['styles', 'panels', 'layers']);

/** Characters that begin a word, used to favour a match at a boundary. */
const WORD_BOUNDARY = /[\s\-_/.:()[\]·,]/;

/**
 * Text folded for search: no diacritics, lower case, trimmed. 'Défib' →
 * 'defib', 'Ёжик' → 'ежик'.
 * @param {unknown} text
 * @returns {string}
 */
export function foldSearchText(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .trim();
}

/**
 * Whether every character of `needle` appears in `haystack`, in order.
 * @param {string} needle Folded query.
 * @param {string} haystack Folded text.
 * @returns {boolean}
 */
export function isSubsequence(needle, haystack) {
  let at = 0;
  for (const character of haystack) {
    if (character === needle[at]) at += 1;
    if (at === needle.length) return true;
  }
  return needle.length === 0;
}

/** Index of `needle` at a word start, or -1. Index 0 counts as a prefix. */
function wordStartIndex(haystack, needle) {
  let from = 0;
  while (from < haystack.length) {
    const index = haystack.indexOf(needle, from);
    if (index < 0) return -1;
    const before = index === 0 ? '' : haystack[index - 1];
    if (index > 0 && WORD_BOUNDARY.test(before)) return index;
    from = index + 1;
  }
  return -1;
}

/** Gaps between matched characters, or -1 when not a subsequence. */
function subsequenceGaps(haystack, needle) {
  let at = 0;
  let gaps = 0;
  for (
    let index = 0;
    index < haystack.length && at < needle.length;
    index += 1
  ) {
    if (haystack[index] === needle[at]) at += 1;
    else if (at > 0) gaps += 1;
  }
  return at === needle.length ? gaps : -1;
}

/**
 * How well `text` answers `query`: higher is better, -1 means no match.
 * Exact match beats a prefix, a prefix beats a word start, a word start beats
 * any substring, and a substring beats a scattered subsequence.
 * @param {string} query
 * @param {string} text
 * @returns {number}
 */
export function matchScore(query, text) {
  const needle = foldSearchText(query);
  if (!needle) return 0;
  const haystack = foldSearchText(text);
  if (!haystack) return -1;
  if (haystack === needle) return 1000;
  if (haystack.startsWith(needle))
    return 800 - Math.min(haystack.length - needle.length, 200);
  const boundary = wordStartIndex(haystack, needle);
  if (boundary > 0) return 600 - Math.min(boundary, 200);
  const index = haystack.indexOf(needle);
  if (index > 0) return 400 - Math.min(index, 200);
  const gaps = subsequenceGaps(haystack, needle);
  return gaps < 0 ? -1 : Math.max(1, 200 - Math.min(gaps, 150));
}

/**
 * The commands that answer `query`, best first. Without a query the declared
 * order is kept; `limit` caps the list either way.
 * @param {ReadonlyArray<object>} commands
 * @param {string} query
 * @param {{limit?: number}} [options]
 * @returns {Array<object>}
 */
export function rankCommands(commands, query, { limit = 60 } = {}) {
  const list = Array.isArray(commands) ? commands : [];
  const needle = foldSearchText(query);
  if (!needle) return list.slice(0, Math.max(0, limit));
  const scored = [];
  list.forEach((command, index) => {
    if (!command) return;
    const labelScore = matchScore(needle, command.label);
    const keywordScore = matchScore(needle, command.keywords);
    const score = Math.max(labelScore, keywordScore);
    if (score < 0) return;
    scored.push({ command, score, index });
  });
  scored.sort(
    (left, right) => right.score - left.score || left.index - right.index,
  );
  return scored.slice(0, Math.max(0, limit)).map((entry) => entry.command);
}

/**
 * The ranked list as groups, in `COMMAND_GROUPS` order. An unknown group
 * follows the known ones, in the order it first appears.
 * @param {ReadonlyArray<object>} commands
 * @returns {Array<{group: string, items: Array<object>}>}
 */
export function groupCommands(commands) {
  const byGroup = new Map();
  for (const command of Array.isArray(commands) ? commands : []) {
    if (!command) continue;
    const group = String(command.group ?? '');
    if (!byGroup.has(group)) byGroup.set(group, []);
    byGroup.get(group).push(command);
  }
  const order = [
    ...COMMAND_GROUPS.filter((group) => byGroup.has(group)),
    ...[...byGroup.keys()].filter((group) => !COMMAND_GROUPS.includes(group)),
  ];
  return order.map((group) => ({ group, items: byGroup.get(group) }));
}

/**
 * The active index after a step, wrapping at both ends. -1 means no command.
 * @param {number} current
 * @param {number} delta
 * @param {number} length
 * @returns {number}
 */
export function nextActiveIndex(current, delta, length) {
  const size = Number.isFinite(length) ? Math.floor(length) : 0;
  if (size <= 0) return -1;
  const step = Number.isFinite(delta) ? Math.trunc(delta) : 0;
  const from = Number.isInteger(current) && current >= 0 ? current % size : 0;
  return (((from + step) % size) + size) % size;
}

/**
 * A command id as a DOM id: only letters, digits, `-` and `_`.
 * @param {string} commandId
 * @returns {string}
 */
export function optionId(commandId) {
  return `command-palette-option-${String(commandId ?? '').replace(
    /[^a-zA-Z0-9_-]+/g,
    '-',
  )}`;
}
