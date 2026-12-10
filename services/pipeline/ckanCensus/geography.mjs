/**
 * La geographie : pays, geometries et positions.
 *
 * Les polygones de pays du depot, le centre d'une geometrie, la lecture d'un
 * GeoJSON ou d'un GML, et la regle qui refuse un point hors du pays du portail.
 *
 * Decoupe de `services/pipeline/ckanCensus.mjs` ; les exports gardent leur nom.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pointsFromRecords } from '../../starnet/agents/countryMacroIntegration.js';
import { loadCommuneIndex, pointsFromOfficialPlaces } from '../../starnet/agents/communeIndex.js';
import { normalizePlace } from '../../starnet/agents/placeIndex.js';
import { finite } from './schema.mjs';

const TITLE_PLACE_STOP = new Set([
  'de',
  'da',
  'do',
  'das',
  'dos',
  'des',
  'du',
  'la',
  'le',
  'les',
  'the',
  'of',
  'and',
  'et',
  'en',
  'for',
  'sur',
  'au',
  'aux',
  'city',
  'county',
  'district',
  'region',
  'state',
  'municipality',
  'municipio',
  'commune',
  'province',
]);

/* ------------------------------------------------------------------------- */
/* Country polygons and place names                                          */
/* ------------------------------------------------------------------------- */

let countryPacks = null;

function loadCountryPacks() {
  if (countryPacks) return countryPacks;
  const file = path.resolve('src/data/local_data/natural_earth/countries.json');
  const payload = JSON.parse(fs.readFileSync(file, 'utf8'));
  const decimals = Number(payload?.meta?.decimals) || 3;
  const factor = 10 ** decimals;
  const decodeRing = (encoded) => {
    const ring = [];
    let x = 0;
    let y = 0;
    for (let index = 0; index + 1 < encoded.length; index += 2) {
      x += Number(encoded[index]);
      y += Number(encoded[index + 1]);
      ring.push([x / factor, y / factor]);
    }
    return ring;
  };
  countryPacks = [];
  for (const feature of payload.features || []) {
    const code = String(feature.iso2 || '').toUpperCase();
    if (!/^[A-Z]{2}$/.test(code)) continue;
    const polygons = [];
    for (const encodedPolygon of Array.isArray(feature.polygons) ? feature.polygons : []) {
      const polygon = (Array.isArray(encodedPolygon) ? encodedPolygon : []).map(decodeRing);
      const outer = Array.isArray(polygon?.[0]) ? polygon[0] : null;
      if (!outer?.length) continue;
      let west = Infinity;
      let south = Infinity;
      let east = -Infinity;
      let north = -Infinity;
      for (const point of outer) {
        const lon = Number(point?.[0]);
        const lat = Number(point?.[1]);
        if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
        west = Math.min(west, lon);
        east = Math.max(east, lon);
        south = Math.min(south, lat);
        north = Math.max(north, lat);
      }
      if (west <= east && south <= north)
        polygons.push({ rings: polygon, bbox: [west, south, east, north] });
    }
    countryPacks.push({
      code,
      name: feature.name || feature.country || code,
      polygons,
      bbox: polygons.reduce(
        (box, polygon) => [
          Math.min(box[0], polygon.bbox[0]),
          Math.min(box[1], polygon.bbox[1]),
          Math.max(box[2], polygon.bbox[2]),
          Math.max(box[3], polygon.bbox[3]),
        ],
        [Infinity, Infinity, -Infinity, -Infinity],
      ),
    });
  }
  return countryPacks;
}

function insideRing(lat, lon, ring) {
  let inside = false;
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index++) {
    const xi = Number(ring[index]?.[0]);
    const yi = Number(ring[index]?.[1]);
    const xj = Number(ring[previous]?.[0]);
    const yj = Number(ring[previous]?.[1]);
    if (
      yi > lat !== yj > lat &&
      lon < ((xj - xi) * (lat - yi)) / (yj - yi || Number.EPSILON) + xi
    )
      inside = !inside;
  }
  return inside;
}

/** The country polygon that contains the point, or null. */
export function countryAt(lat, lon) {
  const latitude = Number(lat);
  const longitude = Number(lon);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null;
  for (const pack of loadCountryPacks()) {
    if (longitude < pack.bbox[0] || longitude > pack.bbox[2]) continue;
    if (latitude < pack.bbox[1] || latitude > pack.bbox[3]) continue;
    for (const polygon of pack.polygons) {
      const [west, south, east, north] = polygon.bbox;
      if (longitude < west || longitude > east || latitude < south || latitude > north)
        continue;
      const inside = polygon.rings.some((ring) => insideRing(latitude, longitude, ring));
      if (inside) return pack.code;
    }
  }
  return null;
}

