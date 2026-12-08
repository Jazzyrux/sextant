/**
 * @module viz/territoryLayer
 * @description A value per territory, drawn as the territory itself.
 *
 * A GDP table says "this country is worth that": a point can only place the
 * number, a filled polygon says what the number belongs to. This module joins
 * three pieces that already existed separately — the bundled Natural Earth
 * country pack (`data/adminBoundaries.js` decodes its rings), the value → colour
 * ramp (`viz/colorRamp.js`) and the fills (`viz/choropleth.js`) — and hands the
 * layers one call plus the legend the sheet displays.
 *
 * Pure, except `paintTerritories`: it takes Cesium as an argument, so a test can
 * pass a stub and check the entity descriptors without a globe.
 */
import { decodeRing } from '../data/adminBoundaries.js';
import { loadBundledJson } from '../data/bundledJson.js';
import { buildChoropleth, choroplethOutline } from './choropleth.js';
import { createRampScale } from './colorRamp.js';

export const COUNTRY_PACK_URL = new URL(
  '../data/local_data/natural_earth/countries.json',
  import.meta.url,
);

let cachedUnits = null;

/** Test seam: forget the loaded pack. */
export function resetTerritoryUnits() {
  cachedUnits = null;
}

/**
 * The bundled countries, decoded once, keyed by ISO-2 — the code the pipeline
 * routes publish in `country`.
 * @param {{loader?:Function, url?:URL}} [options]
 * @returns {Promise<Array<{id:string, iso3:string|null, name:string, polygons:Array}>>}
 */
export async function loadTerritoryUnits({
  loader = loadBundledJson,
  url = COUNTRY_PACK_URL,
} = {}) {
  if (!cachedUnits) {
    cachedUnits = Promise.resolve(loader(url))
      .then((pack) => {
        const decimals = Number(pack?.meta?.decimals) || 3;
        const units = [];
        for (const feature of pack?.features || []) {
          const id = String(feature?.iso2 || '').toUpperCase();
          if (!/^[A-Z]{2}$/.test(id)) continue;
          const polygons = (feature.polygons || []).map((polygon) =>
            polygon.map((ring) => decodeRing(ring, decimals)),
          );
          if (!polygons.length) continue;
          units.push({
            id,
            iso3: feature.iso ? String(feature.iso) : null,
            name: feature.name || id,
            polygons,
          });
        }
        return units;
      })
      .catch((failure) => {
        // A pack that failed to load is retried by the next enable, not cached.
        cachedUnits = null;
        throw failure;
      });
  }
  return cachedUnits;
}

/**
 * The ISO-2 a resolution-ladder group points at. Country groups are keyed
 * `country:FR`; a finer group names its country in `country`.
 * @param {object} row
 * @returns {string|null}
 */
export function territoryIdOf(row) {
  const key = String(row?.key || '');
  // Two or three letters: a pipeline that publishes `country:FRA` must still
  // find France, or the whole layer would silently paint nothing.
  const fromKey = key.match(/country:([A-Za-z]{2,3})(?![A-Za-z])/);
  if (fromKey) return fromKey[1].toUpperCase();
  const country = String(row?.country || '').toUpperCase();
  return /^[A-Z]{2,3}$/.test(country) ? country : null;
}

/**
 * Measured rows + decoded units → fills, a ramp scale and the legend rows.
 *
 * A row without a measurement, or without a polygon in the pack, is counted and
 * left out: it is never painted at the ramp's cold end, which on a map reads as
 * "the lowest value measured".
 *
 * @param {object} options
 * @param {Array<object>} options.rows Ladder groups (`key`, `value`, `label`…)
 * @param {Array<object>} options.units From `loadTerritoryUnits`
 * @param {(row:object)=>number|null} [options.valueOf]
 * @param {(row:object)=>string|null} [options.idOf]
 * @param {string|Array} [options.ramp='thermal']
 * @param {number} [options.count=5]
 * @param {(value:number)=>string} [options.format] Legend label formatter
 * @returns {{
 *   fills: Array<object>,
 *   measured: number,
 *   missing: Array<{id:string,label?:string}>,
 *   unmatched: Array<{id:string,label?:string}>,
 *   legend: Array<{color:string,label:string,from:number,to:number}>,
 *   scale: object,
 *   bbox: object|null,
 * }}
 */
