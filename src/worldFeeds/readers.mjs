/**
 * Lecteurs des flux du catalogue : des fonctions pures, sans DOM, sans Node.
 *
 * Elles prennent le document tel que la source le publie et rendent
 * `{ count, points }`. Un point absent ne devient jamais zéro : un document
 * qu'on ne sait pas lire lève une erreur nommée, que la route rapporte.
 */

import { XMLParser } from 'fast-xml-parser';
import { cellToLatLng, getResolution } from 'h3-js';
import countryPoints from './countryPoints.json' with { type: 'json' };

export const MAX_POINTS = 2000;
/** Records one delimited document may carry into the page; the cap is reported. */
export const MAX_RECORDS = 20000;

const finite = (value) =>
  value !== null && value !== '' && Number.isFinite(Number(value));

function coordinatePair(lon, lat) {
  return finite(lon) && finite(lat)
    ? { lon: Number(lon), lat: Number(lat) }
    : null;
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
  if (geometry.type === 'Polygon')
    return ringCentroid(geometry.coordinates?.[0]);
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
        properties.severity ||
          properties.areaDesc ||
          properties.ORDER_ALERT_STATUS ||
          '',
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
      title: String(
        contact.flight || contact.r || contact.hex || 'Aeronef',
      ).trim(),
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

/**
 * Objets Wikidata géolocalisés, plus le compte publié par la seconde requête :
 * combien d'objets de la classe existent, et combien portent un `P625`. Un
 * point 0,0 n'est pas une coordonnée : il ne devient pas un point.
 */
export function readWikidataCounted(document, tally, { maxPoints } = {}) {
  const points = readWikidataPlaces(document, { maxPoints }).points.filter(
    (point) => point.lat !== 0 || point.lon !== 0,
  );
  const row = tally?.results?.bindings?.[0];
  const total = Number(row?.n?.value);
  const located = Number(row?.g?.value);
  if (!Number.isFinite(total) || !Number.isFinite(located))
    throw new Error('Wikidata: comptage sans n et g');
  // Un plafond n'existe que s'il a coupé : une couche qui lit tout ne déclare
  // aucune limite, même quand le compte de coordonnées dépasse ses points.
  const cap = Number(maxPoints) > 0 ? Number(maxPoints) : Infinity;
  const limite =
    Number.isFinite(cap) && points.length >= cap && located > points.length
      ? {
          pointsStockes: points.length,
          pointsMax: cap,
          publieParSource: located,
          champ: 'Avec coordonnées',
        }
      : null;
  return {
    count: points.length,
    points,
    ...(limite ? { limite } : {}),
    meta: {
      Objets: String(total),
      'Avec coordonnées': String(located),
      'Sans coordonnée': String(total - located),
    },
  };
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
  const rows = parseCsv(text).filter((row) =>
    row.some((cell) => cell.trim() !== ''),
  );
  const header = (rows.shift() || []).map((cell) => cell.trim());
  if (!header.length) throw new Error('CSV: document sans en-tete');
  return { header, rows };
}

/**
 * gpsjam.org manifest: the newest day, and the source's own count of cells with
 * degraded navigation. The published figure is the count — counting our own
 * rows would give a different number under the same name.
 */
export function readGpsJamManifest(text) {
  const { header, rows } = csvTable(text);
  const date = header.indexOf('date');
  const bad = header.indexOf('num_bad_aircraft_hexes');
  if (date < 0 || bad < 0)
    throw new Error(
      'gpsjam: manifeste sans colonnes date et num_bad_aircraft_hexes',
    );
  let latest = null;
  for (const row of rows) {
    const day = String(row[date] || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
    if (!latest || day > latest.date)
      latest = { date: day, bad: Number(row[bad]) };
  }
  if (!latest) throw new Error('gpsjam: manifeste sans date lisible');
  return latest;
}

/** Resolution of the gpsjam day file: one hexagon per line, about 22 km wide. */
export const GPSJAM_RESOLUTION = 4;

/**
 * Cells of a gpsjam day file: `hex,count_good_aircraft,count_bad_aircraft`.
 * The source publishes no coordinate, so the point of a cell is its centre,
 * computed by h3-js. A file with other columns, or an identifier that is not a
 * cell at this resolution, fails here instead of drawing a default point.
 */
export function readGpsJamCells(text) {
  const { header, rows } = csvTable(text);
  const hex = header.indexOf('hex');
  const good = header.indexOf('count_good_aircraft');
  const bad = header.indexOf('count_bad_aircraft');
  if (hex < 0 || good < 0 || bad < 0)
    throw new Error(
      'gpsjam: colonnes attendues hex, count_good_aircraft, count_bad_aircraft',
    );
  const cells = [];
  for (const row of rows) {
    const id = String(row[hex] || '').trim().toLowerCase();
    if (!id) continue;
    let resolution;
    try {
      resolution = getResolution(id);
    } catch {
      throw new Error(`gpsjam: cellule H3 illisible ${id.slice(0, 24)}`);
    }
    if (resolution !== GPSJAM_RESOLUTION)
      throw new Error(
        `gpsjam: cellule ${id} de resolution ${resolution}, ${GPSJAM_RESOLUTION} attendue`,
      );
    const [lat, lon] = cellToLatLng(id);
    cells.push({
      hex: id,
      lat,
      lon,
      good: Number(row[good]),
      bad: Number(row[bad]),
    });
  }
  return cells;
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
    const kind = String(row[fuel] || '')
      .trim()
      .toLowerCase();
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

/**
 * A delimited document read by its named headers.
 *
 * `fields` maps each field the layer carries to an exact header name. The
 * header row is the line that names the most of them, so a publisher's preamble
 * (a "Report Date: …" line) is metadata, not a first record. A header that is
 * absent is a named error, never an empty column; an empty cell stays empty, it
 * never becomes a zero. `uniqueBy` keeps one record per identifier, because a
 * list repeats a row per alias, per address and per name part: the first row
 * wins, and a later row fills a field the first one left empty.
 */
export function readCsvByHeader(
  text,
  { fields = {}, uniqueBy = '', point = null, maxPoints = MAX_POINTS } = {},
) {
  // `maxPoints: 0` dit « toutes les lignes localisées » ; absent, le plafond
  // du lecteur reste celui du relevé par défaut.
  const cap = Number(maxPoints) > 0 ? Number(maxPoints) : Infinity;
  const keys = Object.keys(fields);
  if (!keys.length) throw new Error('CSV: aucune colonne demandee');
  const rows = parseCsv(String(text || '')).filter((row) =>
    row.some((cell) => cell.trim() !== ''),
  );
  let headerRow = -1;
  let headerHits = 0;
  for (const [index, row] of rows.entries()) {
    const cells = row.map((cell) => cell.trim());
    const hits = keys.filter((key) => cells.includes(fields[key])).length;
    if (hits > headerHits) {
      headerHits = hits;
      headerRow = index;
    }
  }
  if (headerRow < 0 || headerHits === 0)
    throw new Error('CSV: document sans en-tete');
  const header = rows[headerRow].map((cell) => cell.trim());
  const missing = keys
    .filter((key) => !header.includes(fields[key]))
    .map((key) => fields[key]);
  if (missing.length)
    throw new Error(`CSV: colonne(s) absente(s): ${missing.join(', ')}`);
  const columns = Object.fromEntries(
    keys.map((key) => [key, header.indexOf(fields[key])]),
  );
  const report = {};
  for (const row of rows.slice(0, headerRow)) {
    const line = row.join(',').trim();
    const match = /^([^:]{1,40}):\s*(.+)$/.exec(line);
    if (match) report[match[1].trim()] = match[2].trim();
  }
  // A published position is drawn; a row without one is not placed, and the
  // count is the rows that really carry a coordinate, never the file's length.
  if (point) {
    const points = [];
    let located = 0;
    for (const row of rows.slice(headerRow + 1)) {
      const cells = (key) => String(row[columns[key]] ?? '').trim();
      // A layer may need one kind of row from a mixed table: the filter names
      // the field and the exact value, and nothing else is kept.
      if (point.keep) {
        const keep = point.keep;
        if (!columns[keep.key]) continue;
        if (cells(keep.key) !== keep.equals) continue;
      }
      const pair = coordinatePair(cells('lon'), cells('lat'));
      if (!pair) continue;
      located += 1;
      if (points.length >= cap) continue;
      const meta = (point.meta || [])
        .map((key) => cells(key))
        .filter(Boolean)
        .join(' · ');
      points.push({
        ...pair,
        title: cells(point.title || 'name') || '',
        meta,
        ...(point.link && cells(point.link) ? { link: cells(point.link) } : {}),
      });
    }
    // Une coupe se dit : `truncated` porte le total localisé, et le relevé
    // écrit son `limite` au lieu de laisser croire que 2 000 est le total.
    const cut = Number.isFinite(cap) && located > points.length;
    return {
      count: located,
      points,
      ...(cut
        ? {
            limite: {
              pointsStockes: points.length,
              publieParSource: located,
              champ: 'points lus',
            },
          }
        : {}),
      meta: report,
    };
  }
  const records = [];
  const byId = new Map();
  for (const row of rows.slice(headerRow + 1)) {
    const record = {};
    for (const key of keys)
      record[key] = String(row[columns[key]] ?? '').trim();
    if (uniqueBy) {
      const identity = record[uniqueBy];
      if (!identity) continue;
      const known = byId.get(identity);
      if (known) {
        for (const key of keys)
          if (!known[key] && record[key]) known[key] = record[key];
        continue;
      }
      byId.set(identity, record);
    }
    records.push(record);
    if (records.length >= MAX_RECORDS) break;
  }
  return { count: records.length, points: [], records, meta: report };
}

/**
 * La liste consolidée UE (décision 2011/833/EU) est un XML : export
 * `sanctionEntity` → `subjectType`, `regulation`, `nameAlias`. Le lecteur est
 * ici, une seule fois, comme le CSV : aucune couche n'analyse son propre XML.
 * Chaque entité porte son identifiant, son type, son régime, sa date de
 * désignation et le nom principal ; la date de mise à jour est
 * `generationDate`, la date que la source publie avec l'export.
 */
export function readSanctionsXml(text) {
  const source = String(text || '');
  if (!source.includes('<sanctionEntity'))
    throw new Error('XML UE: export sans sanctionEntity');
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@',
    removeNSPrefix: true,
    parseAttributeValue: false,
    parseTagValue: false,
    trimValues: true,
    isArray: (name) =>
      name === 'sanctionEntity' ||
      name === 'nameAlias' ||
      name === 'regulation',
  });
  let document;
  try {
    document = parser.parse(source);
  } catch {
    throw new Error('XML UE: document illisible');
  }
  const root = document?.export;
  if (!root) throw new Error('XML UE: racine export absente');
  const entities = Array.isArray(root.sanctionEntity)
    ? root.sanctionEntity
    : [];
  if (!entities.length) throw new Error('XML UE: export sans entité');
  const reportDate = String(root['@generationDate'] || '').slice(0, 10);
  const records = [];
  const seen = new Set();
  for (const entity of entities) {
    const id = String(
      entity?.['@euReferenceNumber'] || entity?.['@logicalId'] || '',
    ).trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const aliases = Array.isArray(entity.nameAlias) ? entity.nameAlias : [];
    const primary =
      aliases.find((alias) => String(alias?.['@strong']) === 'true') ||
      aliases[0] ||
      {};
    const regulation = Array.isArray(entity.regulation)
      ? entity.regulation[0]
      : entity.regulation;
    const subject = entity.subjectType || {};
    const code = String(subject['@code'] || '').toLowerCase();
    const programme = [regulation?.['@programme'], regulation?.['@numberTitle']]
      .filter(Boolean)
      .join(' · ');
    records.push({
      id,
      name: String(primary?.['@wholeName'] || '').trim(),
      givenName: String(primary?.['@firstName'] || '').trim(),
      nonLatin: '',
      subjectType: code,
      regime: programme,
      designatedAt: String(entity['@designationDate'] || '').trim(),
      updatedAt: reportDate,
    });
    if (records.length >= MAX_RECORDS) break;
  }
  return {
    count: records.length,
    points: [],
    records,
    meta: reportDate ? { 'Report Date': reportDate } : {},
  };
}

/**
 * Liste SDN de l'OFAC : un enregistrement par `sdnEntry`, aucune coordonnée.
 *
 * `publshInformation/Publish_Date` (jj/mm/aaaa) est la seule date publiée : elle
 * devient la date de mise à jour de chaque fiche. Un nom d'entité tient dans
 * `lastName`, une personne se lit `firstName` puis `lastName` — rien n'est
 * inventé quand un champ manque.
 */
export function readOfacSdn(text) {
  const source = String(text || '');
  if (!source.includes('<sdnEntry>'))
    throw new Error('OFAC SDN: export sans sdnEntry');
  const parser = new XMLParser({
    ignoreAttributes: true,
    removeNSPrefix: true,
    parseAttributeValue: false,
    parseTagValue: false,
    trimValues: true,
    isArray: (name) =>
      name === 'sdnEntry' || name === 'program' || name === 'address',
  });
  let document;
  try {
    document = parser.parse(source);
  } catch {
    throw new Error('OFAC SDN: document illisible');
  }
  const root = document?.sdnList;
  if (!root) throw new Error('OFAC SDN: racine sdnList absente');
  const entries = Array.isArray(root.sdnEntry) ? root.sdnEntry : [];
  if (!entries.length) throw new Error('OFAC SDN: export sans entrée');
  // L'OFAC écrit mm/jj/aaaa (12/10/2026 = 10 décembre 2026), pas jj/mm/aaaa.
  const published = String(root?.publshInformation?.Publish_Date || '').trim();
  const date = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(published);
  const reportDate = date ? `${date[3]}-${date[1]}-${date[2]}` : published;
  const records = [];
  const seen = new Set();
  for (const entry of entries) {
    const id = String(entry?.uid ?? '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const programmes = Array.isArray(entry?.programList?.program)
      ? entry.programList.program
      : [];
    records.push({
      id,
      name: String(entry?.lastName || '').trim(),
      givenName: String(entry?.firstName || '').trim(),
      nonLatin: '',
      subjectType: String(entry?.sdnType || '').toLowerCase(),
      regime: programmes
        .map((programme) => String(programme || '').trim())
        .filter(Boolean)
        .join(' · '),
      designatedAt: '',
      updatedAt: reportDate,
    });
    if (records.length >= MAX_RECORDS) break;
  }
  return {
    count: records.length,
    points: [],
    records,
    meta: reportDate ? { 'Report Date': reportDate } : {},
  };
}

/**
 * A JSON page whose rows are records, not points: `items` is the array, and
 * `fields` maps each field the layer carries to its key in the source. A key
 * the row does not publish stays empty; nothing is computed or invented. The
 * API publishes no coordinates, so no point is built here.
 */
export function readJsonRecords(
  document,
  { items = 'items', fields = {}, uniqueBy = '' } = {},
) {
  const rows = Array.isArray(document?.[items]) ? document[items] : null;
  if (!rows) throw new Error(`JSON: reponse sans tableau ${items}`);
  const keys = Object.keys(fields);
  if (!keys.length) throw new Error('JSON: aucun champ demande');
  const records = [];
  const seen = new Set();
  for (const row of rows) {
    const record = {};
    for (const key of keys)
      record[key] =
        row?.[fields[key]] === undefined || row?.[fields[key]] === null
          ? ''
          : String(row[fields[key]]).trim();
    if (uniqueBy) {
      const identity = record[uniqueBy];
      if (!identity || seen.has(identity)) continue;
      seen.add(identity);
    }
    records.push(record);
    if (records.length >= MAX_RECORDS) break;
  }
  return { count: records.length, points: [], records, meta: {} };
}

/** A count read from the source, grouped for reading, with no new precision. */
function grouped(value) {
  return String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

/**
 * A JSON page of records placed at the point of the country each row names.
 *
 * The source publishes countries, not coordinates: the point is the country
 * reference's own point (`countryPoints.json`, derived from Natural Earth's
 * admin-0 shapes), one point per country, and the fiche says whose point it
 * is. A row whose country the reference cannot place is kept as a record, is
 * counted as unplaced, and is never put at 0,0.
 */
export function readJsonRecordsByCountry(
  document,
  entry = {},
  reference = countryPoints,
) {
  const { items = 'items', fields = {}, position = {} } = entry;
  const rows = Array.isArray(document?.[items]) ? document[items] : null;
  if (!rows) throw new Error(`JSON: reponse sans tableau ${items}`);
  const keys = Object.keys(fields);
  if (!keys.length) throw new Error('JSON: aucun champ demande');
  if (!position.iso) throw new Error('JSON: aucun champ pays pour la position');
  const table = reference?.points || {};
  const aliases = reference?.meta?.aliases || {};
  const note = position.note || 'point dérivé du pays';
  const credit = position.reference || reference?.meta?.title || '';
  const records = [];
  const countries = new Map();
  let unplaced = 0;
  for (const row of rows) {
    const record = {};
    for (const key of keys)
      record[key] =
        row?.[fields[key]] === undefined || row?.[fields[key]] === null
          ? ''
          : String(row[fields[key]]).trim();
    const code = String(record[position.iso] || '').toUpperCase();
    const resolved = table[code] ? code : aliases[code];
    const point = resolved ? table[resolved] : null;
    if (!point) {
      unplaced += 1;
      record.position = 'pays sans point de reference dans le referentiel';
    } else {
      record.position = `${note} · ${credit}`;
      const group = countries.get(resolved) || {
        title: record.origin || point.name,
        lat: point.lat,
        lon: point.lon,
        count: 0,
      };
      group.count += 1;
      countries.set(resolved, group);
    }
    records.push(record);
    if (records.length >= MAX_RECORDS) break;
  }
  const points = [...countries.values()]
    .slice(0, MAX_POINTS)
    .map((group) => {
      const fiches = `${grouped(group.count)} fiche${group.count > 1 ? 's' : ''}`;
      return {
        lat: group.lat,
        lon: group.lon,
        title: group.title,
        meta: [fiches, note, credit].filter(Boolean).join(' · '),
      };
    });
  return {
    count: records.length,
    points,
    records,
    meta: {
      'Référentiel de position': credit,
      'Fiches sans point de pays': unplaced,
      'Points de pays': points.length,
    },
  };
}

/**
 * World Happiness Report scores (Cantril ladder) joined to the World Bank
 * country reference. The fact is the score and its year; the position is the
 * World Bank reference's `latitude`/`longitude`, never a centre invented here.
 * A country without a published score or without a position is skipped, and
 * the count is the countries that carry both.
 */
export function readHappinessScores(csvText, countryDocument) {
  const countries = Array.isArray(countryDocument?.[1])
    ? countryDocument[1]
    : null;
  if (!countries) throw new Error('Banque mondiale: reponse sans tableau pays');
  const place = new Map();
  for (const country of countries) {
    const pair = coordinatePair(country?.longitude, country?.latitude);
    if (!pair || !country?.id) continue;
    place.set(String(country.id).toUpperCase(), pair);
  }
  const { header, rows } = csvTable(csvText);
  const at = (name) => header.indexOf(name);
  const entity = at('entity');
  const code = at('code');
  const year = at('year');
  const score = at('cantril_ladder_score');
  if ([entity, code, year, score].includes(-1))
    throw new Error(
      'bonheur: colonnes entity, code, year ou cantril_ladder_score absentes',
    );
  // One point per country, for the newest year the file publishes.
  let latest = 0;
  for (const row of rows) {
    const value = Number(row[year]);
    if (Number.isFinite(value) && value > latest) latest = value;
  }
  const points = [];
  let count = 0;
  for (const row of rows) {
    if (Number(row[year]) !== latest) continue;
    const pair = place.get(String(row[code] || '').toUpperCase());
    if (!pair) continue;
    const value = Number(row[score]);
    if (!Number.isFinite(value)) continue;
    count += 1;
    if (points.length >= MAX_POINTS) continue;
    points.push({
      ...pair,
      title: String(row[entity] || ''),
      // The score is the source's fact; the position is the World Bank's.
      meta: `${value.toFixed(2)} / 10 · ${latest} · position : référentiel Banque mondiale`,
    });
  }
  return {
    count,
    points,
    meta: { 'Rangée la plus récente': String(latest) },
  };
}

/**
 * Wikidata answer: one place per row, its point written as WKT.
 *
 * The query names its columns `coord`, `label` and `note`; a row without a
 * point or a name is dropped, never moved to 0,0.
 */
export function readWikidataPlaces(document, { maxPoints = MAX_POINTS } = {}) {
  const rows = document?.results?.bindings;
  if (!Array.isArray(rows))
    throw new Error('Wikidata: reponse sans results.bindings');
  const cap = Number(maxPoints) > 0 ? Number(maxPoints) : Infinity;
  const points = [];
  let count = 0;
  for (const row of rows) {
    const wkt = String(row?.coord?.value || '');
    const match = /^Point\(\s*(-?[\d.]+)\s+(-?[\d.]+)\s*\)$/i.exec(wkt);
    const pair = match ? coordinatePair(match[1], match[2]) : null;
    if (!pair) continue;
    const title = String(row?.label?.value || '').trim();
    if (!title) continue;
    count += 1;
    if (points.length >= cap) continue;
    const note = String(row?.note?.value || '').trim();
    points.push({
      ...pair,
      title,
      // The position is the item's own: Wikidata publishes it.
      meta: note ? `${note} · position : Wikidata` : 'position : Wikidata',
    });
  }
  return { count, points };
}

/**
 * World Port Index (NGA) lu sur son service cartographique : une page par
 * appel, `x` et `y` en WGS 84 grâce à `outSR=4326`.
 *
 * Le total publié par `returnCountOnly` est vérifié avant que la couche existe :
 * un relevé qui ne couvre pas ce total est une erreur nommée, jamais une couche
 * partielle présentée comme complète. Un objet dont la géométrie manque ne
 * produit aucun point : il est compté, et la fiche dit combien. Le point est
 * celui de la source ; aucun centre n'est calculé.
 */
export function readWorldPorts(pages, { total, readAt } = {}) {
  if (!Array.isArray(pages))
    throw new Error('World Port Index: pages attendues');
  const features = [];
  for (const page of pages) {
    if (!Array.isArray(page?.features))
      throw new Error('World Port Index: page sans tableau features');
    features.push(...page.features);
  }
  const published = Number(total);
  if (!Number.isFinite(published))
    throw new Error('World Port Index: compte publie absent');
  // Le compte de la source est la référence : un écart est une lecture qui n'a
  // pas couvert les ports, et elle ne s'écrit pas sous le nom de la couche.
  if (features.length !== published)
    throw new Error(
      `World Port Index: ${features.length} ports lus sur ${published} publies`,
    );
  const points = [];
  let unplaced = 0;
  for (const feature of features) {
    const pair = coordinatePair(feature?.geometry?.x, feature?.geometry?.y);
    if (!pair) {
      unplaced += 1;
      continue;
    }
    const attributes = feature?.attributes || {};
    const name = String(
      attributes.Main_Port_Name || attributes.Alternate_Port_Name || '',
    ).trim();
    const number = attributes.World_Port_Index_Number;
    const region = String(attributes.Region_Name || '').trim();
    const alternate = String(attributes.Alternate_Port_Name || '').trim();
    points.push({
      ...pair,
      // Un port sans nom publié garde son numéro World Port Index : aucun mot
      // n'est ajouté à la donnée de la source.
      title: name || String(number ?? ''),
      // Le point est celui de la source : la ligne de la fiche le redit.
      meta: [region, alternate, 'position : World Port Index (NGA)']
        .filter(Boolean)
        .join(' · '),
    });
  }
  return {
    count: points.length,
    points,
    meta: {
      'Ports publiés': String(published),
      'Ports posés': String(points.length),
      'Ports sans coordonnée': String(unplaced),
      Source: 'World Port Index (Pub. 150), NGA',
      Licence: 'U.S. Public Domain (NGA)',
      Position: 'point de la source (NGA), non dérivé',
      ...(readAt ? { 'Date de lecture': String(readAt) } : {}),
    },
  };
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
    case 'gppd':
      return readGppd(payload);
    case 'array':
      return readArray(payload);
    case 'csv':
      return readCsvByHeader(payload, entry);
    case 'sanctions-xml':
      return readSanctionsXml(payload);
    case 'ofac-sdn':
      return readOfacSdn(payload);
    case 'json-records':
      return readJsonRecords(payload, entry);
    case 'json-records-by-country':
      return readJsonRecordsByCountry(payload, entry);
    case 'happiness':
      return readHappinessScores(payload, entry.pairDocument);
    case 'wikidata':
      return readWikidataPlaces(payload);
    case 'wikidata-counted':
      // `maxPoints: 0` dit « la classe entière » ; absent, le plafond du
      // lecteur reste 2 000.
      return readWikidataCounted(payload, entry.pairDocument, {
        maxPoints: entry.maxPoints,
      });
    case 'arcgis-ports':
      return readWorldPorts(payload.pages, {
        total: payload.total,
        readAt: payload.readAt,
      });
    default:
      throw new Error(`lecteur inconnu: ${entry.reader}`);
  }
}
