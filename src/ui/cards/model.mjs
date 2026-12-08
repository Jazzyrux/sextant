// One information card, whatever the layer that produced it.
//
// Every family grew its own fiche: FIRMS a fire card with a "confidence · age ·
// satellite" line, iNaturalist a photo card with a creator line, CCTV a camera
// card with a frame age. They share the same questions — what is it, where does
// it come from, how fresh is it, what can I do with it — and each answered them
// in a different shape. This module is the one shape.
//
// It is pure: no DOM, no Cesium, no fetch. A layer builds a card from the fields
// it already has, the overlay host draws it, a panel lists it, the voice reads
// `cardSpokenText`. Nothing is invented: a line whose value is missing is
// returned as `absent` with the reason the source gave, and a card with no
// measured line says so instead of showing zeroes.
import { msg } from '../../i18n/index.js';

/** The only line kinds a card may carry. */
export const CARD_LINE_KINDS = Object.freeze([
  'text',
  'number',
  'percent',
  'date',
  'duration',
  'link',
]);

/** A card is fresh, stale (the source answered but late) or unavailable. */
export const CARD_STATES = Object.freeze(['fresh', 'stale', 'unavailable']);

/** The actions every card may offer, in the order a panel shows them. */
export const CARD_ACTION_IDS = Object.freeze(['focus', 'copy', 'source']);

/** Past this age, a card says it is stale instead of pretending to be live. */
export const CARD_STALE_AFTER_MS = 15 * 60_000;

const DEFAULT_ACTION_LABELS = Object.freeze({
  focus: msg('Centre on the map'),
  copy: msg('Copy'),
  source: msg('Open the source'),
});

function clean(value) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

function timestamp(value) {
  if (value === null || value === undefined || value === '') return null;
  const ms = typeof value === 'number' ? value : Date.parse(String(value));
  return Number.isFinite(ms) ? ms : null;
}

function absoluteUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' || url.protocol === 'http:'
      ? url.href
      : null;
  } catch {
    return null;
  }
}

/** A number with its unit, or null when the value is not a number. */
export function formatCardNumber(
  value,
  { locale, precision = null, unit = null } = {},
) {
  const number = Number(value);
  if (
    value === null ||
    value === undefined ||
    value === '' ||
    !Number.isFinite(number)
  )
    return null;
  const digits =
    precision === null
      ? Number.isInteger(number)
        ? 0
        : 2
      : Math.max(0, Math.min(6, Math.trunc(precision)));
  const formatted = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 0,
    maximumFractionDigits: digits,
  }).format(number);
  const suffix = clean(unit);
  return suffix ? `${formatted} ${suffix}` : formatted;
}

/** A fraction (0.42) as a percentage string, or null. */
export function formatCardPercent(value, { locale, precision = 0 } = {}) {
  const number = Number(value);
  if (value === null || value === undefined || !Number.isFinite(number))
    return null;
  return new Intl.NumberFormat(locale, {
    style: 'percent',
    minimumFractionDigits: 0,
    maximumFractionDigits: Math.max(0, Math.min(2, Math.trunc(precision))),
  }).format(number);
}

/** An instant as a readable date; UTC by default so a card reads the same everywhere. */
export function formatCardDate(
  value,
  { locale, timeZone = 'UTC', withTime = true } = {},
) {
  const ms = timestamp(value);
  if (ms === null) return null;
  return new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    ...(withTime ? { hour: '2-digit', minute: '2-digit', hour12: false } : {}),
    timeZone,
  }).format(new Date(ms));
}

/** A span in milliseconds as "2 h 05 min", "45 min" or "30 s". */
export function formatCardDuration(ms) {
  // `Number(null)` is 0, which would turn "no frame" into "1 s".
  if (valueMissing(ms)) return null;
  const span = Number(ms);
  if (!Number.isFinite(span) || span < 0) return null;
  if (span < 60_000) return `${Math.max(1, Math.round(span / 1000))} s`;
  const minutes = Math.round(span / 60_000);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours < 24)
    return rest
      ? `${hours} h ${String(rest).padStart(2, '0')} min`
      : `${hours} h`;
  const days = Math.floor(hours / 24);
  const restHours = hours % 24;
  return restHours ? `${days} d ${restHours} h` : `${days} d`;
}

