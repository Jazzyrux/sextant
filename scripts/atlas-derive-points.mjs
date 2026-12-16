#!/usr/bin/env node
/**
 * Pose un point pour chaque relevé qui n'en donne aucun.
 *
 * Aucune table de pays, de villes, de zones, d'alias ou de sièges n'est écrite
 * dans ce script. Les pays viennent de Natural Earth lu à l'exécution : le
 * paquet 1:110m pour les noms, noms officiels, noms français, codes ISO et
 * points de label, et le paquet Natural Earth 1:10m déjà embarqué pour les
 * petits États et territoires absents du 1:110m (centre tiré de la forme).
 * Les noms de lieux sont résolus par Nominatim (cache persistant, une requête
 * par seconde) ; un lieu ou une zone non résolu est un blocage chiffré avec sa
 * cause, jamais un point inventé. Le siège d'une autorité est déduit du pays
 * ou de l'adresse publiés par la source, jamais d'une table.
 *
 * Chaque point dérivé porte sa preuve (`proof`) et `derived: true` : il n'est
 * jamais présenté comme une coordonnée publiée par la source.
 *
 * gps-jamming donne des cellules H3 : le point est le centre de la cellule
 * (h3-js). satellites donne des éléments orbitaux : le point est la projection
 * au sol calculée par SGP4 (satellite.js) à l'heure d'écriture.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { cellToLatLng } from 'h3-js';
import satellite from 'satellite.js';

import {
  GEOCODER_NAME,
  nominatimGeocoder,
  validCoordinates,
} from '../services/pipeline/cataloguePoint.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LAYERS = path.join(ROOT, 'public/data/layers');
const NE110_URL =
  'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_admin_0_countries.geojson';
const NE110_CACHE = path.join(ROOT, '.gev/pipeline/atlas/ne_110m_admin_0_countries.geojson');
const GEOCODE_CACHE = path.join(ROOT, '.gev/pipeline/atlas/geocode-cache.json');
const LOCAL_NE = path.join(ROOT, 'src/data/local_data/natural_earth/countries.json');
const COUNTRY_POINTS = path.join(ROOT, 'src/worldFeeds/countryPoints.json');
const NOW = new Date().toISOString();

/* ---------- normalisation et correspondance des noms ---------- */

/** Normalise un nom publié : accents, apostrophes, points et ponctuation. */
export function normalizeName(value) {
  return String(value ?? '')
    .replace(/\./g, '')
    .replace(/[’'`´]/g, '')
    .replace(/&/g, ' and ')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const CODE = /^[A-Z]{2,3}$/;

function cleanCode(value) {
  const code = String(value ?? '').trim().toUpperCase();
  if (!CODE.test(code) || code === '-99') return null;
  return code;
}

function addVariants(set, ...values) {
  for (const value of values) {
    if (Array.isArray(value)) {
      addVariants(set, ...value);
      continue;
    }
    if (value === null || value === undefined) continue;
    const text = String(value).replace(/\s+/g, ' ').trim();
    if (!text) continue;
    set.add(text);
    if (text.includes(',')) {
      const parts = text.split(',').map((part) => part.trim()).filter(Boolean);
      for (const part of parts) set.add(part);
      if (parts.length === 2) set.add(`${parts[1]} ${parts[0]}`);
    }
    if (text.includes(';')) {
      for (const part of text.split(';').map((part) => part.trim()).filter(Boolean)) set.add(part);
    }
  }
}

/* ---------- centres de forme Natural Earth 1:10m ---------- */

function decodeRing(encoded, decimals) {
  const factor = 10 ** decimals;
  const ring = [];
  let x = 0;
  let y = 0;
  for (let i = 0; i + 1 < encoded.length; i += 2) {
    x += encoded[i];
    y += encoded[i + 1];
    ring.push([x / factor, y / factor]);
  }
  return ring;
}

function ringArea(ring) {
  let area = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1)
    area += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  return Math.abs(area / 2);
}

function widestChord(part, rows = 160) {
  const [outer] = part;
  let west = Infinity;
  let east = -Infinity;
  let south = Infinity;
  let north = -Infinity;
  for (const [x, y] of outer) {
    if (x < west) west = x;
    if (x > east) east = x;
    if (y < south) south = y;
    if (y > north) north = y;
  }
  if (!(north > south)) return null;
  let best = null;
  for (let i = 1; i < rows; i += 1) {
    const y = south + ((north - south) * i) / rows;
    const xs = [];
    for (const ring of part) {
      for (let j = 0; j < ring.length; j += 1) {
        const a = ring[j];
        const b = ring[(j + 1) % ring.length];
        if (a[1] > y === b[1] > y) continue;
        xs.push(a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1]));
      }
    }
    xs.sort((p, q) => p - q);
    const scale = Math.cos((y * Math.PI) / 180);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const width = (xs[k + 1] - xs[k]) * scale;
      if (width > 0 && (!best || width > best.width))
        best = { x: (xs[k] + xs[k + 1]) / 2, y, width };
    }
  }
  return best;
}

/** Centre d'une forme Natural Earth 1:10m, sans coordonnée écrite à la main. */
export function countryPointFromFeature(feature, decimals = 3) {
  const parts = (feature?.polygons || []).map((poly) =>
    poly.map((ring) => decodeRing(ring, decimals)),
  );
  let best = null;
  let bestArea = -1;
  for (const part of parts) {
    const area = ringArea(part[0] || []);
    if (area > bestArea) bestArea = area;
  }
  for (const part of parts) {
    if (ringArea(part[0] || []) !== bestArea) continue;
    const chord = widestChord(part);
    if (chord && (!best || chord.width > best.width)) best = chord;
  }
  if (!best) return null;
  return {
    lat: Math.round(best.y * 10_000) / 10_000,
    lon: Math.round(best.x * 10_000) / 10_000,
  };
}

/* ---------- index des pays : Natural Earth 1:110m + 1:10m complet ---------- */

