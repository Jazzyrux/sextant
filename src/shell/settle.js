/**
 * How long a breakpoint refit takes: short enough to read as settling, long
 * enough to be seen as motion rather than a pop, and never a wait.
 */
const REFIT_MS = 220;

/**
 * The transition a breakpoint refit uses to land on the fitted view.
 *
 * It is time based, not frame based, so it lands on the same altitude whatever
 * the scene's frame rate is; it is interruptible so a hand that takes the
 * camera during it is never fought; and it honours `prefers-reduced-motion` by
 * jumping instead of travelling.
 *
 * The clock and the frame loop are injected (and the altitude is read from the
 * camera itself) so the transition can be proven without a browser.
 */
export function makeSettle(
  { camera, container },
  {
    now = () => performance.now(),
    raf = (callback) => requestAnimationFrame(callback),
    caf = (id) => cancelAnimationFrame(id),
    later = (callback, ms) => setTimeout(callback, ms),
    cancelLater = (id) => clearTimeout(id),
    reducedMotion = () =>
      window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  } = {},
) {
  const altitudeOf = () => camera.positionCartographic.height;
  let frame = 0;
  let timer = 0;
  let animating = false;

  const moveTo = (altitude) => {
    camera.moveBackward(altitude - altitudeOf());
  };

  const jump = (altitude) => {
    moveTo(altitude);
    animating = false;
    delete container.dataset.cameraEase;
  };

  return {
    settle(altitude) {
      caf(frame);
      const from = altitudeOf();
      const still = Math.abs(altitude - from) < 1;
      if (still || reducedMotion()) {
        jump(altitude);
        return;
      }
      const start = now();
      animating = true;
      const land = () => {
        moveTo(altitude);
        animating = false;
        cancelLater(timer);
        delete container.dataset.cameraEase;
      };
      // Frames may stall (a busy tile queue, a hidden tab). The transition is
      // time based, so it lands on its own deadline whatever the rendering does.
      timer = later(land, REFIT_MS + 120);
      const step = (time) => {
        const t = Math.min(1, (time - start) / REFIT_MS);
        const eased = 1 - (1 - t) ** 3;
        const height = from + (altitude - from) * eased;
        moveTo(height);
        // The altitude the ease passes through, for the shell's own browser
        // checks: a transition that lands must be readable mid-flight.
        container.dataset.cameraEase = String(Math.round(height));
        if (t < 1) {
          frame = raf(step);
        } else {
          land();
        }
      };
      frame = raf(step);
    },
    /** A hand took the camera: drop the transition, keep the view it met. */
    interrupt() {
      caf(frame);
      cancelLater(timer);
      animating = false;
      delete container.dataset.cameraEase;
    },
    /** True while the ease runs: a move end then is the ease, not the operator. */
    get animating() {
      return animating;
    },
    dispose() {
      caf(frame);
      cancelLater(timer);
    },
  };
}
