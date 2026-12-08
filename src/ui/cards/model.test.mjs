import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CARD_STALE_AFTER_MS,
  cardAction,
  cardCopyText,
  cardIsEmpty,
  cardLine,
  cardLineFor,
  cardSpokenText,
  cardTone,
  cardValueOf,
  createInfoCard,
  formatCardDate,
  formatCardDuration,
  formatCardNumber,
  formatCardPercent,
  isCardLine,
  resolveCardState,
} from './model.mjs';

const NOW = Date.UTC(2026, 11, 8, 12, 0, 0);

test('a number line carries its unit and never a guessed value', () => {
  const line = cardLine({
    key: 'frp',
    label: 'Fire radiative power',
    value: 1520.27,
    kind: 'number',
    unit: 'MW',
    precision: 1,
    locale: 'en',
  });
  assert.equal(line.kind, 'number');
  assert.equal(line.value, '1,520.3 MW');
  assert.equal(line.absent, false);
  assert.equal(line.reason, null);
  assert.equal(line.raw, 1520.27);

  const missing = cardLine({ key: 'frp', value: null, kind: 'number' });
  assert.equal(missing.absent, true);
  assert.equal(missing.value, null);
  assert.equal(missing.reason, 'not published');
});

test('percent, date, duration and link are formatted, not stringified', () => {
  assert.equal(formatCardPercent(0.87, { locale: 'en' }), '87%');
  assert.equal(formatCardPercent(null, { locale: 'en' }), null);
  assert.equal(formatCardDate(NOW, { locale: 'en' }), 'Dec 08, 2026, 12:00');
  assert.equal(formatCardDate('nonsense', { locale: 'en' }), null);
  assert.equal(formatCardDuration(45_000), '45 s');
  assert.equal(formatCardDuration(125 * 60_000), '2 h 05 min');
  assert.equal(formatCardDuration(2 * 60 * 60_000), '2 h');
  assert.equal(formatCardDuration(51 * 60 * 60_000), '2 d 3 h');
  assert.equal(formatCardNumber(0, { locale: 'en' }), '0');

  const link = cardLine({
    key: 'source',
    label: 'Source',
    value: 'https://www.openstreetmap.org/way/42',
    kind: 'link',
  });
  assert.equal(link.href, 'https://www.openstreetmap.org/way/42');
  assert.equal(link.value, 'www.openstreetmap.org');
  const refused = cardLine({
    key: 'source',
    value: 'javascript:alert(1)',
    kind: 'link',
  });
  assert.equal(refused.absent, true);
  assert.equal(refused.href, null);
});

test('a line kind and a key are mandatory, so a fiche cannot drift', () => {
  assert.throws(() => cardLine({ kind: 'number', value: 1 }), /key/);
  assert.throws(() => cardLine({ key: 'x', kind: 'sparkline' }), /kind/);
  assert.equal(isCardLine(cardLine({ key: 'x', value: 'y' })), true);
  assert.equal(isCardLine({ key: 'x' }), false);
});

test('fresh, stale and unavailable come from the measured instant only', () => {
  assert.deepEqual(resolveCardState({ now: NOW, observedAt: NOW - 1000 }), {
    state: 'fresh',
    reason: null,
  });
  const stale = resolveCardState({
    now: NOW,
    observedAt: NOW - CARD_STALE_AFTER_MS - 1,
  });
  assert.equal(stale.state, 'stale');
  assert.match(stale.reason, /refresh/);
  const off = resolveCardState({ available: false, reason: 'HTTP 503' });
  assert.deepEqual(off, { state: 'unavailable', reason: 'HTTP 503' });
  assert.equal(
    resolveCardState({ available: false }).reason,
    'source unavailable',
  );
});

