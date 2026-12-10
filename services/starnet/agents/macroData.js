import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

/**
 * Ingestion macro France / Chine.
 *
 * Trois fichiers publics, trois échelons explicitement différents :
 *  - API Geo : population communale française et centre officiel ;
 *  - census county (Dong et al., MIT) : population du comté chinois et WKT ;
 *  - GeoNames : codes postaux chinois et coordonnées.
 *
 * Aucune valeur n'est interpolée. Un point postal chinois reçoit la population
 * du comté qui le contient, et le champ `populationBasis` le dit. Un point
 * communal français porte la population de la commune, jamais une répartition
 * inventée entre ses codes postaux.
 */

export const MACRO_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const MACRO_SNAPSHOT_VERSION = 1;

const FR_COMMUNES_URL =
  'https://geo.api.gouv.fr/communes?fields=nom,code,codesPostaux,population,centre&format=json';
const CN_POSTAL_ZIP_URL = 'https://download.geonames.org/export/zip/CN.zip';
const CN_COUNTY_CSV_URL =
  'https://raw.githubusercontent.com/leiii/census/main/data/census/census_county_2010-2020_v1.csv';

const MAX_DOWNLOAD_BYTES = 32 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 45_000;

const BASIS = Object.freeze({
  frCommune: 'commune-rp',
  cnCounty: 'county-census-2020',
});

const POSITION = Object.freeze({
  frCommune: 'commune-centre',
  cnPostal: 'geonames-postal-centroid',
  cnCounty: 'county-geometry-centroid',
});

function macroCacheDir() {
  const configured = process.env.GEV_MACRO_DIR;
  if (configured && configured.trim())
    return path.resolve(process.cwd(), configured.trim());
  return path.resolve(process.cwd(), '.gev', 'macro');
}

export function macroSnapshotPath() {
  return path.join(macroCacheDir(), 'snapshot.json');
}

function asNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function asCoordinate(value, min, max) {
  const parsed = asNumber(value);
  if (parsed === null || parsed < min || parsed > max) return null;
  return parsed;
}

function clean(value) {
  return String(value ?? '')
    .replace(/\uFEFF/g, '')
    .trim();
}

async function fetchBuffer(
  url,
  { fetchImpl = globalThis.fetch, timeoutMs = FETCH_TIMEOUT_MS } = {},
) {
  if (typeof fetchImpl !== 'function')
    throw new TypeError('A fetch implementation is required');
  const response = await fetchImpl(url, {
    headers: {
      Accept: '*/*',
      'User-Agent': 'Sextant macro-source agent',
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  const declared = Number(response.headers?.get?.('content-length'));
  if (Number.isFinite(declared) && declared > MAX_DOWNLOAD_BYTES)
    throw new Error(`Refusing oversized download (${declared} bytes)`);
  if (!response.body?.getReader) {
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > MAX_DOWNLOAD_BYTES)
      throw new Error('Download exceeds the size ceiling');
    return buffer;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_DOWNLOAD_BYTES)
        throw new Error('Download exceeds the size ceiling');
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock?.();
  }
  return Buffer.concat(chunks);
}

/**
 * Minimal ZIP reader for the single-file GeoNames archives. It reads the
 * central directory, so it does not depend on a shell `unzip` being installed.
 */
export function readZipEntry(buffer, entryName) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 22)
    throw new Error('Invalid ZIP buffer');
  const eocd = (() => {
    for (
      let i = buffer.length - 22;
      i >= Math.max(0, buffer.length - 65_557);
      i--
    )
      if (buffer.readUInt32LE(i) === 0x06054b50) return i;
    return -1;
  })();
  if (eocd < 0) throw new Error('ZIP end-of-central-directory not found');
  const count = buffer.readUInt16LE(eocd + 10);
  let offset = buffer.readUInt32LE(eocd + 16);
  for (let entry = 0; entry < count; entry += 1) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) break;
    const method = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer.toString('utf8', offset + 46, offset + 46 + nameLength);
    if (name === entryName) {
      if (buffer.readUInt32LE(localOffset) !== 0x04034b50)
        throw new Error('Invalid local ZIP header');
      const localNameLength = buffer.readUInt16LE(localOffset + 26);
      const localExtraLength = buffer.readUInt16LE(localOffset + 28);
      const start = localOffset + 30 + localNameLength + localExtraLength;
      const compressed = buffer.subarray(start, start + compressedSize);
      if (method === 0) return Buffer.from(compressed);
      if (method === 8) return zlib.inflateRawSync(compressed);
      throw new Error(`Unsupported ZIP compression method ${method}`);
    }
    offset += 46 + nameLength + extraLength + commentLength;
  }
  throw new Error(`ZIP entry not found: ${entryName}`);
}

