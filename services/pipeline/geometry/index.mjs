/**
 * Lecteur de géométrie d'ATLAS — une seule version, côté serveur.
 *
 * Une couche linéaire n'est pas un point : ce module lit `LineString`,
 * `MultiLineString` et `Polygon`/`MultiPolygon` (contour de lac), et il garde la
 * géométrie ENTIÈRE — tous les sommets, tous les tronçons, tous les objets de la
 * source. Aucune simplification, aucun échantillonnage, aucun plafond.
 *
 * Il lit trois formes d'entrée :
 *  - un objet GeoJSON (`Feature`, `FeatureCollection` ou `geometry`) ;
 *  - un élément Overpass (`out geom` : `geometry: [{lat, lon}, …]`, ou une
 *    relation dont les `members` portent chacun leur `geometry`) ;
 *  - un objet déjà normalisé, qui reprend son `parts` tel quel.
 *
 * Chaque objet rendu garde sa géométrie, sa longueur et sa source. Une source
 * qui ne publie que deux extrémités passe par `deriveArc` : l'arc est déclaré
 * `derived` et la fiche dit sur quoi il repose.
 */

/** Rayon moyen de la Terre, en kilomètres (WGS84, sphère de même volume). */
const EARTH_RADIUS_KM = 6371.0088;

/** Les types GeoJSON qu'une couche linéaire ou un lac peut porter. */
export const GEOMETRY_TYPES = Object.freeze([
  'LineString',
  'MultiLineString',
  'Polygon',
  'MultiPolygon',
]);

/**
 * La longueur d'un tronçon, en kilomètres, par la formule de haversine.
 * Tous les sommets comptent : rien n'est écarté.
 * @param {Array<[number, number]>} part
 * @returns {number}
 */
export function partLengthKm(part = []) {
  let total = 0;
  for (let index = 1; index < part.length; index += 1) {
    const [lon1, lat1] = part[index - 1];
    const [lon2, lat2] = part[index];
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLon = ((lon2 - lon1) * Math.PI) / 180;
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos((lat1 * Math.PI) / 180) *
        Math.cos((lat2 * Math.PI) / 180) *
        Math.sin(dLon / 2) ** 2;
    total += 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)));
  }
  return total;
}

/** Le nombre de sommets de tous les tronçons. */
export function vertexCount(parts = []) {
  return parts.reduce((sum, part) => sum + part.length, 0);
}

/** La longueur totale de tous les tronçons, en kilomètres. */
export function partsLengthKm(parts = []) {
  return parts.reduce((sum, part) => sum + partLengthKm(part), 0);
}

/**
 * L'emprise d'un ensemble de tronçons : `[ouest, sud, est, nord]`, ou null.
 * @param {Array<Array<[number, number]>>} parts
 */
export function boundsOfParts(parts = []) {
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const part of parts) {
    for (const [lon, lat] of part) {
      if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
      if (lon < west) west = lon;
      if (lon > east) east = lon;
      if (lat < south) south = lat;
      if (lat > north) north = lat;
    }
  }
  if (!Number.isFinite(west)) return null;
  return [west, south, east, north];
}

/** L'étendue de l'emprise en degrés : `{ lat, lon }`. */
export function spanOfBounds(bounds) {
  if (!bounds) return { lat: 0, lon: 0 };
  return { lat: Math.abs(bounds[3] - bounds[1]), lon: Math.abs(bounds[2] - bounds[0]) };
}

/** Une coordonnée GeoJSON, ramenée à `[lon, lat]` sans altitude. */
function coordinatePair(value) {
  if (!Array.isArray(value) || value.length < 2) return null;
  const lon = Number(value[0]);
  const lat = Number(value[1]);
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null;
  return [lon, lat];
}

/** Un anneau fermé : le premier point répété à la fin, comme GeoJSON l'exige. */
function closeRing(ring) {
  if (ring.length < 2) return ring;
  const [firstLon, firstLat] = ring[0];
  const [lastLon, lastLat] = ring[ring.length - 1];
  if (firstLon === lastLon && firstLat === lastLat) return ring;
  return [...ring, [firstLon, firstLat]];
}

/**
 * Les tronçons d'une géométrie GeoJSON, entiers.
 * @param {object} geometry
 * @returns {{parts: Array<Array<[number, number]>>, geometry: 'line'|'polygon'}}
 */
