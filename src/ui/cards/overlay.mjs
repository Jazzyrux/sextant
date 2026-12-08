// From a unified card to a world-overlay entry.
//
// The host paints entries, not cards: one title, a list of detail strings, an
// accent, and an `activate` callback. This bridge keeps that contract while the
// card stays the thing layers and panels reason about — the entry carries the
// card in `infoCard`, so a click handler or the panel can read the typed lines
// without re-parsing formatted text.
import { cardSpokenText, cardTone } from './model.mjs';

/** "Label: value" for a measured line; a link shows its own name. */
export function overlayDetail(line) {
  if (!line || line.absent) return null;
  return line.kind === 'link' && line.href
    ? `${line.label}: ${line.href}`
    : `${line.label}: ${line.value}`;
}

/**
 * @param {object} card - A card from `createInfoCard`.
 * @param {object} [options]
 * @param {string} [options.id]
 * @param {object} [options.position] - Cesium position, when the caller has one.
 * @param {string} [options.variant]
 * @param {string} [options.accent]
 * @param {boolean} [options.interactive]
 * @param {object} [options.extras] - Host-owned placement fields.
 */
export function toOverlayEntry(
  card,
  {
    id = null,
    position = null,
    variant = 'card',
    accent = null,
    interactive = null,
    extras = {},
  } = {},
) {
  if (!card?.id)
    throw new TypeError('An overlay entry requires an info card with an id');
  const details = (card.lines || [])
    .map(overlayDetail)
    .filter((line) => line !== null);
  const focus = (card.actions || []).find(
    (action) => action.id === 'focus' && action.enabled,
  );
  return {
    id: id || card.id,
    ...(position ? { position } : {}),
    variant,
    title:
      card.state === 'unavailable' && !card.title ? card.emptyText : card.title,
    details,
    accent: accent || card.accent,
    tone: cardTone(card),
    state: card.state,
    interactive: interactive ?? Boolean(focus?.run),
    ...(focus?.run ? { activate: focus.run } : {}),
    accessibilityLabel: cardSpokenText(card),
    infoCard: card,
    ...extras,
  };
}

export default toOverlayEntry;