/** CSV parser with quoted fields, double-quote escapes and embedded newlines. */
export function parseDelimited(text, delimiter = ',') {
  const source = String(text ?? '');
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quoted) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === delimiter) {
      row.push(field);
      field = '';
    } else if (char === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (char !== '\r') {
      field += char;
    }
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/** WKT coordinates are read as lon/lat pairs, never guessed from ordering. */
export function wktRings(wkt) {
  const text = clean(wkt);
  if (!/^(POLYGON|MULTIPOLYGON)\s*\(/i.test(text)) return [];
  const rings = [];
  // Every innermost parenthesised group is one ring. This handles a simple
  // POLYGON, a POLYGON with holes, and each polygon of a MULTIPOLYGON; matching
  // only `((...))` would miss the first ring of a polygon that has holes.
  const ringPattern = /\(([^()]*)\)/g;
  for (const match of text.matchAll(ringPattern)) {
    const ring = [];
    const pairPattern = /(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g;
    for (const pair of match[1].matchAll(pairPattern)) {
      const lon = Number(pair[1]);
      const lat = Number(pair[2]);
      if (Number.isFinite(lon) && Number.isFinite(lat)) ring.push([lon, lat]);
    }
    if (ring.length >= 3) rings.push(ring);
  }
  return rings;
}

/** Even-odd across every ring, so holes and multi-polygons are honoured. */
export function pointInWkt(lon, lat, rings) {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      const crosses =
        yi > lat !== yj > lat &&
        lon < ((xj - xi) * (lat - yi)) / (yj - yi || Number.EPSILON) + xi;
      if (crosses) inside = !inside;
    }
  }
  return inside;
}

/**
 * Representative point of a county geometry: the mean of the official
 * vertices. It is explicitly a geometry centroid, not a postal or population
 * centroid.
 */
export function wktCentroid(wkt) {
  const rings = wktRings(wkt);
  let lon = 0;
  let lat = 0;
  let count = 0;
  for (const ring of rings) {
    for (const [x, y] of ring) {
      lon += x;
      lat += y;
      count += 1;
    }
  }
  if (!count) return null;
  return { lon: lon / count, lat: lat / count };
}

function ringBounds(rings) {
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const ring of rings) {
    for (const [lon, lat] of ring) {
      if (lon < west) west = lon;
      if (lon > east) east = lon;
      if (lat < south) south = lat;
      if (lat > north) north = lat;
    }
  }
  if (!Number.isFinite(west)) return null;
  return { west, south, east, north };
}

function normalisePostalCodes(value) {
  const list = Array.isArray(value) ? value : [value];
  return [...new Set(list.map(clean).filter(Boolean))];
}

/** Pure so the tests can feed a tiny commune fixture. */
export function parseCommunePoints(communes) {
  if (!Array.isArray(communes)) return [];
  const points = [];
  for (const commune of communes) {
    const lon = asCoordinate(commune?.centre?.coordinates?.[0], -180, 180);
    const lat = asCoordinate(commune?.centre?.coordinates?.[1], -90, 90);
    if (lon === null || lat === null) continue;
    const population = asNumber(commune.population);
    if (population !== null && population < 0) continue;
    const postalCodes = normalisePostalCodes(commune.codesPostaux);
    const code = clean(commune.code);
    if (!code) continue;
    points.push(
      Object.freeze({
        id: `FR:commune:${code}`,
        country: 'FR',
        granularity: 'commune',
        name: clean(commune.nom) || code,
        postalCode: postalCodes.length === 1 ? postalCodes[0] : null,
        postalCodes,
        communeCode: code,
        lat,
        lon,
        population,
        populationBasis: population === null ? null : BASIS.frCommune,
        positionBasis: POSITION.frCommune,
        positionEstimated: false,
        source: 'api-geo-communes',
        licence: 'Licence Ouverte 2.0',
        reported: true,
      }),
    );
  }
  return points;
}

