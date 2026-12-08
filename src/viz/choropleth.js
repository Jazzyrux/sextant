/**
 * @module viz/choropleth
 * @description Territory fills: a value per administrative unit, painted as a
 * polygon, with the anchor a card needs and the holes a ring set carries.
 *
 * This is the missing half of the "table per country" reading. A point layer
 * can only say "here is a value"; a choropleth says "this whole territory is
 * that value", which is what a GDP table, an election result or a census share
 * actually means. Nothing in the app drew one before: the polygons that existed
 * (fire perimeters, drone airspace) are geometry-first and were never fed by a
 * value column.
 *
 * PURE: rings in, fill descriptors out. The caller owns Cesium (`Entity` with
 * `polygon.material`, `classificationType: TERRAIN`) and the legend DOM.
 */

/** A unit with no measured value is drawn grey, never at the ramp's low end. */
export const NO_DATA_FILL = 'rgba(120, 132, 146, 0.28)';

/**
 * A ring is `[[lon, lat], …]`; the first point may repeat the last one (GeoJSON
 * does). Holes are the rings after the first one of the same polygon.
 * @param {unknown} ring
 * @returns {Array<[number, number]>|null}
 */
export function normalizeRing(ring) {
  if (!Array.isArray(ring)) return null;
  const points = [];
  for (const pair of ring) {
    if (!Array.isArray(pair) || pair.length < 2) continue;
    const lon = Number(pair[0]);
    const lat = Number(pair[1]);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    if (lon < -180 || lon > 180 || lat < -90 || lat > 90) continue;
    points.push([lon, lat]);
  }
  if (points.length < 4) return null;
  return points;
}

/**
 * Normalise the polygon list of one unit. A unit may be a single polygon (an
 * array of rings) or a multipolygon (an array of those); both shapes appear in
 * the packs the app bundles, so the reader accepts both instead of asking every
 * caller to know which one it holds.
 * @param {unknown} polygons
 * @returns {Array<Array<Array<[number, number]>>>} polygons → rings → points
 */
export function normalizePolygons(polygons) {
  if (!Array.isArray(polygons) || !polygons.length) return [];
  const first = polygons[0];
  const multi =
    Array.isArray(first) &&
    Array.isArray(first[0]) &&
    Array.isArray(first[0][0]);
  const groups = multi ? polygons : [polygons];
  const normalized = [];
  for (const group of groups) {
    if (!Array.isArray(group)) continue;
    const rings = group.map(normalizeRing).filter(Boolean);
    if (rings.length) normalized.push(rings);
  }
  return normalized;
}

/** Bounding box of a normalised polygon set, for culling and framing. */
export function polygonsBbox(polygons) {
  let west = Number.POSITIVE_INFINITY;
  let south = Number.POSITIVE_INFINITY;
  let east = Number.NEGATIVE_INFINITY;
  let north = Number.NEGATIVE_INFINITY;
  for (const rings of polygons) {
    for (const ring of rings) {
      for (const [lon, lat] of ring) {
        if (lon < west) west = lon;
        if (lon > east) east = lon;
        if (lat < south) south = lat;
        if (lat > north) north = lat;
      }
    }
  }
  if (!Number.isFinite(west)) return null;
  return { west, south, east, north };
}

/**
 * The outer ring's vertex mean: where a card and a label anchor go.
 *
 * A true area centroid needs the spherical excess of every triangle; the
 * perimeter and airspace layers already anchor on the vertex mean, so the
 * choropleth does the same and the two agree on screen.
 * @param {Array<Array<Array<[number, number]>>>} polygons
 * @returns {{lon:number, lat:number}|null}
 */
export function polygonsAnchor(polygons) {
  let lon = 0;
  let lat = 0;
  let count = 0;
  for (const rings of polygons) {
    const outer = rings[0];
    if (!outer) continue;
    for (const [x, y] of outer) {
      lon += x;
      lat += y;
      count += 1;
    }
  }
  if (!count) return null;
  return { lon: lon / count, lat: lat / count };
}

/** Holes a polygon set declares, so a caller can report a real ring count. */
export function polygonHoleCount(polygons) {
  return polygons.reduce(
    (holes, rings) => holes + Math.max(0, rings.length - 1),
    0,
  );
}