export function partsFromGeoJson(geometry) {
  const type = geometry?.type;
  const coordinates = geometry?.coordinates;
  if (!GEOMETRY_TYPES.includes(type)) return { parts: [], geometry: 'line' };
  if (type === 'LineString') {
    const part = (coordinates || []).map(coordinatePair).filter(Boolean);
    return { parts: part.length ? [part] : [], geometry: 'line' };
  }
  if (type === 'MultiLineString') {
    const parts = (coordinates || [])
      .map((line) => (line || []).map(coordinatePair).filter(Boolean))
      .filter((line) => line.length > 0);
    return { parts, geometry: 'line' };
  }
  if (type === 'Polygon') {
    // Le contour extérieur et les trous restent des anneaux distincts : le lac
    // se dessine par son contour, l'île par son trou.
    const parts = (coordinates || [])
      .map((ring) => closeRing((ring || []).map(coordinatePair).filter(Boolean)))
      .filter((ring) => ring.length >= 3);
    return { parts, geometry: 'polygon' };
  }
  const parts = (coordinates || []).flatMap((polygon) =>
    (polygon || [])
      .map((ring) => closeRing((ring || []).map(coordinatePair).filter(Boolean)))
      .filter((ring) => ring.length >= 3),
  );
  return { parts, geometry: 'polygon' };
}

/**
 * Les tronçons d'un élément Overpass `out geom`.
 * Un chemin donne un tronçon ; une relation donne un tronçon par membre qui
 * porte une géométrie. Aucun membre n'est écarté.
 * @param {object} element
 */
export function partsFromOverpass(element) {
  const points = (geometry = []) =>
    geometry
      .map((point) => {
        const lon = Number(point?.lon);
        const lat = Number(point?.lat);
        return Number.isFinite(lon) && Number.isFinite(lat) ? [lon, lat] : null;
      })
      .filter(Boolean);
  const parts = [];
  if (Array.isArray(element?.geometry)) {
    const part = points(element.geometry);
    if (part.length) parts.push(part);
  }
  if (Array.isArray(element?.members)) {
    for (const member of element.members) {
      const part = points(member?.geometry);
      if (part.length) parts.push(part);
    }
  }
  // Un polygone Overpass (`out geom`) ferme son anneau : il se lit comme un
  // contour, pas comme une ligne.
  const tags = element?.tags || {};
  const isPolygon =
    tags.natural === 'water' ||
    tags.water === 'lake' ||
    tags.landuse === 'reservoir' ||
    tags.waterway === 'riverbank';
  return { parts, geometry: isPolygon ? 'polygon' : 'line' };
}

/**
 * Un objet normalisé : géométrie entière, longueur, source, emprise.
 *
 * @param {object} input
 * @param {string} input.kind        `canal`, `river`, `lake`, `road`, `rail`, `route`
 * @param {string} input.source      la source, telle qu'elle s'écrit dans la fiche
 * @param {object} [input.feature]   un Feature GeoJSON
 * @param {object} [input.element]   un élément Overpass
 * @param {object} [input.record]    un objet déjà normalisé
 * @param {string} [input.id]
 * @param {string} [input.title]
 * @param {string} [input.sourceUrl]
 * @param {boolean} [input.derived]
 * @param {object} [input.facts]     d'autres champs de fiche, recopiés tels quels
 */
export function readGeometryObject({
  kind,
  source,
  feature = null,
  element = null,
  record = null,
  id = null,
  title = null,
  sourceUrl = null,
  derived = false,
  facts = {},
}) {
  let parts = [];
  // Un `Feature` porte sa géométrie dans `geometry` ; une géométrie nue se lit
  // elle-même. Sans ce choix, un Feature complet était lu comme un type
  // inconnu et rendait zéro sommet.
  let shape = feature ? partsFromGeoJson(feature.geometry || feature) : null;
  if (record && Array.isArray(record.parts)) {
    parts = record.parts
      .map((part) =>
        (part || [])
          .map((point) => coordinatePair(point))
          .filter(Boolean),
      )
      .filter((part) => part.length > 0);
    shape = { parts, geometry: record.geometry || 'line' };
  } else if (element) {
    shape = partsFromOverpass(element);
    parts = shape.parts;
  } else if (feature) {
    parts = shape.parts;
  }
  const properties = feature?.properties || {};
  const tags = element?.tags || {};
  return {
    id: String(id || feature?.id || element?.id || properties.id || title || ''),
    title: String(
      title ||
        properties.name ||
        properties.NAME ||
        properties.title ||
        tags.name ||
        tags.ref ||
        '',
    ),
    kind: String(kind || 'line'),
    source: String(source || ''),
    ...(sourceUrl ? { sourceUrl } : {}),
    geometry: shape?.geometry || 'line',
    parts,
    vertices: vertexCount(parts),
    lengthKm: Number(partsLengthKm(parts).toFixed(3)),
    bounds: boundsOfParts(parts),
    derived: derived === true,
    ...facts,
  };
}