/** County rows carry population and a WKT polygon in the same CSV. */
export function parseCountyCsv(text) {
  const rows = parseDelimited(text, ',');
  if (!rows.length) return [];
  const header = rows[0].map((value) => clean(value).toLowerCase());
  const indexOf = (...names) => {
    for (const name of names) {
      const found = header.indexOf(name);
      if (found >= 0) return found;
    }
    return -1;
  };
  const countyAt = indexOf('county');
  const codeAt = indexOf('county_code');
  const cityAt = indexOf('city');
  const provinceAt = indexOf('province');
  const populationAt = indexOf('popu_2020');
  const householdsAt = indexOf('household_2020');
  const coordAt = indexOf('coord');
  const sexRatioAt = indexOf('male_female_2020');
  const age0to14At = indexOf('age_0_14_2020');
  const age15to59At = indexOf('age_15_59_2020');
  const age60At = indexOf('age_60_2020');
  const age65At = indexOf('age_65_2020');
  if (countyAt < 0 || codeAt < 0 || populationAt < 0 || coordAt < 0) return [];
  const counties = [];
  for (const row of rows.slice(1)) {
    const county = clean(row[countyAt]);
    const countyCode = clean(row[codeAt]);
    const wkt = clean(row[coordAt]);
    const rings = wktRings(wkt);
    const centroid = wktCentroid(wkt);
    if (!county || !countyCode || !rings.length || !centroid) continue;
    counties.push({
      county,
      countyCode,
      city: clean(row[cityAt]),
      province: clean(row[provinceAt]),
      population: asNumber(row[populationAt]),
      householdSize: asNumber(row[householdsAt]),
      sexRatio: sexRatioAt >= 0 ? asNumber(row[sexRatioAt]) : null,
      age0to14Pct: age0to14At >= 0 ? asNumber(row[age0to14At]) : null,
      age15to59Pct: age15to59At >= 0 ? asNumber(row[age15to59At]) : null,
      age60plusPct: age60At >= 0 ? asNumber(row[age60At]) : null,
      age65plusPct: age65At >= 0 ? asNumber(row[age65At]) : null,
      rings,
      bounds: ringBounds(rings),
      lat: centroid.lat,
      lon: centroid.lon,
    });
  }
  return counties;
}

export function countyAt(lon, lat, counties) {
  for (const county of counties) {
    const bounds = county.bounds;
    if (
      !bounds ||
      lon < bounds.west ||
      lon > bounds.east ||
      lat < bounds.south ||
      lat > bounds.north
    )
      continue;
    if (pointInWkt(lon, lat, county.rings)) return county;
  }
  return null;
}

/**
 * GeoNames postal file: country, postal code, place, admin1..admin3,
 * latitude, longitude, accuracy. Population comes only from the containing
 * county, and only when a polygon contains the point.
 */