function valueMissing(value) {
  return value === null || value === undefined || value === '';
}

/**
 * One key/value line, typed and formatted.
 *
 * A line never carries a guessed value: when the source did not publish it, the
 * line is `absent` and `reason` says why ("not published" by default, or the
 * refusal the caller captured).
 */
export function cardLine({
  key,
  label = null,
  value = null,
  kind = 'text',
  unit = null,
  href = null,
  precision = null,
  locale,
  timeZone = 'UTC',
  missing = null,
} = {}) {
  if (!clean(key)) throw new TypeError('A card line requires a key');
  if (!CARD_LINE_KINDS.includes(kind))
    throw new TypeError(`Unknown card line kind: ${kind}`);

  let display = null;
  let target = null;
  if (kind === 'link') {
    target = absoluteUrl(value ?? href);
    if (target) display = new URL(target).hostname;
  } else if (kind === 'number') {
    display = formatCardNumber(value, { locale, precision, unit });
  } else if (kind === 'percent') {
    display = formatCardPercent(value, { locale, precision });
  } else if (kind === 'date') {
    display = formatCardDate(value, { locale, timeZone });
  } else if (kind === 'duration') {
    display = formatCardDuration(value);
  } else {
    display = valueMissing(value) ? null : clean(String(value));
  }

  const absent = display === null;
  return Object.freeze({
    key: clean(key),
    label: clean(label) || clean(key),
    kind,
    value: display,
    raw: valueMissing(value) ? null : value,
    unit: clean(unit) || null,
    href: target,
    absent,
    reason: absent ? clean(missing) || msg('not published') : null,
  });
}

/** Whether an object already is a formatted line. */
export function isCardLine(value) {
  return Boolean(
    value &&
    typeof value === 'object' &&
    value.key &&
    CARD_LINE_KINDS.includes(value.kind) &&
    'absent' in value,
  );
}

/**
 * Fresh, stale or unavailable, from the one fact the caller has: when the data
 * was measured, and whether the source answered at all.
 */
export function resolveCardState({
  available = true,
  reason = null,
  observedAt = null,
  now = Date.now(),
  staleAfterMs = CARD_STALE_AFTER_MS,
} = {}) {
  if (available === false)
    return {
      state: 'unavailable',
      reason: clean(reason) || msg('source unavailable'),
    };
  const at = timestamp(observedAt);
  const threshold = Number.isFinite(staleAfterMs)
    ? Math.max(0, staleAfterMs)
    : CARD_STALE_AFTER_MS;
  if (at !== null && Number.isFinite(now) && now - at > threshold)
    return {
      state: 'stale',
      reason: clean(reason) || msg('older than the expected refresh'),
    };
  return { state: 'fresh', reason: null };
}

/** One action, with the reason it is unavailable when it is. */
export function cardAction({
  id,
  label = null,
  enabled = true,
  reason = null,
  run = null,
  text = null,
} = {}) {
  if (!CARD_ACTION_IDS.includes(id))
    throw new TypeError(`Unknown card action: ${id}`);
  let usable = enabled !== false;
  let why = clean(reason) || null;
  if (id === 'copy' && !clean(text)) {
    usable = false;
    why ||= msg('nothing to copy');
  }
  if (id === 'source' && !absoluteUrl(typeof run === 'string' ? run : text)) {
    usable = false;
    why ||= msg('no source link');
  }
  return Object.freeze({
    id,
    label: clean(label) || DEFAULT_ACTION_LABELS[id],
    enabled: usable,
    reason: usable ? null : why || msg('unavailable'),
    run: usable ? run : null,
    text: usable ? clean(text) || null : null,
  });
}

