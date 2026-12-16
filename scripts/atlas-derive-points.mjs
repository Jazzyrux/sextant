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
const RESEARCH_CACHE = path.join(ROOT, '.gev/pipeline/atlas/place-research-cache.json');
const WHO_AFRO_COUNTRIES_URL = 'https://www.afro.who.int/countries';
const WHO_AFRO_COUNTRIES_CACHE = path.join(ROOT, '.gev/pipeline/atlas/who_afro_countries.html');
const EU_PUBLICATIONS_CONTACT_URL = 'https://op.europa.eu/en/web/about-us/contact-us';
const STEP4_POLICY = 'step4';
const STEP5_POLICY = 'step5';
const PARALLEL_MCP_URL = 'https://mcp.parallel.ai/mcp';
const EXA_MCP_URL = 'https://mcp.exa.ai/mcp';
const RESEARCH_WEB_LABEL = 'Parallel MCP (web_search) / Exa MCP (web_search_exa)';
const RESEARCH_AI_LABEL = 'Parallel MCP (web_decisions, analyse IA)';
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

/* ---------- recherche Internet et analyse IA avec cache persistant ---------- */

function parseMcpPayload(text) {
  const raw = String(text || '');
  const data = raw
    .split(/\r?\n/)
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trim())
    .filter(Boolean)
    .join('\n');
  return JSON.parse(data || raw);
}

function mcpPayload(result) {
  if (result && typeof result.structuredContent === 'object' && result.structuredContent) {
    return result.structuredContent;
  }
  const texts = (result?.content || [])
    .filter((item) => item && typeof item.text === 'string')
    .map((item) => item.text);
  for (const text of texts) {
    try {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === 'object') return parsed;
    } catch {
      /* texte brut */
    }
  }
  return { text: texts.join('\n') };
}

function normalizeParallelResults(data) {
  const rows = Array.isArray(data?.results) ? data.results : [];
  return rows
    .map((row) => ({
      url: String(row?.url || '').trim(),
      title: String(row?.title || '').replace(/\s+/g, ' ').trim(),
      date: String(row?.publish_date || row?.date || '').trim(),
      text: (Array.isArray(row?.excerpts) ? row.excerpts.join('\n') : String(row?.excerpt || row?.text || ''))
        .slice(0, 9000),
    }))
    .filter((row) => row.url);
}

function normalizeExaResults(result) {
  const raw = (result?.content || [])
    .filter((item) => item && typeof item.text === 'string')
    .map((item) => item.text)
    .join('\n');
  if (/rate limit/i.test(raw)) {
    const error = new Error(raw.slice(0, 220));
    error.status = 429;
    throw error;
  }
  const out = [];
  for (const block of raw.split(/\n(?=Title:\s)/)) {
    const url = block.match(/^URL:\s*(\S+)/m)?.[1]?.trim();
    if (!url) continue;
    const title = block.match(/^Title:\s*(.*)$/m)?.[1]?.trim() || url;
    const date = block.match(/^Published:\s*(.*)$/m)?.[1]?.trim() || '';
    const text = block.match(/Highlights:\s*([\s\S]*)$/m)?.[1]?.trim() || block;
    out.push({ url, title, date, text: text.slice(0, 9000) });
  }
  return out;
}

/**
 * Client de recherche : recherche web et décision IA via MCP, cache JSON
 * persistant, appels espacés et nouvel essai sur 429/5xx. Un échec réseau
 * n'est jamais figé dans le cache.
 */
export function createResearchClient({
  fetchImpl = fetch,
  cacheFile = RESEARCH_CACHE,
  minIntervalMs = 350,
  maxRetries = 4,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now = () => new Date().toISOString(),
} = {}) {
  let cache = { version: 1, updatedAt: null, searches: {}, decisions: {}, resolutions: {} };
  if (cacheFile && fs.existsSync(cacheFile)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        cache = {
          version: 1,
          updatedAt: parsed.updatedAt || null,
          searches: parsed.searches && typeof parsed.searches === 'object' ? parsed.searches : {},
          decisions: parsed.decisions && typeof parsed.decisions === 'object' ? parsed.decisions : {},
          resolutions: parsed.resolutions && typeof parsed.resolutions === 'object' ? parsed.resolutions : {},
        };
      }
    } catch {
      cache = { version: 1, updatedAt: null, searches: {}, decisions: {}, resolutions: {} };
    }
  }

  const save = () => {
    if (!cacheFile) return;
    fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
    const temporary = `${cacheFile}.${process.pid}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify(cache));
    fs.renameSync(temporary, cacheFile);
  };
  const touch = () => {
    cache.updatedAt = now();
    save();
  };

  const sessions = new Map();
  const cooldowns = new Map();
  let rpcId = 0;
  let nextAt = 0;
  let directNextAt = 0;
  const hostNextAt = new Map();
  let queue = Promise.resolve();

  const ensureSession = async (url) => {
    if (!sessions.has(url)) {
      const pending = (async () => {
        const res = await fetchImpl(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: ++rpcId,
            method: 'initialize',
            params: {
              protocolVersion: '2025-06-18',
              capabilities: {},
              clientInfo: { name: 'sextant-atlas', version: '1.0' },
            },
          }),
          signal: AbortSignal.timeout(30000),
        });
        const text = await res.text();
        if (res.status === 429 || res.status >= 500) {
          const error = new Error(`HTTP ${res.status}`);
          error.status = res.status;
          error.retryAfter = res.headers.get('retry-after');
          throw error;
        }
        if (!res.ok) {
          const error = new Error(`initialisation MCP HTTP ${res.status}`);
          error.status = res.status;
          throw error;
        }
        if (!text.trim()) return { sid: res.headers.get('mcp-session-id') || null };
        return { sid: res.headers.get('mcp-session-id') || null };
      })().catch((error) => {
        sessions.delete(url);
        throw error;
      });
      sessions.set(url, pending);
    }
    return sessions.get(url);
  };

  const rawCall = async (url, method, params) => {
    const session = await ensureSession(url);
    const headers = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    };
    if (session.sid) headers['Mcp-Session-Id'] = session.sid;
    const res = await fetchImpl(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method, params }),
      signal: AbortSignal.timeout(60000),
    });
    const text = await res.text();
    if (res.status === 429 || res.status >= 500) {
      const error = new Error(`HTTP ${res.status}`);
      error.status = res.status;
      error.retryAfter = res.headers.get('retry-after');
      if (res.status === 429) sessions.delete(url);
      throw error;
    }
    if (!res.ok) {
      const error = new Error(`MCP HTTP ${res.status}`);
      error.status = res.status;
      throw error;
    }
    let body;
    try {
      body = parseMcpPayload(text);
    } catch {
      const error = new Error('réponse MCP illisible');
      error.retryable = true;
      throw error;
    }
    if (body.error) {
      const message = String(body.error.message || 'erreur MCP').slice(0, 220);
      const error = new Error(message);
      if (/rate limit|too many|429/i.test(message)) {
        error.status = 429;
        sessions.delete(url);
      }
      throw error;
    }
    if (body.result?.isError) {
      const message = (body.result.content || [])
        .map((item) => item?.text)
        .filter(Boolean)
        .join(' ')
        .slice(0, 300);
      const error = new Error(message || 'erreur outil MCP');
      if (/rate limit|too many|429/i.test(message)) {
        error.status = 429;
        sessions.delete(url);
      }
      throw error;
    }
    return body.result;
  };

  const callMcp = (url, method, params) => {
    const run = queue.then(async () => {
      let attempt = 0;
      for (;;) {
        const blockedUntil = cooldowns.get(url) || 0;
        if (blockedUntil > Date.now() + 5000) {
          const seconds = Math.ceil((blockedUntil - Date.now()) / 1000);
          const error = new Error(`HTTP 429 (quota, nouvel essai dans ${seconds} s)`);
          error.status = 429;
          error.retryAfter = seconds;
          throw error;
        }
        const wait = Math.max(0, nextAt - Date.now(), blockedUntil - Date.now());
        nextAt = Math.max(Date.now(), nextAt) + Math.max(0, minIntervalMs);
        if (wait > 0) await sleep(wait);
        try {
          return await rawCall(url, method, params);
        } catch (error) {
          const status = Number(error?.status);
          const retryable = status === 429 || status >= 500 || error?.retryable;
          if (status === 429) {
            const retryAfter = Number(error?.retryAfter) || 0;
            if (retryAfter > 1) cooldowns.set(url, Date.now() + retryAfter * 1000);
            if (url === EXA_MCP_URL) {
              cooldowns.set(url, Date.now() + Math.max(retryAfter, 60) * 1000);
              throw error;
            }
            if (retryAfter > 60) throw error;
          }
          if (retryable && attempt < maxRetries) {
            attempt += 1;
            const retryAfter = Number(error?.retryAfter) || 0;
            const delay = Math.min(30000, Math.max(retryAfter * 1000, 1200 * 2 ** (attempt - 1)));
            nextAt = Math.max(nextAt, Date.now() + delay);
            continue;
          }
          throw error;
        }
      }
    });
    queue = run.catch(() => {});
    return run;
  };

  const search = async (searchKey, { query, objective, searchQueries }) => {
    const key = `search:${searchKey}`;
    if (Object.prototype.hasOwnProperty.call(cache.searches, key)) {
      return { ...cache.searches[key], ok: true, fromCache: true };
    }
    const asked = String(query || '').replace(/\s+/g, ' ').trim();
    if (!asked) return { ok: false, reason: 'requête de recherche vide' };
    const goal = String(objective || `Trouver le pays ou le lieu de : ${asked}`).slice(0, 400);
    const queries = Array.isArray(searchQueries) && searchQueries.length ? searchQueries : [asked];
    let lastError = null;
    let results = null;
    let provider = null;
    try {
      const raw = await callMcp(PARALLEL_MCP_URL, 'tools/call', {
        name: 'web_search',
        arguments: { objective: goal, search_queries: queries.map((q) => String(q).slice(0, 220)) },
      });
      results = normalizeParallelResults(mcpPayload(raw));
      if (results.length) provider = 'Parallel MCP (web_search)';
    } catch (error) {
      lastError = error;
    }
    if (!results?.length) {
      try {
        const raw = await callMcp(EXA_MCP_URL, 'tools/call', {
          name: 'web_search_exa',
          arguments: { query: asked, objective: goal, numResults: 5 },
        });
        results = normalizeExaResults(raw);
        if (results.length) provider = 'Exa MCP (web_search_exa)';
      } catch (error) {
        lastError = error;
        if (Number(error?.status) === 429) cooldowns.set(EXA_MCP_URL, Date.now() + 60000);
      }
    }
    if (!results) {
      return {
        ok: false,
        transient: true,
        reason: `recherche indisponible (${String(lastError?.message || lastError || 'aucune réponse').slice(0, 160)})`,
      };
    }
    const entry = { at: now(), provider: provider || RESEARCH_WEB_LABEL, query: asked, objective: goal, results };
    cache.searches[key] = entry;
    touch();
    return { ...entry, ok: true, fromCache: false };
  };

  const decide = async (decisionKey, { state, question, options, criteria }) => {
    const key = `decision:${decisionKey}`;
    if (Object.prototype.hasOwnProperty.call(cache.decisions, key)) {
      return { ...cache.decisions[key], ok: true, fromCache: true };
    }
    const choices = [...new Set((options || []).map((item) => String(item || '').trim()).filter(Boolean))].slice(0, 40);
    if (choices.length < 2) return { ok: false, reason: 'moins de deux choix pour l’analyse IA' };
    const criteriaMap = Object.fromEntries(
      choices.map((choice) => [
        choice,
        String(criteria?.[choice] || `Les sources consultées désignent ${choice}.`).slice(0, 260),
      ]),
    );
    try {
      const raw = await callMcp(PARALLEL_MCP_URL, 'tools/call', {
        name: 'web_decisions',
        arguments: {
          state,
          questions: {
            place: {
              type: 'choice',
              instructions: String(question || 'Quel lieu les sources désignent-elles ?').slice(0, 500),
              criteria: criteriaMap,
            },
          },
        },
      });
      const data = mcpPayload(raw);
      const answer = data?.answers?.place;
      if (!answer?.choice) {
        const error = new Error('réponse IA sans choix');
        error.status = 502;
        throw error;
      }
      const entry = {
        at: now(),
        provider: RESEARCH_AI_LABEL,
        choice: String(answer.choice),
        confidence: Number(answer.confidence ?? answer.probabilities?.[answer.choice] ?? 0),
        probabilities: answer.probabilities || {},
        citations: (Array.isArray(data.citations) ? data.citations : [])
          .slice(0, 6)
          .map((item) => ({ url: String(item?.url || ''), title: String(item?.title || '').slice(0, 200) })),
        decisionId: data.decision_id || null,
      };
      cache.decisions[key] = entry;
      touch();
      return { ...entry, ok: true, fromCache: false };
    } catch (error) {
      return {
        ok: false,
        transient: true,
        reason: `analyse IA indisponible (${String(error?.message || error).slice(0, 160)})`,
      };
    }
  };

  /**
   * Lecture directe d'une source officielle (page OMS, EUR-Lex, registre UE,
   * encyclopédie) avec espacement des requêtes. Aucun secret, aucun quota.
   */
  const fetchOfficialText = async (url) => {
    const host = (() => {
      try {
        return new URL(url).hostname.toLowerCase();
      } catch {
        return '';
      }
    })();
    const hostWait = Math.max(0, (hostNextAt.get(host) || 0) - Date.now());
    const wait = Math.max(0, directNextAt - Date.now(), hostWait);
    if (wait > 0) await sleep(wait);
    directNextAt = Date.now() + 150;
    hostNextAt.set(host, Date.now() + (/wikipedia\.org$/i.test(host) ? 1200 : 150));
    const res = await fetchImpl(url, {
      method: 'GET',
      redirect: 'follow',
      headers: { 'User-Agent': 'Sextant-ATLAS/1.0 (https://github.com/Jazzyrux/sextant)' },
      signal: AbortSignal.timeout(45000),
    });
    const type = String(res.headers?.get?.('content-type') || '');
    if (/application\/pdf/i.test(type)) {
      const error = new Error('document PDF non lisible directement');
      error.status = 415;
      throw error;
    }
    if (!res.ok) {
      const error = new Error(`HTTP ${res.status}`);
      error.status = res.status;
      throw error;
    }
    const text = await res.text();
    if (text.length < 400 && /too many requests|rate limit/i.test(text)) {
      const error = new Error('HTTP 429 (limite de l’API)');
      error.status = 429;
      throw error;
    }
    return text;
  };

  const getResolution = (key) =>
    Object.prototype.hasOwnProperty.call(cache.resolutions, key) ? cache.resolutions[key] : null;
  const setResolution = (key, value) => {
    cache.resolutions[key] = { ...value, at: now() };
    touch();
    return cache.resolutions[key];
  };

  return {
    search,
    decide,
    fetchOfficialText,
    getResolution,
    setResolution,
    flush: save,
    cachePath: cacheFile,
    stats: () => ({
      searches: Object.keys(cache.searches).length,
      decisions: Object.keys(cache.decisions).length,
      resolutions: Object.keys(cache.resolutions).length,
    }),
  };
}

/* ---------- preuve de lieu : page OMS, recherche web, analyse IA ---------- */

function stripHtml(value) {
  return String(value ?? '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/\s+/g, ' ')
    .trim();
}

function snippet(value, max = 220) {
  return stripHtml(value).slice(0, max);
}

function whoPageUrl(row) {
  const suffix = row?.ItemDefaultUrl || (row?.UrlName ? `/${row.UrlName}` : '');
  if (!suffix) return null;
  return `https://www.who.int/emergencies/disease-outbreak-news/item/${String(suffix).replace(/^\/+/, '')}`;
}

