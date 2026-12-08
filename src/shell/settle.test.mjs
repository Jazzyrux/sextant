import assert from 'node:assert/strict';

import { makeSettle } from './settle.js';

/** A camera whose altitude is its distance to the surface. */
function cameraAt(height) {
  return {
    positionCartographic: { height },
    moveBackward(distance) {
      this.positionCartographic.height += distance;
    },
  };
}

/** A clock and a frame queue, so a transition can be run without a browser. */
function bench() {
  let time = 1000;
  let next = 0;
  const queue = [];
  const timers = [];
  return {
    now: () => time,
    raf: (callback) => {
      queue.push({ id: ++next, callback });
      return next;
    },
    caf: (id) => {
      const at = queue.findIndex((entry) => entry.id === id);
      if (at >= 0) queue.splice(at, 1);
    },
    later: (callback, ms) => {
      timers.push({ id: ++next, callback, at: time + ms });
      return next;
    },
    cancelLater: (id) => {
      const at = timers.findIndex((entry) => entry.id === id);
      if (at >= 0) timers.splice(at, 1);
    },
    tick(ms) {
      time += ms;
      for (const entry of queue.splice(0)) entry.callback(time);
      for (const entry of timers.filter((e) => e.at <= time)) {
        timers.splice(timers.indexOf(entry), 1);
        entry.callback();
      }
    },
    get pending() {
      return queue.length;
    },
    get time() {
      return time;
    },
  };
}

function settleWith(height, options = {}) {
  const camera = cameraAt(height);
  const container = { dataset: {} };
  const clock = bench();
  const settle = makeSettle(
    { camera, container },
    {
      now: clock.now,
      raf: clock.raf,
      caf: clock.caf,
      reducedMotion: () => options.reducedMotion === true,
      later: clock.later,
      cancelLater: clock.cancelLater,
    },
  );
  return { camera, container, clock, settle };
}

// The transition travels: it lands on the target, over several frames, exactly.
{
  const { camera, container, clock, settle } = settleWith(0);
  settle.settle(1000);
  const heights = [];
  for (let frame = 0; frame < 40 && clock.pending; frame++) {
    clock.tick(16);
    heights.push(camera.positionCartographic.height);
  }
  const travelled = heights.filter((h) => h > 0 && h < 1000);
  assert.ok(
    travelled.length >= 8,
    `expected a visible transition, got ${travelled.length} intermediate frames`,
  );
  assert.equal(
    heights.at(-1),
    1000,
    'the ease must land exactly on the fitted altitude',
  );
  assert.equal(settle.animating, false, 'the ease must end');
  assert.equal(container.dataset.cameraEase, undefined, 'readout must clear');
  // Ease out: the first frame covers appreciable but not all of the distance.
  const first = heights[0] / 1000;
  assert.ok(first > 0.1 && first < 0.4, `first frame covered ${first}`);
  // Duration: 220ms at 16ms frames is about 14 frames.
  assert.ok(
    heights.length >= 12 && heights.length <= 16,
    `expected ~220ms of frames, got ${heights.length}`,
  );
}

// A hand takes the camera mid-transition: it stops where the hand met it.
{
  const { camera, clock, settle } = settleWith(0);
  settle.settle(1000);
  clock.tick(16);
  clock.tick(16);
  const met = camera.positionCartographic.height;
  assert.ok(met > 0 && met < 1000, 'mid-flight, not yet landed');
  settle.interrupt();
  for (let frame = 0; frame < 20; frame++) clock.tick(16);
  assert.equal(
    camera.positionCartographic.height,
    met,
    'an interrupted ease must not keep moving the camera',
  );
  assert.equal(clock.pending, 0, 'no frame may stay queued');
  assert.equal(settle.animating, false);
}

// Reduced motion: land in one step, no frames scheduled.
{
  const { camera, clock, settle } = settleWith(0, { reducedMotion: true });
  settle.settle(1000);
  assert.equal(camera.positionCartographic.height, 1000);
  assert.equal(clock.pending, 0);
}

// Already there: nothing is scheduled and nothing moves.
{
  const { camera, clock, settle } = settleWith(500);
  settle.settle(500.5);
  assert.equal(camera.positionCartographic.height, 500.5);
  assert.equal(clock.pending, 0);
  assert.equal(settle.animating, false);
}

// A stalled or hidden tab still lands: no frame ever arrives.
{
  const { camera, clock, settle } = settleWith(0);
  settle.settle(800);
  clock.tick(400);
  assert.equal(
    camera.positionCartographic.height,
    800,
    'the deadline must land the view when frames stall',
  );
  assert.equal(settle.animating, false);
}

console.log('settle.test.mjs: all checks passed');