export function buildTerritories(options = {}) {
  // Read the options off the object instead of destructuring them: a caller's
  // plain `{ rows, units }` inherits `Object.prototype.valueOf`, and a
  // destructuring default would then bind that intrinsic instead of the
  // accessor below — a bug that only shows up once a layer calls it.
  const rows = Array.isArray(options.rows) ? options.rows : [];
  const units = Array.isArray(options.units) ? options.units : [];
  const read = (name) =>
    typeof options[name] === 'function' &&
    options[name] !== Object.prototype[name]
      ? options[name]
      : null;
  // No `Number()` here: a blank cell must stay blank for the check below,
  // because `Number(null)` is 0 and would paint "unmeasured" as "zero".
  const valueOf = read('valueOf') || ((row) => row?.value);
  const idOf = read('idOf') || territoryIdOf;
  const ramp = options.ramp || 'thermal';
  const count = Number(options.count) || 5;
  const format =
    read('format') ||
    ((value) =>
      new Intl.NumberFormat('fr-FR', {
        maximumFractionDigits: 0,
      }).format(value));
  const byId = new Map();
  const byIso3 = new Map();
  for (const unit of units) {
    byId.set(String(unit.id).toUpperCase(), unit);
    if (unit.iso3) byIso3.set(String(unit.iso3).toUpperCase(), unit);
  }
  const unitFor = (code) => byId.get(code) || byIso3.get(code) || null;
  const measured = [];
  const missing = [];
  const unmatched = [];
  for (const row of Array.isArray(rows) ? rows : []) {
    const id = idOf(row);
    if (!id) continue;
    const raw = valueOf(row);
    const value =
      raw === null || raw === undefined || raw === '' ? null : Number(raw);
    if (value === null || !Number.isFinite(value)) {
      missing.push({ id, label: row?.label });
      continue;
    }
    const unit = unitFor(id);
    if (!unit) {
      unmatched.push({ id, label: row?.label });
      continue;
    }
    measured.push({
      // The pack's own id: a row that named its country in ISO-3 still paints
      // the unit under the canonical code, so two dialects never split a fill.
      id: unit.id,
      code: id,
      value,
      label: row?.label || unit.name,
      polygons: unit.polygons,
    });
  }

  const scale = createRampScale({
    values: measured.map((unit) => unit.value),
    stops: ramp,
    count,
  });
  const choropleth = buildChoropleth({ units: measured, scale });
  return {
    fills: choropleth.fills,
    measured: choropleth.measured,
    missing,
    unmatched,
    legend: scale.legend(format).map((row) => ({
      color: row.color,
      label: row.label,
      from: row.from,
      to: row.to,
    })),
    scale,
    bbox: choropleth.bbox,
  };
}

/**
 * Paint fills into a caller-owned data source. Cesium is injected so this stays
 * testable and so the layer keeps owning its own scene objects.
 * @param {object} options
 * @param {object} options.Cesium
 * @param {object} options.dataSource A `Cesium.CustomDataSource`
 * @param {Array<object>} options.fills From `buildTerritories`
 * @param {number} [options.alpha=1] Layer fade, multiplied into each fill
 * @returns {number} Parts painted (a multipolygon is several parts)
 */
/**
 * Combien de degrés entre deux sommets conservés d'un anneau.
 *
 * Le pack Natural Earth garde le trait de côte à trois décimales : à l'échelle
 * du globe, un sommet tous les 0,08° (≈ 9 km) donne exactement la même forme à
 * l'écran, avec dix fois moins de géométrie. Sans ce seuil, peindre 248
 * territoires drapés figeait le rendu (constaté sur l'édition publiée).
 */
export const RING_TOLERANCE_DEGREES = 0.08;

/** Un anneau allégé, ses extrémités toujours conservées. */
export function decimateRing(ring, tolerance = RING_TOLERANCE_DEGREES) {
  const points = Array.isArray(ring) ? ring : [];
  if (points.length <= 4) return points;
  const kept = [points[0]];
  for (let index = 1; index < points.length - 1; index += 1) {
    const [lon, lat] = points[index];
    const [lastLon, lastLat] = kept[kept.length - 1];
    if (Math.abs(lon - lastLon) + Math.abs(lat - lastLat) >= tolerance)
      kept.push(points[index]);
  }
  kept.push(points[points.length - 1]);
  return kept;
}

/**
 * Pose les territoires sur le globe.
 *
 * Un polygone à hauteur zéro suffit : la surface de l'ellipsoïde porte déjà
 * l'imagerie, et un polygone classé `TERRAIN` (ou une polyligne plaquée) oblige
 * Cesium à re-tesseller chaque pays à chaque image. Un seul objet par partie
 * porte donc le remplissage ET son contour.
 */
export function paintTerritories({
  Cesium,
  dataSource,
  fills = [],
  alpha = 1,
}) {
  if (!Cesium || !dataSource) return 0;
  dataSource.entities.removeAll();
  const fade = Math.max(0, Math.min(1, Number(alpha) || 0));
  const borderAlpha = Math.max(0, Math.min(1, 0.9 * fade));
  let parts = 0;
  for (const fill of fills) {
    for (const rings of fill.polygons || []) {
      const [rawOuter, ...rawHoles] = rings;
      const outer = decimateRing(rawOuter);
      if (!outer || outer.length < 3) continue;
      const holes = rawHoles
        .map((hole) => decimateRing(hole))
        .filter((hole) => hole.length >= 3);
      const hierarchy = new Cesium.PolygonHierarchy(
        Cesium.Cartesian3.fromDegreesArray(outer.flat()),
        holes.map(
          (hole) =>
            new Cesium.PolygonHierarchy(
              Cesium.Cartesian3.fromDegreesArray(hole.flat()),
            ),
        ),
      );
      dataSource.entities.add({
        id: `${dataSource.name || 'territories'}:${fill.id}:${parts}`,
        polygon: {
          hierarchy,
          height: 0,
          material: Cesium.Color.fromCssColorString(fill.color).withAlpha(
            Math.max(0, Math.min(1, fill.alpha * fade)),
          ),
          outline: true,
          outlineColor: Cesium.Color.fromCssColorString(
            choroplethOutline(fill),
          ).withAlpha(borderAlpha),
          arcType: Cesium.ArcType?.GEODESIC ?? 1,
        },
        properties: {
          territory: fill.id,
          value: fill.value,
          label: fill.label,
          outline: false,
        },
      });
      parts += 1;
    }
  }
  return parts;
}