/** Mentions de pays dans un texte, uniquement depuis l'index Natural Earth. */
export function countryMentions(text, index) {
  const prepared = String(text ?? '').replace(/[’'`´]s\b/gi, ' ');
  const tokens = normalizeName(prepared).split(' ').filter(Boolean);
  const counts = new Map();
  let i = 0;
  while (i < tokens.length) {
    let hit = null;
    let length = 0;
    for (let n = Math.min(5, tokens.length - i); n >= 1; n -= 1) {
      const phrase = tokens.slice(i, i + n).join(' ');
      if (phrase.length < 3) continue;
      if (n === 1 && (TITLE_GENERIC.has(phrase) || DIRECTION_WORDS.has(phrase) || NON_PLACE_TOKENS.has(phrase))) {
        continue;
      }
      const entry = index.lookupName(phrase);
      if (entry && validCoordinates(entry)) {
        hit = entry;
        length = n;
        break;
      }
    }
    if (!hit) {
      i += 1;
      continue;
    }
    const key = hit.iso3 || hit.iso2 || hit.name;
    const item = counts.get(key) || { entry: hit, count: 0 };
    item.count += 1;
    counts.set(key, item);
    i += length;
  }
  for (const match of String(text ?? '').matchAll(/\b[A-Z]{3}\b/g)) {
    const token = match[0];
    if (TITLE_GENERIC.has(token.toLowerCase()) || NON_PLACE_TOKENS.has(token.toLowerCase())) continue;
    const entry = index.countryByCode(token);
    if (!entry || !validCoordinates(entry)) continue;
    const key = entry.iso3 || entry.iso2 || entry.name;
    const item = counts.get(key) || { entry, count: 0 };
    item.count += 1;
    counts.set(key, item);
  }
  return [...counts.values()].sort(
    (left, right) =>
      right.count - left.count ||
      String(left.entry.name).localeCompare(String(right.entry.name)),
  );
}

function evidenceHeadings(text) {
  const out = [];
  for (const match of String(text ?? '').matchAll(/(?:^|\n)\s*#\s*([^\n#]{2,90})/g)) {
    const value = match[1]
      .replace(/\s+/g, ' ')
      .replace(/^\d{4}\s*[-–—:]\s*/, '')
      .trim();
    if (!value || /^disease outbreak news$/i.test(value)) continue;
    if (!out.some((item) => normalizeName(item) === normalizeName(value))) out.push(value);
  }
  return out;
}

function countryFromHeading(heading, index) {
  const clean = heading.replace(/^\d{4}\s*[-–—:]\s*/, '').trim();
  const direct = index.matchText(clean, { allowIso2: false, allowIso3: true });
  if (!direct?.entry || !validCoordinates(direct.entry)) return null;
  if (TITLE_GENERIC.has(normalizeName(direct.matched))) return null;
  return direct.entry;
}

function bestResultFor({ results, title, date, url }) {
  const list = Array.isArray(results) ? results : [];
  if (!list.length) return null;
  const normTitle = normalizeName(title);
  const day = String(date || '').slice(0, 10);
  const score = (result) => {
    let value = 0;
    if (url && result.url === url) value += 8;
    const resultTitle = normalizeName(result.title);
    if (normTitle && (resultTitle === normTitle || resultTitle.includes(normTitle))) value += 5;
    if (day && String(result.date || '').slice(0, 10) === day) value += 3;
    if (/who\.int$/i.test(new URL(result.url).hostname.replace(/^www\./, '')) || /who\.int/i.test(result.url)) {
      value += 1;
    }
    return value;
  };
  return [...list].sort((left, right) => score(right) - score(left))[0];
}

function placeResolution({ entry, kind, query, url, source, geocoder, matched, precision }) {
  return {
    ok: true,
    place: {
      lat: entry.lat,
      lon: entry.lon,
      name: entry.name,
      label: entry.name,
      iso2: entry.iso2 || null,
      iso3: entry.iso3 || null,
    },
    basis: 'pays-derive',
    method: 'pays identifié par recherche Internet',
    proof: {
      kind,
      text: String(query || ''),
      query: String(query || ''),
      url: url || null,
      source: source || url || geocoder,
      geocoder,
      matched: String(matched || entry.name),
      precision: String(precision || 'centre du pays identifié'),
    },
  };
}

function placeFromEntry(entry) {
  return {
    lat: entry.lat,
    lon: entry.lon,
    name: entry.name,
    label: entry.name,
    iso2: entry.iso2 || null,
    iso3: entry.iso3 || null,
  };
}

/** Résolution à plusieurs pays : un lieu et sa preuve par pays cité. */
function multiPlaceResolution(items, { method, basis = 'pays-derive' } = {}) {
  const places = (items || [])
    .filter((item) => item?.entry && validCoordinates(item.entry))
    .map((item) => ({ place: placeFromEntry(item.entry), proof: item.proof }));
  if (!places.length) return { ok: false, reason: 'aucun pays fiable dans la source' };
  return {
    ok: true,
    places,
    basis,
    method: method || 'pays cités par la source',
    proof: places[0].proof,
  };
}

function citationExcerpt(text, start, end) {
  const raw = String(text ?? '');
  const from = Math.max(0, start - 80);
  const to = Math.min(raw.length, Math.max(end + 130, start + 220));
  let out = raw.slice(from, to).replace(/\s+/g, ' ').trim();
  if (from > 0) out = `… ${out}`;
  if (to < raw.length) out = `${out} …`;
  return out.slice(0, 300);
}

function normalizedWithMap(raw) {
  const source = String(raw ?? '');
  let out = '';
  const map = [];
  let pendingSpace = false;
  const pushChar = (ch, at) => {
    if (!out && ch === ' ') return;
    out += ch;
    map.push(at);
  };
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '&') {
      for (const part of ' and ') {
        if (part === ' ') {
          pendingSpace = Boolean(out);
        } else {
          if (pendingSpace) {
            pushChar(' ', i);
            pendingSpace = false;
          }
          pushChar(part, i);
        }
      }
      continue;
    }
    if (/[’'`´]/.test(ch)) continue;
    const folded = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    for (const part of folded) {
      if (/[a-z0-9]/.test(part)) {
        if (pendingSpace && out) {
          pushChar(' ', i);
          pendingSpace = false;
        }
        pushChar(part, i);
      } else if (part !== '.') {
        pendingSpace = Boolean(out);
      }
    }
  }
  return { text: out, map };
}

function citationForCountry(text, entry) {
  const raw = String(text ?? '');
  const { text: normalized, map } = normalizedWithMap(raw);
  const targets = [
    ...new Set(
      [entry.name, entry.official, entry.fr, ...(entry.variants || [])]
        .filter((value) => typeof value === 'string' && value.trim().length >= 3)
        .map((value) => normalizeName(value))
        .filter(Boolean),
    ),
  ].sort((left, right) => right.length - left.length);
  for (const target of targets) {
    let from = 0;
    for (;;) {
      const at = normalized.indexOf(target, from);
      if (at < 0) break;
      const before = at > 0 ? normalized[at - 1] : ' ';
      const after = at + target.length < normalized.length ? normalized[at + target.length] : ' ';
      if (!/[a-z0-9]/.test(before) && !/[a-z0-9]/.test(after)) {
        const start = map[at] ?? 0;
        const end = (map[at + target.length - 1] ?? start) + 1;
        return {
          excerpt: citationExcerpt(raw, start, end),
          matchedText: raw.slice(start, end),
        };
      }
      from = at + 1;
    }
  }
  for (const code of [entry.iso3, entry.iso2]) {
    if (typeof code !== 'string' || code.length < 2) continue;
    const match = raw.match(new RegExp(`(^|[^A-Za-z])(${code})(?=[^A-Za-z]|$)`));
    if (match) {
      const at = (match.index || 0) + match[1].length;
      return {
        excerpt: citationExcerpt(raw, at, at + code.length),
        matchedText: code,
      };
    }
  }
  return { excerpt: citationExcerpt(raw, 0, 0), matchedText: entry.name };
}

/** Repli strict pour un pays cité sous forme adjectivale (Ugandan → Uganda). */
function adjectiveCitations(text, index) {
  const raw = String(text ?? '');
  const found = new Map();
  for (const match of raw.matchAll(/[\p{L}\p{M}]+/gu)) {
    const token = normalizeName(match[0]);
    if (token.length < 5) continue;
    let best = null;
    for (const suffix of ['ian', 'an', 'n']) {
      if (!token.endsWith(suffix) || token.length <= suffix.length) continue;
      const base = token.slice(0, -suffix.length);
      if (base.length < 4) continue;
      const entry = index.lookupName(base);
      if (entry && validCoordinates(entry) && (!best || base.length > best.baseLength)) {
        best = { entry, baseLength: base.length };
      }
    }
    if (!best) continue;
    const key = best.entry.iso3 || best.entry.iso2 || best.entry.name;
    if (found.has(key)) continue;
    const start = match.index || 0;
    found.set(key, {
      entry: best.entry,
      excerpt: citationExcerpt(raw, start, start + match[0].length),
      matchedText: match[0],
    });
  }
  return [...found.values()];
}

/** Pays explicitement nommés dans un texte, avec un extrait cité par pays. */
function countryCitations(text, index) {
  const mentions = countryMentions(text, index);
  if (!mentions.length) return adjectiveCitations(text, index);
  return mentions.map(({ entry, count }) => {
    const citation = citationForCountry(text, entry);
    return { entry, count: count || 1, excerpt: citation.excerpt, matchedText: citation.matchedText };
  });
}

function whoPageContent(html) {
  const raw = String(html ?? '');
  const pageHeadings = [...raw.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/gi)]
    .map((match) => stripHtml(match[1]))
    .filter(Boolean);
  const headings = [
    ...raw.matchAll(/<h[23][^>]*class="[^"]*don-section[^"]*"[^>]*>([\s\S]*?)<\/h[23]>/gi),
  ]
    .map((match) => stripHtml(match[1]))
    .filter(Boolean);
  const blocks = [
    ...raw.matchAll(/<div[^>]*class="[^"]*\bdon-content\b[^"]*"[^>]*>([\s\S]*?)<\/div>/gi),
  ]
    .map((match) => stripHtml(match[1]))
    .filter(Boolean);
  return { pageHeadings, headings, body: blocks.join('\n') };
}

function whoCitationProof({ title, url, entry, excerpt, sourceLabel }) {
  return {
    kind: 'web-search',
    text: title,
    query: title,
    title,
    url: url || null,
    source: url || 'who.int/api/emergencies/diseaseoutbreaknews',
    geocoder: 'OMS (page de l’avis) + Natural Earth',
    matched: `${entry.name} — ${snippet(excerpt, 200)}`,
    precision: `pays explicitement cité dans la page OMS (${sourceLabel})`,
    excerpt: snippet(excerpt, 240),
    country: entry.name,
  };
}

function whoRegionLabel({ title, pageHeadings, headings, text }) {
  const pattern =
    /\b(?:region|global|worldwide|multi[- ]?country|africa|african|asia|asian|americas|europe|european|mediterranean|pacific|west africa|east africa|southern africa|central africa|north africa|horn of africa|caribbean|latin america|middle east|oceania)\b/i;
  const candidates = [...pageHeadings, ...headings, title]
    .map((value) => String(value || '').trim())
    .filter((value) => value && !/^(?:19|20)\d\d$/.test(value));
  for (const candidate of candidates) {
    if (pattern.test(candidate)) return candidate;
  }
  const raw = String(text ?? '');
  for (const bodyPattern of [
    /\b(?:[A-Z][\p{L}-]*\s+){0,3}Region\b(?:\s+of\s+[A-Z][\p{L}-]*)?/u,
    /\b(?:[A-Z][\p{L}-]*\s+){1,3}countries\b/u,
    /\b(?:multi[- ]?country|global|worldwide)\b/i,
  ]) {
    const match = raw.match(bodyPattern);
    if (match) return match[0].replace(/\s+/g, ' ').trim();
  }
  return null;
}

async function countryFromTitleGeocode(title, index, geocode) {
  if (typeof geocode !== 'function') return null;
  for (const candidate of extractPlaceCandidates(title)) {
    const result = await geocode(candidate, { kind: 'authority' });
    if (!result?.ok || !validCoordinates(result)) continue;
    const type = String(result.type || result.addresstype || '').toLowerCase();
    if (type !== 'country') continue;
    const entry = countryFromGeocodeResult(result, index);
    if (entry && validCoordinates(entry)) return { entry, result, candidate };
  }
  return null;
}

async function chooseCountryWithAi({ index, research, cacheKey, title, date, text, urls, candidates }) {
  if (!research?.decide) return null;
  const names = candidates.slice(0, 8).map((item) => item.entry.name);
  const options = [...new Set([...names, 'No single country'])].slice(0, 12);
  if (options.length < 2) return null;
  const state = {
    title,
    date: date || null,
    excerpts: String(text || '').slice(0, 5000),
    sources: (urls || []).slice(0, 6),
  };
  const criteria = Object.fromEntries(
    options.map((option) => [
      option,
      option === 'No single country'
        ? 'The sources name several countries without a single identifiable place.'
        : `The sources identify ${option} as the place of the event or entity.`,
    ]),
  );
  const decision = await research.decide(`${cacheKey}:ai`, {
    state,
    question:
      'Which single country do the sources identify as the place of the reported event or entity? Choose No single country when several countries are named without one primary place.',
    options,
    criteria,
  });
  if (!decision?.ok) return { ok: false, transient: decision?.transient, reason: decision?.reason || 'analyse IA sans réponse' };
  if (decision.choice === 'No single country') {
    return { ok: false, reason: `analyse IA : aucun pays unique (${names.slice(0, 4).join(', ')})`, decision };
  }
  const entry = candidates.find((item) => item.entry.name === decision.choice)?.entry || null;
  if (!entry || !validCoordinates(entry)) {
    return { ok: false, reason: `analyse IA : choix hors index (${decision.choice})`, decision };
  }
  if (Number(decision.confidence) < 0.55) {
    return {
      ok: false,
      reason: `analyse IA : confiance trop faible (${Math.round(Number(decision.confidence) * 100)} %)`,
      decision,
    };
  }
  const citation = decision.citations?.find((item) => item.url) || null;
  return {
    ok: true,
    resolution: placeResolution({
      entry,
      kind: 'ai-analysis',
      query: title,
      url: citation?.url || null,
      source: citation?.title || citation?.url || RESEARCH_AI_LABEL,
      geocoder: RESEARCH_AI_LABEL,
      matched: `${decision.choice} (confiance ${Math.round(Number(decision.confidence) * 100)} %)`,
      precision: 'pays choisi par analyse IA sur les sources consultées',
    }),
    decision,
  };
}

/**
 * Résout un lieu depuis le contenu d'une page officielle et/ou des résultats
 * de recherche web. Un seul pays est retenu directement ; plusieurs pays
 * passent par l'analyse IA ; sans lieu fiable la fiche reste bloquée.
 */
export async function resolvePlaceFromEvidence({
  title,
  date = '',
  url = null,
  summary = '',
  text = '',
  results = [],
  index,
  geocode = null,
  research = null,
  cacheKey = '',
  geocoderLabel = 'OMS (contenu de l’avis) + Natural Earth',
}) {
  const query = String(title || '').trim();
  const best = bestResultFor({ results, title: query, date, url });
  const sourceUrl = url || best?.url || null;
  const searchText = (results || [])
    .map((item) => `${item.title || ''}\n${item.text || ''}`)
    .join('\n');
  const allText = [summary, text, searchText].filter(Boolean).join('\n');

  for (const heading of evidenceHeadings([summary, text, searchText].join('\n'))) {
    const entry = countryFromHeading(heading, index);
    if (entry) {
      return placeResolution({
        entry,
        kind: 'web-search',
        query,
        url: sourceUrl,
        source: sourceUrl || geocoderLabel,
        geocoder: geocoderLabel,
        matched: heading,
        precision: 'pays lu dans le titre ou le résumé de la page consultée',
      });
    }
  }

  const scopes = [];
  if (summary) scopes.push({ label: 'résumé de la source', value: summary });
  if (text) scopes.push({ label: 'contenu de la source', value: String(text).slice(0, 3500) });
  (results || []).forEach((item, index) => {
    scopes.push({
      label: `résultat de recherche ${index + 1}`,
      value: `${item.title || ''}\n${item.text || ''}`.slice(0, 3000),
    });
  });

  for (const scope of scopes) {
    const mentions = countryMentions(scope.value, index);
    if (mentions.length === 1) {
      return placeResolution({
        entry: mentions[0].entry,
        kind: 'web-search',
        query,
        url: sourceUrl,
        source: sourceUrl || geocoderLabel,
        geocoder: geocoderLabel,
        matched: `${mentions[0].entry.name} (${scope.label})`,
        precision: `pays lu dans le ${scope.label} consulté`,
      });
    }
    if (mentions.length > 1) {
      const ai = await chooseCountryWithAi({
        index,
        research,
        cacheKey,
        title: query,
        date,
        text: `${scope.value}\n${allText}`,
        urls: [sourceUrl, ...(results || []).map((item) => item.url)].filter(Boolean),
        candidates: mentions,
      });
      if (ai?.ok) return ai.resolution;
      const names = mentions.slice(0, 5).map((item) => item.entry.name);
      return {
        ok: false,
        reason: `plusieurs pays cités sans lieu unique (${names.join(', ')})`,
      };
    }
  }

  if (typeof geocode === 'function') {
    const candidates = extractPlaceCandidates(query);
    for (const candidate of candidates) {
      const hit = await geocode(candidate, { kind: 'place' });
      if (hit?.ok && validCoordinates(hit)) {
        return {
          ok: true,
          place: {
            lat: Number(hit.lat),
            lon: Number(hit.lon),
            name: hit.name || hit.label || candidate,
            label: hit.label || hit.name || candidate,
            iso2: null,
            iso3: null,
          },
          basis: 'point-derive',
          method: 'lieu identifié par recherche Internet',
          proof: {
            kind: 'web-search',
            text: query,
            query,
            url: sourceUrl,
            source: sourceUrl || geocoderLabel,
            geocoder: hit.geocoder || GEOCODER_NAME,
            matched: hit.matched || hit.label || hit.name || candidate,
            precision: 'nom de lieu géocodé après consultation de la source',
          },
        };
      }
    }
  }

  return {
    ok: false,
    reason: results?.length
      ? `aucun pays identifiable dans les ${results.length} résultats consultés`
      : 'aucun pays identifiable dans la source consultée',
  };
}

function legacyWhoResolutionKey(row) {
  return `who:${normalizeName(row?.Title || '')}|${String(row?.PublicationDate || '').slice(0, 10)}`;
}

function whoResolutionKey(row) {
  const base = legacyWhoResolutionKey(row);
  const slug = String(row?.ItemDefaultUrl || row?.UrlName || '').replace(/^\/+/, '').trim();
  return slug ? `${base}|${slug}` : base;
}

/* ---------- recherche ciblée et lieux lus dans une page OMS (étape 4) ---------- */

function excerptAround(raw, start, end, radius = 130) {
  const text = String(raw ?? '');
  const from = Math.max(0, start - radius);
  const to = Math.min(text.length, Math.max(end + radius, start + radius * 2));
  let out = text.slice(from, to).replace(/\s+/g, ' ').trim();
  if (from > 0) out = `… ${out}`;
  if (to < text.length) out = `${out} …`;
  return out.slice(0, 300);
}

function bodyPlaceCandidates(raw) {
  const text = String(raw ?? '');
  const out = [];
  const patterns = [
    /\b(?:held|meeting|consultation|conference|workshop|seminar|symposium)\b[^.]{0,120}?\bin\s+([A-Z][\p{L}.'-]+(?:\s+[A-Z][\p{L}.'-]+){0,3})/gu,
    /\b(?:was\s+)?held\s+in\s+([A-Z][\p{L}.'-]+(?:\s+[A-Z][\p{L}.'-]+){0,3})/gu,
  ];
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      const candidate = cleanCandidate(match[1]);
      if (!candidate || /^\d/.test(candidate)) continue;
      if (out.some((item) => normalizeName(item.candidate) === normalizeName(candidate))) continue;
      out.push({
        candidate,
        excerpt: excerptAround(text, match.index || 0, (match.index || 0) + match[0].length, 120),
      });
    }
  }
  return out;
}

