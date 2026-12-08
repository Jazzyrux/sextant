/**
 * @module viz/layerFade
 * @description The world fade: a layer that turns on is not a layer that
 * appears. Every toggle, and every hand-off between two levels of the same
 * indicator, runs through one envelope so the globe never blinks.
 *
 * The overlay host already multiplies five opacity channels per card
 * (`combinedOverlayAlpha` in `overlays/worldOverlayDraw.js`); this module adds
 * the sixth — the whole layer's — and gives the layer itself the progress it
 * needs to fade its own primitives, which the overlay host never sees.
 *
 * PURE: a clock is passed in, so a test pins time instead of sleeping.
 */

/** Smooth 0→1 with zero slope at both ends: no visible step at either edge. */
export function easeInOutCubic(t) {
  const value = Math.max(0, Math.min(1, Number(t) || 0));
  return value < 0.5
    ? 4 * value * value * value
    : 1 - Math.pow(-2 * value + 2, 3) / 2;
}

/** Ease-out only: the quickest honest fade for a layer arriving. */
export function easeOutQuad(t) {
  const value = Math.max(0, Math.min(1, Number(t) || 0));
  return 1 - (1 - value) * (1 - value);
}

/**
 * Where an envelope sits at `now`.
 * @param {object} options
 * @param {number} options.startedAt Epoch ms the transition began.
 * @param {number} options.durationMs Longest the transition may run.
 * @param {number} [options.from=0]
 * @param {number} [options.to=1]
 * @param {number} [options.now=Date.now()]
 * @param {'linear'|'cubic'|'quad'} [options.ease='cubic']
 * @returns {number} 0..1, already eased and clamped
 */
export function fadeEnvelope({
  startedAt,
  durationMs,
  from = 0,
  to = 1,
  now = Date.now(),
  ease = 'cubic',
}) {
  const start = Number(startedAt);
  const span = Math.max(0, Number(durationMs) || 0);
  const begin = Math.max(0, Math.min(1, Number(from) || 0));
  const end = Math.max(0, Math.min(1, Number(to) || 0));
  if (!Number.isFinite(start)) return end;
  if (span === 0) return end;
  const raw = Math.max(0, Math.min(1, (Number(now) - start) / span));
  const eased =
    ease === 'linear'
      ? raw
      : ease === 'quad'
        ? easeOutQuad(raw)
        : easeInOutCubic(raw);
  return begin + (end - begin) * eased;
}

/**
 * A small state machine per layer: `begin(1)` when enabled, `begin(0)` when
 * disabled, `alpha()` on every frame. It never returns to a running timer, so a
 * latched value and a fresh transition read the same.
 *
 * `remainingMs` lets a caller keep its own animation loop alive only while a
 * fade is in flight, instead of keeping one running for the session.
 *
 * @param {{durationMs?:number, now?:()=>number}} [options]
 */
export function createLayerFade({
  durationMs = 480,
  now = () => Date.now(),
} = {}) {
  let from = 0;
  let to = 0;
  let startedAt = Number.NaN;
  const span = Math.max(0, Number(durationMs) || 0);

  function begin(next, at = now()) {
    const target = Math.max(0, Math.min(1, Number(next) || 0));
    if (target === to && Number.isFinite(startedAt)) return;
    // Start from wherever the current envelope is: a toggle mid-fade must not
    // jump back to the value it began at.
    from = alpha(at);
    to = target;
    startedAt = at;
  }

  function alpha(at = now()) {
    if (!Number.isFinite(startedAt) || span === 0) return to;
    return fadeEnvelope({
      startedAt,
      durationMs: span,
      from,
      to,
      now: at,
    });
  }

  function done(at = now()) {
    return Math.abs(alpha(at) - to) < 1e-3;
  }

  function remainingMs(at = now()) {
    if (!Number.isFinite(startedAt) || span === 0) return 0;
    return Math.max(0, span - (Number(at) - startedAt));
  }

  return {
    begin,
    alpha,
    done,
    remainingMs,
    target: () => to,
    durationMs: span,
  };
}

/**
 * Opacity for a layer's Cesium primitives. `alpha` is Cesium's own multiplier
 * (0 hides without removing); returning null means "hidden", which lets a
 * caller skip the assignment instead of writing the same value every frame.
 * @param {number} value
 * @returns {number|null}
 */
export function primitiveAlpha(value) {
  const alpha = Math.max(0, Math.min(1, Number(value) || 0));
  return alpha <= 0.001 ? null : alpha;
}
