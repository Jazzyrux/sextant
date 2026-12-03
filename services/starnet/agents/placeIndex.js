import fs from 'node:fs';
import path from 'node:path';
import { discoverFromCatalog } from './administrativeDivisions.js';

/**
 * Place index — turns a company's city or region into coordinates.
 *
 * Legal registers publish an address (city, region) but almost never a
 * position. The open catalogues the army already reads (Natural Earth places,
 * admin-2 districts, states) give one point per known place name, so a register
 * row can be placed at its own city instead of being dropped or pinned to the
 * country's capital.
 */

const CACHE = new Map();
const LEVELS = ['city', 'department', 'state'];

function divisionsDir() {
  return process.env.GEV_DIVISION_DIR || path.join('.gev', 'divisions');
}

/**
 * The whole populated-places catalogue, indexed once per process. Asking the
 * catalogue API for a country caps at 200 rows, which leaves most register
 * towns without a position; the file itself has every place.
 */
let placesByCountry = null;

function loadPlaces() {
  if (placesByCountry) return placesByCountry;
  placesByCountry = new Map();
  const file = path.join(divisionsDir(), 'places.geojson');
  try {
    const payload = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const feature of payload?.features || []) {
      const properties = feature?.properties || {};
      const code = String(properties.ISO_A2 || properties.ISO_A2_EH || '')
        .toUpperCase()
        .slice(0, 2);
      const lat = Number(properties.LATITUDE);
      const lon = Number(properties.LONGITUDE);
      if (!/^[A-Z]{2}$/.test(code)) continue;
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      const key = normalizePlace(
        properties.NAME || properties.NAMEASCII || properties.NAME_EN,
      );
      if (!key) continue;
      if (!placesByCountry.has(code)) placesByCountry.set(code, new Map());
      const country = placesByCountry.get(code);
      if (!country.has(key))
        country.set(key, { lat, lon, level: 'city', name: properties.NAME });
    }
  } catch {
    // No cache file: the catalogue API remains the fallback.
  }
  return placesByCountry;
}

export function normalizePlace(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\b(kommune|municipality|commune|city of|ciudad de|stadt|gmina|obec)\b/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export async function countryPlaceIndex(country, { fetchImpl } = {}) {
  const code = String(country || '')
    .toUpperCase()
    .slice(0, 2);
  if (!/^[A-Z]{2}$/.test(code)) return new Map();
  if (CACHE.has(code)) return CACHE.get(code);
  const index = new Map();
  // Every known place of the country first; the capped catalogue fills gaps.
  for (const [key, place] of loadPlaces().get(code) || []) index.set(key, place);
  for (const level of LEVELS) {
    try {
      const areas = await discoverFromCatalog(code, {
        level,
        limit: 200,
        fetchImpl: fetchImpl || globalThis.fetch,
      });
      for (const area of areas) {
        if (!Number.isFinite(area.lat) || !Number.isFinite(area.lon)) continue;
        const key = normalizePlace(area.name);
        if (!key || index.has(key)) continue;
        index.set(key, {
          lat: area.lat,
          lon: area.lon,
          level,
          name: area.name,
        });
      }
    } catch {
      // A missing catalogue level must not abort the others.
    }
  }
  CACHE.set(code, index);
  return index;
}

/** Same company, with a position when its own city is known. */
export async function locateCompany(company, { fetchImpl } = {}) {
  if (Number.isFinite(company?.lat) && Number.isFinite(company?.lon))
    return company;
  if (!company?.country) return company;
  const index = await countryPlaceIndex(company.country, { fetchImpl });
  if (!index.size) return company;
  for (const candidate of [company.city, company.region]) {
    const key = normalizePlace(candidate);
    if (!key) continue;
    const hit = index.get(key);
    if (hit)
      return {
        ...company,
        lat: hit.lat,
        lon: hit.lon,
        positionBasis: `gazetteer:${hit.level}`,
      };
  }
  return company;
}

export function placeIndexSize(country) {
  return CACHE.get(String(country || '').toUpperCase().slice(0, 2))?.size || 0;
}
