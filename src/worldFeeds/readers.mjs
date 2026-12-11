/**
 * Lecteurs des flux du catalogue : des fonctions pures, sans DOM, sans Node.
 *
 * Elles prennent le document tel que la source le publie et rendent
 * `{ count, points }`. Un point absent ne devient jamais zéro : un document
 * qu'on ne sait pas lire lève une erreur nommée, que la route rapporte.
 */

export const MAX_POINTS = 2000;

const finite = (value) =>
  value !== null && value !== '' && Number.isFinite(Number(value));

function coordinatePair(lon, lat) {
  return finite(lon) && finite(lat) ? { lon: Number(lon), lat: Number(lat) } : null;
}

/** Average of the outermost ring of a GeoJSON polygon, or null. */
function ringCentroid(ring) {
  if (!Array.isArray(ring) || ring.length === 0) return null;
  // A GeoJSON ring repeats its first position to close: it is one corner, not two.
  const last = ring[ring.length - 1];
  const first = ring[0];
  const closed =
    ring.length > 1 &&
    Array.isArray(last) &&
    Array.isArray(first) &&
    last[0] === first[0] &&
    last[1] === first[1];
  const positions = closed ? ring.slice(0, -1) : ring;
  let lon = 0;
  let lat = 0;
  let seen = 0;
  for (const position of positions) {
    if (!Array.isArray(position) || position.length < 2) continue;
    const pair = coordinatePair(position[0], position[1]);
    if (!pair) continue;
    lon += pair.lon;
    lat += pair.lat;
    seen += 1;
  }
  return seen ? { lon: lon / seen, lat: lat / seen } : null;
}

/** A GeoJSON geometry reduced to one point: a point as is, a shape at its centroid. */
export function geometryPoint(geometry) {
  if (!geometry || typeof geometry !== 'object') return null;
  if (geometry.type === 'Point')
    return coordinatePair(geometry.coordinates?.[0], geometry.coordinates?.[1]);
  if (geometry.type === 'Polygon') return ringCentroid(geometry.coordinates?.[0]);
  if (geometry.type === 'MultiPolygon')
    return ringCentroid(geometry.coordinates?.[0]?.[0]);
  if (geometry.type === 'LineString') {
    const positions = geometry.coordinates;
    return Array.isArray(positions) && positions.length
      ? coordinatePair(positions[0]?.[0], positions[0]?.[1])
      : null;
  }
  return null;
}

function capped(points) {
  return {
    count: points.length,
    points: points.slice(0, MAX_POINTS),
  };
}

/** NASA EONET: one event per row, its first geometry is a point or a polygon. */
export function readEonet(document) {
  const events = Array.isArray(document?.events) ? document.events : null;
  if (!events) throw new Error('EONET: reponse sans tableau events');
  const points = [];
  for (const event of events) {
    const geometry = event?.geometry?.[event.geometry.length - 1];
    const pair = geometryPoint(geometry);
    if (!pair) continue;
    points.push({
      ...pair,
      title: String(event.title || event.id || 'EONET'),
      meta: String(event.categories?.[0]?.title || geometry?.type || ''),
    });
  }
  return capped(points);
}

/** GeoJSON: `features[].geometry`, one point per feature. */
export function readGeoJson(document) {
  const features = Array.isArray(document?.features) ? document.features : null;
  if (!features) throw new Error('GeoJSON: reponse sans tableau features');
  const points = [];
  for (const feature of features) {
    const pair = geometryPoint(feature?.geometry);
    if (!pair) continue;
    points.push({
      ...pair,
      title: String(
        feature.properties?.headline ||
          feature.properties?.event ||
          feature.properties?.title ||
          'Alerte',
      ),
      meta: String(feature.properties?.severity || feature.properties?.areaDesc || ''),
    });
  }
  return capped(points);
}

/** Open511 (DriveBC): `events[].geography`, a GeoJSON geometry. */
export function readOpen511(document) {
  const events = Array.isArray(document?.events) ? document.events : null;
  if (!events) throw new Error('Open511: reponse sans tableau events');
  const points = [];
  for (const event of events) {
    const pair = geometryPoint(event?.geography);
    if (!pair) continue;
    points.push({
      ...pair,
      title: String(event.event_type || event.headline || 'Evenement routier'),
      meta: String(event.roads?.[0]?.name || event.status || ''),
    });
  }
  return capped(points);
}

/** adsb.lol: `ac[]` carries `lat`/`lon`; a military contact sets dbFlags bit 0. */
export function readAdsb(document, { militaryOnly = false } = {}) {
  const aircraft = Array.isArray(document?.ac) ? document.ac : null;
  if (!aircraft) throw new Error('adsb.lol: reponse sans tableau ac');
  const points = [];
  for (const contact of aircraft) {
    if (militaryOnly && (Number(contact?.dbFlags) & 1) !== 1) continue;
    const pair = coordinatePair(contact?.lon, contact?.lat);
    if (!pair) continue;
    points.push({
      ...pair,
      title: String(contact.flight || contact.r || contact.hex || 'Aeronef').trim(),
      meta: String(contact.t || ''),
    });
  }
  return capped(points);
}

/** A JSON array: the count is real, there is no ground point. */
export function readArray(document) {
  if (!Array.isArray(document)) throw new Error('attendu: un tableau JSON');
  return { count: document.length, points: [] };
}

/** RSS 2.0 or Atom: the number of entries the publisher returns now. */
export function readFeedItems(text) {
  const source = String(text || '');
  const rss = source.match(/<item\b/gi)?.length || 0;
  const atom = source.match(/<entry\b/gi)?.length || 0;
  const count = Math.max(rss, atom);
  if (!count && !/<(?:rss|feed|channel)\b/i.test(source))
    throw new Error('reponse qui n est pas un flux RSS ou Atom');
  return { count, points: [] };
}

/** Dispatch by the reader name the catalogue declares. */
export function readEntry(entry, payload) {
  switch (entry.reader) {
    case 'eonet':
      return readEonet(payload);
    case 'geojson':
      return readGeoJson(payload);
    case 'open511':
      return readOpen511(payload);
    case 'adsb':
      return readAdsb(payload);
    case 'adsb-military':
      return readAdsb(payload, { militaryOnly: true });
    case 'array':
      return readArray(payload);
    default:
      throw new Error(`lecteur inconnu: ${entry.reader}`);
  }
}