/**
 * Build fills for a set of units.
 *
 * @param {object} options
 * @param {Array<{id:string, value?:number|null, polygons:unknown, label?:string}>} options.units
 * @param {{colorFor:(value:number)=>string|null}} options.scale
 * @param {string} [options.noDataFill]
 * @param {number} [options.minAlpha=0.18] Fill opacity floor, so a thin territory stays visible.
 * @param {number} [options.maxAlpha=0.62] Fill opacity ceiling, so imagery stays readable under it.
 * @returns {{
 *   fills: Array<{id:string, value:number|null, color:string, anchor:object|null, bbox:object|null, holes:number, polygons:Array}>,
 *   measured: number,
 *   missing: Array<{id:string, label?:string}>,
 *   bbox: object|null,
 * }}
 */
export function buildChoropleth({
  units = [],
  scale,
  noDataFill = NO_DATA_FILL,
  minAlpha = 0.18,
  maxAlpha = 0.62,
} = {}) {
  if (!scale || typeof scale.colorFor !== 'function')
    throw new TypeError('A choropleth needs a ramp scale');
  const fills = [];
  const missing = [];
  const boxes = [];
  for (const unit of Array.isArray(units) ? units : []) {
    const id = String(unit?.id ?? '');
    if (!id) continue;
    const polygons = normalizePolygons(unit?.polygons);
    if (!polygons.length) continue;
    const value = Number(unit?.value);
    // A null/blank cell is missing data, not zero: painting it at the ramp's
    // cold end would make "unmeasured" look like "the lowest value".
    const measured =
      unit?.value !== null &&
      unit?.value !== undefined &&
      Number.isFinite(value);
    if (!measured) missing.push({ id, label: unit?.label });
    const box = polygonsBbox(polygons);
    if (box) boxes.push(box);
    const rampColor = measured ? scale.colorFor(value) : null;
    const color = rampColor || noDataFill;
    const alpha = measured
      ? Math.max(
          minAlpha,
          Math.min(maxAlpha, rampAlphaOf(color) ?? maxAlpha * 0.75),
        )
      : Math.max(minAlpha, Math.min(maxAlpha, 0.3));
    fills.push({
      id,
      value: measured ? value : null,
      color,
      alpha,
      anchor: polygonsAnchor(polygons),
      bbox: box,
      holes: polygonHoleCount(polygons),
      polygons,
      label: unit?.label,
    });
  }
  return {
    fills,
    measured: fills.length - missing.length,
    missing,
    bbox: boxes.length
      ? boxes.reduce((all, box) => ({
          west: Math.min(all.west, box.west),
          south: Math.min(all.south, box.south),
          east: Math.max(all.east, box.east),
          north: Math.max(all.north, box.north),
        }))
      : null,
  };
}

/** Alpha already carried by a css colour, or null when it carries none. */
function rampAlphaOf(css) {
  const text = String(css || '');
  const rgba = text.match(/^rgba?\(([^)]+)\)$/i);
  if (!rgba) {
    const hex = text.match(/^#([0-9a-f]{8})$/i);
    if (!hex) return text.startsWith('#') ? 1 : null;
    return Number.parseInt(hex[1].slice(6, 8), 16) / 255;
  }
  const parts = rgba[1].split(/[,/\s]+/).filter(Boolean);
  if (parts.length < 4) return 1;
  const raw = parts[3];
  const value = Number.parseFloat(raw);
  if (!Number.isFinite(value)) return null;
  return String(raw).includes('%')
    ? Math.max(0, Math.min(1, value / 100))
    : Math.max(0, Math.min(1, value));
}

/**
 * The outline a territory keeps when its fill is too strong for the imagery
 * beneath: same hue, opaque, one pixel. Returned as a css colour.
 * @param {{color:string, alpha:number}} fill
 * @returns {string}
 */
export function choroplethOutline(fill) {
  const text = String(fill?.color || NO_DATA_FILL);
  const rgba = text.match(/^rgba?\(([^)]+)\)$/i);
  if (!rgba) return text;
  const [r, g, b] = rgba[1].split(/[,/\s]+/).filter(Boolean);
  return `rgba(${r}, ${g}, ${b}, 0.92)`;
}