async function loadNe110({ fetchImpl = fetch, cacheFile = NE110_CACHE, url = NE110_URL } = {}) {
  if (cacheFile && fs.existsSync(cacheFile) && fs.statSync(cacheFile).size > 1000) {
    try {
      const parsed = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
      if (Array.isArray(parsed?.features) && parsed.features.length) return parsed;
    } catch {
      /* cache illisible : on relit la source */
    }
  }
  try {
    const res = await fetchImpl(url, {
      headers: {
        'User-Agent': 'Sextant-atlas/1.0 (https://github.com/Jazzyrux/sextant)',
        Accept: 'application/json',
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    const parsed = JSON.parse(text);
    if (!Array.isArray(parsed?.features) || !parsed.features.length)
      throw new Error('réponse Natural Earth sans features');
    if (cacheFile) {
      fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
      const temporary = `${cacheFile}.${process.pid}.tmp`;
      fs.writeFileSync(temporary, text);
      fs.renameSync(temporary, cacheFile);
    }
    return parsed;
  } catch {
    return null;
  }
}

function addLookup(map, key, entry) {
  if (!key) return;
  const previous = map.get(key);
  if (!previous) {
    map.set(key, entry);
    return;
  }
  if (previous === entry) return;
  const list = Array.isArray(previous) ? previous : [previous];
  if (!list.includes(entry)) list.push(entry);
  map.set(key, list);
}

function pickLookup(value, key = null) {
  if (!value) return null;
  if (!Array.isArray(value)) return value;
  if (key) {
    const exact = value.find(
      (entry) =>
        normalizeName(entry.name) === key || normalizeName(entry.official) === key,
    );
    if (exact) return exact;
  }
  return value.length === 1 ? value[0] : null;
}

/**
 * Construit l'index des pays à partir des données seules.
 * - Natural Earth 1:110m : nom, nom officiel, nom français, ISO2/ISO3, label.
 * - Natural Earth 1:10m (paquet local) : petits États et territoires absents
 *   du 1:110m, avec leur nom, leurs variantes publiées et le centre de leur
 *   forme (countryPoints.json ou calcul du plus large intervalle).
 */
export async function buildCountryIndex({
  fetchImpl = fetch,
  ne110 = null,
  ne110CacheFile = NE110_CACHE,
  localPackPath = LOCAL_NE,
  countryPointsPath = COUNTRY_POINTS,
} = {}) {
  const ne110Data = ne110 || (await loadNe110({ fetchImpl, cacheFile: ne110CacheFile }));
  const localPack = JSON.parse(fs.readFileSync(localPackPath, 'utf8'));
  const localPoints = JSON.parse(fs.readFileSync(countryPointsPath, 'utf8')).points || {};
  const entries = [];

  for (const feature of ne110Data?.features || []) {
    const props = feature?.properties || {};
    const iso2 = cleanCode(props.ISO_A2_EH) || cleanCode(props.ISO_A2);
    const iso3 = cleanCode(props.ISO_A3_EH) || cleanCode(props.ISO_A3);
    if (!iso2 && !iso3) continue;
    const pos = validCoordinates({ lat: props.LABEL_Y, lon: props.LABEL_X });
    const variants = new Set();
    const localized = Object.entries(props)
      .filter(([key, value]) => /^NAME_[A-Z]{2}$/.test(key) && typeof value === 'string')
      .map(([, value]) => value);
    addVariants(
      variants,
      props.NAME,
      props.ADMIN,
      props.FORMAL_EN,
      props.FORMAL_FR,
      props.NAME_FR,
      props.NAME_ALT,
      props.NAME_SORT,
      props.NAME_LONG,
      props.BRK_NAME,
      props.NAME_CIAWF,
      props.NAME_EN,
      ...localized,
    );
    const entry = {
      iso2,
      iso3,
      name: props.NAME || props.ADMIN || iso3 || iso2,
      official: props.FORMAL_EN || props.ADMIN || props.NAME || iso3 || iso2,
      fr: props.NAME_FR || '',
      lat: pos?.lat ?? null,
      lon: pos?.lon ?? null,
      centerSource: pos ? 'Natural Earth 1:110m admin_0_countries (LABEL_X/LABEL_Y)' : null,
      centerPrecision: pos ? 'point de label Natural Earth 1:110m' : null,
      source: 'Natural Earth 1:110m',
      type: props.TYPE || 'Country',
      variants,
      aliases: new Set([iso2, iso3].filter(Boolean)),
    };
    entries.push(entry);
  }

  const decimals = localPack?.meta?.decimals ?? 3;
  for (const feature of localPack?.features || []) {
    const iso3 = cleanCode(feature?.iso);
    const iso2 = cleanCode(feature?.iso2);
    const name = String(feature?.name || '').trim();
    if (!name && !iso3 && !iso2) continue;
    const alt = Array.isArray(feature?.alt) ? feature.alt : [];
    const existing =
      entries.find((entry) => iso3 && (entry.iso3 === iso3 || entry.aliases.has(iso3))) ||
      entries.find((entry) => iso2 && (entry.iso2 === iso2 || entry.aliases.has(iso2))) ||
      entries.find(
        (entry) =>
          (name && entry.variants.has(name)) ||
          alt.some((variant) => entry.variants.has(variant)),
      );

    if (existing) {
      addVariants(existing.variants, name, ...alt);
      if (iso3) existing.aliases.add(iso3);
      if (iso2) existing.aliases.add(iso2);
      if (!existing.official && alt[0]) existing.official = alt[0];
      if (!existing.fr) existing.fr = name || existing.name;
      if (!existing.iso3 && iso3) existing.iso3 = iso3;
      if (!existing.iso2 && iso2) existing.iso2 = iso2;
      if (!validCoordinates(existing)) {
        const point = countryPointFromFeature(feature, feature.d ?? decimals);
        const pos = validCoordinates(point);
        if (pos) {
          existing.lat = pos.lat;
          existing.lon = pos.lon;
          existing.centerSource =
            'Natural Earth 1:10m admin_0_countries (forme, milieu du plus large intervalle)';
          existing.centerPrecision = 'centre de forme Natural Earth 1:10m (approximatif)';
        }
      }
      continue;
    }

    const fromTable = validCoordinates(localPoints[iso3] || (iso2 ? localPoints[iso2] : null));
    let pos = fromTable;
    let centerSource = fromTable
      ? 'Natural Earth 1:10m admin_0_countries (countryPoints.json, forme)'
      : null;
    if (!pos) {
      pos = validCoordinates(countryPointFromFeature(feature, feature.d ?? decimals));
      centerSource = pos
        ? 'Natural Earth 1:10m admin_0_countries (forme, milieu du plus large intervalle)'
        : null;
    }
    const variants = new Set();
    addVariants(variants, name, ...alt);
    entries.push({
      iso2,
      iso3,
      name: name || iso3 || iso2,
      official: alt[0] || name || iso3 || iso2,
      fr: name || iso3 || iso2,
      lat: pos?.lat ?? null,
      lon: pos?.lon ?? null,
      centerSource,
      centerPrecision: pos ? 'centre de forme Natural Earth 1:10m (approximatif)' : null,
      source: 'Natural Earth 1:10m',
      type: feature?.type || 'Country',
      variants,
      aliases: new Set([iso3, iso2].filter(Boolean)),
    });
  }

  const byCode = new Map();
  const byName = new Map();
  for (const entry of entries) {
    for (const code of [entry.iso2, entry.iso3, ...entry.aliases]) {
      const clean = cleanCode(code);
      if (clean) addLookup(byCode, clean, entry);
    }
    for (const variant of entry.variants) {
      const key = normalizeName(variant);
      // Les codes ISO2 restent dans byCode : dans un texte libre, « HR » ou
      // « US » sont trop ambigus pour être pris pour un pays sans format.
      if (key.length < 3) continue;
      addLookup(byName, key, entry);
    }
  }

  const lookupCode = (code) => {
    const clean = cleanCode(code);
    return clean ? pickLookup(byCode.get(clean), normalizeName(clean)) : null;
  };

  const lookupName = (key) => pickLookup(byName.get(key), key);

  const matchText = (text, { allowIso2 = false, allowIso3 = true } = {}) => {
    const norm = normalizeName(text);
    if (!norm) return null;
    const exact = lookupName(norm);
    if (exact) return { entry: exact, matched: norm };
    const withoutArticles = norm.replace(/\b(?:of|the)\b/g, ' ').replace(/\s+/g, ' ').trim();
    if (withoutArticles && withoutArticles !== norm) {
      const hit = lookupName(withoutArticles);
      if (hit) return { entry: hit, matched: withoutArticles };
    }
    if (allowIso2 || allowIso3) {
      const code = String(text ?? '').trim().toUpperCase();
      if ((allowIso2 && code.length === 2) || (allowIso3 && code.length === 3)) {
        const hit = lookupCode(code);
        if (hit) return { entry: hit, matched: code };
      }
    }
    const tokens = norm.split(' ').filter(Boolean);
    const max = Math.min(8, tokens.length);
    for (let n = max; n >= 1; n -= 1) {
      for (let i = 0; i + n <= tokens.length; i += 1) {
        const phrase = tokens.slice(i, i + n).join(' ');
        if (n === 1 && TITLE_GENERIC.has(phrase)) continue;
        const hit = lookupName(phrase);
        if (hit) return { entry: hit, matched: phrase };
      }
    }
    for (const token of String(text ?? '').split(/[^A-Za-z0-9]+/)) {
      if (allowIso3 && /^[A-Z]{3}$/.test(token)) {
        const codeHit = lookupCode(token);
        if (codeHit) return { entry: codeHit, matched: token };
      }
      if (allowIso2 && /^[A-Z]{2}$/.test(token)) {
        const codeHit = lookupCode(token);
        if (codeHit) return { entry: codeHit, matched: token };
      }
    }
    return null;
  };

  const rows = entries
    .map((entry) => ({
      iso2: entry.iso2,
      iso3: entry.iso3,
      name: entry.name,
      official: entry.official,
      fr: entry.fr,
      lat: entry.lat,
      lon: entry.lon,
      alt: [...entry.variants].filter((variant) => variant !== entry.name),
      centerSource: entry.centerSource,
      precision: entry.centerPrecision,
      source: entry.source,
    }))
    .sort((left, right) =>
      String(left.iso3 || left.iso2 || left.name).localeCompare(
        String(right.iso3 || right.iso2 || right.name),
      ),
    );

  return {
    rows,
    entries,
    byCode,
    byName,
    lookupCode,
    lookupName,
    matchText,
    countryByCode: lookupCode,
  };
}

export function writeCountryCentroids(index, outPath = path.join(LAYERS, 'country-centroids.json')) {
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(
    outPath,
    JSON.stringify({
      generatedAt: NOW,
      source:
        'Natural Earth 1:110m admin_0_countries (nom, nom officiel, nom français, ISO2/ISO3, LABEL_X/LABEL_Y) + Natural Earth 1:10m admin_0_countries (petits États et territoires absents du 1:110m, centre de forme)',
      note: 'Points dérivés des données Natural Earth ; jamais des coordonnées publiées par la source d’origine. Chaque ligne porte la source de son centre.',
      countries: index.rows,
    }),
  );
}

/* ---------- géocodage Nominatim avec cache persistant ---------- */

const PLACE_TYPES = new Set([
  'continent',
  'country',
  'state',
  'region',
  'province',
  'city',
  'town',
  'village',
  'municipality',
  'island',
  'island_group',
  'archipelago',
  'peninsula',
  'sea',
  'ocean',
  'bay',
  'gulf',
  'desert',
  'valley',
  'mountain',
  'mountain_range',
  'locality',
  'administrative',
]);

const AUTHORITY_GEO_TYPES = new Set([
  'country',
  'state',
  'region',
  'province',
  'city',
  'town',
  'village',
  'municipality',
  'administrative',
  'government',
  'office',
]);

const TYPE_SCORE = {
  country: 100,
  continent: 95,
  state: 85,
  region: 80,
  province: 75,
  sea: 70,
  ocean: 70,
  peninsula: 65,
  island: 60,
  archipelago: 60,
  island_group: 60,
  city: 60,
  town: 50,
  village: 40,
  municipality: 50,
  locality: 35,
  administrative: 30,
  government: 25,
  office: 20,
};

function distanceKm(a, b) {
  const rad = (deg) => (deg * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}

function resultType(result) {
  return String(result?.addresstype || result?.type || '').toLowerCase();
}

function isGeographicPlace(result, query) {
  const type = resultType(result);
  if (!PLACE_TYPES.has(type)) return false;
  const q = normalizeName(query);
  const name = normalizeName(result?.name || '');
  if (!q || !name) return false;
  if (name === q) return true;
  const qTokens = new Set(q.split(' ').filter(Boolean));
  const nameTokens = name.split(' ').filter(Boolean);
  return nameTokens.length > 0 && nameTokens.every((token) => qTokens.has(token));
}

function scoreResult(result) {
  const type = resultType(result);
  let score = TYPE_SCORE[type] ?? 0;
  if (Number.isFinite(Number(result.importance)))
    score += Math.min(20, Math.max(0, Number(result.importance) * 20));
  if (Number.isFinite(Number(result.placeRank))) {
    const rank = Number(result.placeRank);
    if (rank <= 4) score += 8;
    else if (rank <= 16) score += 4;
  }
  return score;
}

/**
 * Géocodeur Nominatim avec cache JSON persistant et une requête par seconde.
 * Un échec réseau est passager : il n'est pas figé dans le cache.
 */
export function createGeocoder({
  fetchImpl = fetch,
  cacheFile = GEOCODE_CACHE,
  delayMs = 1100,
  geocoder = nominatimGeocoder,
} = {}) {
  let cache = { version: 1, entries: {} };
  if (cacheFile && fs.existsSync(cacheFile)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
      if (parsed && typeof parsed.entries === 'object' && parsed.entries) cache = parsed;
    } catch {
      cache = { version: 1, entries: {} };
    }
  }
  let dirty = false;
  let nextCallAt = 0;

  const save = () => {
    if (!cacheFile || !dirty) return;
    fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
    const temporary = `${cacheFile}.${process.pid}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify(cache));
    fs.renameSync(temporary, cacheFile);
    dirty = false;
  };

  const geocodeQuery = async (query, { country = null, centre = null, kind = 'place' } = {}) => {
    const text = String(query ?? '').replace(/\s+/g, ' ').trim();
    if (!text) return { ok: false, reason: 'requête vide' };
    const key = `${kind}|${String(country || '').toUpperCase()}|${normalizeName(text)}`;
    if (Object.prototype.hasOwnProperty.call(cache.entries, key)) return cache.entries[key];

    const wait = Math.max(0, nextCallAt - Date.now());
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    nextCallAt = Date.now() + Math.max(0, delayMs);

    let results;
    try {
      results = await geocoder({ query: text, country, centre, fetchImpl, language: 'en' });
    } catch (error) {
      return {
        ok: false,
        transient: true,
        reason: `géocodeur indisponible (${String(error?.message || error).slice(0, 120)})`,
      };
    }

    const valid = (Array.isArray(results) ? results : [])
      .map((result) => ({ ...result, ...(validCoordinates(result) || {}) }))
      .filter((result) => validCoordinates(result));
    if (!valid.length) {
      const result = { ok: false, reason: 'aucun résultat' };
      cache.entries[key] = result;
      dirty = true;
      return result;
    }

    if (kind === 'authority') {
      const accepted = valid.filter((result) => AUTHORITY_GEO_TYPES.has(resultType(result)));
      if (!accepted.length) {
        const types = [...new Set(valid.map(resultType).filter(Boolean))].slice(0, 5);
        const result = {
          ok: false,
          reason: `aucun résultat d'autorité géographique${types.length ? ` (types: ${types.join(', ')})` : ''}`,
        };
        cache.entries[key] = result;
        dirty = true;
        return result;
      }
      accepted.sort((left, right) => scoreResult(right) - scoreResult(left));
      const top = accepted[0];
      const result = {
        ok: true,
        lat: Number(top.lat),
        lon: Number(top.lon),
        name: top.name || top.label || text,
        label: top.label || top.name || text,
        countryCode: top.countryCode || null,
        type: resultType(top),
        addresstype: top.addresstype || null,
        importance: Number(top.importance) || 0,
        placeRank: Number(top.placeRank) || 99,
        geocoder: GEOCODER_NAME,
        matched: top.label || top.name || text,
        precision: 'adresse géocodée (approximatif)',
      };
      cache.entries[key] = result;
      dirty = true;
      return result;
    }

    const singleToken = normalizeName(text).split(' ').length === 1;
    const accepted = valid.filter((result) => {
      if (!isGeographicPlace(result, text)) return false;
      if (!singleToken) return true;
      const type = resultType(result);
      if (type === 'province') return false;
      if ((type === 'state' || type === 'state_district') && Number(result.importance) < 0.6) return false;
      return true;
    });
    if (!accepted.length) {
      const types = [...new Set(valid.map(resultType).filter(Boolean))].slice(0, 5);
      const result = {
        ok: false,
        reason: `aucun résultat géographique${types.length ? ` (types: ${types.join(', ')})` : ''}`,
      };
      cache.entries[key] = result;
      dirty = true;
      return result;
    }
    accepted.sort((left, right) => scoreResult(right) - scoreResult(left));
    const top = accepted[0];
    const rivals = accepted
      .slice(1)
      .filter((result) => distanceKm(top, result) > 75 && scoreResult(result) >= scoreResult(top) - 3);
    if (rivals.length) {
      const result = { ok: false, reason: `nom ambigu (${accepted.length} résultats)` };
      cache.entries[key] = result;
      dirty = true;
      return result;
    }
    const result = {
      ok: true,
      lat: Number(top.lat),
      lon: Number(top.lon),
      name: top.name || top.label || text,
      label: top.label || top.name || text,
      countryCode: top.countryCode || null,
      type: resultType(top),
      addresstype: top.addresstype || null,
      importance: Number(top.importance) || 0,
      placeRank: Number(top.placeRank) || 99,
      geocoder: GEOCODER_NAME,
      matched: top.label || top.name || text,
      precision: 'approximatif (nom de lieu géocodé)',
    };
    cache.entries[key] = result;
    dirty = true;
    return result;
  };

  geocodeQuery.flush = save;
  return geocodeQuery;
}