function searchTokens(value) {
  const stop = new Set([
    'the', 'and', 'for', 'with', 'from', 'that', 'this', 'into', 'over', 'under',
    'about', 'update', 'report', 'reported', 'disease', 'outbreak', 'health',
    'world', 'who', 'are', 'was', 'were', 'has', 'have', 'had', 'its', 'their',
    'not', 'but', 'you', 'all', 'new', 'more', 'into', 'among', 'across',
  ]);
  return normalizeName(value)
    .split(' ')
    .filter((token) => token.length >= 3 && !/^\d+$/.test(token) && !stop.has(token));
}

function tokenMatches(left, right) {
  if (left === right) return true;
  const min = Math.min(left.length, right.length);
  return min >= 4 && (left.startsWith(right) || right.startsWith(left));
}

function shouldSearchUnresolvedPage({ title, pageContent }) {
  const text = String(title || '');
  const locative = /\b(?:in|from|of|across|among|affecting)\s+[\p{Lu}]/u.test(text);
  const statement = /\bstatement\b/i.test(text) && /\bWHO\b/i.test(text);
  const emptyBody = !String(pageContent?.body || '').trim();
  return locative || statement || emptyBody;
}

function whoLiveOfficialUrl(value) {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    if (url.pathname.includes('/api/')) return false;
    return host === 'who.int' || host.endsWith('.who.int');
  } catch {
    return false;
  }
}

function resolveWhoFromOfficialSearch({ title, query, results, index, provider }) {
  const list = Array.isArray(results) ? results : [];
  const live = list.filter((result) => whoLiveOfficialUrl(result?.url));
  const rowTokens = searchTokens(title);
  const eligible = [];
  for (const result of live) {
    const rawText = String(result.text || '').slice(0, 3500);
    if (/^\s*\{/.test(rawText.trim())) continue;
    const text = `${result.title || ''}\n${rawText}`;
    const citations = countryCitations(text, index);
    if (!citations.length || citations.length > 6) continue;
    const resultTokens = searchTokens(text);
    const overlap = rowTokens.filter((token) => resultTokens.some((word) => tokenMatches(token, word))).length;
    if (overlap < 2) continue;
    eligible.push({ result, text, citations });
  }
  if (!eligible.length) {
    return {
      ok: false,
      reason: `aucune preuve de pays dans les résultats officiels OMS (${live.length} pages OMS sur ${list.length} résultats)`,
    };
  }
  const chosen = eligible[0];
  const items = chosen.citations.map(({ entry, excerpt }) => ({
    entry,
    proof: {
      kind: 'web-search',
      text: title,
      title,
      query,
      url: chosen.result.url,
      source: chosen.result.url,
      geocoder: provider || RESEARCH_WEB_LABEL,
      matched: `${entry.name} — ${snippet(excerpt, 200)}`,
      precision: `pays lu dans un résultat officiel OMS (${chosen.result.title || chosen.result.url}) retrouvé par recherche Internet`,
      excerpt: snippet(excerpt, 240),
      country: entry.name,
      resultTitle: chosen.result.title || '',
    },
  }));
  const resolution = multiPlaceResolution(items, {
    method:
      items.length > 1
        ? 'pays cités dans un résultat officiel OMS retrouvé par recherche Internet (un point par pays)'
        : 'pays lu dans un résultat officiel OMS retrouvé par recherche Internet',
    basis: 'pays-derive',
  });
  resolution.policy = STEP4_POLICY;
  resolution.searchQuery = query;
  return resolution;
}

async function resolveWhoRow(row, index, { geocode, research, zones = null }) {
  const title = String(row?.Title || '');
  const date = String(row?.PublicationDate || '').slice(0, 10);
  const url = whoPageUrl(row);
  const summary = stripHtml(row?.Summary || '');
  const overview = stripHtml(row?.Overview || '');
  const cacheKey = whoResolutionKey(row);
  const legacyKey = legacyWhoResolutionKey(row);
  const cached =
    research?.getResolution?.(cacheKey) ||
    (legacyKey !== cacheKey ? research?.getResolution?.(legacyKey) : null);
  // Étape 5 : une fiche bloquée à l'étape 4 est relue une dernière fois sur
  // la page officielle. Les succès restent en cache ; seuls les échecs de
  // l'étape 4 sont réévalués, puis figés avec la politique de l'étape 5.
  if (cached && (cached.policy === STEP5_POLICY || cached.ok)) return cached;

  if (summary) {
    const mentions = countryMentions(summary, index);
    if (mentions.length === 1) {
      const resolution = placeResolution({
        entry: mentions[0].entry,
        kind: 'web-search',
        query: title,
        url,
        source: url || 'who.int/api/emergencies/diseaseoutbreaknews',
        geocoder: 'OMS (résumé de l’avis) + Natural Earth',
        matched: `${mentions[0].entry.name} — ${snippet(summary, 160)}`,
        precision: 'pays lu dans le résumé de l’avis OMS',
      });
      return research?.setResolution ? research.setResolution(cacheKey, resolution) : resolution;
    }
  }
  if (!summary && overview) {
    const mentions = countryMentions(overview.slice(0, 2200), index);
    if (mentions.length === 1) {
      const resolution = placeResolution({
        entry: mentions[0].entry,
        kind: 'web-search',
        query: title,
        url,
        source: url || 'who.int/api/emergencies/diseaseoutbreaknews',
        geocoder: 'OMS (contenu de l’avis) + Natural Earth',
        matched: `${mentions[0].entry.name} — ${snippet(overview, 160)}`,
        precision: 'pays lu dans le contenu de l’avis OMS',
      });
      return research?.setResolution ? research.setResolution(cacheKey, resolution) : resolution;
    }
  }

  let pageSeen = false;
  let pageHeadings = [];
  let pageContent = { pageHeadings: [], headings: [], body: '' };
  if (research?.fetchOfficialText && url) {
    try {
      const html = await research.fetchOfficialText(url);
      if (html) {
        pageSeen = true;
        pageContent = whoPageContent(html);
        const headings = pageContent.pageHeadings;
        pageHeadings = headings;
        for (const heading of headings) {
          const entry = countryFromHeading(heading, index);
          if (!entry) continue;
          const resolution = placeResolution({
            entry,
            kind: 'web-search',
            query: title,
            url,
            source: url,
            geocoder: 'OMS (page de l’avis) + Natural Earth',
            matched: heading,
            precision: 'pays lu dans le titre de la page OMS',
          });
          resolution.method = 'pays lu dans le titre de la page OMS';
          return research?.setResolution ? research.setResolution(cacheKey, resolution) : resolution;
        }
      }
    } catch {
      /* page indisponible ou illisible : la recherche web reste le secours */
    }
  }
  if (pageSeen) {
    const pageText = [
      title,
      pageContent.pageHeadings.join('\n'),
      pageContent.headings.join('\n'),
      pageContent.body,
      overview,
      summary,
    ]
      .filter(Boolean)
      .join('\n');
    const citations = countryCitations(pageText, index);
    if (citations.length) {
      const items = citations.map(({ entry, excerpt }) => ({
        entry,
        proof: whoCitationProof({
          title,
          url,
          entry,
          excerpt,
          sourceLabel: 'page OMS lue directement',
        }),
      }));
      const resolution = multiPlaceResolution(items, {
        method:
          items.length > 1
            ? 'pays cités dans la page OMS (un point par pays)'
            : 'pays cité dans la page OMS',
        basis: 'pays-derive',
      });
      return research?.setResolution ? research.setResolution(cacheKey, resolution) : resolution;
    }
    const geocoded = await countryFromTitleGeocode(title, index, geocode);
    if (geocoded) {
      const proof = whoCitationProof({
        title,
        url,
        entry: geocoded.entry,
        excerpt: title,
        sourceLabel: 'titre de la page OMS (géocodage pays)',
      });
      proof.geocoder = geocoded.result.geocoder || proof.geocoder;
      proof.matched = `${geocoded.entry.name} — ${
        geocoded.result.matched || geocoded.result.label || geocoded.candidate
      }`;
      const resolution = multiPlaceResolution(
        [{ entry: geocoded.entry, proof }],
        { method: 'pays résolu par géocodage du titre de la page OMS', basis: 'pays-derive' },
      );
      return research?.setResolution ? research.setResolution(cacheKey, resolution) : resolution;
    }
    if (zones) {
      const pageBody = [pageContent.body, overview, summary].filter(Boolean).join('\n');
      const zoneRequest = zoneRequestFromPage({
        title,
        pageHeadings: pageContent.pageHeadings,
        headings: pageContent.headings,
        text: pageBody,
      });
      if (zoneRequest?.kind === 'multi') {
        const failure = {
          ok: false,
          policy: STEP5_POLICY,
          reason: `multi-pays sans zone géographique unique (${snippet(zoneRequest.label || title, 100)} ; pays non nommés dans la page officielle relue) — aucun point de pays ni de zone inventé`,
        };
        return research?.setResolution ? research.setResolution(cacheKey, failure) : failure;
      }
      if (zoneRequest) {
        const zone = resolveZonePoint({ request: zoneRequest, zones, title, url });
        if (zone.ok) {
          zone.policy = STEP5_POLICY;
          return research?.setResolution ? research.setResolution(cacheKey, zone) : zone;
        }
        const failure = { ok: false, policy: STEP5_POLICY, reason: zone.reason };
        return research?.setResolution ? research.setResolution(cacheKey, failure) : failure;
      }
      if (typeof geocode === 'function') {
        for (const item of bodyPlaceCandidates(pageBody)) {
          const hit = await geocode(item.candidate, { kind: 'place' });
          if (!hit?.ok || !validCoordinates(hit)) continue;
          const place = {
            lat: Number(hit.lat),
            lon: Number(hit.lon),
            name: hit.name || hit.label || item.candidate,
            label: hit.label || hit.name || item.candidate,
            iso2: null,
            iso3: null,
          };
          const resolution = {
            ok: true,
            place,
            basis: 'point-derive',
            method: 'ville ou lieu de la réunion lu dans la page OMS (pas un pays)',
            proof: {
              kind: 'lieu',
              text: title,
              query: title,
              url,
              source: url || 'who.int',
              geocoder: hit.geocoder || GEOCODER_NAME,
              matched: `${place.name} — ${snippet(item.excerpt, 180)}`,
              precision: 'ville ou lieu de la réunion lu dans la page OMS et géocodé, pas un pays',
              excerpt: snippet(item.excerpt, 240),
            },
            policy: STEP5_POLICY,
          };
          return research?.setResolution ? research.setResolution(cacheKey, resolution) : resolution;
        }
      }
      if (research?.search && shouldSearchUnresolvedPage({ title, pageContent })) {
        const slugDate = String(url || '').match(/\/(\d{4})_(\d{2})_(\d{2})/);
        const queryDate = slugDate ? `${slugDate[1]}-${slugDate[2]}-${slugDate[3]}` : date;
        const query = `WHO "${title}" ${queryDate}`.trim();
        let found = null;
        try {
          found = await research.search(cacheKey, {
            query,
            objective: `Find the official WHO page or document for "${title}" (${queryDate}) and identify the country or countries named in it.`,
            searchQueries: [query, `site:who.int "${title}" ${queryDate}`],
          });
        } catch (error) {
          found = { ok: false, reason: String(error?.message || error) };
        }
        if (found?.ok) {
          const searched = resolveWhoFromOfficialSearch({
            title,
            query,
            results: found.results || [],
            index,
            provider: found.provider || RESEARCH_WEB_LABEL,
          });
          if (searched.ok) {
            searched.policy = STEP5_POLICY;
            searched.searchQuery = query;
            return research?.setResolution ? research.setResolution(cacheKey, searched) : searched;
          }
          const failure = { ok: false, policy: STEP5_POLICY, reason: searched.reason };
          return research?.setResolution ? research.setResolution(cacheKey, failure) : failure;
        }
        if (found?.transient) {
          return { ok: false, reason: found.reason || 'recherche indisponible', transient: true };
        }
        const failure = {
          ok: false,
          policy: STEP5_POLICY,
          reason: found?.reason || 'recherche Internet indisponible',
        };
        return research?.setResolution ? research.setResolution(cacheKey, failure) : failure;
      }
    }
    const region = whoRegionLabel({
      title,
      pageHeadings: pageContent.pageHeadings,
      headings: pageContent.headings,
      text: pageText,
    });
    const failure = {
      ok: false,
      policy: STEP5_POLICY,
      reason: region
        ? `région sans pays nommé (${snippet(region, 140)}) — page officielle OMS relue`
        : `aucun pays résolu dans la page OMS relue (${snippet(title, 80)}) — aucun pays, lieu ou zone nommé`,
    };
    return research?.setResolution ? research.setResolution(cacheKey, failure) : failure;
  }

  let results = [];
  let provider = null;
  if (research?.search) {
    const query = `site:who.int/emergencies/disease-outbreak-news "${title}" ${date}`.trim();
    const found = await research.search(cacheKey, {
      query,
      objective: `Find the exact WHO Disease Outbreak News page for the title "${title}" published ${date}; identify the country or city named in the page.`,
      searchQueries: [query, `WHO Disease Outbreak News "${title}" ${date}`],
    });
    if (!found?.ok) {
      const failure = { ok: false, reason: found?.reason || 'recherche indisponible', transient: true };
      return failure;
    }
    results = found.results || [];
    provider = found.provider || null;
  }

  const resolved = await resolvePlaceFromEvidence({
    title,
    date,
    url,
    summary,
    text: overview,
    results,
    index,
    geocode,
    research,
    cacheKey,
    geocoderLabel: provider || 'OMS (page de l’avis) + Natural Earth',
  });
  if (resolved.ok) {
    resolved.proof.geocoder = resolved.proof.geocoder || provider || RESEARCH_WEB_LABEL;
    if (!resolved.proof.url && results[0]?.url) resolved.proof.url = results[0].url;
    if (!resolved.proof.source) resolved.proof.source = resolved.proof.url || url || provider || 'who.int';
    if (resolved.proof.kind === 'web-search' && results.length) {
      resolved.proof.query = `site:who.int/emergencies/disease-outbreak-news "${title}" ${date}`.trim();
      resolved.proof.source = resolved.proof.source || results[0].url;
    }
    return research?.setResolution ? research.setResolution(cacheKey, resolved) : resolved;
  }
  if (resolved.transient) return resolved;
  const failure = {
    ok: false,
    reason: resolved.reason || 'recherche Internet sans lieu fiable',
  };
  return research?.setResolution ? research.setResolution(cacheKey, failure) : failure;
}

function euResolutionKey(prefix, regimeKey) {
  return `eu:${prefix}:${normalizeName(regimeKey || '')}`;
}

/**
 * Lit le pays cible dans le titre d'un règlement officiel : uniquement après
 * une formule de cible (« in view of the situation in X », « in view of X's
 * destabilizing activities »). Une annexe ou une liste d'entités n'est jamais
 * prise pour le lieu du programme.
 */
export function targetCountryFromOfficialTitle(text, index) {
  const value = String(text ?? '').replace(/\s+/g, ' ');
  const found = new Map();
  for (const match of value.matchAll(/\bin view of ([\s\S]{0,180}?)(?=,|;|\.\s|\.$|$)/gi)) {
    const mentions = countryMentions(match[1], index);
    if (mentions.length > 1) {
      return {
        ok: false,
        reason: `plusieurs pays cibles dans le titre officiel (${mentions
          .slice(0, 4)
          .map((item) => item.entry.name)
          .join(', ')})`,
      };
    }
    if (mentions.length === 1) {
      const entry = mentions[0].entry;
      const key = entry.iso3 || entry.iso2 || entry.name;
      if (!found.has(key)) found.set(key, { entry, phrase: match[0].trim() });
    }
  }
  if (found.size > 1) {
    return {
      ok: false,
      reason: `plusieurs pays cibles dans le titre officiel (${[...found.values()]
        .map((item) => item.entry.name)
        .join(', ')})`,
    };
  }
  const only = [...found.values()][0];
  return only ? { ok: true, entry: only.entry, phrase: only.phrase } : { ok: false, reason: null };
}

function decodeXmlEntities(value) {
  return String(value ?? '')
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&amp;/g, '&')
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function xmlAttributes(text) {
  return Object.fromEntries(
    [...String(text ?? '').matchAll(/([A-Za-z][A-Za-z0-9:_-]*)="([^"]*)"/g)].map((match) => [
      match[1],
      decodeXmlEntities(match[2]),
    ]),
  );
}

