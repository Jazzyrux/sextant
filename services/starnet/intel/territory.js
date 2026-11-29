import { CITIES, haversineKm } from '../agents/sectors.js';
import { compareDistribution } from './reference.js';

/**
 * Sectorisation: the book cut into map cells.
 *
 * Cells are anchored on a global degree grid so the same place always falls in
 * the same cell, whatever the study: two runs, two sectors, one comparable map.
 * Concentration is measured with the Herfindahl index over cell shares — a
 * number a planner can act on, computed, never guessed.
 */

/** Grid cell size in degrees, from a metric size at a given latitude. */
function cellSize(cellKm, lat) {
  const latDeg = cellKm / 111.32;
  const lonDeg =
    cellKm / (111.32 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  return { latDeg, lonDeg };
}

const round = (value, digits = 1) => {
  if (!Number.isFinite(value)) return null;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

/** @param {{id?: string, name?: string, city?: string, lat?: number, lon?: number,
 *   revenue?: number, employees?: number, sector?: string}[]} rows */
export function sectorize(rows, { cellKm = 2 } = {}) {
  const located = rows.filter(
    (row) => Number.isFinite(row.lat) && Number.isFinite(row.lon),
  );
  const cells = new Map();
  for (const row of located) {
    const { latDeg, lonDeg } = cellSize(cellKm, row.lat);
    const latIndex = Math.floor(row.lat / latDeg);
    const lonIndex = Math.floor(row.lon / lonDeg);
    const key = `${latIndex}:${lonIndex}`;
    const cell = cells.get(key) || {
      key,
      latIndex,
      lonIndex,
      lat: (latIndex + 0.5) * latDeg,
      lon: (lonIndex + 0.5) * lonDeg,
      count: 0,
      revenue: 0,
      employees: 0,
      sectors: new Map(),
      samples: [],
    };
    cell.count += 1;
    cell.revenue += Number.isFinite(row.revenue) ? row.revenue : 0;
    cell.employees += Number.isFinite(row.employees) ? row.employees : 0;
    cell.sectors.set(
      row.sector || 'other',
      (cell.sectors.get(row.sector || 'other') || 0) + 1,
    );
    if (cell.samples.length < 3) cell.samples.push(row.name || row.id);
    cells.set(key, cell);
  }
  const total = located.length;
  const list = [...cells.values()]
    .map((cell) => ({
      key: cell.key,
      lat: round(cell.lat, 5),
      lon: round(cell.lon, 5),
      count: cell.count,
      revenue: Math.round(cell.revenue),
      employees: cell.employees,
      share: total ? round(cell.count / total, 4) : null,
      dominantSector:
        [...cell.sectors.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null,
      samples: cell.samples,
    }))
    .sort((left, right) => right.count - left.count);
  const hhi = total
    ? round(
        list.reduce((sum, cell) => sum + (cell.share || 0) ** 2, 0),
        4,
      )
    : null;
  return {
    cellKm,
    total,
    located: located.length,
    unlocated: rows.length - located.length,
    cells: list,
    topCells: list.slice(0, 12),
    hhi,
    // A cell with one company is an outpost; many cells with one company each
    // describe a scattered, not a concentrated, market.
    concentration:
      hhi === null
        ? 'unknown'
        : hhi > 0.18
          ? 'concentrée'
          : hhi > 0.08
            ? 'équilibrée'
            : 'dispersée',
  };
}

/**
 * Cities in scope that the book does not cover at all, and the places where the
 * observed weight runs far above or below the population it serves.
 */
export function territoryGaps({ rows, sector = null, country = null } = {}) {
  const scoped = rows.filter(
    (row) =>
      (!sector || row.sector === sector) &&
      (!country || row.country === country),
  );
  const counts = new Map();
  for (const row of scoped) {
    if (!row.city) continue;
    counts.set(row.city, (counts.get(row.city) || 0) + 1);
  }
  const places = CITIES.filter(
    (city) => !country || city.country === country,
  ).map((city) => ({
    name: city.name,
    country: city.country,
  }));
  const emptyCities = places
    .filter((place) => !counts.get(place.name))
    .map((place) => place.name);
  const comparison = compareDistribution({ places, observed: counts });
  return {
    sector,
    country,
    coveredCities: [...counts.keys()].length,
    emptyCities,
    comparison,
  };
}

/** Radius (km) that contains a given share of the points, around their centroid. */
export function radiusForShare(rows, share = 0.8) {
  const located = rows.filter(
    (row) => Number.isFinite(row.lat) && Number.isFinite(row.lon),
  );
  if (!located.length) return null;
  const lat = located.reduce((sum, row) => sum + row.lat, 0) / located.length;
  const lon = located.reduce((sum, row) => sum + row.lon, 0) / located.length;
  const distances = located
    .map((row) => haversineKm(lat, lon, row.lat, row.lon))
    .sort((left, right) => left - right);
  const index = Math.min(
    distances.length - 1,
    Math.floor(distances.length * share),
  );
  return {
    lat: round(lat, 5),
    lon: round(lon, 5),
    radiusKm: round(distances[index], 1),
    share,
  };
}