/* ---------- siège d'une autorité : pays ou adresse publiés par la source ---------- */

function authorityFields(payload) {
  const fields = [
    'authorityAddress',
    'authority_address',
    'address',
    'authorityCountry',
    'authority_country',
    'authority',
    'provider',
    'attribution',
    'license',
  ];
  const out = [];
  for (const field of fields) {
    const value = payload?.[field];
    if (typeof value === 'string' && value.trim()) out.push({ field, text: value.trim() });
  }
  return out;
}

function matchAuthorityCountry(text, index) {
  const wholeCode = cleanCode(text);
  if (wholeCode) {
    const entry = index.countryByCode(wholeCode);
    if (entry) return { entry, matched: wholeCode };
  }
  const direct = index.matchText(text, { allowIso2: false, allowIso3: false });
  if (direct) return { entry: direct.entry, matched: direct.matched };
  for (const match of text.matchAll(/(?:^|[^A-Za-z])((?:[A-Za-z]\.){2,})/g)) {
    const abbreviation = match[1];
    const code = cleanCode(abbreviation.replace(/\./g, ''));
    if (!code) continue;
    const entry = index.countryByCode(code);
    if (entry) return { entry, matched: abbreviation };
  }
  return null;
}

function authorityQueries(fields) {
  const queries = [];
  const add = (value) => {
    const text = String(value ?? '').replace(/\s+/g, ' ').trim();
    if (!text || text.length < 2 || text.length > 160) return;
    if (queries.some((query) => normalizeName(query) === normalizeName(text))) return;
    queries.push(text);
  };
  for (const { field, text } of fields) {
    if (/address/i.test(field)) add(text);
  }
  for (const { text } of fields) {
    for (const match of text.matchAll(/\(([^)]{2,24})\)/g)) add(match[1]);
    for (const match of text.matchAll(/(?:^|[^A-Za-z])((?:[A-Za-z]\.){2,})/g)) add(match[1]);
    const organization = text.split(/\s+[—–|]\s+|\s+-\s+|\(/)[0].trim();
    if (organization) add(organization);
  }
  return queries;
}

