import { haversineKm } from '../agents/sectors.js';

/**
 * Plans de tournée: a route over located stops.
 *
 * Nearest neighbour gives the initial order, 2-opt removes the crossings it
 * leaves behind. Drives are great-circle distances — no road network, no traffic
 * — so the distance is a lower bound and the duration is an estimate at a
 * stated speed. Both labels travel with the result; a dispatch tool that
 * pretends to know the road is worse than one that says what it measured.
 */

const round = (value, digits = 1) => {
  if (!Number.isFinite(value)) return null;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

function routeLength(route) {
  let total = 0;
  for (let index = 1; index < route.length; index += 1)
    total += haversineKm(
      route[index - 1].lat,
      route[index - 1].lon,
      route[index].lat,
      route[index].lon,
    );
  return total;
}

function nearestNeighbour(stops, start) {
  const remaining = [...stops];
  const route = [];
  let current;
  if (Number.isFinite(start?.lat) && Number.isFinite(start?.lon)) {
    current = start;
    route.push({ ...start, start: true });
  } else if (remaining.length) {
    current = remaining.shift();
    route.push(current);
  } else {
    return route;
  }
  while (remaining.length) {
    let bestIndex = 0;
    let bestDistance = Infinity;
    for (let index = 0; index < remaining.length; index += 1) {
      const distance = haversineKm(
        current.lat,
        current.lon,
        remaining[index].lat,
        remaining[index].lon,
      );
      if (distance < bestDistance) {
        bestDistance = distance;
        bestIndex = index;
      }
    }
    current = remaining.splice(bestIndex, 1)[0];
    route.push(current);
  }
  return route;
}

/** 2-opt: repeatedly reverse the segment that shortens the route. */
function twoOpt(route, maxPasses = 40) {
  let best = route;
  let improved = true;
  let passes = 0;
  while (improved && passes < maxPasses) {
    improved = false;
    passes += 1;
    for (let i = 1; i < best.length - 2; i += 1) {
      for (let k = i + 1; k < best.length - 1; k += 1) {
        const candidate = [
          ...best.slice(0, i),
          ...best.slice(i, k + 1).reverse(),
          ...best.slice(k + 1),
        ];
        if (routeLength(candidate) + 1e-9 < routeLength(best)) {
          best = candidate;
          improved = true;
        }
      }
    }
  }
  return best;
}

/**
 * @param {{id?: string, name?: string, lat?: number, lon?: number,
 *   city?: string}[]} stops
 * @param {{start?: {lat: number, lon: number, name?: string}, speedKmH?: number,
 *   maxStops?: number, returnToStart?: boolean}} [options]
 */
export function planTour(
  stops,
  { start = null, speedKmH = 40, maxStops = 40, returnToStart = false } = {},
) {
  const located = stops
    .filter((stop) => Number.isFinite(stop.lat) && Number.isFinite(stop.lon))
    .slice(0, maxStops);
  if (!located.length)
    return {
      stops: [],
      legs: [],
      km: 0,
      minutes: 0,
      basis: 'estimated',
      note: 'Aucun arrêt localisé : rien à ordonner.',
    };
  const ordered = twoOpt(nearestNeighbour(located, start));
  const legs = [];
  for (let index = 1; index < ordered.length; index += 1) {
    const from = ordered[index - 1];
    const to = ordered[index];
    legs.push({
      from: from.name || from.id || 'départ',
      to: to.name || to.id || 'arrivée',
      km: round(haversineKm(from.lat, from.lon, to.lat, to.lon), 2),
    });
  }
  if (returnToStart && ordered.length > 1) {
    const first = ordered[0];
    const last = ordered[ordered.length - 1];
    legs.push({
      from: last.name || last.id || 'arrivée',
      to: first.name || first.id || 'départ',
      km: round(haversineKm(last.lat, last.lon, first.lat, first.lon), 2),
      return: true,
    });
  }
  const km = round(
    legs.reduce((sum, leg) => sum + leg.km, 0),
    2,
  );
  return {
    stops: ordered.map((stop, index) => ({
      order: index + 1,
      id: stop.id || null,
      name: stop.name || stop.id || null,
      city: stop.city || null,
      lat: round(stop.lat, 5),
      lon: round(stop.lon, 5),
    })),
    legs,
    km,
    minutes: Math.round((km / speedKmH) * 60),
    speedKmH,
    basis: 'estimated',
    note: 'Distances à vol d’oiseau, ordre optimisé (plus proche voisin + 2-opt) : le temps réel dépend de la voirie et du trafic.',
  };
}
