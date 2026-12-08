import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  BREAKPOINTS,
  MIN_TAP_TARGET,
  OVERFLOW_TOLERANCE_PX,
  SHELL_AREAS,
  SHELL_EDGES,
  SHELL_STAGE,
  checkLayout,
} from './layout.js';

test('the plan names six regions, one of which scrolls', () => {
  assert.deepEqual(
    SHELL_AREAS.map((area) => area.id),
    ['header', 'rail', 'content', 'credit', 'dock', 'tabs'],
  );
  assert.deepEqual(
    SHELL_AREAS.filter((area) => area.scrolls).map((area) => area.id),
    ['content'],
  );
});

test('the map is the stage, full-bleed, and every area hangs from one edge', () => {
  assert.equal(SHELL_STAGE.fullBleed, true);
  assert.equal(SHELL_STAGE.inset, '--hud-inset');
  // One pane per edge name, all of them from the list: no third placement.
  for (const area of SHELL_AREAS)
    assert.ok(SHELL_EDGES.includes(area.edge), `${area.id}: ${area.edge}`);
  assert.equal(new Set(SHELL_AREAS.map((area) => area.id)).size, 6);
  assert.deepEqual(
    SHELL_AREAS.filter((area) => area.edge.startsWith('bottom')).map(
      (area) => area.id,
    ),
    ['credit', 'dock', 'tabs'],
  );
});

test('one breakpoint moves the sheet, and no width is left without a plan', () => {
  assert.deepEqual(
    BREAKPOINTS.map((breakpoint) => [breakpoint.minWidth, breakpoint.name]),
    [
      [0, 'compact'],
      [900, 'wide'],
    ],
  );
  // Every threshold has to say what it changes; an empty list would be a
  // breakpoint that exists for no reason.
  for (const breakpoint of BREAKPOINTS)
    assert.ok(breakpoint.changes.length > 0, breakpoint.name);
  assert.match(BREAKPOINTS[0].changes.join(' '), /bottom sheet/);
  assert.match(BREAKPOINTS[1].changes.join(' '), /right margin/);
});

test('a healthy render passes with no problem', () => {
  assert.deepEqual(
    checkLayout({ overlaps: 0, pageOverflowY: 0, minTapTarget: 44 }),
    { ok: true, problems: [] },
  );
});

test('an empty render still defaults to a healthy plan', () => {
  assert.deepEqual(checkLayout(), { ok: true, problems: [] });
});

test('two overlapping regions are refused', () => {
  assert.deepEqual(checkLayout({ overlaps: 2 }), {
    ok: false,
    problems: [
      '2 overlapping pair(s): regions of the plan must not cover each other',
    ],
  });
});

test('an overlap list is read as its length', () => {
  assert.deepEqual(
    checkLayout({
      overlaps: [
        ['dock', 'credit'],
        ['rail', 'content'],
      ],
    }),
    {
      ok: false,
      problems: [
        '2 overlapping pair(s): regions of the plan must not cover each other',
      ],
    },
  );
});

test('a page taller than the viewport is refused', () => {
  assert.deepEqual(checkLayout({ pageOverflowY: 240 }), {
    ok: false,
    problems: [
      'the page overflows the viewport by 240px: the content region must scroll, not the page',
    ],
  });
});

test('a sub-pixel overflow is layout rounding, not a plan failure', () => {
  assert.deepEqual(checkLayout({ pageOverflowY: OVERFLOW_TOLERANCE_PX }), {
    ok: true,
    problems: [],
  });
});

test('a target under 44px is refused', () => {
  assert.deepEqual(checkLayout({ minTapTarget: 40 }), {
    ok: false,
    problems: ['a target is 40px, under the 44px minimum'],
  });
  assert.equal(MIN_TAP_TARGET, 44);
});

test('every problem of one render is reported together', () => {
  assert.deepEqual(
    checkLayout({ overlaps: 1, pageOverflowY: 12, minTapTarget: 32 }).problems,
    [
      '1 overlapping pair(s): regions of the plan must not cover each other',
      'the page overflows the viewport by 12px: the content region must scroll, not the page',
      'a target is 32px, under the 44px minimum',
    ],
  );
});

test('a measurement that is not a number is refused, not counted as healthy', () => {
  assert.deepEqual(checkLayout({ overlaps: 'two' }), {
    ok: false,
    problems: ['overlaps must be a count or a list, received two'],
  });
  assert.deepEqual(checkLayout({ pageOverflowY: null }), {
    ok: false,
    problems: ['pageOverflowY must be a number, received null'],
  });
});