function countryFromGeocodeResult(result, index) {
  if (result?.countryCode) {
    const byCode = index.countryByCode(result.countryCode);
    if (byCode) return byCode;
  }
  const text = `${result?.label || ''} ${result?.name || ''}`.trim();
  if (!text) return null;
  return index.matchText(text, { allowIso2: false, allowIso3: true })?.entry || null;
}

/**
 * Déduit le siège de l'autorité depuis les champs publiés par la source
 * (pays, adresse, éditeur, attribution, licence) ou par géocodage de
 * l'adresse / de l'organisation. Aucune table de sièges.
 */
export async function deriveAuthoritySeat(payload, index, { geocode } = {}) {
  const fields = authorityFields(payload);
  for (const { field, text } of fields) {
    const direct = matchAuthorityCountry(text, index);
    if (direct?.entry && validCoordinates(direct.entry)) {
      return {
        ok: true,
        country: direct.entry,
        proof: {
          kind: 'autorite',
          text,
          field,
          geocoder: 'Natural Earth (nom/ISO du pays)',
          matched: direct.entry.name,
          precision: "centre du pays de l'autorité (pays publié par la source)",
          source: direct.entry.centerSource,
        },
      };
    }
  }
  if (typeof geocode !== 'function') {
    return { ok: false, reason: 'aucun pays d’autorité dans la source et géocodeur absent' };
  }
  const queries = authorityQueries(fields);
  const failures = [];
  for (const query of queries) {
    const result = await geocode(query, { kind: 'authority' });
    if (!result?.ok) {
      failures.push(`${query}: ${result?.reason || 'échec'}`);
      continue;
    }
    const country = countryFromGeocodeResult(result, index);
    if (!country || !validCoordinates(country)) {
      failures.push(`${query}: pays du résultat géocodé non reconnu`);
      continue;
    }
    return {
      ok: true,
      country,
      proof: {
        kind: 'autorite',
        text: query,
        geocoder: result.geocoder || GEOCODER_NAME,
        matched: result.matched || result.label || result.name || query,
        precision: "centre du pays de l'autorité (pays déduit de l'adresse géocodée)",
        source: country.centerSource,
      },
    };
  }
  return {
    ok: false,
    reason: failures.length
      ? `pays ou adresse de l’autorité non résolu (${failures.slice(0, 2).join(' ; ')})`
      : 'aucun pays ou adresse d’autorité dans la source',
  };
}