export function countryPack(code) {
  const wanted = String(code || '').toUpperCase();
  const packs = loadCountryPacks().filter((pack) => pack.code === wanted);
  if (!packs.length) return null;
  if (packs.length === 1) return packs[0];
  // France is published as mainland plus Clipperton and overseas units; a
  // country bbox must union them all, never keep the first small island.
  return {
    code: wanted,
    name: packs[0].name,
    polygons: packs.flatMap((pack) => pack.polygons),
    bbox: packs.reduce(
      (box, pack) => [
        Math.min(box[0], pack.bbox[0]),
        Math.min(box[1], pack.bbox[1]),
        Math.max(box[2], pack.bbox[2]),
        Math.max(box[3], pack.bbox[3]),
      ],
      [Infinity, Infinity, -Infinity, -Infinity],
    ),
  };
}

/* ------------------------------------------------------------------------- */
/* Resource reading                                                          */
/* ------------------------------------------------------------------------- */

function geometryCentroid(geometry) {
  if (!geometry || typeof geometry !== 'object') return null;
  const type = String(geometry.type || '');
  const coordinates = geometry.coordinates;
  if (type === 'Point' && Array.isArray(coordinates))
    return { lon: finite(coordinates[0]), lat: finite(coordinates[1]) };
  const ring =
    type === 'Polygon'
      ? coordinates?.[0]
      : type === 'MultiPolygon'
        ? coordinates?.[0]?.[0]
        : type === 'LineString'
          ? coordinates
          : null;
  if (!Array.isArray(ring) || !ring.length) return null;
  let sumLon = 0;
  let sumLat = 0;
  let count = 0;
  for (const point of ring) {
    const lon = finite(point?.[0]);
    const lat = finite(point?.[1]);
    if (Number.isFinite(lon) && Number.isFinite(lat)) {
      sumLon += lon;
      sumLat += lat;
      count += 1;
    }
  }
  return count ? { lon: sumLon / count, lat: sumLat / count } : null;
}

export function collectGeojsonFeatures(node, out, depth = 0) {
  if (!node || depth > 5) return;
  if (Array.isArray(node)) {
    for (const entry of node.slice(0, 10_000)) collectGeojsonFeatures(entry, out, depth + 1);
    return;
  }
  if (node.type === 'FeatureCollection' && Array.isArray(node.features)) {
    for (const entry of node.features.slice(0, 10_000)) collectGeojsonFeatures(entry, out, depth + 1);
    return;
  }
  if (node.type === 'Feature') out.push(node);
}

function positionFromProperties(properties) {
  if (!properties || typeof properties !== 'object') return null;
  const parsed = pointsFromRecords(
    [properties],
    { id: 'geojson-properties', country: 'XX', source: 'geojson-properties' },
    null,
  );
  const point = parsed?.points?.[0];
  if (!point || !Number.isFinite(Number(point.lat)) || !Number.isFinite(Number(point.lon)))
    return null;
  return { lat: Number(point.lat), lon: Number(point.lon) };
}

/** Geometry first, then the feature's own lat/lon/x/y properties. */
export function geojsonRecords(payload) {
  const features = [];
  collectGeojsonFeatures(payload, features);
  const records = [];
  for (const feature of features) {
    const properties = feature?.properties && typeof feature.properties === 'object'
      ? feature.properties
      : {};
    const position =
      geometryCentroid(feature?.geometry) ||
      positionFromProperties({ ...feature, ...properties });
    if (!position || position.lat === null || position.lon === null) continue;
    records.push({
      ...properties,
      latitude: position.lat,
      longitude: position.lon,
    });
  }
  return records;
}

export function gmlRecords(text) {
  const records = [];
  const push = (lat, lon) => {
    if (Number.isFinite(lat) && Number.isFinite(lon)) records.push({ latitude: lat, longitude: lon });
  };
  // GML 3: <gml:pos>lat lon</gml:pos>, one position per feature.
  for (const match of String(text || '').matchAll(/<(?:\w+:)?pos[^>]*>\s*([-\d.]+)\s+([-\d.]+)\s*<\/(?:\w+:)?pos>/gi)) {
    push(Number(match[1]), Number(match[2]));
  }
  // GML 2: <gml:coordinates>lon,lat</gml:coordinates>.
  for (const match of String(text || '').matchAll(/<(?:\w+:)?coordinates[^>]*>\s*([-\d.]+)\s*,\s*([-\d.]+)\s*<\/(?:\w+:)?coordinates>/gi)) {
    push(Number(match[2]), Number(match[1]));
  }
  // GML 3 posList: lat lon pairs separated by whitespace.
  for (const match of String(text || '').matchAll(/<(?:\w+:)?posList[^>]*>([^<]+)<\/(?:\w+:)?posList>/gi)) {
    const values = match[1].trim().split(/\s+/).map(Number);
    if (values.length >= 2 && values.length % 2 === 0)
      push(values[0], values[1]);
  }
  return records;
}

