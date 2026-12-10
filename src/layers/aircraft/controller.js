/**
 * Acquisition control shared by both aircraft layers: a new poll or a snapshot
 * load cancels whatever the previous one left in flight.
 */
export function createSharedController({ flightState }) {
  function _abortActiveUpdates() {
    for (const controller of flightState.feed._activeUpdateControllers)
      controller.abort();
    flightState.feed._activeUpdateControllers.clear();
  }

  return { _abortActiveUpdates };
}