/* ---------- agrégation par pays ou par programme ---------- */

function blockedSummary(blocked) {
  const causes = new Map();
  for (const item of blocked) {
    const cause = String(item?.cause || 'cause inconnue');
    const entry = causes.get(cause) || { cause, count: 0, examples: [] };
    entry.count += 1;
    if (entry.examples.length < 3 && item?.key) entry.examples.push(String(item.key).slice(0, 160));
    causes.set(cause, entry);
  }
  return {
    count: blocked.length,
    causes: [...causes.values()].sort((left, right) => right.count - left.count),
    entries: blocked,
  };
}

export function deriveGroups(id, payload, index, { authority = null, now = NOW } = {}) {
  const records = payload.records || payload.countries || [];
  const groups = new Map();
  const blocked = [];

  for (const record of records) {
    const key =
      id === 'statistical-observations'
        ? String(record.code || record.name || '')
        : String(record.regime || '');
    let place = null;
    let method = '';
    let proof = null;
    let groupKind = 'pays';

    if (id === 'statistical-observations') {
      const hit =
        index.countryByCode(record.code) ||
        index.matchText(record.name || '', { allowIso2: false, allowIso3: true })?.entry ||
        null;
      if (!hit) {
        blocked.push({
          key: `${record.code || '?'} · ${record.name || '?'}`,
          cause: `pays « ${record.name || record.code || '?'} » non reconnu dans l’index Natural Earth`,
        });
        continue;
      }
      place = hit;
      method = 'centre du pays';
      proof = {
        kind: 'pays',
        text: String(record.name || record.code || ''),
        geocoder: 'Natural Earth (nom/ISO du pays)',
        matched: hit.name,
        precision: 'centre du pays (Natural Earth)',
        source: hit.centerSource,
      };
    } else {
      const hit = index.matchText(key, { allowIso2: false, allowIso3: true })?.entry || null;
      if (hit) {
        place = hit;
        method = 'centre du pays';
        proof = {
          kind: 'pays',
          text: key,
          geocoder: 'Natural Earth (nom/ISO du pays)',
          matched: hit.name,
          precision: 'centre du pays (Natural Earth)',
          source: hit.centerSource,
        };
      } else if (authority?.ok && validCoordinates(authority.country)) {
        place = authority.country;
        method = "siège de l'autorité (programme global)";
        groupKind = 'programme';
        proof = {
          kind: 'autorite',
          text: authority.proof.text,
          geocoder: authority.proof.geocoder,
          matched: authority.proof.matched,
          precision: authority.proof.precision,
          source: place.centerSource,
        };
      } else {
        blocked.push({
          key,
          cause: `programme « ${key || '?'} » sans pays reconnu et siège d’autorité non résolu${authority?.reason ? ` (${authority.reason})` : ''}`,
        });
        continue;
      }
    }

    if (!validCoordinates(place)) {
      blocked.push({
        key,
        cause: `pays « ${place?.name || '?'} » sans centre Natural Earth valide`,
      });
      continue;
    }

    const code = [place.iso2, place.iso3].find((value) => value && !String(value).startsWith('-')) || place.name;
    const groupKey = `${code}|${groupKind}`;
    const group = groups.get(groupKey) || {
      place,
      method,
      proof,
      groupKind,
      regimes: new Set(),
      count: 0,
    };
    group.count += 1;
    if (key) group.regimes.add(key);
    groups.set(groupKey, group);
  }

  const points = [...groups.values()].map((group) => ({
    lat: group.place.lat,
    lon: group.place.lon,
    count: group.count,
    label: group.place.name,
    iso2: group.place.iso2,
    iso3: group.place.iso3,
    method: group.method,
    regimes: [...group.regimes].slice(0, 12),
    derived: true,
    basis: group.groupKind === 'pays' ? 'pays-derive' : 'point-derive',
    proof: group.proof,
  }));
  const placed = points.reduce((sum, point) => sum + point.count, 0);
  return { points, placed, total: records.length, blocked: blockedSummary(blocked) };
}

/* ---------- disease-outbreaks : titre -> pays, ville ou zone géocodée ---------- */

async function whoTitles() {
  const base =
    'https://www.who.int/api/emergencies/diseaseoutbreaknews?sf_provider=dynamicProvider372&sf_culture=en&$select=Title,PublicationDate';
  const PAGE = 100; // l'API OMS refuse $top > 100
  const first = await fetch(`${base}&$top=${PAGE}&$count=true`);
  if (!first.ok) throw new Error(`WHO HTTP ${first.status}`);
  const head = await first.json();
  const total = head['@odata.count'] || head.value.length;
  const all = [...head.value];
  for (let skip = PAGE; skip < total; skip += PAGE) {
    const res = await fetch(`${base}&$top=${PAGE}&$skip=${skip}`);
    if (!res.ok) throw new Error(`WHO HTTP ${res.status} at skip ${skip}`);
    all.push(...(await res.json()).value);
  }
  return { total, rows: all };
}

const TITLE_GENERIC = new Set([
  'update',
  'situation',
  'summary',
  'outbreak',
  'outbreaks',
  'cases',
  'case',
  'deaths',
  'death',
  'report',
  'reports',
  'influenza',
  'ebola',
  'cholera',
  'measles',
  'polio',
  'poliomyelitis',
  'meningitis',
  'meningococcal',
  'plague',
  'rabies',
  'dengue',
  'zika',
  'coronavirus',
  'sars',
  'mers',
  'avian',
  'pandemic',
  'global',
  'world',
  'worldwide',
  'multi',
  'multi country',
  'country',
  'countries',
  'novel',
  'severe',
  'acute',
  'human',
  'swine',
  'rift',
  'valley',
  'haemorrhagic',
  'hemorrhagic',
  'fever',
  'virus',
  'disease',
  'infection',
  'infections',
  'syndrome',
  'respiratory',
  'unknown',
  'unidentified',
  'the',
  'a',
  'an',
  'of',
  'in',
  'and',
  'on',
  'for',
  'to',
  'from',
  'with',
  'by',
  'at',
  'as',
  'is',
  'are',
  'was',
  'were',
  'be',
  'been',
  'has',
  'have',
  'had',
  'will',
  'may',
  'can',
  'not',
  'no',
  'more',
  'most',
  'many',
  'some',
  'all',
  'other',
  'others',
  'first',
  'last',
  'end',
  'start',
  'week',
  'weeks',
  'day',
  'days',
  'year',
  'years',
  'what',
  'how',
  'why',
  'when',
  'where',
  'who',
  'which',
  'one',
  'hurricane',
  'current',
  'international',
  'afro',
  'wild',
  'tses',
  'oropouche',
  'hantavirus',
  'monkeypox',
  'mpox',
  'yellow',
  'circulating',
  'multiple',
  'non',
  'endemic',
  'humans',
  'poultry',
  'birds',
  'monkeys',
  'cats',
  'animals',
  'silicone',
  'implants',
  'vancomycin',
  'resistant',
  'staphylococcus',
  'aureus',
  'hypervirulent',
  'klebsiella',
  'pneumoniae',
  'hepatitis',
  'diphtheria',
  'psittacosis',
  'vibrio',
  'coinfection',
  'arboviral',
  'chikungunya',
  'lassa',
  'suspected',
  'vaccine',
  'derived',
  'bse',
  'tse',
  'cjd',
  'wnv',
  'covid',
  'sars',
  'mers',
  'influenza',
  'ebola',
  'cholera',
  'measles',
  'polio',
  'poliomyelitis',
  'meningitis',
  'meningococcal',
  'plague',
  'rabies',
  'dengue',
  'zika',
  'coronavirus',
  'avian',
  'pandemic',
  'yellow',
  'fever',
  'virus',
  'disease',
  'infection',
  'syndrome',
  'respiratory',
  'severe',
  'acute',
  'novel',
  'swine',
  'rift',
  'valley',
  'haemorrhagic',
  'hemorrhagic',
  'bovine',
  'spongiform',
  'encephalopathy',
  'transmissible',
  'encephalopathies',
]);

