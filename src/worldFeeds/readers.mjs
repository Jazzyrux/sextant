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
    const properties = feature.properties || {};
    points.push({
      ...pair,
      // ArcGIS event layers (BC evacuation) publish EVENT_NAME, not headline.
      title: String(
        properties.headline ||
          properties.event ||
          properties.EVENT_NAME ||
          properties.title ||
          'Alerte',
      ),
      meta: String(
        properties.severity || properties.areaDesc || properties.ORDER_ALERT_STATUS || '',
      ),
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

/** Safecast: one row per measurement, `latitude` and `longitude` are numbers. */
export function readSafecast(document) {
  if (!Array.isArray(document))
    throw new Error('Safecast: reponse sans tableau de mesures');
  const points = [];
  for (const row of document) {
    const pair = coordinatePair(row?.longitude, row?.latitude);
    if (!pair) continue;
    points.push({
      ...pair,
      title: `${Number(row.value)} ${String(row.unit || 'cpm')}`,
      meta: String(row.captured_at || ''),
    });
  }
  return capped(points);
}

/** Saskatchewan alerts: `entries[]`, each `point` is a CAP "lat lon" string. */
export function readSaskAlert(document) {
  const entries = Array.isArray(document?.entries) ? document.entries : null;
  if (!entries) throw new Error('SaskAlert: reponse sans tableau entries');
  const points = [];
  for (const entry of entries) {
    const text = String(entry?.point || '').trim();
    const pair = /^(-?\d+(?:\.\d+)?)[ ,]+(-?\d+(?:\.\d+)?)$/.exec(text);
    if (!pair) continue;
    // CAP writes latitude first; a point is not a coordinate pair in lon/lat order.
    const latitude = Number(pair[1]);
    const longitude = Number(pair[2]);
    if (!coordinatePair(longitude, latitude)) continue;
    points.push({
      lon: longitude,
      lat: latitude,
      title: String(entry.event_en || entry.event_fr || 'Alerte'),
      meta: String(entry.coverage_en || entry.coverage_fr || ''),
    });
  }
  return capped(points);
}

/** WHO disease outbreak news is an OData page: `@odata.count` is the real total. */
export function readODataCount(document) {
  const total = document?.['@odata.count'];
  if (!finite(total)) throw new Error('OData: reponse sans @odata.count');
  return { count: Number(total), points: [] };
}

/** RFC 4180 rows: a quoted field keeps its commas, and "" inside it is a quote. */
export function parseCsv(text) {
  const source = String(text || '');
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quoted) {
      if (char !== '"') {
        field += char;
      } else if (source[index + 1] === '"') {
        field += '"';
        index += 1;
      } else {
        quoted = false;
      }
      continue;
    }
    if (char === '"') {
      quoted = true;
      continue;
    }
    if (char === ',') {
      row.push(field);
      field = '';
      continue;
    }
    if (char === '\n' || char === '\r') {
      if (char === '\r' && source[index + 1] === '\n') index += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      continue;
    }
    field += char;
  }
  if (field.length || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/** A CSV document as `{ header, rows }`, blank lines dropped. */
function csvTable(text) {
  const rows = parseCsv(text).filter((row) => row.some((cell) => cell.trim() !== ''));
  const header = (rows.shift() || []).map((cell) => cell.trim());
  if (!header.length) throw new Error('CSV: document sans en-tete');
  return { header, rows };
}

/**
 * gpsjam.org daily file: one H3 cell per row, `count_bad_aircraft` its aircraft
 * with degraded navigation. The count is the number of cells with interference.
 */
export function readGpsJam(text) {
  const { header, rows } = csvTable(text);
  const cell = header.indexOf('hex');
  const bad = header.indexOf('count_bad_aircraft');
  if (cell < 0 || bad < 0)
    throw new Error('gpsjam: colonnes hex et count_bad_aircraft absentes');
  let count = 0;
  for (const row of rows) if (Number(row[bad]) > 0) count += 1;
  return { count, points: [] };
}

/** gpsjam.org manifest: the newest dated file, and its published bad-cell count. */
export function readGpsJamManifest(text) {
  const { header, rows } = csvTable(text);
  const date = header.indexOf('date');
  const bad = header.indexOf('num_bad_aircraft_hexes');
  if (date < 0 || bad < 0)
    throw new Error('gpsjam: manifeste sans colonnes date et num_bad_aircraft_hexes');
  let latest = null;
  for (const row of rows) {
    const day = String(row[date] || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
    if (!latest || day > latest.date) latest = { date: day, bad: Number(row[bad]) };
  }
  if (!latest) throw new Error('gpsjam: manifeste sans date lisible');
  return latest;
}

/** Green generation fuels of the WRI global power plant database. */
export const RENEWABLE_FUELS = Object.freeze([
  'hydro',
  'wind',
  'solar',
  'geothermal',
  'biomass',
  'wave and tidal',
]);

/**
 * WRI Global Power Plant Database: one plant per row. The layer is clean energy,
 * so the count is the renewable plants that publish a position.
 */
export function readGppd(text) {
  const { header, rows } = csvTable(text);
  const at = (name) => header.indexOf(name);
  const latitude = at('latitude');
  const longitude = at('longitude');
  const fuel = at('primary_fuel');
  const name = at('name');
  if ([latitude, longitude, fuel, name].includes(-1))
    throw new Error(
      'GPPD: colonnes latitude, longitude, primary_fuel ou name absentes',
    );
  const points = [];
  for (const row of rows) {
    const kind = String(row[fuel] || '').trim().toLowerCase();
    if (!RENEWABLE_FUELS.includes(kind)) continue;
    const pair = coordinatePair(row[longitude], row[latitude]);
    if (!pair) continue;
    points.push({
      ...pair,
      title: String(row[name] || 'Centrale'),
      meta: kind,
    });
  }
  return capped(points);
}

/** Canadian provincial alert feeds: BC polygons, Saskatchewan points, Alberta Atom. */
export function readCanadaAlerts({ bc, sask, alberta } = {}) {
  const parts = [readGeoJson(bc), readSaskAlert(sask), readFeedItems(alberta)];
  const points = [];
  let count = 0;
  for (const part of parts) {
    count += part.count;
    for (const point of part.points) points.push(point);
  }
  return { count, points: points.slice(0, MAX_POINTS) };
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
    case 'adsb-emergency':
      return readAdsb(payload);
    case 'safecast':
      return readSafecast(payload);
    case 'odata-count':
      return readODataCount(payload);
    case 'gpsjam':
      return readGpsJam(payload);
    case 'gppd':
      return readGppd(payload);
    case 'array':
      return readArray(payload);
    default:
      throw new Error(`lecteur inconnu: ${entry.reader}`);
  }
}
