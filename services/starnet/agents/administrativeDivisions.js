/**
 * Administrative divisions for the country agents.
 *
 * A national register that cannot be downloaded whole must not stop an agent.
 * The same agent can descend the administrative ladder: state/region, then
 * department/county, then city, then neighbourhood. OpenStreetMap is used only
 * to discover the *containers* and, as a last resort, to collect named
 * businesses inside one container. OSM is not a company register, so records
 * collected this way are explicitly `partial`, `low` confidence and never
 * counted as a complete national census.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { openBusinessStore } from './store.js';

export const DIVISION_LEVELS = Object.freeze([
  { key: 'state', adminLevel: 4, label: 'États / régions' },
  { key: 'region', adminLevel: 5, label: 'Régions' },
  { key: 'department', adminLevel: 6, label: 'Départements / comtés' },
  { key: 'city', adminLevel: 8, label: 'Villes / communes' },
  { key: 'neighbourhood', adminLevel: 10, label: 'Quartiers' },
]);

// `overpass-api.de` et `overpass.kumi.systems` répondent 502/timeout depuis
// cet hôte ; `maps.mail.ru` sert la même API Overpass et répond. L'ordre est
// surchargeable par `GEV_BUSINESS_OVERPASS_URL` pour une instance dédiée.
const OVERPASS_ENDPOINTS = Object.freeze(
  [
    process.env.GEV_BUSINESS_OVERPASS_URL,
    'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
  ].filter(Boolean),
);

const USER_AGENT = 'Sextant country acquisition army/1.0';
const OSM_MAP_URL = 'https://api.openstreetmap.org/api/0.6/map';
const DIVISION_CACHE = '.gev/divisions';
const STATIC_STATES_URL =
  'https://raw.githubusercontent.com/dr5hn/countries-states-cities-database/master/json/states.json';
const STATIC_PLACES_URL =
  'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_populated_places.geojson';
const STATIC_ADMIN2_URL =
  'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_2_counties.geojson';

function cachePath(name) {
  return resolve(process.env.GEV_DIVISION_DIR || DIVISION_CACHE, name);
}

async function cachedJson(
  url,
  name,
  { fetchImpl = globalThis.fetch, cacheDir = null } = {},
) {
  const path = cacheDir ? resolve(cacheDir, name) : cachePath(name);
  if (existsSync(path)) {
    try {
      const cached = JSON.parse(readFileSync(path, 'utf8'));
      // A download interrupted mid-write can still be valid JSON with no
      // features; that must be refetched, not used as an empty catalogue.
      const empty = Array.isArray(cached?.features) && !cached.features.length;
      if (!empty) return cached;
    } catch {
      // A truncated cache is refetched below, never silently trusted.
    }
  }
  const response = await fetchImpl(url, {
    headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} on ${url}`);
  const payload = await response.json();
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(payload));
  return payload;
}

/** Natural Earth admin-2 and some place rows carry no latitude property. */
function geometryCentroid(geometry) {
  let coordinates = geometry?.coordinates;
  if (!Array.isArray(coordinates)) return null;
  while (
    Array.isArray(coordinates) &&
    Array.isArray(coordinates[0]) &&
    typeof coordinates[0][0] !== 'number'
  )
    coordinates = coordinates[0];
  if (!Array.isArray(coordinates) || !coordinates.length) return null;
  let minLat = 90;
  let maxLat = -90;
  let minLon = 180;
  let maxLon = -180;
  let count = 0;
  for (const position of coordinates) {
    const lon = Number(position?.[0]);
    const lat = Number(position?.[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) continue;
    minLat = Math.min(minLat, lat);
    maxLat = Math.max(maxLat, lat);
    minLon = Math.min(minLon, lon);
    maxLon = Math.max(maxLon, lon);
    count += 1;
  }
  if (!count) return null;
  return { lat: (minLat + maxLat) / 2, lon: (minLon + maxLon) / 2 };
}

function catalogArea({ id, name, level, lat, lon, source }) {
  return {
    id,
    osmId: null,
    osmType: 'catalog',
    name,
    level,
    adminLevel:
      DIVISION_LEVELS.find((entry) => entry.key === level)?.adminLevel || null,
    lat: coordinate(lat, -90, 90),
    lon: coordinate(lon, -180, 180),
    source,
    licence: source === 'natural-earth' ? 'public domain' : 'ODbL 1.0',
  };
}

function clean(value, max = 300) {
  if (value === null || value === undefined) return null;
  const result = String(value).replace(/\s+/g, ' ').trim();
  return result ? result.slice(0, max) : null;
}

function coordinate(value, min, max) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric < min || numeric > max) return null;
  return numeric;
}

