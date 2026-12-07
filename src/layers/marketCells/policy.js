/**
 * Sectorisation layer constants and the grid arithmetic it shares with the
 * server: the same cell size formula, so a cell drawn on the globe covers the
 * companies the API counted in it.
 *
 * Pure — no Cesium, no DOM — so the geometry is unit-testable.
 */

export const MARKET_CELLS_LAYER_ID = 'market-cells';
export const DEFAULT_CELL_KM = 2;

/** Degree size of a cell of `cellKm` at a latitude, as the server computes it. */
export function cellSizeDegrees(cellKm, lat) {
  const size = Number(cellKm) > 0 ? Number(cellKm) : DEFAULT_CELL_KM;
  return {
    latDeg: size / 111.32,
    lonDeg: size / (111.32 * Math.max(0.2, Math.cos((lat * Math.PI) / 180))),
  };
}

/** Bounds of the grid cell whose centre the server returned. */
export function cellBounds(lat, lon, cellKm = DEFAULT_CELL_KM) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const { latDeg, lonDeg } = cellSizeDegrees(cellKm, lat);
  return {
    west: lon - lonDeg / 2,
    south: lat - latDeg / 2,
    east: lon + lonDeg / 2,
    north: lat + latDeg / 2,
  };
}

/** Opacity from a cell's share of the book: dense cells read stronger. */
export function cellAlpha(share) {
  const value = Number.isFinite(share) ? share : 0;
  return Math.max(0.12, Math.min(0.72, 0.12 + value * 6));
}

export const MARKET_CELLS_COLOR = '#7fe3ff';