export function parseChinaPostal(text, counties = []) {
  const points = [];
  for (const line of String(text ?? '').split(/\r?\n/)) {
    if (!line || line.startsWith('#')) continue;
    const fields = line.split('\t');
    if (fields.length < 12) continue;
    const postalCode = clean(fields[1]);
    const lon = asCoordinate(fields[10], -180, 180);
    const lat = asCoordinate(fields[9], -90, 90);
    if (!postalCode || lon === null || lat === null) continue;
    const county = countyAt(lon, lat, counties);
    const population = county?.population ?? null;
    points.push(
      Object.freeze({
        id: `CN:postal:${postalCode}:${clean(fields[2])}:${lat}:${lon}`,
        country: 'CN',
        granularity: 'postal',
        name: clean(fields[2]) || postalCode,
        postalCode,
        postalCodes: [postalCode],
        province: clean(fields[3]) || null,
        prefecture: clean(fields[5]) || null,
        county: county?.county || clean(fields[7]) || null,
        countyCode: county?.countyCode || null,
        lat,
        lon,
        population,
        populationBasis: county ? BASIS.cnCounty : null,
        householdSize: county?.householdSize ?? null,
        sexRatio: county?.sexRatio ?? null,
        age0to14Pct: county?.age0to14Pct ?? null,
        age15to59Pct: county?.age15to59Pct ?? null,
        age60plusPct: county?.age60plusPct ?? null,
        age65plusPct: county?.age65plusPct ?? null,
        positionBasis: POSITION.cnPostal,
        positionEstimated: true,
        source: 'geonames-postal+china-census-county',
        licence: 'CC BY 4.0 + MIT',
        reported: true,
      }),
    );
  }
  return points;
}

export function parseCountyPoints(counties) {
  return counties.map((county) =>
    Object.freeze({
      id: `CN:county:${county.countyCode}`,
      country: 'CN',
      granularity: 'county',
      name: county.county,
      postalCode: null,
      postalCodes: [],
      province: county.province || null,
      prefecture: county.city || null,
      county: county.county,
      countyCode: county.countyCode,
      lat: county.lat,
      lon: county.lon,
      population: county.population,
      populationBasis: county.population === null ? null : BASIS.cnCounty,
      householdSize: county.householdSize,
      sexRatio: county.sexRatio,
      age0to14Pct: county.age0to14Pct,
      age15to59Pct: county.age15to59Pct,
      age60plusPct: county.age60plusPct,
      age65plusPct: county.age65plusPct,
      positionBasis: POSITION.cnCounty,
      positionEstimated: true,
      source: 'china-census-county',
      licence: 'MIT',
      reported: true,
    }),
  );
}

export function coverageOf(points) {
  const byCountry = {};
  const byGranularity = {};
  let withPopulation = 0;
  let withHouseholdSize = 0;
  for (const point of points) {
    byCountry[point.country] = (byCountry[point.country] || 0) + 1;
    byGranularity[point.granularity] =
      (byGranularity[point.granularity] || 0) + 1;
    if (Number.isFinite(point.population)) withPopulation += 1;
    if (Number.isFinite(point.householdSize)) withHouseholdSize += 1;
  }
  return {
    points: points.length,
    withPopulation,
    withHouseholdSize,
    byCountry,
    byGranularity,
  };
}

export async function buildMacroSnapshot({
  fetchImpl = globalThis.fetch,
  now = new Date(),
} = {}) {
  const [frBuffer, cnPostalZip, cnCountyCsv] = await Promise.all([
    fetchBuffer(FR_COMMUNES_URL, { fetchImpl }),
    fetchBuffer(CN_POSTAL_ZIP_URL, { fetchImpl }),
    fetchBuffer(CN_COUNTY_CSV_URL, { fetchImpl }),
  ]);
  let communes;
  try {
    communes = JSON.parse(frBuffer.toString('utf8'));
  } catch {
    throw new Error('The French commune API did not return JSON');
  }
  const counties = parseCountyCsv(cnCountyCsv.toString('utf8'));
  if (!counties.length)
    throw new Error('The China county CSV contained no usable county');
  const postalText = readZipEntry(cnPostalZip, 'CN.txt').toString('utf8');
  const frPoints = parseCommunePoints(communes);
  const cnCountyPoints = parseCountyPoints(counties);
  const cnPostalPoints = parseChinaPostal(postalText, counties);
  if (!frPoints.length)
    throw new Error('The French commune API contained no located commune');
  const points = [...frPoints, ...cnPostalPoints, ...cnCountyPoints];
  const generatedAt = now.toISOString();
  return {
    version: MACRO_SNAPSHOT_VERSION,
    generatedAt,
    points,
    coverage: coverageOf(points),
    sources: [
      {
        id: 'fr-api-geo-communes',
        status: 'loaded',
        country: 'FR',
        rows: frPoints.length,
        endpoint: FR_COMMUNES_URL,
        licence: 'Licence Ouverte 2.0',
      },
      {
        id: 'cn-geonames-postal',
        status: 'loaded',
        country: 'CN',
        rows: cnPostalPoints.length,
        endpoint: CN_POSTAL_ZIP_URL,
        licence: 'CC BY 4.0',
      },
      {
        id: 'cn-census-county-2020',
        status: 'loaded',
        country: 'CN',
        rows: cnCountyPoints.length,
        endpoint: CN_COUNTY_CSV_URL,
        licence: 'MIT',
      },
    ],
    warnings: [
      'France : population communale officielle ; elle n’est pas répartie entre les codes postaux.',
      'Chine : la population d’un point postal est celle du comté qui le contient, pas une donnée postale.',
      'Chine : GeoNames ne fournit que 2 352 codes, au niveau préfecture/comté, pas township.',
    ],
  };
}

