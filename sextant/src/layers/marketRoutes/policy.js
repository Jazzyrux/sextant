/**
 * Route layer constants. The ordering and the distance come from
 * `/api/intel/tour`; this file only decides how a leg is drawn.
 */

export const MARKET_ROUTES_LAYER_ID = 'market-routes';
export const MARKET_ROUTES_COLOR = '#7df0a4';

/** A long tour is drawn thinner so overlapping legs stay readable. */
export function routeWidth(km) {
  const distance = Number.isFinite(km) ? km : 0;
  return Math.max(2, Math.min(7, 7 - Math.log10(distance + 1) * 1.4));
}

/** Whether a tour is worth drawing: two located stops and a distance. */
export function drawableRoute(tour) {
  return Boolean(
    tour &&
    Array.isArray(tour.stops) &&
    tour.stops.length > 1 &&
    tour.stops.every(
      (stop) => Number.isFinite(stop.lat) && Number.isFinite(stop.lon),
    ) &&
    Number.isFinite(tour.km),
  );
}