/**
 * Lit le registre officiel UE (XML consolidé) : adresses et nationalités
 * publiées par la source, sans table de pays. Le pays est résolu par son
 * code ISO ou son nom dans l'index Natural Earth.
 */
export function parseEuOfficialList(xml) {
  const entities = new Map();
  const docs = new Map();
  for (const chunk of String(xml ?? '').split('<sanctionEntity ').slice(1)) {
    const id = chunk.match(/euReferenceNumber="([^"]+)"/)?.[1];
    if (!id) continue;
    const regulation = chunk.match(/<regulation\b([^>]*)>([\s\S]*?)<\/regulation>/);
    const regAttrs = regulation ? xmlAttributes(regulation[1]) : {};
    const publicationUrl = regulation
      ? decodeXmlEntities(regulation[2].match(/<publicationUrl>([\s\S]*?)<\/publicationUrl>/)?.[1] || '').trim()
      : '';
    const regimeKey = regAttrs.programme ? `${regAttrs.programme} · ${regAttrs.numberTitle || ''}`.trim() : '';
    if (regimeKey && publicationUrl && !docs.has(regimeKey)) docs.set(regimeKey, publicationUrl);
    const address = [...chunk.matchAll(/<address\b([^>]*)\/?>/g)].map((match) => xmlAttributes(match[1]));
    const citizenship = [...chunk.matchAll(/<citizenship\b([^>]*)\/?>/g)].map((match) => xmlAttributes(match[1]));
    const birthdate = [...chunk.matchAll(/<birthdate\b([^>]*)\/?>/g)].map((match) => xmlAttributes(match[1]));
    const contactInfo = [...chunk.matchAll(/<contactInfo\b([^>]*)\/?>/g)].map((match) => xmlAttributes(match[1]));
    const remarks = [...chunk.matchAll(/<remark>([\s\S]*?)<\/remark>/g)]
      .map((match) => decodeXmlEntities(match[1]).replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    entities.set(id, {
      address,
      citizenship,
      birthdate,
      contactInfo,
      remarks,
      regimeKey,
      publicationUrl,
      programme: regAttrs.programme || '',
      numberTitle: regAttrs.numberTitle || '',
      organisationType: regAttrs.organisationType || '',
    });
  }
  return { entities, docs };
}

function officialCountryFromTag(tag, index) {
  const code = cleanCode(tag?.countryIso2Code || '');
  if (code && code !== '00') {
    const entry = index.countryByCode(code);
    if (entry && validCoordinates(entry)) return { entry, matched: tag.countryDescription || code };
  }
  const description = String(tag?.countryDescription || '').trim();
  if (!description || /^unknown$/i.test(description)) return null;
  let hit = index.matchText(description, { allowIso2: false, allowIso3: true });
  if (hit?.entry && validCoordinates(hit.entry)) return { entry: hit.entry, matched: description };
  const parts = description.split(',').map((part) => part.trim()).filter(Boolean);
  if (parts.length > 1) {
    const rotated = `${parts.slice(1).join(' ')} ${parts[0]}`.trim();
    hit = index.matchText(rotated, { allowIso2: false, allowIso3: true });
    if (hit?.entry && validCoordinates(hit.entry)) return { entry: hit.entry, matched: description };
  }
  return null;
}

function officialTagDetail(tag, field) {
  const parts =
    field === 'lieu de naissance'
      ? [tag?.city, tag?.place, tag?.region, tag?.zipCode]
      : [tag?.street, tag?.city, tag?.place, tag?.region, tag?.zipCode];
  return parts
    .map((value) => String(value ?? '').trim())
    .filter((value) => value && value !== '-')
    .join(', ');
}

async function officialPlaceFromTags(tags, index, field, { geocode } = {}) {
  const resolved = new Map();
  for (const tag of tags || []) {
    let hit = officialCountryFromTag(tag, index);
    let matchedOverride = null;
    let geocodedVia = null;
    const detail = officialTagDetail(tag, field);
    if (!hit && detail) {
      const candidates = [tag?.city, tag?.place, tag?.region, detail]
        .map((value) => String(value ?? '').trim())
        .filter((value, position, list) => value && value !== '-' && list.indexOf(value) === position);
      for (const candidate of candidates) {
        const byIndex = index.matchText(candidate, { allowIso2: false, allowIso3: true });
        if (
          byIndex?.entry &&
          validCoordinates(byIndex.entry) &&
          !TITLE_GENERIC.has(normalizeName(byIndex.matched))
        ) {
          hit = { entry: byIndex.entry, matched: byIndex.matched };
          matchedOverride = candidate;
          break;
        }
        if (typeof geocode === 'function') {
          const result = await geocode(candidate, { kind: 'place' });
          if (result?.ok && validCoordinates(result)) {
            const entry = countryFromGeocodeResult(result, index);
            if (entry && validCoordinates(entry)) {
              hit = { entry, matched: result.name || result.label || candidate };
              matchedOverride = candidate;
              geocodedVia = result.geocoder || GEOCODER_NAME;
              break;
            }
          }
        }
      }
    }
    if (!hit) continue;
    const key = hit.entry.iso3 || hit.entry.iso2 || hit.entry.name;
    const item = resolved.get(key) || {
      entry: hit.entry,
      fields: [],
      matches: [],
      details: [],
      geocoders: [],
    };
    if (!item.fields.includes(field)) item.fields.push(field);
    const raw = String(matchedOverride || hit.matched || '').trim();
    if (raw && !item.matches.includes(raw)) item.matches.push(raw);
    if (detail && !item.details.includes(detail)) item.details.push(detail);
    if (geocodedVia && !item.geocoders.includes(geocodedVia)) item.geocoders.push(geocodedVia);
    resolved.set(key, item);
  }
  return [...resolved.values()];
}

function countryFromRemarkPhrase(phrase, index) {
  const clean = String(phrase || '').replace(/\s+/g, ' ').replace(/[.;,]+$/g, '').trim();
  if (!clean) return null;
  const mentions = countryMentions(clean, index);
  if (mentions.length === 1 && validCoordinates(mentions[0].entry)) {
    return { entry: mentions[0].entry, matched: clean };
  }
  if (mentions.length > 1) return null;
  const hit = index.matchText(clean, { allowIso2: false, allowIso3: true });
  if (hit?.entry && validCoordinates(hit.entry) && !TITLE_GENERIC.has(normalizeName(hit.matched))) {
    return { entry: hit.entry, matched: clean };
  }
  return null;
}

/**
 * Lit uniquement les lieux explicitement publiés dans les remarques du
 * registre officiel UE (lieu d'enregistrement, lieu d'activité principal,
 * siège déclaré, formule « X-based »). Une zone d'opérations ou une simple
 * liste de pays n'est pas prise pour un siège.
 */
