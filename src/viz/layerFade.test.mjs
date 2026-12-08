import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createLayerFade,
  easeInOutCubic,
  easeOutQuad,
  fadeEnvelope,
  primitiveAlpha,
} from './layerFade.js';
import { combinedOverlayAlpha } from '../overlays/worldOverlayDraw.js';

test('the easing curves are monotone and pinned at both ends', () => {
  assert.equal(easeInOutCubic(0), 0);
  assert.equal(easeInOutCubic(0.5), 0.5);
  assert.equal(easeInOutCubic(1), 1);
  assert.equal(easeOutQuad(0), 0);
  assert.equal(easeOutQuad(1), 1);
  let previous = -1;
  for (let step = 0; step <= 10; step += 1) {
    const value = easeInOutCubic(step / 10);
    assert.ok(value >= previous);
    previous = value;
  }
});

test('an envelope reads its clock, not the wall clock', () => {
  const at = (now) =>
    fadeEnvelope({
      startedAt: 1000,
      durationMs: 400,
      from: 0,
      to: 1,
      now,
      ease: 'linear',
    });
  assert.equal(at(900), 0);
  assert.equal(at(1000), 0);
  assert.equal(at(1200), 0.5);
  assert.equal(at(1400), 1);
  assert.equal(at(9000), 1);
  // A zero-length transition is a latch, not a divide by zero.
  assert.equal(
    fadeEnvelope({ startedAt: 1000, durationMs: 0, from: 0, to: 1, now: 1000 }),
    1,
  );
  assert.equal(
    fadeEnvelope({ startedAt: Number.NaN, durationMs: 400, to: 0.7 }),
    0.7,
  );
});

test('turning a layer on then off never jumps', () => {
  const clock = { now: 0 };
  const fade = createLayerFade({ durationMs: 400, now: () => clock.now });
  assert.equal(fade.alpha(), 0, 'a layer starts hidden');

  fade.begin(1);
  clock.now = 200;
  const middle = fade.alpha();
  assert.ok(middle > 0 && middle < 1);

  // Reversing mid-flight starts from where the envelope is, not from 1.
  fade.begin(0);
  clock.now = 210;
  const justAfter = fade.alpha();
  assert.ok(Math.abs(justAfter - middle) < 0.15);
  assert.ok(justAfter < 1);

  clock.now = 900;
  assert.equal(fade.alpha(), 0);
  assert.equal(fade.done(), true);
  assert.equal(fade.remainingMs(), 0);
});

test('a fade reports how long a caller must keep animating', () => {
  const clock = { now: 0 };
  const fade = createLayerFade({ durationMs: 500, now: () => clock.now });
  fade.begin(1);
  assert.equal(fade.remainingMs(), 500);
  clock.now = 200;
  assert.equal(fade.remainingMs(), 300);
  clock.now = 2000;
  assert.equal(fade.remainingMs(), 0);
  assert.equal(fade.done(), true);
});

test('primitive opacity skips the write when the layer is hidden', () => {
  assert.equal(primitiveAlpha(0), null);
  assert.equal(primitiveAlpha(0.0005), null);
  assert.equal(primitiveAlpha(0.3), 0.3);
  assert.equal(primitiveAlpha(4), 1);
});

test('a layer fade composes with the per-entry alpha the host multiplies', () => {
  // The host folds `setEntries({ alpha })` into `sourceAlpha` (worldOverlay.js),
  // so the layer envelope and an entry's own alpha multiply: a card never
  // outlives the layer it annotates.
  const clock = { now: 0 };
  const fade = createLayerFade({ durationMs: 400, now: () => clock.now });
  fade.begin(1);
  clock.now = 100;
  const layered = fade.alpha() * combinedOverlayAlpha({ sourceAlpha: 0.8 });
  assert.ok(layered > 0 && layered < 0.8);
  clock.now = 400;
  assert.equal(fade.alpha(), 1);
  assert.equal(combinedOverlayAlpha({ sourceAlpha: 0.8 }), 0.8);
});