/** Query used to list one administrative level inside a country. */
export function divisionQuery(country, level = 'state', limit = 50) {
  const code = String(country || '')
    .trim()
    .toUpperCase()
    .slice(0, 2);
  const definition =
    DIVISION_LEVELS.find((entry) => entry.key === level) || DIVISION_LEVELS[0];
  const max = Math.max(1, Math.min(Number(limit) || 50, 200));
  return `[out:json][timeout:45];
area["ISO3166-1"="${code}"][admin_level=2]->.searchArea;
rel(area.searchArea)["boundary"="administrative"]["admin_level"="${definition.adminLevel}"];
out tags center ${max};`;
}

/** Query used to collect named businesses inside one OSM area. */
export function osmBusinessQuery(area, limit = 200) {
  const id = Number(area?.osmId ?? area?.id);
  const max = Math.max(1, Math.min(Number(limit) || 200, 500));
  if (!Number.isFinite(id))
    throw new Error(`Invalid OSM area id: ${area?.osmId ?? area?.id}`);
  // Overpass area ids are 3600000000 + the relation id.
  return `[out:json][timeout:45];
area(3600000000 + ${Math.trunc(id)})->.searchArea;
(
  nwr["name"]["office"](area.searchArea);
  nwr["name"]["shop"](area.searchArea);
  nwr["name"]["craft"](area.searchArea);
);
out tags center ${max};`;
}

async function postOverpass(
  query,
  { fetchImpl = globalThis.fetch, timeoutMs = 60_000 } = {},
) {
  if (typeof fetchImpl !== 'function')
    throw new TypeError('A fetch implementation is required');
  let lastError = null;
  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const response = await fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
          'User-Agent': USER_AGENT,
        },
        body: new URLSearchParams({ data: query }).toString(),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok)
        throw new Error(`HTTP ${response.status} on ${endpoint}`);
      return await response.json();
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error('No Overpass endpoint answered');
}

/** Pure parser for an Overpass administrative-area response. */
export function parseDivisionElements(payload, { level = 'state' } = {}) {
  const definition =
    DIVISION_LEVELS.find((entry) => entry.key === level) || DIVISION_LEVELS[0];
  const elements = Array.isArray(payload?.elements) ? payload.elements : [];
  const divisions = [];
  const seen = new Set();
  for (const element of elements) {
    if (!element || !['relation', 'way', 'node'].includes(element.type))
      continue;
    if (element.type !== 'relation') continue;
    const tags = element.tags || {};
    const name = clean(tags['name:fr'] || tags['name:en'] || tags.name, 180);
    if (!name) continue;
    const id = String(element.id || '');
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const lat = coordinate(element.center?.lat ?? element.lat, -90, 90);
    const lon = coordinate(element.center?.lon ?? element.lon, -180, 180);
    divisions.push({
      id: `${level}:${id}`,
      osmId: id,
      osmType: 'relation',
      name,
      level,
      adminLevel: definition.adminLevel,
      lat,
      lon,
      source: 'openstreetmap-overpass',
      licence: 'ODbL 1.0',
    });
  }
  return divisions.sort((left, right) => left.name.localeCompare(right.name));
}

/** Discover the next administrative level for one country. */
/**
 * Static fallback when Overpass is unreachable. States and cities come from
 * public catalogues, are cached locally, and are still only containers: no
 * company is invented from a boundary.
 */