function officialRemarkPlaces(meta, index) {
  const resolved = new Map();
  const seenRemarks = new Set();
  const patterns = [
    {
      field: 'lieu d’enregistrement',
      regex: /Place of registration\s*:\s*(.+?)(?=\s*(?:Date of registration|Principal place of business|Other information|Associated individuals|UNLI|$))/gi,
    },
    {
      field: 'lieu d’enregistrement',
      regex: /Principal place of business\s*:\s*(.+?)(?=\s*(?:Date of registration|Place of registration|Other information|Associated individuals|UNLI|$))/gi,
    },
    {
      field: 'adresse (remarque)',
      regex: /Address\s*:\s*(.+?)(?=\s*(?:Listed on|Other information|Nationality|Passport|$))/gi,
    },
    {
      field: 'lieu publié (basée à)',
      regex: /\b([A-Z][A-Za-zÀ-ÿ' -]{2,40})-based\b/g,
    },
    {
      field: 'lieu publié (basée à)',
      regex: /\b(?:based|located|headquartered|registered|domiciled|incorporated)\s+in\s+([^.;]+)/gi,
    },
  ];
  for (const remark of meta?.remarks || []) {
    const text = String(remark || '').trim();
    if (!text || seenRemarks.has(text)) continue;
    seenRemarks.add(text);
    for (const { field, regex } of patterns) {
      for (const match of text.matchAll(regex)) {
        const phrase = String(match[1] || '').replace(/\s+/g, ' ').trim();
        const hit = countryFromRemarkPhrase(phrase, index);
        if (!hit) continue;
        const key = hit.entry.iso3 || hit.entry.iso2 || hit.entry.name;
        const item = resolved.get(key) || {
          entry: hit.entry,
          fields: [],
          matches: [],
          details: [],
          geocoders: [],
        };
        if (!item.fields.includes(field)) item.fields.push(field);
        if (hit.matched && !item.matches.includes(hit.matched)) item.matches.push(hit.matched);
        if (!item.details.includes(phrase)) item.details.push(phrase);
        resolved.set(key, item);
      }
    }
  }
  return [...resolved.values()];
}

/**
 * Tous les pays réellement publiés par une entité du registre UE : adresses,
 * nationalités, lieux de naissance et lieux explicitement publiés dans les
 * remarques, sans siège forcé ni pays unique exigé.
 */
async function officialEntityPlaces(meta, index, { geocode } = {}) {
  const merged = new Map();
  const add = (item) => {
    const key = item.entry.iso3 || item.entry.iso2 || item.entry.name;
    const current = merged.get(key) || {
      entry: item.entry,
      fields: [],
      matches: [],
      details: [],
      geocoders: [],
    };
    for (const value of item.fields || []) if (!current.fields.includes(value)) current.fields.push(value);
    for (const value of item.matches || []) if (!current.matches.includes(value)) current.matches.push(value);
    for (const value of item.details || []) if (!current.details.includes(value)) current.details.push(value);
    for (const value of item.geocoders || []) if (!current.geocoders.includes(value)) current.geocoders.push(value);
    merged.set(key, current);
  };
  for (const [field, tags] of [
    ['adresse', meta?.address],
    ['nationalité', meta?.citizenship],
    ['lieu de naissance', meta?.birthdate],
  ]) {
    for (const item of await officialPlaceFromTags(tags, index, field, { geocode })) add(item);
  }
  for (const item of officialRemarkPlaces(meta, index)) add(item);
  if (!merged.size) return { ok: false, reason: null };
  return { ok: true, places: [...merged.values()] };
}

async function resolveEuProgramme(regimeKey, index, { geocode, research, official, sourceUrl }) {
  const text = String(regimeKey || '').trim();
  const prefix = (text.split('·')[0] || '').trim();
  const cacheKey = euResolutionKey('programme', text);
  const cached = research?.getResolution?.(cacheKey);
  if (cached) return cached;
  if (!research) return { ok: false, reason: 'client de recherche absent' };

  if (official?.docs && typeof research.fetchOfficialText === 'function') {
    const docUrl = official.docs.get(text) || null;
    if (!docUrl) {
      const failure = {
        ok: false,
        reason: `programme « ${text} » : aucun règlement officiel publié dans le registre UE`,
      };
      return research.setResolution ? research.setResolution(cacheKey, failure) : failure;
    }
    const fromUrl = docUrl.match(/CELEX:(\w+)/i)?.[1] || null;
    const numberMatch = text.match(/(\d{4})\/(\d+)|(\d+)\/(\d{4})/);
    const year = numberMatch?.[1] || numberMatch?.[4] || '';
    const num = numberMatch?.[2] || numberMatch?.[3] || '';
    const celexList = [
      ...new Set(
        [
          fromUrl,
          year && num ? `3${year}R${String(num).padStart(4, '0')}` : null,
          year && num ? `3${year}D${String(num).padStart(4, '0')}` : null,
        ].filter(Boolean),
      ),
    ];
    let lastError = null;
    for (const celex of celexList) {
      const rdfUrl = `https://publications.europa.eu/resource/celex/${celex}`;
      try {
        const rdf = await research.fetchOfficialText(rdfUrl);
        const titles = [
          ...new Set(
            [...String(rdf).matchAll(
              /<(?:[A-Za-z0-9_.-]+:)?(?:work_)?title(?:\s[^>]*)?>([\s\S]*?)<\/(?:[A-Za-z0-9_.-]+:)?(?:work_)?title>/gi,
            )]
              .map((match) => decodeXmlEntities(match[1]).replace(/\s+/g, ' ').trim())
              .filter(Boolean),
          ),
        ];
        const officialText = titles.join(' ').slice(0, 1200);
        if (!officialText) continue;
        const target = targetCountryFromOfficialTitle(officialText, index);
        if (target?.ok && target.entry && validCoordinates(target.entry)) {
          const resolution = placeResolution({
            entry: target.entry,
            kind: 'web-search',
            query: text,
            url: rdfUrl,
            source: rdfUrl,
            geocoder: 'Publications Office UE (notice CELEX)',
            matched: `${target.entry.name} — ${snippet(target.phrase, 180)}`,
            precision: `pays cible lu dans le titre du règlement officiel CELEX (programme ${prefix || 'sans code'})`,
          });
          resolution.method = 'pays cible du programme (titre officiel CELEX)';
          resolution.proof.query = `CELEX ${celex}`;
          return research.setResolution ? research.setResolution(cacheKey, resolution) : resolution;
        }
        if (target?.reason) {
          const failure = { ok: false, reason: `programme « ${text} » : ${target.reason}` };
          return research.setResolution ? research.setResolution(cacheKey, failure) : failure;
        }
        const failure = {
          ok: false,
          reason: `programme « ${text} » : titre officiel CELEX sans pays cible identifiable (${snippet(officialText, 140)})`,
        };
        return research.setResolution ? research.setResolution(cacheKey, failure) : failure;
      } catch (error) {
        lastError = error;
        if (Number(error?.status) === 404) continue;
        if (Number(error?.status) === 200) continue;
        if (!Number(error?.status) || Number(error?.status) >= 500) {
          return {
            ok: false,
            reason: `programme « ${text} » : notice CELEX illisible (${String(error?.message || error).slice(0, 120)})`,
            transient: true,
          };
        }
      }
    }
    const failure = {
      ok: false,
      reason: `programme « ${text} » : titre officiel introuvable dans les notices CELEX${lastError ? ` (${String(lastError?.message || lastError).slice(0, 90)})` : ''}`,
    };
    return research.setResolution ? research.setResolution(cacheKey, failure) : failure;
  }

  if (!research?.search) return { ok: false, reason: 'client de recherche absent' };
  const numbers = text.match(/\d{4}\/\d+|\d+\/\d{4}/g) || [];
  const ref = numbers[0] || text;
  const queries = [
    `${prefix} ${ref} EU sanctions regulation`,
    `site:eur-lex.europa.eu ${ref}`,
  ];
  const found = await research.search(cacheKey, {
    query: `${text} EU sanctions official programme country`,
    objective: `Find the official EUR-Lex legal act for the sanctions regime "${text}" and identify the country targeted by the programme if its title names one.`,
    searchQueries: queries,
  });
  if (!found?.ok) return { ok: false, reason: found?.reason || 'recherche indisponible', transient: true };
  const allResults = found.results || [];
  const officialResults = allResults.filter((item) => {
    try {
      const host = new URL(item.url).hostname.toLowerCase();
      return host === 'eur-lex.europa.eu';
    } catch {
      return false;
    }
  });
  const top = officialResults[0] || null;
  if (!top) {
    const failure = {
      ok: false,
      reason: `programme « ${text} » : aucun règlement officiel EUR-Lex trouvé dans les ${allResults.length} résultats consultés`,
    };
    return research.setResolution ? research.setResolution(cacheKey, failure) : failure;
  }
  const officialText = `${top.title || ''}\n${String(top.text || '').slice(0, 900)}`;
  const target = targetCountryFromOfficialTitle(officialText, index);
  if (target?.ok && target.entry && validCoordinates(target.entry)) {
    const resolution = placeResolution({
      entry: target.entry,
      kind: 'web-search',
      query: text,
      url: top.url,
      source: top.url,
      geocoder: found.provider || RESEARCH_WEB_LABEL,
      matched: `${target.entry.name} — ${snippet(target.phrase, 180)}`,
      precision: `pays cible lu dans le titre du règlement officiel EUR-Lex (programme ${prefix || 'sans code'})`,
    });
    resolution.method = 'pays cible du programme (titre officiel EUR-Lex)';
    resolution.proof.query = found.query || queries[0];
    return research.setResolution ? research.setResolution(cacheKey, resolution) : resolution;
  }
  if (target?.reason) {
    const failure = { ok: false, reason: `programme « ${text} » : ${target.reason}` };
    return research.setResolution ? research.setResolution(cacheKey, failure) : failure;
  }
  const failure = {
    ok: false,
    reason: `programme « ${text} » : titre officiel EUR-Lex sans pays cible identifiable (${snippet(top.text, 140)})`,
  };
  return research.setResolution ? research.setResolution(cacheKey, failure) : failure;
}

/* ---------- preuves UE par recherche Internet et point programme officiel ---------- */

function euOfficialHost(url) {
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./, '');
    return (
      host === 'europa.eu' ||
      host.endsWith('.europa.eu') ||
      host === 'un.org' ||
      host.endsWith('.un.org') ||
      host === 'who.int' ||
      host.endsWith('.who.int')
    );
  } catch {
    return false;
  }
}

function entityMentionedIn(text, name) {
  const key = normalizeName(name);
  if (!key) return false;
  const normalizedText = normalizeName(text);
  if (normalizedText.includes(key)) return true;
  const tokens = key
    .split(' ')
    .filter((token) => token.length >= 3 && !['entity', 'group', 'inc', 'ltd', 'sa', 'sarl', 'llc'].includes(token));
  if (!tokens.length) return false;
  const textTokens = normalizedText.split(' ');
  return tokens.every((token) => textTokens.some((word) => tokenMatches(token, word)));
}

function euEntityFromSearch({ name, id, regimeKey, results, index, provider, query, noticeUrl = null }) {
  const list = Array.isArray(results) ? results : [];
  const fieldPatterns = [
    {
      label: 'pays des adresses',
      regex: /\bCountry of (?:the )?addresses?\s*:\s*([^\n;]{2,160}?)(?=\s*(?:\.\s|\n|First listed|Other information|$))/gi,
    },
    {
      label: 'adresse',
      regex: /\bAddress\s*:\s*([^\n;]{2,200}?)(?=\s*(?:\.\s|\n|Listed on|Other information|Nationality|Passport|National identification|Date of birth|Place of birth|Gender|Title|Program|Regime|$))/gi,
    },
    {
      label: 'nationalité',
      regex: /\b(?:Nationality|Citizenship|Country of nationality)\s*:\s*([^\n;]{2,140}?)(?=\s*(?:\.\s|\n|Address|Passport|National identification|Listed on|Other information|Date of birth|Place of birth|$))/gi,
    },
    {
      label: 'lieu de naissance',
      regex: /\b(?:Place of birth|Country of birth)\s*:\s*([^\n;]{2,160}?)(?=\s*(?:\.\s|\n|Nationality|Passport|Address|Date of birth|Gender|Listed on|Other information|Place of residence|$))/gi,
    },
    {
      label: 'lieu d’enregistrement',
      regex: /\b(?:Place of registration|Registered (?:office|seat)|Principal place of business|Headquarters)\s*:\s*([^\n;]{2,160}?)(?=\s*(?:\.\s|\n|Listed on|Other information|Nationality|Address|$))/gi,
    },
  ];
  const sorted = [...list].sort(
    (left, right) => Number(euOfficialHost(right?.url)) - Number(euOfficialHost(left?.url)),
  );
  const byCountry = new Map();
  for (const result of sorted) {
    if (!result?.url) continue;
    const title = String(result.title || '');
    const rawText = String(result.text || '').slice(0, 6000);
    const text = `${title}\n${rawText}`;
    const official = euOfficialHost(result.url);
    if (!official) continue;
    if (!entityMentionedIn(title, name)) continue;
    let host = '';
    try {
      host = new URL(result.url).hostname.replace(/^www\./, '');
    } catch {
      host = 'source consultée';
    }
    for (const { label, regex } of fieldPatterns) {
      regex.lastIndex = 0;
      let match;
      while ((match = regex.exec(text))) {
        const value = String(match[1] || '').trim();
        if (!value || /^(?:unknown|na|n\/a|none)$/i.test(value)) continue;
        const contextStart = Math.max(0, (match.index || 0) - 1200);
        const context = text.slice(contextStart, (match.index || 0) + match[0].length + 200);
        if (!entityMentionedIn(context, name)) continue;
        const mentions = countryMentions(value, index);
        if (!mentions.length) {
          const hit = index.matchText(value, { allowIso2: false, allowIso3: true });
          if (
            hit?.entry &&
            validCoordinates(hit.entry) &&
            !TITLE_GENERIC.has(normalizeName(hit.matched))
          ) {
            mentions.push({ entry: hit.entry, count: 1 });
          }
        }
        if (mentions.length !== 1) continue;
        const entry = mentions[0].entry;
        if (!validCoordinates(entry)) continue;
        const key = entry.iso3 || entry.iso2 || entry.name;
        if (byCountry.has(key)) continue;
        const excerpt = excerptAround(text, match.index || 0, (match.index || 0) + match[0].length, 120);
        byCountry.set(key, {
          entry,
          proof: {
            kind: 'web-search',
            text: `${name} (${regimeKey})`,
            title: name,
            query,
            url: result.url,
            source: result.url,
            geocoder: provider || RESEARCH_WEB_LABEL,
            matched: `${entry.name} — ${label} : ${snippet(value, 160)}`,
            precision: `pays de l’entité lu dans le champ « ${label} » d’un résultat de recherche officiel (${host})`,
            excerpt: snippet(excerpt, 240),
            entityRef: id,
            noticeRef: regimeKey,
            noticeUrl,
            field: label,
            sourceField: label,
            country: entry.name,
          },
        });
      }
    }
  }
  if (!byCountry.size) {
    return {
      ok: false,
      reason: 'aucun champ de lieu (adresse, nationalité, naissance) rattaché à l’entité dans les résultats consultés',
    };
  }
  const items = [...byCountry.values()];
  const resolution = multiPlaceResolution(items, {
    method:
      items.length > 1
        ? 'pays de l’entité lus par recherche Internet (un point par pays)'
        : `pays de l’entité lu par recherche Internet (${items[0].proof.sourceField})`,
    basis: 'pays-derive',
  });
  resolution.policy = STEP4_POLICY;
  resolution.searchProvider = provider || null;
  return resolution;
}