/**
 * Write one snapshot atomically: the temporary file carries the pid, so two
 * processes writing at once cannot interleave, and the rename makes either the
 * old file or the new one visible, never half a file.
 */
export function writeSnapshotTo(file, snapshot) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(snapshot));
  fs.renameSync(temporary, file);
  return file;
}

export function writeMacroSnapshot(snapshot) {
  return writeSnapshotTo(macroSnapshotPath(), snapshot);
}

export function readMacroSnapshot() {
  try {
    const parsed = JSON.parse(fs.readFileSync(macroSnapshotPath(), 'utf8'));
    if (parsed?.version !== MACRO_SNAPSHOT_VERSION) return null;
    if (!Array.isArray(parsed.points)) return null;
    return parsed;
  } catch {
    return null;
  }
}

let inflight = null;

export async function ensureMacroSnapshot({
  force = false,
  fetchImpl = globalThis.fetch,
  now = Date.now(),
} = {}) {
  const cached = readMacroSnapshot();
  if (
    !force &&
    cached &&
    Number.isFinite(Date.parse(cached.generatedAt)) &&
    now - Date.parse(cached.generatedAt) < MACRO_CACHE_TTL_MS
  )
    return cached;
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const snapshot = await buildMacroSnapshot({ fetchImpl });
      writeMacroSnapshot(snapshot);
      return snapshot;
    } catch (error) {
      if (cached)
        return {
          ...cached,
          stale: true,
          error: String(error?.message || error).slice(0, 300),
        };
      throw error;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

export function queryMacroPoints(
  snapshot,
  { country = null, bbox = null, limit = 50_000 } = {},
) {
  const points = Array.isArray(snapshot?.points) ? snapshot.points : [];
  const wantedCountry = country ? String(country).toUpperCase() : null;
  const max = Math.max(1, Math.min(60_000, Number(limit) || 50_000));
  const hasBbox =
    Array.isArray(bbox) &&
    bbox.length === 4 &&
    bbox.every((value) => Number.isFinite(Number(value)));
  const filtered = points.filter((point) => {
    if (wantedCountry && point.country !== wantedCountry) return false;
    if (hasBbox) {
      const [west, south, east, north] = bbox.map(Number);
      if (
        point.lon < west ||
        point.lon > east ||
        point.lat < south ||
        point.lat > north
      )
        return false;
    }
    return true;
  });
  return {
    total: filtered.length,
    returned: Math.min(filtered.length, max),
    truncated: filtered.length > max,
    points: filtered.slice(0, max),
  };
}

export function macroDataStatus(snapshot) {
  if (!snapshot)
    return {
      status: 'empty',
      points: 0,
      generatedAt: null,
      coverage: null,
      sources: [],
      warnings: [],
    };
  return {
    status: snapshot.stale ? 'stale' : 'ready',
    points: snapshot.coverage?.points ?? snapshot.points?.length ?? 0,
    generatedAt: snapshot.generatedAt || null,
    coverage: snapshot.coverage || coverageOf(snapshot.points || []),
    sources: snapshot.sources || [],
    warnings: snapshot.warnings || [],
    error: snapshot.error || null,
  };
}
