/**
 * The timers of one periodic army, in one place.
 *
 * An army waits a first delay, then runs on a fixed interval, and never runs
 * twice at the same time: the pass in progress is kept, so a tick that arrives
 * during a slow pass is skipped instead of stacked. Every army carries the same
 * four values — timer, interval, start time, pass in flight — and clears them
 * the same way. This module owns them so each army does not rewrite the pair.
 *
 * The army keeps its own settings (its interval, its probe) and its own status
 * function: what is shared is the machinery, not what the army shows.
 */

export function createArmyLifecycle() {
  let timer = null;
  let interval = null;
  let startedAt = null;
  let inFlight = null;

  function tick(run) {
    if (inFlight) return;
    inFlight = Promise.resolve()
      .then(run)
      .catch(() => {})
      .finally(() => {
        inFlight = null;
      });
  }

  return {
    /** True while a first delay or an interval is pending. */
    get running() {
      return Boolean(timer || interval);
    },

    /** When the current run started, or null when stopped. */
    get startedAt() {
      return startedAt;
    },

    /** The pass in progress, or null. */
    get inFlight() {
      return inFlight;
    },

    /**
     * Arm the first delay and the interval. Returns false when the army is
     * already armed: a second call must not create a second timer.
     */
    start({ delayMs = 0, intervalMs, run }) {
      if (timer || interval) return false;
      startedAt = new Date().toISOString();
      timer = setTimeout(() => {
        timer = null;
        tick(run);
        interval = setInterval(() => tick(run), intervalMs);
        interval.unref?.();
      }, Math.max(0, Number(delayMs) || 0));
      timer.unref?.();
      return true;
    },

    /** Disarm everything; the pass in flight is left to settle on its own. */
    stop() {
      if (timer) clearTimeout(timer);
      if (interval) clearInterval(interval);
      timer = null;
      interval = null;
      startedAt = null;
      inFlight = null;
    },
  };
}