async function resolveEuProgrammeAnchor(research, index, { geocode } = {}) {
  const cacheKey = 'eu:programme:anchor:publications-office';
  const cached = research?.getResolution?.(cacheKey);
  if (cached && cached.policy === STEP4_POLICY) return cached;
  if (typeof research?.fetchOfficialText !== 'function') {
    return { ok: false, reason: 'lecture de la page officielle UE indisponible' };
  }
  let html = null;
  try {
    html = await research.fetchOfficialText(EU_PUBLICATIONS_CONTACT_URL);
  } catch (error) {
    return {
      ok: false,
      reason: `page officielle UE illisible (${String(error?.message || error).slice(0, 120)})`,
    };
  }
  if (!html) return { ok: false, reason: 'page officielle UE vide' };
  const text = stripHtml(html);
  const pattern =
    /Physical address for visitors\s+([^0-9]{3,120}?)\s+(\d+[^]{1,20}?,\s*[^]{2,60}?)\s+([A-Z]{1,3}-\d{3,6})\s+([A-Z][a-zà-ÿ'-]+(?:\s+[a-zà-ÿ'-]+)*)\s+([A-ZÀ-Ÿ][A-ZÀ-Ÿ' -]{2,40})\b/;
  const match = text.match(pattern);
  if (!match) {
    return { ok: false, reason: 'adresse officielle UE introuvable dans la page de contact' };
  }
  const institution = match[1].trim();
  const street = match[2].trim();
  const postal = match[3].trim();
  const city = match[4].trim();
  const countryLabel = match[5].trim();
  const address = `${street}, ${postal} ${city}`;
  const excerpt = match[0].replace(/\s+/g, ' ').trim();
  let place = null;
  let geocoderLabel = null;
  let countryName = null;
  if (typeof geocode === 'function') {
    const result = await geocode(institution, { kind: 'authority' });
    if (result?.ok && validCoordinates(result)) {
      const country = countryFromGeocodeResult(result, index);
      place = {
        lat: Number(result.lat),
        lon: Number(result.lon),
        name: `${institution} (point programme UE)`,
        label: `${institution} (point programme UE)`,
        iso2: country?.iso2 || null,
        iso3: country?.iso3 || null,
        programmePoint: true,
      };
      geocoderLabel = `${result.geocoder || GEOCODER_NAME} (adresse officielle UE)`;
      countryName = country?.name || countryLabel;
    }
  }
  if (!place) {
    const countryHit =
      index.matchText(countryLabel, { allowIso2: false, allowIso3: true })?.entry ||
      index.matchText(city, { allowIso2: false, allowIso3: true })?.entry ||
      null;
    if (countryHit && validCoordinates(countryHit)) {
      place = {
        lat: countryHit.lat,
        lon: countryHit.lon,
        name: `${institution} (point programme UE)`,
        label: `${institution} (point programme UE)`,
        iso2: countryHit.iso2 || null,
        iso3: countryHit.iso3 || null,
        programmePoint: true,
      };
      geocoderLabel = 'Natural Earth (pays de l’adresse officielle UE)';
      countryName = countryHit.name;
    }
  }
  if (!place) return { ok: false, reason: 'adresse officielle UE non géocodée' };
  const anchor = {
    ok: true,
    url: EU_PUBLICATIONS_CONTACT_URL,
    address: `${address}, ${countryLabel}`,
    excerpt: excerpt.slice(0, 260),
    geocoder: geocoderLabel,
    place,
    countryName,
    institution,
    policy: STEP4_POLICY,
  };
  return research?.setResolution ? research.setResolution(cacheKey, anchor) : anchor;
}

async function resolveEuEntity(record, regimeKey, index, { geocode, research, official, sourceUrl, programmeAnchor = null }) {
  const name = String(record?.name || '').trim();
  const id = String(record?.id || name || '').trim();
  const cacheKey = `eu:entity:${id}`;
  const cached = research?.getResolution?.(cacheKey);
  if (cached && (cached.policy === STEP4_POLICY || cached.ok)) return cached;
  if (!name) return { ok: false, reason: 'entité sans nom' };
  const prefix = (String(regimeKey || '').split('·')[0] || '').trim();
  const meta = official?.entities?.get(id) || null;
  const noticeRef = meta?.regimeKey || regimeKey || null;
  const noticeUrl = meta?.publicationUrl || null;

  let officialFailure = null;
  if (official?.entities) {
    const found = await officialEntityPlaces(meta, index, { geocode });
    if (found.ok) {
      const items = found.places.map((item) => {
        const fields = item.fields.join(' et ');
        const where = item.details[0] || item.matches[0] || item.entry.name;
        const hasBirth = item.fields.includes('lieu de naissance');
        const locatedRemark = item.fields.some((field) => /enregistrement|remarque|basée/.test(field));
        const precision =
          fields === 'adresse'
            ? `pays de l’adresse publiée par la source (registre UE, ${id} ; notice ${noticeRef || regimeKey}) — pas un siège vérifié`
            : fields === 'nationalité'
              ? `pays de nationalité publié par la source (registre UE, ${id} ; notice ${noticeRef || regimeKey})`
              : fields === 'lieu de naissance'
                ? `pays de naissance publié par la source (registre UE, ${id} ; notice ${noticeRef || regimeKey}) — lieu de naissance, pas un siège`
                : hasBirth
                  ? `pays publiés par la source (${fields} ; registre UE, ${id} ; notice ${noticeRef || regimeKey}) — dont lieu de naissance, pas un siège`
                  : locatedRemark
                    ? `pays du lieu publié par la source (${fields} ; registre UE, ${id} ; notice ${noticeRef || regimeKey}) — pas un siège vérifié`
                    : `pays publiés par la source (${fields} ; registre UE, ${id} ; notice ${noticeRef || regimeKey}) — pas un siège vérifié`;
        const proof = {
          kind: 'web-search',
          text: `${name} (${regimeKey})`,
          query: `${id} · ${name}`,
          url: sourceUrl,
          source: sourceUrl,
          geocoder: item.geocoders?.length
            ? `Registre officiel UE (liste consolidée XML) + ${item.geocoders.join(', ')}`
            : 'Registre officiel UE (liste consolidée XML)',
          matched: `${item.entry.name} — ${where}`,
          precision,
          entityRef: id,
          noticeRef,
          noticeUrl,
          field: fields,
          sourceField: fields,
          country: item.entry.name,
        };
        return { entry: item.entry, proof };
      });
      const method =
        found.places.length > 1
          ? 'pays publiés par la source (registre UE, adresses, nationalités et lieux)'
          : `pays de l’entité publié par la source (registre UE, ${found.places[0].fields.join(' et ')})`;
      const resolution = multiPlaceResolution(items, { method, basis: 'pays-derive' });
      resolution.policy = STEP4_POLICY;
      return research?.setResolution ? research.setResolution(cacheKey, resolution) : resolution;
    }
    officialFailure = found.reason ||
      'aucun pays publié (adresse ou nationalité), lieu de naissance ou lieu publié dans le registre officiel UE';
  }

  let searchFailure = null;
  if (research?.search) {
    const query = `"${name}" ${prefix} sanctions EU official seat country`;
    let found = null;
    try {
      found = await research.search(cacheKey, {
        query,
        objective: `Find the registered seat, nationality or country of the sanctioned person or entity "${name}" listed under EU sanctions programme ${prefix} (${regimeKey}). Use official sanctions lists, registers or reliable sources with an explicit address, nationality or place field.`,
        searchQueries: [`"${name}" ${prefix} sanctions`, `"${name}" ${regimeKey}`],
      });
    } catch (error) {
      searchFailure = String(error?.message || error);
    }
    if (found?.ok) {
      const resolved = euEntityFromSearch({
        name,
        id,
        regimeKey,
        results: found.results || [],
        index,
        provider: found.provider || RESEARCH_WEB_LABEL,
        query: found.query || query,
        noticeUrl,
      });
      if (resolved.ok) {
        resolved.policy = STEP4_POLICY;
        return research?.setResolution ? research.setResolution(cacheKey, resolved) : resolved;
      }
      searchFailure = resolved.reason;
    } else if (found) {
      searchFailure = found.reason || 'recherche indisponible';
    }
  }

  if (programmeAnchor?.ok && validCoordinates(programmeAnchor.place)) {
    const proof = {
      kind: 'programme',
      text: `${name} (${regimeKey})`,
      title: name,
      query: `${id} · ${name}`,
      url: programmeAnchor.url,
      source: programmeAnchor.url,
      geocoder: programmeAnchor.geocoder,
      matched: `${programmeAnchor.institution} — ${programmeAnchor.address}`,
      precision: `point programme : adresse officielle publiée par l’UE (${programmeAnchor.address}), lieu officiel de publication des actes UE ; pas le siège de l’entité sanctionnée`,
      excerpt: programmeAnchor.excerpt,
      entityRef: id,
      noticeRef,
      noticeUrl,
      programme: prefix,
      programmePoint: true,
      sourceField: 'adresse officielle UE (Office des publications)',
      authorityUrl: programmeAnchor.url,
      country: programmeAnchor.countryName || null,
      ...(searchFailure ? { searchStatus: snippet(searchFailure, 160) } : {}),
    };
    const place = { ...programmeAnchor.place, programmePoint: true };
    const resolution = {
      ok: true,
      place,
      basis: 'point-derive',
      method: 'point programme : lieu officiel de publication des actes UE (pas le siège de l’entité)',
      proof,
      programmePoint: true,
      policy: STEP4_POLICY,
    };
    return research?.setResolution ? research.setResolution(cacheKey, resolution) : resolution;
  }

  const programmeReason = programmeAnchor?.reason
    ? `point programme indisponible (${snippet(programmeAnchor.reason, 140)})`
    : 'point programme indisponible';
  const pieces = [
    officialFailure,
    searchFailure
      ? `recherche Internet sans lieu fiable (${snippet(searchFailure, 160)})`
      : null,
    programmeReason,
  ].filter(Boolean);
  const failure = {
    ok: false,
    policy: STEP4_POLICY,
    reason: `entité « ${name} » : ${pieces.join(' ; ')}`,
  };
  return research?.setResolution ? research.setResolution(cacheKey, failure) : failure;
}

/** Résout les programmes puis les entités bloquées des sanctions UE. */
export async function researchSanctionsBlocked(id, payload, index, { authority, research, geocode, now = NOW }) {
  const initial = deriveGroups(id, payload, index, { authority, now });
  const entries = initial.blocked.entries || [];
  if (!entries.length || !research) return { resolved: new Map(), failures: new Map(), programmeCache: new Map() };
  let official = null;
  if (typeof research.fetchOfficialText === 'function' && payload?.sourceUrl) {
    try {
      const xml = await research.fetchOfficialText(payload.sourceUrl);
      if (xml && /<sanctionEntity\b/i.test(xml)) official = parseEuOfficialList(xml);
    } catch {
      official = null;
    }
  }
  const programmeAnchor = typeof research.fetchOfficialText === 'function'
    ? await resolveEuProgrammeAnchor(research, index, { geocode })
    : { ok: false, reason: 'lecture de la page officielle UE indisponible' };
  const programmeCache = new Map();
  const programmeFailures = new Map();
  const resolvedById = new Map();
  const failuresById = new Map();
  for (const entry of entries) {
    const key = entry.key;
    if (!programmeCache.has(key) && !programmeFailures.has(key)) {
      const result = await resolveEuProgramme(key, index, {
        geocode,
        research,
        official,
        sourceUrl: payload?.sourceUrl || null,
      });
      if (result.ok) programmeCache.set(key, result);
      else programmeFailures.set(key, result);
    }
    const programme = programmeCache.get(key);
    if (programme) {
      if (entry.recordId) resolvedById.set(entry.recordId, programme);
      continue;
    }
    const record = { id: entry.recordId, name: entry.name, subjectType: entry.subjectType };
    if (record.id || record.name) {
      const entity = await resolveEuEntity(record, key, index, {
        geocode,
        research,
        official,
        sourceUrl: payload?.sourceUrl || null,
        programmeAnchor,
      });
      if (entity.ok) {
        if (entry.recordId) resolvedById.set(entry.recordId, entity);
      } else if (entry.recordId) {
        failuresById.set(entry.recordId, entity);
      }
    }
  }
  return { resolved: resolvedById, failures: failuresById, programmeCache, programmeFailures };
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

export function deriveGroups(id, payload, index, { authority = null, resolutions = null, now = NOW } = {}) {
  const records = payload.records || payload.countries || [];
  const groups = new Map();
  const blocked = [];
  let placedRecords = 0;

  const addGroup = (place, method, proof, groupKind, key, preferProof = false) => {
    if (!validCoordinates(place)) return false;
    const code = [place.iso2, place.iso3].find((value) => value && !String(value).startsWith('-')) || place.name;
    const groupKey = `${code}|${groupKind}`;
    const group = groups.get(groupKey) || {
      place,
      method,
      proof,
      groupKind,
      regimes: new Set(),
      count: 0,
      proofs: [],
      programmePoint: Boolean(place.programmePoint || proof?.programmePoint),
      regionPoint: Boolean(place.regionPoint || proof?.regionPoint),
      worldPoint: Boolean(place.worldPoint || proof?.worldPoint),
    };
    if (place.programmePoint || proof?.programmePoint) group.programmePoint = true;
    if (place.regionPoint || proof?.regionPoint) group.regionPoint = true;
    if (place.worldPoint || proof?.worldPoint) group.worldPoint = true;
    const proofKind = String(proof?.kind || '');
    const currentKind = String(group.proof?.kind || '');
    if (
      preferProof &&
      ['web-search', 'ai-analysis'].includes(proofKind) &&
      !['web-search', 'ai-analysis'].includes(currentKind)
    ) {
      group.proof = proof;
      group.method = method;
    }
    if (proof) group.proofs.push(proof);
    group.count += 1;
    if (key) group.regimes.add(key);
    groups.set(groupKey, group);
    return true;
  };

  for (const record of records) {
    const key =
      id === 'statistical-observations'
        ? String(record.code || record.name || '')
        : String(record.regime || '');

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
      const proof = {
        kind: 'pays',
        text: String(record.name || record.code || ''),
        geocoder: 'Natural Earth (nom/ISO du pays)',
        matched: hit.name,
        precision: 'centre du pays (Natural Earth)',
        source: hit.centerSource,
      };
      if (!addGroup(hit, 'centre du pays', proof, 'pays', key)) {
        blocked.push({ key, cause: `pays « ${hit?.name || '?'} » sans centre Natural Earth valide` });
        continue;
      }
      placedRecords += 1;
      continue;
    }

    const direct = index.matchText(key, { allowIso2: false, allowIso3: true })?.entry || null;
    if (direct) {
      const proof = {
        kind: 'pays',
        text: key,
        geocoder: 'Natural Earth (nom/ISO du pays)',
        matched: direct.name,
        precision: 'centre du pays (Natural Earth)',
        source: direct.centerSource,
      };
      if (!addGroup(direct, 'centre du pays', proof, 'pays', key)) {
        blocked.push({ key, cause: `pays « ${direct?.name || '?'} » sans centre Natural Earth valide` });
        continue;
      }
      placedRecords += 1;
      continue;
    }

    const resolution = resolutions?.get?.(record.id) || resolutions?.get?.(key) || null;
    if (resolution?.ok && Array.isArray(resolution.places) && resolution.places.length) {
      const groupKind = resolution.basis === 'point-derive' ? 'programme' : 'pays';
      let added = 0;
      for (const item of resolution.places) {
        if (!item || !validCoordinates(item.place)) continue;
        if (
          addGroup(
            item.place,
            resolution.method || 'pays identifié par recherche Internet',
            item.proof || resolution.proof,
            groupKind,
            key,
            true,
          )
        ) {
          added += 1;
        }
      }
      if (added) {
        placedRecords += 1;
        continue;
      }
      blocked.push({
        key,
        cause: 'pays résolus sans centre Natural Earth valide',
        recordId: record.id || null,
        name: record.name || null,
        subjectType: record.subjectType || null,
      });
      continue;
    }
    if (resolution?.ok && validCoordinates(resolution.place)) {
      const groupKind = resolution.basis === 'point-derive' ? 'programme' : 'pays';
      if (
        addGroup(
          resolution.place,
          resolution.method || 'pays identifié par recherche Internet',
          resolution.proof,
          groupKind,
          key,
          true,
        )
      ) {
        placedRecords += 1;
        continue;
      }
      blocked.push({
        key,
        cause: `pays « ${resolution.place?.name || '?'} » sans centre Natural Earth valide`,
        recordId: record.id || null,
        name: record.name || null,
        subjectType: record.subjectType || null,
      });
      continue;
    }
    if (authority?.ok && validCoordinates(authority.country)) {
      const proof = {
        kind: 'autorite',
        text: authority.proof.text,
        geocoder: authority.proof.geocoder,
        matched: authority.proof.matched,
        precision: authority.proof.precision,
        source: authority.country.centerSource,
      };
      if (addGroup(authority.country, "siège de l'autorité (programme global)", proof, 'programme', key)) {
        placedRecords += 1;
        continue;
      }
      blocked.push({
        key,
        cause: `pays « ${authority.country?.name || '?'} » sans centre Natural Earth valide`,
        recordId: record.id || null,
        name: record.name || null,
        subjectType: record.subjectType || null,
      });
      continue;
    }
    blocked.push({
      key,
      cause: resolution?.reason
        ? `programme « ${key || '?'} » sans pays reconnu ; recherche Internet : ${resolution.reason}`
        : `programme « ${key || '?'} » sans pays reconnu et siège d’autorité non résolu${authority?.reason ? ` (${authority.reason})` : ''}`,
      recordId: record.id || null,
      name: record.name || null,
      subjectType: record.subjectType || null,
    });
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
    ...(group.proofs.length > 1 ? { proofs: group.proofs } : {}),
    ...(group.programmePoint ? { programmePoint: true } : {}),
    ...(group.regionPoint ? { regionPoint: true } : {}),
    ...(group.worldPoint ? { worldPoint: true } : {}),
  }));
  return { points, placed: placedRecords, total: records.length, blocked: blockedSummary(blocked) };
}