export async function discoverFromCatalog(
  country,
  {
    level = 'state',
    limit = 50,
    fetchImpl = globalThis.fetch,
    cacheDir = null,
  } = {},
) {
  const code = String(country || '')
    .trim()
    .toUpperCase()
    .slice(0, 2);
  const max = Math.max(1, Math.min(Number(limit) || 50, 200));
  if (level === 'state' || level === 'region') {
    const states = await cachedJson(STATIC_STATES_URL, 'states.json', {
      fetchImpl,
      cacheDir,
    });
    if (!Array.isArray(states)) return [];
    return states
      .filter((state) => String(state.country_code).toUpperCase() === code)
      .slice(0, max)
      .map((state) =>
        catalogArea({
          id: `catalog:${level}:${state.id}`,
          name: state.name,
          level,
          lat: state.latitude,
          lon: state.longitude,
          source: 'countries-states-cities',
        }),
      );
  }
  if (level === 'department') {
    const admin2 = await cachedJson(STATIC_ADMIN2_URL, 'admin2.geojson', {
      fetchImpl,
      cacheDir,
    });
    const features = Array.isArray(admin2?.features) ? admin2.features : [];
    return features
      .filter(
        (feature) =>
          String(
            feature?.properties?.ISO_A2 ||
              feature?.properties?.ISO_A2_EH ||
              '',
          ).toUpperCase() === code,
      )
      .slice(0, max)
      .map((feature) => {
        const properties = feature.properties || {};
        const centroid = geometryCentroid(feature.geometry);
        return catalogArea({
          id: `catalog:department:${properties.ADM2_CODE || properties.NE_ID}`,
          name: properties.NAME || properties.NAME_EN || properties.NAME_LOCAL,
          level,
          lat: properties.latitude ?? centroid?.lat,
          lon: properties.longitude ?? centroid?.lon,
          source: 'natural-earth',
        });
      })
      .filter((area) => area.name);
  }
  if (level === 'city') {
    const places = await cachedJson(STATIC_PLACES_URL, 'places.geojson', {
      fetchImpl,
      cacheDir,
    });
    const features = Array.isArray(places?.features) ? places.features : [];
    return features
      .filter(
        (feature) =>
          String(feature?.properties?.ISO_A2 || '').toUpperCase() === code,
      )
      .slice(0, max)
      .map((feature, index) => {
        const properties = feature.properties || {};
        const centroid = geometryCentroid(feature.geometry);
        return catalogArea({
          id: `catalog:city:${properties.GEONAMESID || properties.NE_ID || index}`,
          name: properties.NAME || properties.NAMEASCII || properties.NAME_EN,
          level,
          lat: properties.LATITUDE ?? centroid?.lat,
          lon: properties.LONGITUDE ?? centroid?.lon,
          source: 'natural-earth',
        });
      })
      .filter((area) => area.name);
  }
  // Neighbourhoods have no reliable global open catalogue. Returning an empty
  // list is honest; the caller records that the last rung was not available.
  return [];
}

export async function discoverDivisions(
  country,
  {
    level = 'state',
    limit = 50,
    fetchImpl = globalThis.fetch,
    timeoutMs = 12_000,
    allowCatalog = true,
    cacheDir = null,
  } = {},
) {
  let overpassError = null;
  try {
    const payload = await postOverpass(divisionQuery(country, level, limit), {
      fetchImpl,
      timeoutMs,
    });
    const areas = parseDivisionElements(payload, { level });
    if (areas.length) return areas;
  } catch (error) {
    overpassError = error;
  }
  if (!allowCatalog) throw overpassError || new Error('No division source');
  try {
    const areas = await discoverFromCatalog(country, {
      level,
      limit,
      fetchImpl,
      cacheDir,
    });
    if (areas.length) return areas;
  } catch (error) {
    throw new Error(
      `Overpass: ${String(overpassError?.message || overpassError).slice(0, 200)}; catalogue: ${String(error?.message || error).slice(0, 200)}`,
    );
  }
  if (overpassError) throw overpassError;
  return [];
}

function osmAddress(tags) {
  return (
    [
      clean(tags['addr:housenumber'], 30),
      clean(tags['addr:street'], 120),
      clean(tags['addr:postcode'], 30),
      clean(tags['addr:city'], 120),
    ]
      .filter(Boolean)
      .join(', ') || null
  );
}

function osmSector(tags) {
  if (tags.shop) return 'retail';
  if (tags.craft) return 'industry';
  if (tags.office) return 'services';
  return 'other';
}

/**
 * Small XML reader for the OSM `/map` endpoint. Overpass is often unreachable
 * from a cloud VM; the public OSM API still answers for a small bbox. This is a
 * fallback for named nodes only, not a replacement for a legal register.
 */
export function parseOsmXmlElements(xml) {
  const text = String(xml || '');
  const elements = [];
  const nodePattern = /<node\b([^>]*)>([\s\S]*?)<\/node>/g;
  for (const match of text.matchAll(nodePattern)) {
    const attributes = match[1] || '';
    const id = /\bid="([^"]+)"/.exec(attributes)?.[1];
    const lat = /\blat="([^"]+)"/.exec(attributes)?.[1];
    const lon = /\blon="([^"]+)"/.exec(attributes)?.[1];
    if (!id) continue;
    const tags = {};
    for (const tag of match[2].matchAll(
      /<tag\b[^>]*\bk="([^"]*)"[^>]*\bv="([^"]*)"[^>]*\/?\s*>/g,
    )) {
      tags[decodeXml(tag[1])] = decodeXml(tag[2]);
    }
    elements.push({
      type: 'node',
      id,
      lat: Number(lat),
      lon: Number(lon),
      tags,
    });
  }
  return elements;
}

