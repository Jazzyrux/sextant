// One named way to put the camera somewhere exact.
//
// The stage belongs to the operator, but a view also has to be reachable
// deterministically: a browser check, a future preset, a deep link. This is the
// seam for that, and only that — it moves the same camera the hand moves, with
// the same `setView`, so nothing about the scale selector, the country→region
// zoom or the operator's own gestures changes.
//
// A request is validated here, before it can touch the camera: a finite
// longitude, latitude and altitude, altitude above the ellipsoid so the camera
// never ends up inside the planet.

/** The event the shell's map listens on. One name, no second camera path. */
export const MAP_VIEW_REQUEST_EVENT = 'sextant:map-view';

/** How low a requested view may sit: just above a low orbit. */
export const MAP_VIEW_MIN_ALTITUDE_M = 2_000;

/**
 * Accept a request as `{ longitude, latitude, altitude }` numbers only.
 * @returns {{longitude: number, latitude: number, altitude: number}|null}
 */
export function parseMapView(value = {}) {
  const longitude = Number(value?.longitude);
  const latitude = Number(value?.latitude);
  const altitude = Number(value?.altitude);
  if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) return null;
  if (!Number.isFinite(altitude) || altitude < MAP_VIEW_MIN_ALTITUDE_M)
    return null;
  if (latitude < -90 || latitude > 90) return null;
  return { longitude, latitude, altitude };
}

/**
 * Announce a view request. Returns false for anything invalid instead of
 * silently clamping into a different view than the one asked for.
 */
export function requestMapView(view, target = globalThis.window) {
  const parsed = parseMapView(view);
  if (!parsed) return false;
  if (typeof target?.dispatchEvent !== 'function') return false;
  target.dispatchEvent(
    new CustomEvent(MAP_VIEW_REQUEST_EVENT, { detail: parsed }),
  );
  return true;
}

/** Register the map's listener and return an idempotent disposer. */
export function registerMapViewListener(target, handler) {
  if (
    !target?.addEventListener ||
    !target?.removeEventListener ||
    typeof handler !== 'function'
  )
    return () => {};
  const listener = (event) => handler(event?.detail);
  target.addEventListener(MAP_VIEW_REQUEST_EVENT, listener);
  return () => target.removeEventListener(MAP_VIEW_REQUEST_EVENT, listener);
}