test('an action that cannot run says why instead of looking clickable', () => {
  assert.equal(cardAction({ id: 'focus' }).enabled, true);
  const copy = cardAction({ id: 'copy' });
  assert.equal(copy.enabled, false);
  assert.equal(copy.reason, 'nothing to copy');
  const source = cardAction({ id: 'source', text: 'ftp://files.example' });
  assert.equal(source.enabled, false);
  assert.equal(source.reason, 'no source link');
  assert.throws(() => cardAction({ id: 'delete' }), /action/);
});

test('a complete card reads like one card', () => {
  const card = createInfoCard({
    id: 'fire:7',
    title: '▲ 1,520 MW',
    subtitle: 'high confidence',
    source: 'NASA FIRMS',
    lines: [
      { key: 'acq', label: 'Acquired', value: NOW, kind: 'date', locale: 'en' },
      { key: 'sat', label: 'Satellite', value: 'N20' },
      { key: 'frp', label: 'FRP', value: null, kind: 'number', unit: 'MW' },
    ],
    observedAt: NOW,
    now: NOW,
    locale: 'en',
    actions: [
      { id: 'focus', run: () => true },
      { id: 'copy', text: 'a' },
    ],
  });
  assert.equal(card.state, 'fresh');
  assert.equal(card.lines.length, 3);
  assert.equal(card.lines[2].absent, true);
  assert.equal(card.empty, false);
  assert.equal(cardLineFor(card, 'sat').value, 'N20');
  assert.equal(cardValueOf(card, 'frp'), null);
  assert.equal(
    cardSpokenText(card),
    '▲ 1,520 MW. high confidence. Acquired: Dec 08, 2026, 12:00. Satellite: N20',
  );
  assert.equal(
    cardCopyText(card),
    'Acquired: Dec 08, 2026, 12:00\nSatellite: N20',
  );
  assert.equal(cardTone(card), 'normal');
  assert.ok(Object.isFrozen(card));
  assert.ok(Object.isFrozen(card.lines));
});

test('a card without a measurement is empty and says so', () => {
  const card = createInfoCard({
    id: 'camera:12',
    title: 'Rue de Rivoli',
    lines: [{ key: 'frame', label: 'Frame', value: null, kind: 'date' }],
  });
  assert.equal(card.empty, true);
  assert.equal(card.tone, undefined);
  assert.equal(cardIsEmpty(card), true);
  assert.equal(card.emptyText, 'No measured value for this card.');
  assert.equal(cardTone(card), 'warn');
  assert.equal(
    createInfoCard({ id: 'x', lines: [], emptyText: 'Rien à mesurer' })
      .emptyText,
    'Rien à mesurer',
  );
  assert.equal(cardIsEmpty(null), true);
  assert.equal(cardTone(null), 'unavailable');
  assert.equal(cardSpokenText(null), '');
});

test('an unavailable source disables what would quote it, and keeps the map action', () => {
  const card = createInfoCard({
    id: 'fire:stale',
    title: 'Fire',
    available: false,
    stateReason: 'upstream refused the request',
    lines: [
      { key: 'frp', label: 'FRP', value: 12, kind: 'number', unit: 'MW' },
    ],
    actions: [
      { id: 'focus', run: () => true },
      { id: 'copy', text: 'FRP: 12 MW' },
      { id: 'source', text: 'https://firms.modaps.eosdis.nasa.gov' },
    ],
  });
  assert.equal(card.state, 'unavailable');
  assert.equal(card.stateReason, 'upstream refused the request');
  assert.equal(cardTone(card), 'unavailable');
  const [focus, copy, source] = card.actions;
  assert.equal(focus.enabled, true, 'moving the camera needs no data');
  assert.equal(copy.enabled, false);
  assert.equal(copy.reason, 'upstream refused the request');
  assert.equal(source.enabled, false);
});

test('a card requires an id, and an unknown action is dropped rather than thrown', () => {
  assert.throws(() => createInfoCard({ title: 'x' }), /id/);
  const card = createInfoCard({
    id: 'x',
    actions: [{ id: 'focus' }, { id: 'teleport', run: () => true }],
  });
  assert.equal(card.actions.length, 1);
});