const CAPITAL_CONNECTORS = new Set([
  'of',
  'the',
  'and',
  'de',
  'du',
  'la',
  'le',
  'el',
  'al',
  'da',
  'do',
  'di',
  'del',
  'las',
  'los',
  'saint',
  'st',
  'north',
  'south',
  'east',
  'west',
  'central',
  'new',
  'guinea',
  'islands',
  'island',
  'republic',
  'region',
  'regions',
  'states',
  'state',
  'kingdom',
  'democratic',
  'peoples',
  'people',
  's',
]);

const DIRECTION_WORDS = new Set([
  'north',
  'south',
  'east',
  'west',
  'central',
  'northern',
  'southern',
  'eastern',
  'western',
]);

const NON_PLACE_TOKENS = new Set(
  [...TITLE_GENERIC].filter(
    (word) =>
      !CAPITAL_CONNECTORS.has(word) &&
      !new Set(['of', 'the', 'in', 'and', 'on', 'for', 'to', 'from', 'with', 'by', 'at', 'as', 'a', 'an']).has(word),
  ),
);

function cleanCandidate(value) {
  let text = String(value ?? '')
    .replace(/[“”"'’]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return '';
  text = text.replace(/^\d{4}\s*[-–—:]?\s*/, '');
  text = text.replace(/^update\s+\d+\s*[-–—:]?\s*/i, '');
  text = text.replace(/\s*[-–—]\s*update.*$/i, '');
  text = text.replace(/\s*\([^)]*\)\s*/g, ' ');
  text = text.replace(/^(?:the|a|an)\s+/i, '');
  text = text.replace(
    /^(?:situation|outbreak|cases|deaths|reported|imported|detected|found|confirmed)\s+(?:in|from|of|among|across)\s+/i,
    '',
  );
  text = text.replace(/^(?:in|from|of|among|across|affecting|imported)\s+/i, '');
  text = text.replace(/^(?:region|regions)\s+of\s+(?:the\s+)?/i, '');
  text = text.replace(/^(?:the\s+)?/i, '');
  text = text.replace(/\s+(?:region|regions|area|areas|countries|country|islands?|island)\s*$/i, '');
  text = text.replace(/\s+(?:and|of|the|in|on|for|to|from|with|by|at|as)\s*$/i, '');
  text = text.replace(/[.,;:\-–—]+$/g, '').trim();
  return text;
}

function leadingCapitalizedPhrase(segment) {
  const tokens = String(segment ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const out = [];
  for (const token of tokens) {
    const clean = token.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '');
    if (!clean) break;
    const capitalized = /^[\p{Lu}]/u.test(clean);
    if (capitalized || (out.length && CAPITAL_CONNECTORS.has(clean.toLowerCase()))) {
      out.push(clean);
      if (out.length >= 4) break;
    } else {
      break;
    }
  }
  return out.join(' ');
}

/** Candidats de lieu extraits d'un titre, sans liste de villes ni de zones. */
export function extractPlaceCandidates(title) {
  const raw = String(title ?? '');
  const candidates = [];
  const add = (value) => {
    const cleaned = cleanCandidate(value);
    if (!cleaned) return;
    const norm = normalizeName(cleaned);
    if (!norm || norm.length < 2 || norm.length > 80) return;
    if (TITLE_GENERIC.has(norm)) return;
    if (norm.split(' ').length === 1 && DIRECTION_WORDS.has(norm)) return;
    if (norm.split(' ').some((token) => NON_PLACE_TOKENS.has(token))) return;
    if (cleaned.split(/\s+/).length > 6) return;
    if (/\d/.test(cleaned)) return;
    if (candidates.some((candidate) => normalizeName(candidate) === norm)) return;
    candidates.push(cleaned);
  };

  const preposition =
    /\b(?:situation\s+in|outbreak\s+in|cases\s+in|deaths\s+in|reported\s+in|detected\s+in|imported\s+(?:from|into)|in|from|across|among|affecting)\s+([^,;:()–—]+)/gi;
  for (const match of raw.matchAll(preposition)) {
    const phrase = match[1].replace(/\s+(?:update|situation|outbreak|summary)\b.*$/i, '').trim();
    add(phrase);
  }

  const segments = raw
    .split(/\s+[–—]\s+|\s+-\s+|:\s+|,\s+|;\s+|\(|\)/)
    .map((segment) => segment.trim())
    .filter(Boolean);
  for (const segment of segments) {
    const leading = leadingCapitalizedPhrase(segment);
    if (leading) add(leading);
  }
  for (const segment of segments) add(segment);

  return candidates.slice(0, 8);
}

export async function deriveDiseaseFromRows(
  rows,
  index,
  { total = rows.length, geocode, now = NOW } = {},
) {
  const groups = new Map();
  const blocked = [];

  for (const row of rows) {
    const title = String(row?.Title || row?.title || '');
    const country = index.matchText(title, { allowIso2: true, allowIso3: true })?.entry || null;
    let place = null;
    let method = '';
    let proof = null;
    let groupKey = '';

    if (country) {
      place = country;
      method = 'pays du titre';
      proof = {
        kind: 'pays',
        text: title,
        geocoder: 'Natural Earth (nom/ISO du pays)',
        matched: country.name,
        precision: 'centre du pays (Natural Earth)',
        source: country.centerSource,
      };
      groupKey = `${country.iso3 || country.iso2 || country.name}|pays`;
    } else {
      const candidates = extractPlaceCandidates(title);
      const failures = [];
      for (const candidate of candidates) {
        if (typeof geocode !== 'function') {
          failures.push(`${candidate}: géocodeur absent`);
          continue;
        }
        const result = await geocode(candidate, { kind: 'place' });
        if (result?.ok && validCoordinates(result)) {
          place = {
            lat: Number(result.lat),
            lon: Number(result.lon),
            name: result.name || result.label || candidate,
            label: result.label || result.name || candidate,
            iso2: null,
            iso3: null,
          };
          method = 'lieu du titre';
          proof = {
            kind: 'lieu',
            text: title,
            geocoder: result.geocoder || GEOCODER_NAME,
            matched: result.matched || result.label || result.name || candidate,
            precision: result.precision || 'approximatif (nom de lieu géocodé)',
            query: candidate,
          };
          groupKey = `lieu:${normalizeName(result.name || result.label || candidate)}|lieu`;
          break;
        }
        failures.push(`${candidate}: ${result?.reason || 'non résolu'}`);
      }
      if (!place) {
        blocked.push({
          key: title,
          cause: candidates.length
            ? `zone ou lieu non résolu (${failures.slice(0, 2).join(' ; ')})`
            : 'aucun pays ni lieu nommé dans le titre',
        });
        continue;
      }
    }

    const group = groups.get(groupKey) || {
      place,
      method,
      proof,
      count: 0,
      titles: [],
    };
    group.count += 1;
    if (group.titles.length < 6) group.titles.push(title);
    groups.set(groupKey, group);
  }

  const points = [...groups.values()].map((group) => ({
    lat: group.place.lat,
    lon: group.place.lon,
    count: group.count,
    label: group.place.name || group.place.label,
    iso3: group.place.iso3 || null,
    method: group.method,
    titles: group.titles,
    derived: true,
    basis: group.method === 'pays du titre' ? 'pays-derive' : 'point-derive',
    proof: group.proof,
  }));
  const placed = points.reduce((sum, point) => sum + point.count, 0);
  return {
    total,
    placed,
    points,
    blocked: blockedSummary(blocked),
    unplacedTitles: blocked.map((item) => item.key),
    now,
  };
}

export async function deriveDisease(index, { geocode, whoTitlesImpl = whoTitles, now = NOW } = {}) {
  const { total, rows } = await whoTitlesImpl();
  return deriveDiseaseFromRows(rows, index, { total, geocode, now });
}

/* ---------- displacement : fiche -> pays d'origine, sinon pays d'asile ---------- */

export function deriveDisplacement(index, payload, { now = NOW } = {}) {
  const records = payload.records || [];
  const groups = new Map();
  const blocked = [];

  const lookup = (iso, name) => {
    const byIso = index.countryByCode(iso);
    if (byIso) return byIso;
    return index.matchText(name || '', { allowIso2: false, allowIso3: true })?.entry || null;
  };

  for (const record of records) {
    const origin = lookup(record.originIso, record.origin);
    const asylum = origin ? null : lookup(record.asylumIso, record.asylum);
    const place = origin || asylum;
    if (!place || !validCoordinates(place)) {
      blocked.push({
        key: `${record.year || '?'} · ${record.origin || 'origine inconnue'} → ${record.asylum || 'asile inconnu'}`,
        cause: `pays d’origine « ${record.origin || record.originIso || '?'} » et d’asile « ${record.asylum || record.asylumIso || '?'} » non reconnus`,
      });
      continue;
    }
    const method = origin ? "pays d'origine" : "pays d'asile";
    const proof = {
      kind: 'pays',
      text: origin
        ? String(record.origin || record.originIso || '')
        : String(record.asylum || record.asylumIso || ''),
      geocoder: 'Natural Earth (nom/ISO du pays)',
      matched: place.name,
      precision: 'centre du pays (Natural Earth)',
      source: place.centerSource,
    };
    const code = [place.iso2, place.iso3].find((value) => value && !String(value).startsWith('-')) || place.name;
    const groupKey = `${code}|${method}`;
    const group = groups.get(groupKey) || { place, method, proof, count: 0 };
    group.count += 1;
    groups.set(groupKey, group);
  }

  const points = [...groups.values()].map((group) => ({
    lat: group.place.lat,
    lon: group.place.lon,
    count: group.count,
    label: group.place.name,
    iso2: group.place.iso2,
    iso3: group.place.iso3,
    method: group.method,
    derived: true,
    basis: 'pays-derive',
    proof: group.proof,
  }));
  const placed = points.reduce((sum, point) => sum + point.count, 0);
  const summary = blockedSummary(blocked);
  payload.points = points;
  payload.drawn = placed;
  payload.derived = {
    at: now,
    method: "centre du pays d'origine de la fiche ; à défaut, centre du pays d'asile (Natural Earth)",
    total: records.length,
    placed,
    unmatched: blocked.length,
    points: points.length,
    derivedPoints: points.length,
    unplacedTitles: blocked.map((item) => item.key),
    blocked: summary,
    note: blocked.length
      ? `${placed} fiches sur ${records.length} posées en ${points.length} points ; ${blocked.length} fiches bloquées : ${summary.causes.slice(0, 3).map((item) => `${item.count} × ${item.cause}`).join(' · ')}`
      : `${placed} fiches sur ${records.length} posées en ${points.length} points ; chaque fiche a un pays.`,
  };
  return payload;
}

/* ---------- gps-jamming : cellules H3 ---------- */

export async function deriveJamming({ fetchImpl = fetch } = {}) {
  const manifest = await fetchImpl('https://gpsjam.org/data/manifest.csv');
  if (!manifest.ok) throw new Error(`gpsjam manifest HTTP ${manifest.status}`);
  const lines = (await manifest.text()).trim().split(/\r?\n/);
  const header = lines[0].split(',');
  const last = lines[lines.length - 1].split(',');
  const date = last[0];
  const declared = Number(last[header.indexOf('num_bad_aircraft_hexes')] || last[2] || 0);
  const csv = await fetchImpl(`https://gpsjam.org/data/${date}-h3_4.csv`);
  if (!csv.ok) throw new Error(`gpsjam ${date} HTTP ${csv.status}`);
  const body = (await csv.text()).trim().split(/\r?\n/);
  const points = [];
  for (const line of body.slice(1)) {
    const [hex, good, bad] = line.split(',');
    if (!hex) continue;
    try {
      const [lat, lon] = cellToLatLng(hex);
      points.push({
        lat,
        lon,
        count: Number(bad) || 0,
        good: Number(good) || 0,
        hex,
        label: hex,
        method: 'centre de cellule H3 r4',
        derived: true,
        basis: 'point-derive',
        proof: {
          kind: 'cellule',
          text: hex,
          geocoder: 'h3-js (cellToLatLng)',
          matched: hex,
          precision: 'centre de cellule H3 r4',
        },
      });
    } catch {
      /* index H3 illisible */
    }
  }
  return { date, declared, points };
}

/* ---------- satellites : éléments orbitaux -> projection au sol ---------- */

export async function deriveSatellites({ fetchImpl = fetch } = {}) {
  const res = await fetchImpl('https://celestrak.org/NORAD/elements/gp.php?GROUP=stations&FORMAT=tle');
  if (!res.ok) throw new Error(`celestrak HTTP ${res.status}`);
  const lines = (await res.text()).trim().split(/\r?\n/).filter(Boolean);
  const at = new Date();
  const gmst = satellite.gstime(at);
  const points = [];
  for (let i = 0; i + 2 < lines.length; i += 3) {
    const name = lines[i].trim();
    const satrec = satellite.twoline2satrec(lines[i + 1], lines[i + 2]);
    const pv = satellite.propagate(satrec, at);
    if (!pv?.position) continue;
    const geo = satellite.eciToGeodetic(pv.position, gmst);
    const lat = satellite.degreesLat(geo.latitude);
    const lon = satellite.degreesLong(geo.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    points.push({
      lat,
      lon,
      count: 1,
      label: name,
      method: 'projection au sol SGP4',
      altitudeKm: Math.round(geo.height),
      norad: satrec.satnum,
      at: at.toISOString(),
      derived: true,
      basis: 'point-derive',
      proof: {
        kind: 'orbite',
        text: name,
        geocoder: 'CelesTrak TLE + SGP4 (satellite.js)',
        matched: `${name} (NORAD ${satrec.satnum})`,
        precision: "projection au sol SGP4 à l'heure d'écriture",
      },
    });
  }
  return { at: at.toISOString(), points };
}

/* ---------- écriture ---------- */

const read = (id) => JSON.parse(fs.readFileSync(path.join(LAYERS, id + '.json'), 'utf8'));
const write = (id, payload) =>
  fs.writeFileSync(path.join(LAYERS, id + '.json'), JSON.stringify(payload));

const report = [];

function noteFor(placed, total, points, blocked) {
  const base = `${placed} enregistrements sur ${total} posés en ${points} points dérivés`;
  if (!blocked.count) return `${base}.`;
  const causes = blocked.causes
    .slice(0, 3)
    .map((item) => `${item.count} × ${item.cause}`)
    .join(' · ');
  return `${base} ; ${blocked.count} bloqués (${causes}).`;
}

async function main() {
  const index = await buildCountryIndex();
  writeCountryCentroids(index);
  const geocode = createGeocoder({ cacheFile: GEOCODE_CACHE });

  for (const id of ['sanctions', 'sanctions-uk', 'sanctions-eu', 'statistical-observations']) {
    const payload = read(id);
    const authority =
      id === 'statistical-observations'
        ? null
        : await deriveAuthoritySeat(payload, index, { geocode });
    const result = deriveGroups(id, payload, index, { authority, now: NOW });
    payload.points = result.points;
    payload.drawn = result.placed;
    payload.derived = {
      at: NOW,
      method:
        id === 'statistical-observations'
          ? "centre du pays (Natural Earth), pays de l'observation"
          : "centre du pays du régime ; siège de l'autorité déduit du pays ou de l'adresse publiés par la source pour un programme global",
      placed: result.placed,
      total: result.total,
      points: result.points.length,
      derivedPoints: result.points.length,
      blocked: result.blocked,
      unmatched: result.blocked.count,
      note: noteFor(result.placed, result.total, result.points.length, result.blocked),
      ...(id === 'statistical-observations'
        ? {}
        : {
            authority: authority
              ? {
                  ok: authority.ok,
                  country: authority.ok
                    ? {
                        name: authority.country.name,
                        iso2: authority.country.iso2,
                        iso3: authority.country.iso3,
                      }
                    : null,
                  proof: authority.ok ? authority.proof : null,
                  reason: authority.ok ? null : authority.reason,
                }
              : null,
          }),
    };
    write(id, payload);
    report.push([id, result.placed, result.points.length, result.blocked.count]);
  }

  const disease = await deriveDisease(index, { geocode, now: NOW });
  {
    const payload = read('disease-outbreaks');
    payload.points = disease.points;
    payload.drawn = disease.placed;
    payload.count = disease.total;
    payload.derived = {
      at: NOW,
      method:
        "pays lu dans le titre de l'avis OMS, posé au centre du pays (Natural Earth) ; à défaut, lieu ou zone nommé par le titre géocodé par Nominatim ; zone non résolue bloquée avec sa cause",
      total: disease.total,
      placed: disease.placed,
      unmatched: disease.blocked.count,
      points: disease.points.length,
      derivedPoints: disease.points.length,
      source: 'who.int/api/emergencies/diseaseoutbreaknews (tous les titres)',
      unplacedTitles: disease.unplacedTitles,
      blocked: disease.blocked,
      note: disease.blocked.count
        ? `${disease.placed} avis sur ${disease.total} posés en ${disease.points.length} points ; ${disease.blocked.count} bloqués (${disease.blocked.causes.slice(0, 3).map((item) => `${item.count} × ${item.cause}`).join(' · ')})`
        : `${disease.placed} avis sur ${disease.total} posés en ${disease.points.length} points ; tous les titres portent un pays ou un lieu résolu.`,
    };
    write('disease-outbreaks', payload);
    report.push(['disease-outbreaks', disease.placed, disease.points.length, disease.blocked.count]);
  }

  {
    const payload = read('displacement');
    deriveDisplacement(index, payload, { now: NOW });
    write('displacement', payload);
    report.push([
      'displacement',
      payload.drawn,
      payload.points.length,
      payload.derived.blocked.count,
    ]);
  }

  const jam = await deriveJamming();
  {
    const payload = read('gps-jamming');
    payload.points = jam.points;
    payload.drawn = jam.points.length;
    payload.date = jam.date;
    payload.derived = {
      at: NOW,
      method: 'centre de chaque cellule H3 r4 publiée par gpsjam.org',
      date: jam.date,
      declared: jam.declared,
      placed: jam.points.length,
      derivedPoints: jam.points.length,
      blocked: { count: 0, causes: [], entries: [] },
      note: `Journée ${jam.date} : ${jam.points.length} cellules posées (manifeste : ${jam.declared} annoncées).`,
    };
    write('gps-jamming', payload);
    report.push(['gps-jamming', jam.points.length, jam.points.length, 0]);
  }

  const sats = await deriveSatellites();
  {
    const payload = read('satellites');
    const before = payload.derived?.sourceBefore ?? payload.count;
    payload.points = sats.points;
    payload.count = sats.points.length;
    payload.drawn = sats.points.length;
    payload.derived = {
      at: sats.at,
      method:
        "éléments orbitaux CelesTrak propagés par SGP4 (satellite.js), projection au sol à l'heure d'écriture",
      placed: sats.points.length,
      derivedPoints: sats.points.length,
      sourceBefore: before,
      blocked: { count: 0, causes: [], entries: [] },
      note: `${sats.points.length} satellites posés au ${sats.at} (source relue : ${sats.points.length} objets, ${before} au relevé précédent).`,
    };
    write('satellites', payload);
    report.push(['satellites', sats.points.length, sats.points.length, 0]);
  }

  geocode.flush();
  for (const [id, placed, points, blocked] of report)
    console.log(
      id.padEnd(26),
      String(placed).padStart(8),
      'posés en',
      String(points).padStart(5),
      'points',
      blocked ? `· ${blocked} bloqués` : '· 0 bloqué',
    );
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error('ÉCHEC', error.message);
    process.exit(1);
  });
}