/* ---------- zones officielles : Natural Earth + liste officielle OMS AFRO ---------- */

const ZONE_GENERIC_TOKENS = new Set([
  'countries',
  'country',
  'area',
  'areas',
  'zone',
  'zones',
  'outbreak',
  'disease',
  'update',
  'pandemic',
  'multi',
]);

const SLUG_STOP_TOKENS = new Set(['of', 'the', 'and', 'islands', 'island']);

function zoneTokens(value) {
  return normalizeName(value)
    .split(' ')
    .filter((token) => token.length >= 2 && !/^\d+$/.test(token) && !ZONE_GENERIC_TOKENS.has(token));
}

function zoneTokenMatches(left, right) {
  if (left === right) return true;
  const min = Math.min(left.length, right.length);
  return min >= 4 && (left.startsWith(right) || right.startsWith(left));
}

function slugTokens(value) {
  return normalizeName(value)
    .split(' ')
    .filter((token) => token.length >= 2 && !SLUG_STOP_TOKENS.has(token));
}

function slugMatchScore(feature, slug) {
  const wanted = normalizeName(String(slug || '').replace(/-/g, ' '));
  const wantedTokens = slugTokens(String(slug || '').replace(/-/g, ' '));
  if (!wanted || !wantedTokens.length) return -1;
  const variants = [feature?.name, feature?.country, ...(Array.isArray(feature?.alt) ? feature.alt : [])]
    .filter(Boolean)
    .map(normalizeName);
  if (variants.includes(wanted)) return 1000;
  let best = -1;
  for (const variant of variants) {
    const tokens = slugTokens(variant);
    if (!tokens.length) continue;
    const hits = wantedTokens.filter((token) =>
      tokens.some((other) => zoneTokenMatches(token, other)),
    ).length;
    const extra = tokens.filter((token) =>
      !wantedTokens.some((other) => zoneTokenMatches(token, other)),
    ).length;
    const score = (hits / wantedTokens.length) * 100 - extra;
    if (score > best) best = score;
  }
  return best;
}

function geometryPolygons(geometry) {
  if (!geometry) return [];
  if (geometry.type === 'Polygon') return [geometry.coordinates];
  if (geometry.type === 'MultiPolygon') return geometry.coordinates;
  return [];
}

function localPackPolygons(feature, decimals) {
  return (feature?.polygons || []).map((polygon) =>
    (polygon || []).map((ring) => decodeRing(ring, feature.d ?? decimals)),
  );
}

function emptyGeometryStats() {
  return {
    total: 0,
    cx: 0,
    cy: 0,
    minLon: Infinity,
    maxLon: -Infinity,
    minLat: Infinity,
    maxLat: -Infinity,
  };
}

function addPolygonsToStats(polygons, stats) {
  for (const polygon of polygons || []) {
    const ring = Array.isArray(polygon) ? polygon[0] : null;
    if (!Array.isArray(ring) || ring.length < 4) continue;
    let area = 0;
    let x = 0;
    let y = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
      const [x0, y0] = ring[j];
      const [x1, y1] = ring[i];
      if (![x0, y0, x1, y1].every(Number.isFinite)) continue;
      if (x1 < stats.minLon) stats.minLon = x1;
      if (x1 > stats.maxLon) stats.maxLon = x1;
      if (y1 < stats.minLat) stats.minLat = y1;
      if (y1 > stats.maxLat) stats.maxLat = y1;
      const cross = x0 * y1 - x1 * y0;
      area += cross;
      x += (x0 + x1) * cross;
      y += (y0 + y1) * cross;
    }
    area /= 2;
    const absolute = Math.abs(area);
    if (absolute > 1e-12) {
      stats.total += absolute;
      stats.cx += (x / (6 * area)) * absolute;
      stats.cy += (y / (6 * area)) * absolute;
    }
  }
}

function finalizeGeometryStats(stats) {
  if (!stats || !(stats.total > 0)) return null;
  const lat = stats.cy / stats.total;
  const lon = stats.cx / stats.total;
  if (!validCoordinates({ lat, lon })) return null;
  if (![stats.minLon, stats.maxLon, stats.minLat, stats.maxLat].every(Number.isFinite)) return null;
  const round = (value, digits) => Math.round(value * 10 ** digits) / 10 ** digits;
  return {
    lat: round(lat, 4),
    lon: round(lon, 4),
    extent: [
      round(stats.minLon, 3),
      round(stats.minLat, 3),
      round(stats.maxLon, 3),
      round(stats.maxLat, 3),
    ],
  };
}

function geometryStatsFromGeojsonFeatures(features) {
  const stats = emptyGeometryStats();
  for (const feature of features || []) {
    addPolygonsToStats(geometryPolygons(feature?.geometry), stats);
  }
  return finalizeGeometryStats(stats);
}

function geometryStatsFromPolygons(polygonsList) {
  const stats = emptyGeometryStats();
  for (const polygons of polygonsList || []) addPolygonsToStats(polygons, stats);
  return finalizeGeometryStats(stats);
}

async function readWhoAfroSlugs({
  fetchImpl = fetch,
  cacheFile = WHO_AFRO_COUNTRIES_CACHE,
  html = null,
} = {}) {
  let page = html;
  if (page === null && cacheFile && fs.existsSync(cacheFile)) {
    try {
      const cached = fs.readFileSync(cacheFile, 'utf8');
      if (cached.length > 1000) page = cached;
    } catch {
      /* cache illisible : on relit la page OMS */
    }
  }
  if (page === null) {
    try {
      const response = await fetchImpl(WHO_AFRO_COUNTRIES_URL, {
        headers: {
          'User-Agent': 'Sextant-ATLAS/1.0 (https://github.com/Jazzyrux/sextant)',
          Accept: 'text/html',
        },
        signal: AbortSignal.timeout(30000),
      });
      if (response?.ok) {
        page = await response.text();
        if (cacheFile && page.length > 1000) {
          fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
          fs.writeFileSync(cacheFile, page);
        }
      }
    } catch {
      page = null;
    }
  }
  if (!page) return [];
  return [...new Set([...String(page).matchAll(/\/countries\/([a-z0-9-]+)/gi)].map((match) => match[1].toLowerCase()))];
}

export function buildZoneCatalogue({ ne110, localPack, afroSlugs = [] } = {}) {
  const zones = [];
  const features = Array.isArray(ne110?.features) ? ne110.features : [];
  const decimals = localPack?.meta?.decimals ?? 3;

  const world = geometryStatsFromGeojsonFeatures(features);
  if (world) {
    zones.push({
      id: 'world',
      kind: 'world',
      label: 'World',
      displayName: 'Échelle mondiale',
      geometrySource: 'Natural Earth 1:110m admin_0_countries (union des polygones pays)',
      geometryUrl: NE110_URL,
      countries: features.length,
      ...world,
    });
  }

  for (const [field, priority] of [
    ['CONTINENT', 4],
    ['SUBREGION', 3],
    ['REGION_UN', 2],
    ['REGION_WB', 1],
  ]) {
    const groups = new Map();
    for (const feature of features) {
      const value = String(feature?.properties?.[field] || '').trim();
      if (!value) continue;
      if (!groups.has(value)) groups.set(value, []);
      groups.get(value).push(feature);
    }
    for (const [value, group] of groups) {
      const stats = geometryStatsFromGeojsonFeatures(group);
      if (!stats) continue;
      zones.push({
        id: `${field.toLowerCase()}:${normalizeName(value)}`,
        kind: field === 'CONTINENT' ? 'continent' : 'region',
        label: value,
        priority,
        geometrySource: `Natural Earth 1:110m admin_0_countries (champ ${field} = ${value})`,
        geometryUrl: NE110_URL,
        countries: group.length,
        ...stats,
      });
    }
  }

  const afroFeatures = new Map();
  const packFeatures = Array.isArray(localPack?.features) ? localPack.features : [];
  for (const slug of afroSlugs || []) {
    let best = null;
    for (const feature of packFeatures) {
      const score = slugMatchScore(feature, slug);
      if (!best || score > best.score) best = { feature, score };
    }
    if (!best || best.score < 20) continue;
    const key = best.feature.iso || best.feature.iso2 || best.feature.name;
    if (key) afroFeatures.set(key, best.feature);
  }
  if (afroFeatures.size) {
    const stats = geometryStatsFromPolygons(
      [...afroFeatures.values()].map((feature) => localPackPolygons(feature, decimals)),
    );
    if (stats) {
      zones.push({
        id: 'who-afro',
        kind: 'who-region',
        label: 'African Region (AFRO)',
        displayName: 'Région africaine de l’OMS (AFRO)',
        priority: 5,
        geometrySource: `Natural Earth 1:10m admin_0_countries (paquet local, ${afroFeatures.size} pays) + liste officielle OMS AFRO`,
        geometryUrl: localPack?.meta?.url || null,
        pageUrl: WHO_AFRO_COUNTRIES_URL,
        countries: afroFeatures.size,
        ...stats,
      });
    }
  }

  return {
    zones,
    sources: {
      ne110: NE110_URL,
      localPack: localPack?.meta?.url || null,
      whoAfro: WHO_AFRO_COUNTRIES_URL,
    },
  };
}

export async function loadZoneCatalogue({
  fetchImpl = fetch,
  ne110 = null,
  ne110CacheFile = NE110_CACHE,
  localPackPath = LOCAL_NE,
  afroCacheFile = WHO_AFRO_COUNTRIES_CACHE,
  afroHtml = null,
} = {}) {
  const ne110Data = ne110 || (await loadNe110({ fetchImpl, cacheFile: ne110CacheFile }));
  let localPack = null;
  try {
    localPack = JSON.parse(fs.readFileSync(localPackPath, 'utf8'));
  } catch {
    localPack = null;
  }
  const afroSlugs = await readWhoAfroSlugs({ fetchImpl, cacheFile: afroCacheFile, html: afroHtml });
  return buildZoneCatalogue({ ne110: ne110Data, localPack, afroSlugs });
}

function zoneRequestFromPage({ title, pageHeadings = [], headings = [], text = '' }) {
  const topLines = [title, ...pageHeadings, ...headings].filter(Boolean).map(String);
  const top = topLines.join('\n');
  const body = String(text || '');
  const lineMatch = (regex) => {
    for (const line of topLines) {
      const match = line.match(regex);
      if (match) {
        return {
          label: match[0].replace(/\s+/g, ' ').trim(),
          excerpt: snippet(line, 240),
        };
      }
    }
    return null;
  };
  const textMatch = (raw, regex) => {
    const match = String(raw || '').match(regex);
    if (!match) return null;
    return {
      label: match[0].replace(/\s+/g, ' ').trim(),
      excerpt: excerptAround(raw, match.index || 0, (match.index || 0) + match[0].length, 140),
    };
  };
  const afro = lineMatch(/\b(?:African\s+Region(?:\s*\(AFRO\))?|AFRO)\b/i) || textMatch(top, /\b(?:African\s+Region(?:\s*\(AFRO\))?|AFRO)\b/i);
  if (afro) return { kind: 'region', ...afro };
  const multi = lineMatch(/\bmulti[- ]?country\b/i) || textMatch(top, /\bmulti[- ]?country\b/i);
  if (multi) return { kind: 'multi', ...multi };
  const africaRegex = /\b(?:West|Western|East|Eastern|North|Northern|South|Southern|Central)\s+Africa\b/i;
  const africa = lineMatch(africaRegex) || textMatch(body, africaRegex);
  if (africa) return { kind: 'region', ...africa };
  const countriesRegex = /\b(?:Asian|European|African|American|South[- ]East Asian|Western Pacific|Eastern Mediterranean|Eastern|Western|Northern|Southern|Central)\s+countries\b/i;
  const countries = lineMatch(countriesRegex) || textMatch(body, countriesRegex);
  if (countries) return { kind: 'region', ...countries };
  const regionRegex = /\b(?:European|African|American|South[- ]East Asian|Western Pacific|Eastern Mediterranean|Western|Eastern|Northern|Southern|Central)\s+Region\b/i;
  const region = lineMatch(regionRegex) || textMatch(body, regionRegex);
  if (region) return { kind: 'region', ...region };
  const worldRegex = /\b(?:global|worldwide)\b/i;
  const world = lineMatch(worldRegex) || textMatch(body, worldRegex);
  if (world) return { kind: 'world', ...world };
  const fallback = whoRegionLabel({ title, pageHeadings, headings, text: body });
  if (fallback) return { kind: 'region', label: fallback, excerpt: snippet(body || fallback, 240) };
  return null;
}

function findZoneForLabel(label, catalogue) {
  const tokens = zoneTokens(label);
  if (!tokens.length) return null;
  let best = null;
  for (const zone of catalogue?.zones || []) {
    if (!zone || zone.kind === 'world' || !validCoordinates(zone)) continue;
    const zoneLabelTokens = zoneTokens(zone.label);
    if (!zoneLabelTokens.length) continue;
    let hits = 0;
    for (const token of tokens) {
      if (zoneLabelTokens.some((other) => zoneTokenMatches(token, other))) hits += 1;
    }
    if (!hits) continue;
    const coverage = hits / tokens.length;
    const extra = zoneLabelTokens.filter(
      (other) => !tokens.some((token) => zoneTokenMatches(token, other)),
    ).length;
    const score = coverage * 100 - extra * 3 + (Number(zone.priority) || 0) * 0.1;
    if (!best || score > best.score) best = { zone, score };
  }
  return best && best.score >= 40 ? best.zone : null;
}

function resolveZonePoint({ request, zones, title, url }) {
  const catalogue = Array.isArray(zones) ? { zones } : zones;
  let zone = null;
  if (request.kind === 'world') {
    zone = (catalogue?.zones || []).find((item) => item?.kind === 'world') || null;
  } else {
    zone = findZoneForLabel(request.label, catalogue);
  }
  if (!zone || !validCoordinates(zone)) {
    return {
      ok: false,
      reason: `zone « ${snippet(request.label || title, 140)} » sans géométrie officielle Natural Earth / OMS`,
    };
  }
  const isWorld = zone.kind === 'world';
  const displayName = zone.displayName || zone.label;
  const place = {
    lat: Number(zone.lat),
    lon: Number(zone.lon),
    name: isWorld ? displayName : zone.label,
    label: isWorld ? displayName : zone.label,
    iso2: null,
    iso3: null,
    ...(isWorld ? { worldPoint: true } : { regionPoint: true }),
  };
  const extentText = Array.isArray(zone.extent) ? zone.extent.join(', ') : 'emprise non publiée';
  const proof = {
    kind: 'zone',
    text: title,
    query: title,
    url: url || null,
    source: url || zone.pageUrl || zone.geometryUrl || zone.geometrySource,
    geocoder: zone.geometrySource,
    matched: `${zone.label} — emprise [${extentText}]`,
    precision: isWorld
      ? `point d’échelle mondiale (centre de gravité des terres ${zone.geometrySource}), pas un pays`
      : `point de région, pas de pays — ${zone.label} (centre de la géométrie ${zone.geometrySource}, ${zone.countries || 'plusieurs'} pays)`,
    excerpt: request.excerpt || title,
    zone: zone.label,
    zoneKind: zone.kind,
    zoneCountries: zone.countries || null,
    ...(request.label && normalizeName(request.label) !== normalizeName(zone.label)
      ? { zoneSourceLabel: request.label }
      : {}),
    geometrySource: zone.geometrySource,
    geometryUrl: zone.geometryUrl,
    geometryExtent: zone.extent || null,
    pageUrl: url || null,
    ...(zone.pageUrl ? { listUrl: zone.pageUrl } : {}),
    ...(isWorld ? { worldPoint: true } : { regionPoint: true }),
  };
  return {
    ok: true,
    place,
    basis: 'point-derive',
    method: isWorld
      ? 'point d’échelle mondiale, pas de pays (zone mondiale lue dans la page OMS)'
      : `point de région, pas de pays (zone ${zone.label} lue dans la page OMS)`,
    proof,
    zonePoint: true,
    policy: STEP4_POLICY,
  };
}