/**
 * Build the unified card.
 *
 * The caller passes what the layer already holds. `lines` may be raw line
 * descriptions (formatted here with `locale`) or lines already built.
 */
export function createInfoCard({
  id,
  title = null,
  subtitle = null,
  source = null,
  accent = null,
  lines = [],
  available = true,
  state = null,
  stateReason = null,
  observedAt = null,
  now = Date.now(),
  staleAfterMs = CARD_STALE_AFTER_MS,
  actions = [],
  locale,
  timeZone = 'UTC',
  emptyText = null,
} = {}) {
  if (!clean(id)) throw new TypeError('An info card requires an id');

  const normalized = (Array.isArray(lines) ? lines : [])
    .filter((line) => line && typeof line === 'object')
    .map((line) =>
      isCardLine(line) ? line : cardLine({ ...line, locale, timeZone }),
    );

  const resolved = CARD_STATES.includes(state)
    ? { state, reason: clean(stateReason) || null }
    : resolveCardState({
        available,
        reason: stateReason,
        observedAt,
        now,
        staleAfterMs,
      });

  const offered = (Array.isArray(actions) ? actions : [])
    .filter((action) => action && CARD_ACTION_IDS.includes(action.id))
    .map((action) => {
      const normalizedAction = cardAction({ ...action, locale });
      // An unavailable source disables everything that would quote it; moving
      // the camera to the place stays possible without any data.
      if (resolved.state !== 'unavailable' || normalizedAction.id === 'focus')
        return normalizedAction;
      return Object.freeze({
        ...normalizedAction,
        enabled: false,
        reason:
          normalizedAction.reason ||
          resolved.reason ||
          msg('source unavailable'),
        run: null,
      });
    });

  const measured = normalized.filter((line) => !line.absent);
  return Object.freeze({
    id: clean(id),
    title: clean(title),
    subtitle: clean(subtitle) || null,
    source: clean(source) || null,
    accent: clean(accent) || null,
    lines: Object.freeze(normalized),
    state: resolved.state,
    stateReason: resolved.reason,
    observedAt: timestamp(observedAt),
    actions: Object.freeze(offered),
    empty: measured.length === 0,
    emptyText: measured.length
      ? null
      : clean(emptyText) || msg('No measured value for this card.'),
  });
}

/** One line by key, or null. */
export function cardLineFor(card, key) {
  return card?.lines?.find((line) => line.key === key) || null;
}

/** The display value of a line, or null when it is absent. */
export function cardValueOf(card, key) {
  const line = cardLineFor(card, key);
  return line && !line.absent ? line.value : null;
}

/**
 * What a screen reader (and the voice) reads: the title, every measured line in
 * order, and the reason when the card is not fresh. Links are named by their
 * label; the URL itself is never spelled out.
 */
export function cardSpokenText(card) {
  if (!card) return '';
  const parts = [];
  if (card.title) parts.push(card.title);
  if (card.subtitle) parts.push(card.subtitle);
  for (const line of card.lines || []) {
    if (line.absent) continue;
    parts.push(`${line.label}: ${line.value}`);
  }
  if (card.state !== 'fresh' && card.stateReason) parts.push(card.stateReason);
  return parts.join('. ');
}

/** Whether the card has nothing to show but its own absence. */
export function cardIsEmpty(card) {
  return Boolean(card?.empty) || !card;
}

/** The tone an overlay host paints the card with. */
export function cardTone(card) {
  if (!card) return 'unavailable';
  if (card.state === 'unavailable') return 'unavailable';
  if (card.state === 'stale' || card.empty) return 'warn';
  return 'normal';
}

/** The text a "copy" action would copy: the measured lines, one per line. */
export function cardCopyText(card) {
  if (!card) return '';
  return (card.lines || [])
    .filter((line) => !line.absent)
    .map((line) => `${line.label}: ${line.value}`)
    .join('\n');
}
