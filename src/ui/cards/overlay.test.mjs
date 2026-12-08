import test from 'node:test';
import assert from 'node:assert/strict';

import { createInfoCard } from './model.mjs';
import { overlayDetail, toOverlayEntry } from './overlay.mjs';

const NOW = Date.UTC(2026, 11, 8, 12, 0, 0);

test('an entry shows the measured lines and keeps links as links', () => {
  const card = createInfoCard({
    id: 'camera:1',
    title: 'Rue de Rivoli',
    accent: '#7fe3ff',
    lines: [
      {
        key: 'frame',
        label: 'Frame',
        value: 30_000,
        kind: 'duration',
        locale: 'en',
      },
      {
        key: 'source',
        label: 'Source',
        value: 'https://paris.fr/cameras',
        kind: 'link',
      },
      { key: 'operator', label: 'Operator', value: null },
    ],
    observedAt: NOW,
    now: NOW,
    locale: 'en',
  });
  const entry = toOverlayEntry(card, {
    position: { x: 1 },
    extras: { gapPx: 18 },
  });
  assert.equal(entry.title, 'Rue de Rivoli');
  assert.deepEqual(entry.details, [
    'Frame: 30 s',
    'Source: https://paris.fr/cameras',
  ]);
  assert.equal(entry.gapPx, 18);
  assert.equal(entry.accent, '#7fe3ff');
  assert.equal(entry.tone, 'normal');
  assert.equal(entry.interactive, false);
  assert.equal(entry.infoCard, card);
  assert.equal(
    entry.accessibilityLabel,
    'Rue de Rivoli. Frame: 30 s. Source: paris.fr',
  );
  assert.deepEqual(entry.position, { x: 1 });
  assert.equal(
    toOverlayEntry(card).position,
    undefined,
    'no position when the caller has none',
  );
});

test('an unavailable card paints muted and offers no click', () => {
  const card = createInfoCard({
    id: 'camera:2',
    available: false,
    stateReason: 'camera offline',
    actions: [{ id: 'source', text: 'https://paris.fr/cameras' }],
  });
  const entry = toOverlayEntry(card);
  assert.equal(entry.variant, 'card');
  assert.equal(entry.tone, 'unavailable');
  assert.equal(entry.state, 'unavailable');
  assert.equal(entry.interactive, false);
  assert.equal(entry.activate, undefined);
  assert.equal(entry.title, card.emptyText, 'an empty card shows why');
});

test('a focus action makes the entry clickable and carries its callback', () => {
  let focused = 0;
  const card = createInfoCard({
    id: 'sighting:9',
    title: 'Hummingbird',
    lines: [
      { key: 'date', label: 'Seen', value: NOW, kind: 'date', locale: 'en' },
    ],
    actions: [{ id: 'focus', run: () => (focused += 1) }],
    observedAt: NOW,
    now: NOW,
    locale: 'en',
  });
  const entry = toOverlayEntry(card);
  assert.equal(entry.interactive, true);
  assert.equal(entry.activate(), 1);
  assert.equal(focused, 1);
  assert.equal(overlayDetail({ label: 'x', value: null, absent: true }), null);
});

test('a card without id is refused before it reaches the host', () => {
  assert.throws(() => toOverlayEntry({ lines: [] }), /id/);
});