/* ---------- disease-outbreaks : titre -> pays, ville ou zone géocodée ---------- */

async function whoTitles() {
  const base =
    'https://www.who.int/api/emergencies/diseaseoutbreaknews?sf_provider=dynamicProvider372&sf_culture=en&$select=Title,PublicationDate,UrlName,ItemDefaultUrl,Summary,Overview,FormattedDate';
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
  { total = rows.length, geocode, research = null, now = NOW, zones = null } = {},
) {
  const groups = new Map();
  const blocked = [];
  let placedRecords = 0;

  const addDiseaseGroup = (place, method, proof, basis, title, preferProof = false) => {
    if (!validCoordinates(place)) return false;
    const code = [place.iso3, place.iso2].find((value) => value && !String(value).startsWith('-')) || place.name;
    const zonePoint = Boolean(
      place.regionPoint ||
        place.worldPoint ||
        proof?.regionPoint ||
        proof?.worldPoint ||
        proof?.zoneKind,
    );
    const groupKey =
      basis === 'point-derive'
        ? zonePoint
          ? `zone:${place.worldPoint || proof?.worldPoint ? 'world' : 'region'}:${normalizeName(place.name || place.label || code)}|point`
          : `lieu:${normalizeName(place.name || place.label || code)}|lieu`
        : `${code}|pays`;
    const group = groups.get(groupKey) || {
      place,
      method,
      proof,
      basis,
      count: 0,
      titles: [],
      proofs: [],
      regionPoint: Boolean(place.regionPoint || proof?.regionPoint),
      worldPoint: Boolean(place.worldPoint || proof?.worldPoint),
    };
    if (place.regionPoint || proof?.regionPoint) group.regionPoint = true;
    if (place.worldPoint || proof?.worldPoint) group.worldPoint = true;
    const proofKind = String(proof?.kind || '');
    const currentKind = String(group.proof?.kind || '');
    if (
      preferProof &&
      ['web-search', 'ai-analysis'].includes(proofKind) &&
      !['web-search', 'ai-analysis'].includes(currentKind)
    ) {
      group.proof = proof;
      group.method = method;
    }
    if (proof) group.proofs.push(proof);
    group.count += 1;
    if (title && group.titles.length < 6 && !group.titles.includes(title)) group.titles.push(title);
    groups.set(groupKey, group);
    return true;
  };

  for (const row of rows) {
    const title = String(row?.Title || row?.title || '');
    const country = index.matchText(title, { allowIso2: true, allowIso3: true })?.entry || null;
    let place = null;
    let method = '';
    let proof = null;
    let basis = null;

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
      basis = 'pays-derive';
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
          basis = 'point-derive';
          break;
        }
        failures.push(`${candidate}: ${result?.reason || 'non résolu'}`);
      }
      if (!place && research) {
        const investigated = await resolveWhoRow(row, index, { geocode, research, zones });
        if (investigated?.ok) {
          const items =
            Array.isArray(investigated.places) && investigated.places.length
              ? investigated.places
              : validCoordinates(investigated.place)
                ? [{ place: investigated.place, proof: investigated.proof }]
                : [];
          const resolvedBasis = investigated.basis || 'pays-derive';
          const resolvedMethod = investigated.method || 'pays identifié par recherche Internet';
          let added = 0;
          for (const item of items) {
            if (
              addDiseaseGroup(
                item.place,
                resolvedMethod,
                item.proof || investigated.proof,
                resolvedBasis,
                title,
                true,
              )
            ) {
              added += 1;
            }
          }
          if (added) {
            placedRecords += 1;
            continue;
          }
          blocked.push({
            key: title,
            cause: `recherche Internet sans lieu fiable (${String(
              investigated.reason || 'pays résolu sans centre valide',
            ).slice(0, 260)})`,
          });
          continue;
        }
        blocked.push({
          key: title,
          cause: `recherche Internet sans lieu fiable (${String(
            investigated?.reason || 'aucune réponse',
          ).slice(0, 260)})`,
        });
        continue;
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

    if (addDiseaseGroup(place, method, proof, basis || 'pays-derive', title)) {
      placedRecords += 1;
    } else {
      blocked.push({ key: title, cause: `pays « ${place?.name || '?'} » sans centre Natural Earth valide` });
    }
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
    basis: group.basis || (group.method === 'pays du titre' ? 'pays-derive' : 'point-derive'),
    proof: group.proof,
    ...(group.proofs.length > 1 ? { proofs: group.proofs } : {}),
    ...(group.regionPoint ? { regionPoint: true } : {}),
    ...(group.worldPoint ? { worldPoint: true } : {}),
  }));
  return {
    total,
    placed: placedRecords,
    points,
    blocked: blockedSummary(blocked),
    unplacedTitles: blocked.map((item) => item.key),
    now,
  };
}

export async function deriveDisease(
  index,
  { geocode, research = null, whoTitlesImpl = whoTitles, now = NOW, zones = null, zoneOptions = {} } = {},
) {
  const { total, rows } = await whoTitlesImpl();
  const zoneCatalogue = zones || (await loadZoneCatalogue(zoneOptions));
  return deriveDiseaseFromRows(rows, index, { total, geocode, research, now, zones: zoneCatalogue });
}

/* ---------- displacement : fiche -> pays d'origine, sinon pays d'asile ---------- */

export function deriveDisplacement(index, payload, { now = NOW } = {}) {
  const records = payload.records || [];
  const groups = new Map();
  const blocked = [];
  const fallbackOrigins = new Map();
  let fallbackCount = 0;
  let withoutOriginCount = 0;

  const lookup = (iso, name) => {
    const byIso = index.countryByCode(iso);
    if (byIso) return byIso;
    // Normalisation générique : qualificatif entre parenthèses retiré et
    // abréviation « Rep. » développée, puis correspondance exacte seulement.
    // Le repli par mot-clé ferait passer « French Guiana » pour « Guyana »
    // ou « Rep. of Moldova » pour la Corée du Sud.
    const cleaned = String(name || '')
      .replace(/\([^)]*\)/g, ' ')
      .replace(/\bRep\b\.?/gi, 'Republic')
      .replace(/\s+/g, ' ')
      .trim();
    return index.lookupName?.(normalizeName(cleaned)) || null;
  };

  // Zone d'asile composée (ex. « Serbia and Kosovo: S/RES/1244 (1999) ») :
  // le pays d'asile n'est pas un pays unique, mais la zone nommée par le
  // libellé existe dans Natural Earth. On essaie chaque nom cité, on garde le
  // dernier reconnu (le nom propre cité en dernier, pas le qualificatif), et
  // la preuve dit que c'est une zone, pas un pays reconnu.
  const zoneLookup = (name) => {
    const raw = String(name || '');
    if (!raw.trim()) return null;
    const cleaned = raw.replace(/\([^)]*\)/g, ' ').replace(/\bRep\b\.?/gi, 'Republic');
    const pieces = cleaned
      .split(/[:;\/,]|\band\b/i)
      .map((piece) => piece.replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    const candidates = [cleaned, ...pieces];
    let last = null;
    for (const candidate of candidates) {
      const found = lookup(null, candidate);
      if (found && validCoordinates(found)) last = found;
    }
    if (!last) return null;
    const resolution = /S\/RES\/\s*\d+/i.exec(raw)?.[0] || null;
    return { place: last, resolution };
  };

  for (const record of records) {
    const origin = lookup(record.originIso, record.origin);
    const originMissing = !origin || !validCoordinates(origin);
    const directAsylum = originMissing ? lookup(record.asylumIso, record.asylum) : null;
    const zoneAsylum = originMissing && !directAsylum ? zoneLookup(record.asylum) : null;
    const asylum = directAsylum || zoneAsylum?.place || null;
    if (originMissing) {
      withoutOriginCount += 1;
      const originKey = `${record.origin || 'origine inconnue'}|${record.originIso || ''}`;
      fallbackOrigins.set(originKey, (fallbackOrigins.get(originKey) || 0) + 1);
    }
    const place = origin || asylum;
    if (!place || !validCoordinates(place)) {
      record.position = originMissing
        ? "pays d'origine sans point — pays d'asile non reconnu en un pays unique"
        : "pays d'origine non reconnu dans le référentiel Natural Earth";
      blocked.push({
        key: `${record.year || '?'} · ${record.origin || 'origine inconnue'} → ${record.asylum || 'asile inconnu'}`,
        cause: originMissing
          ? `pays d’origine « ${record.origin || record.originIso || '?'} » sans point et pays d’asile « ${record.asylum || record.asylumIso || '?'} » non reconnu en un pays unique`
          : `pays d’origine « ${record.origin || record.originIso || '?'} » non reconnu`,
      });
      continue;
    }
    const zoneMode = originMissing && Boolean(zoneAsylum);
    const method = origin ? "pays d'origine" : zoneMode ? "zone d'asile" : "pays d'asile";
    if (originMissing) {
      fallbackCount += 1;
      if (zoneMode) {
        const label = zoneAsylum.resolution
          ? `zone S/RES/1244 (${place.name}, Natural Earth), pas un pays reconnu`
          : `zone publiée (${place.name}, Natural Earth), pas un pays unique`;
        record.position =
          `pays d'origine sans point dans le référentiel Natural Earth — point posé sur la ${label}`;
      } else {
        record.position =
          "pays d'origine sans point dans le référentiel Natural Earth — point posé au centre du pays d'asile";
      }
    } else {
      record.position = "point dérivé du pays d'origine · référentiel Natural Earth 1:10m admin-0";
    }
    const proof = {
      kind: zoneMode ? 'zone' : 'pays',
      text: origin
        ? String(record.origin || record.originIso || '')
        : String(record.asylum || record.asylumIso || ''),
      geocoder: zoneMode
        ? 'Natural Earth (zone nommée par le libellé du pays d’asile)'
        : 'Natural Earth (nom/ISO du pays)',
      matched: place.name,
      precision: origin
        ? 'centre du pays (Natural Earth)'
        : zoneMode
          ? zoneAsylum.resolution
            ? `point de la zone ${place.name} (Natural Earth) — zone S/RES/1244, pas un pays reconnu`
            : `point de la zone ${place.name} (Natural Earth) — point de zone, pas l'objet`
          : "pays d'origine sans point dans le référentiel Natural Earth — point posé au centre du pays d'asile (pas le pays d'origine)",
      source: place.centerSource,
      url: 'https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-admin-0-countries/',
      excerpt: `${record.year || '?'} · ${record.origin || record.originIso || 'origine inconnue'} → ${record.asylum || record.asylumIso || 'asile inconnu'} · point Natural Earth : ${place.name}`,
      ...(origin
        ? {}
        : {
            fallback: true,
            origin: String(record.origin || record.originIso || ''),
            originIso: String(record.originIso || ''),
            ...(zoneMode
              ? {
                  zone: String(record.asylum || ''),
                  zoneName: place.name,
                  ...(zoneAsylum.resolution ? { resolution: zoneAsylum.resolution } : {}),
                  note: zoneAsylum.resolution
                    ? 'zone S/RES/1244, pas un pays reconnu'
                    : "point de zone, pas l'objet",
                }
              : {}),
          }),
    };
    const code = [place.iso2, place.iso3].find((value) => value && !String(value).startsWith('-')) || place.name;
    const groupKey = `${code}|${method}`;
    const group = groups.get(groupKey) || { place, method, proof, count: 0, basis: zoneMode ? 'zone-derive' : 'pays-derive' };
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
    basis: group.basis || 'pays-derive',
    proof: group.proof,
    proofs: [group.proof],
  }));
  const placed = points.reduce((sum, point) => sum + point.count, 0);
  const summary = blockedSummary(blocked);
  const fallbacks = [...fallbackOrigins.entries()]
    .map(([key, count]) => {
      const [origin, iso] = key.split('|');
      return { origin, iso: iso || null, count };
    })
    .sort((left, right) => right.count - left.count || left.origin.localeCompare(right.origin));
  payload.points = points;
  payload.drawn = placed;
  payload.meta = {
    ...(payload.meta || {}),
    'Référentiel de position': 'référentiel Natural Earth 1:10m admin-0',
    'Fiches sans point de pays': String(withoutOriginCount),
    'Repli pays d’asile': String(fallbackCount),
    'Points de pays': String(points.length),
  };
  payload.derived = {
    at: now,
    method:
      "centre du pays d'origine de la fiche ; à défaut, centre du pays d'asile ou de la zone d'asile nommée (Natural Earth)",
    total: records.length,
    placed,
    unmatched: blocked.length,
    points: points.length,
    derivedPoints: points.length,
    unplacedTitles: blocked.map((item) => item.key),
    blocked: summary,
    fallbacks: {
      count: fallbackCount,
      withoutOrigin: withoutOriginCount,
      cause:
        "pays d'origine absent du référentiel Natural Earth 1:10m (territoires non indexés, apatrides ou inconnus) — point posé au centre du pays d'asile, ou sur la zone d'asile nommée (ex. zone S/RES/1244, pas un pays reconnu), pas au pays d'origine",
      byOrigin: fallbacks,
    },
    note: blocked.length
      ? `${placed} fiches sur ${records.length} posées en ${points.length} points ; ${blocked.length} fiches bloquées : ${summary.causes.slice(0, 3).map((item) => `${item.count} × ${item.cause}`).join(' · ')}`
      : `${placed} fiches sur ${records.length} posées en ${points.length} points ; chaque fiche a un pays${fallbackCount ? ` (${fallbackCount} fiches sans point d'origine repliées sur le pays d'asile)` : ''}.`,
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
  const research = createResearchClient({ cacheFile: RESEARCH_CACHE });

  for (const id of ['sanctions', 'sanctions-uk', 'sanctions-eu', 'statistical-observations']) {
    const payload = read(id);
    const authority =
      id === 'statistical-observations'
        ? null
        : await deriveAuthoritySeat(payload, index, { geocode });
    let resolutions = null;
    if (id === 'sanctions-eu') {
      const investigated = await researchSanctionsBlocked(id, payload, index, {
        authority,
        research,
        geocode,
        now: NOW,
      });
      resolutions = new Map([...investigated.resolved, ...investigated.failures]);
    }
    const result = deriveGroups(id, payload, index, { authority, resolutions, now: NOW });
    payload.points = result.points;
    payload.drawn = result.placed;
    payload.derived = {
      at: NOW,
      method:
        id === 'statistical-observations'
          ? "centre du pays (Natural Earth), pays de l'observation"
          : "centre du pays du régime ; siège de l'autorité déduit du pays ou de l'adresse publiés par la source pour un programme global ; recherche Internet et analyse IA pour les programmes ou entités bloqués",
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

  const disease = await deriveDisease(index, { geocode, research, now: NOW });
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
    payload.count = jam.points.length;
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
  research.flush();
  console.log('recherche', JSON.stringify(research.stats()));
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