/**
 * Un arc réel entre deux extrémités, pour une source qui ne publie que le
 * départ et l'arrivée. Le tracé est une géodésique, pas un segment droit à
 * travers la carte ; la fiche le dit dérivé des deux extrémités.
 *
 * @param {{lon: number, lat: number}} from
 * @param {{lon: number, lat: number}} to
 * @param {{steps?: number, kind?: string, source?: string, id?: string, title?: string, facts?: object}} [options]
 */
export function deriveArc(from, to, options = {}) {
  const steps = Math.max(2, Math.min(512, Number(options.steps) || 64));
  const start = {
    lon: Number(from?.lon ?? from?.[0]),
    lat: Number(from?.lat ?? from?.[1]),
  };
  const end = {
    lon: Number(to?.lon ?? to?.[0]),
    lat: Number(to?.lat ?? to?.[1]),
  };
  if (![start.lon, start.lat, end.lon, end.lat].every(Number.isFinite))
    return null;
  const toRad = (value) => (value * Math.PI) / 180;
  const toDeg = (value) => (value * 180) / Math.PI;
  const lat1 = toRad(start.lat);
  const lat2 = toRad(end.lat);
  const dLon = toRad(end.lon - start.lon);
  // Géodésique sphérique (slerp sur la sphère unité) : l'arc suit la Terre.
  const a =
    Math.sin((lat2 - lat1) / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  const angular = 2 * Math.asin(Math.min(1, Math.sqrt(a)));
  const part = [];
  for (let step = 0; step <= steps; step += 1) {
    const t = step / steps;
    if (angular < 1e-9) {
      part.push([start.lon, start.lat]);
      continue;
    }
    const A = Math.sin((1 - t) * angular) / Math.sin(angular);
    const B = Math.sin(t * angular) / Math.sin(angular);
    const x =
      A * Math.cos(lat1) * Math.cos(toRad(start.lon)) +
      B * Math.cos(lat2) * Math.cos(toRad(end.lon));
    const y =
      A * Math.cos(lat1) * Math.sin(toRad(start.lon)) +
      B * Math.cos(lat2) * Math.sin(toRad(end.lon));
    const z = A * Math.sin(lat1) + B * Math.sin(lat2);
    const lat = Math.atan2(z, Math.sqrt(x * x + y * y));
    const lon = Math.atan2(y, x);
    part.push([toDeg(lon), toDeg(lat)]);
  }
  const parts = [part];
  return {
    id: String(options.id || ''),
    title: String(options.title || ''),
    kind: String(options.kind || 'route'),
    source: String(options.source || ''),
    geometry: 'line',
    parts,
    vertices: part.length,
    lengthKm: Number(partsLengthKm(parts).toFixed(3)),
    bounds: boundsOfParts(parts),
    derived: true,
    derivedFrom: [
      [start.lon, start.lat],
      [end.lon, end.lat],
    ],
    ...(options.facts || {}),
  };
}

/**
 * Un relevé de couche : la forme que le serveur sert et que le build écrit.
 * Toutes les propriétés de la source vivent ici, une seule fois.
 */
export function layerPayload({
  id,
  label,
  family,
  provider,
  attribution,
  license,
  sourceUrl,
  features = [],
  readAt = Date.now(),
  meta = null,
}) {
  const geometry = features.some((feature) => feature.geometry === 'polygon')
    ? 'polygon'
    : 'line';
  const bounds = boundsOfParts(features.flatMap((feature) => feature.parts || []));
  return {
    ok: true,
    id: String(id),
    label,
    family,
    geometry,
    provider,
    attribution,
    license,
    ...(sourceUrl ? { sourceUrl } : {}),
    readAt,
    count: features.length,
    vertices: features.reduce((sum, feature) => sum + Number(feature.vertices || 0), 0),
    lengthKm: Number(
      features.reduce((sum, feature) => sum + Number(feature.lengthKm || 0), 0).toFixed(3),
    ),
    bounds,
    ...(meta ? { meta } : {}),
    features,
  };
}