export function spatialPosition(value) {
  if (!value) return null;
  let parsed = value;
  if (typeof value === 'string') {
    const text = value.trim();
    if (!text) return null;
    try {
      parsed = JSON.parse(text);
    } catch {
      const bbox = text.split(/[, ]+/).map(Number);
      if (bbox.length === 4 && bbox.every(Number.isFinite))
        return { lon: (bbox[0] + bbox[2]) / 2, lat: (bbox[1] + bbox[3]) / 2, basis: 'spatial-bbox' };
      return null;
    }
  }
  if (Array.isArray(parsed) && parsed.length >= 4) {
    const numbers = parsed.map(Number);
    if (numbers.slice(0, 4).every(Number.isFinite))
      return {
        lon: (numbers[0] + numbers[2]) / 2,
        lat: (numbers[1] + numbers[3]) / 2,
        basis: 'spatial-bbox',
      };
  }
  if (parsed?.type === 'FeatureCollection' && Array.isArray(parsed.features)) {
    for (const feature of parsed.features) {
      const position = geometryCentroid(feature?.geometry);
      if (position && position.lat !== null && position.lon !== null)
        return { ...position, basis: 'spatial-geometry' };
    }
  }
  if (parsed?.type === 'Feature') {
    const position = geometryCentroid(parsed.geometry);
    if (position && position.lat !== null && position.lon !== null)
      return { ...position, basis: 'spatial-geometry' };
  }
  if (parsed?.type && parsed.coordinates) {
    const position = geometryCentroid(parsed);
    if (position && position.lat !== null && position.lon !== null)
      return { ...position, basis: 'spatial-geometry' };
  }
  return null;
}

/** A place named in the title/notes, matched only against the country gazetteer. */
export function placeInText(text, gazetteer) {
  if (!gazetteer?.size) return null;
  const words = normalizePlace(text).split(' ').filter(Boolean);
  let best = null;
  for (let index = 0; index < words.length; index += 1) {
    let phrase = '';
    for (let length = 1; length <= 4 && index + length <= words.length; length += 1) {
      phrase = phrase ? `${phrase} ${words[index + length - 1]}` : words[index];
      if (phrase.length < 3 || TITLE_PLACE_STOP.has(phrase)) continue;
      const hit = gazetteer.get(phrase);
      if (hit && (!best || phrase.length > best.phrase.length))
        best = { ...hit, phrase };
    }
  }
  return best;
}

export function metaPoint({ id, country, title, source, licence, position, basis, name, metric = null, value = null, granularity = 'dataset', properties = {} }) {
  return {
    id: `${id}:meta`,
    country,
    name: String(name || title || '').slice(0, 180),
    lat: Number(position.lat),
    lon: Number(position.lon),
    metric,
    value,
    granularity,
    positionBasis: basis,
    source,
    licence: licence || null,
    dataset: title,
    ...properties,
  };
}

export function locatePoints(points, country, { allowOutside = false } = {}) {
  const kept = [];
  const skipped = {};
  const pack = countryPack(country);
  for (const point of points) {
    const lat = Number(point.lat);
    const lon = Number(point.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    // (0, 0) is a missing coordinate, not a place in the Gulf of Guinea.
    if (lat === 0 && lon === 0) {
      skipped.zero = (skipped.zero || 0) + 1;
      continue;
    }
    // A coarse bbox guard catches ocean/other-continent coordinates before
    // the expensive polygon test. The margin keeps overseas territories in.
    if (
      !allowOutside &&
      pack &&
      (lon < pack.bbox[0] - 2 ||
        lon > pack.bbox[2] + 2 ||
        lat < pack.bbox[1] - 2 ||
        lat > pack.bbox[3] + 2)
    ) {
      skipped.outside = (skipped.outside || 0) + 1;
      continue;
    }
    const actual = countryAt(lat, lon);
    if (actual && actual !== country && !allowOutside) {
      skipped.outside = (skipped.outside || 0) + 1;
      continue;
    }
    kept.push({ ...point, country: actual || country });
  }
  return { points: kept, skipped };
}

export function recordPoints(records, meta, gazetteer) {
  const parsed = pointsFromRecords(records, meta, gazetteer);
  return {
    points: parsed?.points || [],
    fields: parsed?.fields || {},
    reason: parsed?.reason || null,
  };
}

/**
 * A French table without a coordinate column can still name its commune. The
 * official commune index is a reference already shipped by Sextant; it is used
 * only when the code or the name is unambiguous, otherwise no point is made.
 */
export async function officialPlacePoints(records, { id, country, title, source, licence }, fetchImpl) {
  if (String(country).toUpperCase() !== 'FR' || !records?.length) return null;
  const index = await loadCommuneIndex({ fetchImpl });
  if (!index?.communes?.size) return null;
  return pointsFromOfficialPlaces(
    records,
    { id, country, title, source, licence },
    { index },
  );
}