function decodeXml(value) {
  return String(value || '')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/** Pure parser for businesses collected in one administrative container. */
export function parseOsmBusinesses(payload, area, { country = null } = {}) {
  const elements = Array.isArray(payload?.elements) ? payload.elements : [];
  const companies = [];
  const seen = new Set();
  for (const element of elements) {
    if (!element || !['node', 'way', 'relation'].includes(element.type))
      continue;
    const tags = element.tags || {};
    const name = clean(tags.name || tags['name:fr'] || tags['name:en'], 240);
    const osmId = String(element.id || '');
    if (!name || !osmId) continue;
    const id = `osm:${element.type}:${osmId}`;
    if (seen.has(id)) continue;
    seen.add(id);
    companies.push({
      id,
      source: 'osm-subdivision',
      sourceId: id,
      registry: 'OpenStreetMap',
      registryUrl: `https://www.openstreetmap.org/${element.type}/${osmId}`,
      name,
      legalName: name,
      country: country || area?.country || null,
      region: area?.name || null,
      city:
        area?.level === 'city' || area?.level === 'neighbourhood'
          ? area.name
          : clean(tags['addr:city'], 120),
      postalCode: clean(tags['addr:postcode'], 30),
      address: osmAddress(tags),
      lat: coordinate(element.lat ?? element.center?.lat, -90, 90),
      lon: coordinate(element.lon ?? element.center?.lon, -180, 180),
      sector: osmSector(tags),
      industry: clean(tags.office || tags.shop || tags.craft, 120),
      website: clean(tags.website || tags['contact:website'], 500),
      phone: clean(tags.phone || tags['contact:phone'], 80),
      email: clean(tags.email || tags['contact:email'], 180),
      description: clean(tags.description, 800),
      openingHours: clean(tags.opening_hours, 300),
      completeness: 20,
      confidence: 'low',
      enrichState: 'pending',
      demo: false,
      evidence: {
        coverage: 'osm-partial',
        level: area?.level || null,
        area: area?.name || null,
        osmType: element.type,
        osmId,
        licence: 'ODbL 1.0',
        note: 'OpenStreetMap n’est pas un registre légal : cette fiche est un point de départ, pas une preuve d’existence au registre.',
      },
    });
  }
  return companies;
}

/** Fetch named businesses in one administrative container, bounded. */
export async function fetchOsmBusinesses(
  area,
  { country = null, limit = 200, fetchImpl = globalThis.fetch, timeoutMs } = {},
) {
  try {
    const payload = await postOverpass(osmBusinessQuery(area, limit), {
      fetchImpl,
      timeoutMs,
    });
    const companies = parseOsmBusinesses(payload, area, { country }).slice(
      0,
      Math.max(1, Number(limit) || 200),
    );
    if (companies.length) return companies;
  } catch {
    // Fall through to the small-bbox OSM API. A subdivision with a centre but
    // no Overpass route can still be attempted by the agent.
  }
  const lat = Number(area?.lat);
  const lon = Number(area?.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon))
    throw new Error(`No located subdivision for ${area?.name || 'area'}`);
  let radius = 0.025;
  let lastError = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const bbox = `${lon - radius},${lat - radius},${lon + radius},${lat + radius}`;
    try {
      const response = await fetchImpl(
        `${OSM_MAP_URL}?bbox=${encodeURIComponent(bbox)}`,
        {
          headers: { Accept: 'application/xml', 'User-Agent': USER_AGENT },
          signal: AbortSignal.timeout(timeoutMs || 30_000),
        },
      );
      if (!response.ok)
        throw new Error(`HTTP ${response.status} on OSM map API`);
      const xml = await response.text();
      if (/too many nodes/i.test(xml)) {
        radius /= 2;
        continue;
      }
      return parseOsmBusinesses({ elements: parseOsmXmlElements(xml) }, area, {
        country,
      }).slice(0, Math.max(1, Number(limit) || 200));
    } catch (error) {
      lastError = error;
      radius /= 2;
    }
  }
  throw lastError || new Error(`OSM map API unavailable for ${area?.name}`);
}

/** Persist OSM fallback records in the isolated census book. */
export function importOsmBusinesses(
  companies,
  { dbPath = process.env.GEV_CENSUS_DB || '.gev/census.sqlite' } = {},
) {
  if (!Array.isArray(companies) || !companies.length)
    return { written: 0, dbPath };
  const store = openBusinessStore({ file: dbPath });
  try {
    const written = store.upsertMany(companies);
    return {
      written,
      stored: store.count('WHERE source = ?', ['osm-subdivision']),
      dbPath: store.path,
    };
  } finally {
    store.close();
  }
}
