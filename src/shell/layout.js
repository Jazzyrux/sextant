/**
 * The shell's layout contract, as data.
 *
 * `src/shell/App.vue` draws the stage; this module says what that stage is
 * allowed to be, so a check can refuse a render instead of a reviewer noticing
 * a collision by eye.
 *
 * The rule the whole shell rests on: **the map is the page**. The stage is one
 * full-bleed layer that touches all four borders, and the six pieces of chrome
 * are panes of glass floating a fixed inset away from the edge they belong to.
 * No pane reserves a row or a column, so no width can leave a band between two
 * designs, and the only thing a breakpoint changes is *which* edge a pane takes
 * (the sheet is a right-hand column on wide stages, a bottom sheet on phones).
 *
 * The old chrome had no such plan: the phone shell swapped in only at
 * `max-width: 720px`, while the dock rules stepped at 900px and 980px, so the
 * 721–980px band kept the desktop chrome at a width where it could not fit.
 * That band is what produced the overlaps: the dock sat on the credit line, the
 * trays ran off the left edge, and a panel covered the rail.
 */

/** Smallest usable touch target, in CSS pixels (WCAG 2.2 target size, AA). */
export const MIN_TAP_TARGET = 44;

/**
 * Allowed sub-pixel slack when asking whether the page overflows the viewport.
 * Fractional layout can report a half pixel it does not actually paint.
 */
export const OVERFLOW_TOLERANCE_PX = 1;

/** The edges a pane may hang from. There is no other kind of placement. */
export const SHELL_EDGES = Object.freeze([
  'top',
  'left',
  'right',
  'bottom-left',
  'bottom-centre',
]);

/**
 * The stage: one full-bleed layer under everything.
 *
 * `inset` is the token every pane is offset by — one distance, so the six
 * panes line up on the same margin and the map keeps its borders.
 */
export const SHELL_STAGE = Object.freeze({
  fullBleed: true,
  inset: '--hud-inset',
  gap: '--hud-gap',
  why: 'The map touches every border; chrome floats on it instead of taking rows.',
});

/**
 * The six named regions of the plan, each hanging from one edge.
 *
 * `scrolls` marks the one region that owns scrolling; every other region takes
 * its content's height and clips instead, which is what keeps the page itself
 * from growing past the viewport.
 */
export const SHELL_AREAS = Object.freeze([
  Object.freeze({
    id: 'header',
    edge: 'top',
    role: 'Brand, the question, and the mode switch; one line of glass.',
    scrolls: false,
  }),
  Object.freeze({
    id: 'rail',
    edge: 'left',
    role: 'Surface rail: one column of icon targets, vertically centred.',
    scrolls: false,
  }),
  Object.freeze({
    id: 'content',
    edge: 'right',
    role: 'The active sheet; the only scroller of the plan.',
    scrolls: true,
  }),
  Object.freeze({
    id: 'credit',
    edge: 'bottom-left',
    role: 'Required attribution (Cesium ion, Esri, data sources).',
    scrolls: false,
  }),
  Object.freeze({
    id: 'dock',
    edge: 'bottom-centre',
    role: 'Voice, presets and the locale switch.',
    scrolls: false,
  }),
  Object.freeze({
    id: 'tabs',
    edge: 'bottom-centre',
    role: 'The tab row; scrolls sideways rather than the page, never shares a line with the credit.',
    scrolls: false,
  }),
]);

/**
 * The shell's real thresholds. There is deliberately one.
 *
 * Passing it moves the sheet from the bottom edge to the right edge and shows
 * the rail. It never changes the stage, the credit or the tab row, so no width
 * between the two designs is left without one.
 */
export const BREAKPOINTS = Object.freeze([
  Object.freeze({
    minWidth: 0,
    name: 'compact',
    changes: Object.freeze([
      'the sheet is a bottom sheet; the rail hides and the tab labels become icons',
    ]),
    why: 'A phone has no side margin to spare: the sheet takes the bottom, the map keeps the rest.',
  }),
  Object.freeze({
    minWidth: 900,
    name: 'wide',
    changes: Object.freeze([
      'the sheet stands in the right margin; the rail shows',
    ]),
    why: 'Enough room for a column of glass beside the map without covering its centre.',
  }),
]);

/**
 * Refuse a render that breaks the plan.
 *
 * @param {object} render A measured render.
 * @param {number|unknown[]} [render.overlaps] Overlap count, or the list of
 *   overlapping region pairs.
 * @param {number} [render.pageOverflowY] Document height minus viewport height,
 *   in CSS pixels.
 * @param {number} [render.minTapTarget] Smallest interactive target, in CSS
 *   pixels.
 * @returns {{ok: boolean, problems: string[]}}
 */
export function checkLayout({
  overlaps = 0,
  pageOverflowY = 0,
  minTapTarget = MIN_TAP_TARGET,
} = {}) {
  const problems = [];
  const overlapCount = Array.isArray(overlaps) ? overlaps.length : overlaps;

  if (!Number.isFinite(overlapCount) || overlapCount < 0) {
    problems.push(
      `overlaps must be a count or a list, received ${String(overlaps)}`,
    );
  } else if (overlapCount > 0) {
    problems.push(
      `${overlapCount} overlapping pair(s): regions of the plan must not cover each other`,
    );
  }

  if (!Number.isFinite(pageOverflowY)) {
    problems.push(
      `pageOverflowY must be a number, received ${String(pageOverflowY)}`,
    );
  } else if (pageOverflowY > OVERFLOW_TOLERANCE_PX) {
    problems.push(
      `the page overflows the viewport by ${pageOverflowY}px: the content region must scroll, not the page`,
    );
  }

  if (!Number.isFinite(minTapTarget)) {
    problems.push(
      `minTapTarget must be a number, received ${String(minTapTarget)}`,
    );
  } else if (minTapTarget < MIN_TAP_TARGET) {
    problems.push(
      `a target is ${minTapTarget}px, under the ${MIN_TAP_TARGET}px minimum`,
    );
  }

  return { ok: problems.length === 0, problems };
}
