/**
 * Le point d'une entrée de catalogue : publié s'il existe, sinon dérivé
 * depuis les données du jeu, avec sa preuve.
 *
 * Règle du projet : aucune donnée localisable ne reste hors carte faute de
 * coordonnées. Un point dérivé n'est jamais présenté comme publié :
 * `geography.basis` vaut `point-lu` pour une coordonnée lue dans la source,
 * `point-derive` pour un nom ou une adresse géocodés, `pays-derive` pour le
 * centre de la forme du pays, `emprise` n'est qu'une preuve de repli.
 *
 * Les noms de lieux sont résolus par un géocodeur mondial (Nominatim / OSM), pas
 * par une table de villes. Le code source ne contient aucune liste de lieux.
 * Le contexte du jeu (pays, éditeur, titre, couverture) sert à départager un
 * nom ambigu ; sans arbitrage possible, le repli est le centre du pays, jamais
 * une position inventée.
 */
import fs from 'node:fs';
import path from 'node:path';

import { countryCentre } from './countryCentre.mjs';
import { spatialPosition } from './ckanCensus/geography.mjs';

export const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';
export const GEOCODER_NAME = 'Nominatim (OpenStreetMap)';
export const COUNTRY_SHAPE_SOURCE = 'Natural Earth 1:10m (country-centre)';
export const SPATIAL_SOURCE = 'emprise spatiale publiée (CKAN)';

const ADDRESS_KEYS = [
  'address',
  'adresse',
  'street',
  'rue',
  'postal_address',
  'location_address',
  'addr',
];
const PLACE_KEYS = [
  'city',
  'town',
  'ville',
  'commune',
  'municipality',
  'municipalite',
  'locality',
  'localite',
  'place',
  'lieu',
  'district',
  'county',
  'comte',
  'region',
  'departement',
  'department',
  'state',
  'province',
  'oblast',
  'hromada',
  'municipio',
  'provincia',
  'gemeinde',
  'stadt',
  'kunta',
];

const STREET_WORD =
  /(?:street|st\.?|road|rd\.?|avenue|ave\.?|boulevard|blvd\.?|drive|lane|way|square|court|crescent|highway|rue|chemin|allée|impasse|quai|platz|straße|strasse|calle|avenida|rua|via|piazza)\b/i;
const ADDRESS_IN_TEXT = new RegExp(
  `(?:^|[\\s,(])\\d{1,5}[A-Za-z]?\\s+(?:[\\p{L}0-9.'’-]+\\s+){0,4}${STREET_WORD.source}(?:[^.;|]{0,80})`,
  'iu',
);

/** Coordonnées valides : nombres finis, bornes du globe, jamais le zéro nul. */
export function validCoordinates(point) {
  if (!point || typeof point !== 'object') return null;
  const rawLat = point.lat;
  const rawLon = point.lon;
  if (rawLat === null || rawLat === undefined || rawLon === null || rawLon === undefined) return null;
  if (String(rawLat).trim() === '' || String(rawLon).trim() === '') return null;
  const lat = Number(rawLat);
  const lon = Number(rawLon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  if (lat === 0 && lon === 0) return null;
  return { lat, lon };
}

function textOf(value, limit = 500) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') return '';
  return String(value).replace(/\s+/g, ' ').trim().slice(0, limit);
}

function extrasOf(value) {
  if (!value) return {};
  let parsed = value;
  if (typeof value === 'string') {
    try {
      parsed = JSON.parse(value || '{}');
    } catch {
      return {};
    }
  }
  const out = {};
  if (Array.isArray(parsed)) {
    for (const entry of parsed) {
      const key = textOf(entry?.key, 120);
      const val = textOf(entry?.value, 500);
      if (key && val) out[key] = val;
    }
    return out;
  }
  if (parsed && typeof parsed === 'object') {
    for (const [key, val] of Object.entries(parsed)) {
      const text = textOf(val, 500);
      if (key && text) out[key] = text;
    }
  }
  return out;
}

function cutLabel(value) {
  return textOf(value, 160)
    .split(/\s+[|–—]\s+|\s+-\s+|,|;|\(/)[0]
    .trim();
}

const PLACE_PREFIX =
  /^(?:city of|ville de|ville d['’]|commune de|commune d['’]|municipalité de|municipalité d['’]|municipalidad de|municipio de|município de|prefeitura(?: municipal)? de|câmara municipal de|comune di|città di|ayuntamiento de|concejo(?: municipal)? de|gobierno(?: autónomo)? municipal de|alcaldía(?: municipal)? de|district of|borough of|town of|village of|township of|shire of|county of|region of|région de|région d['’]|province of|province de|province du|provincia de|departamento de|canton de|canton du|canton d['’]|région|kanton|stadt|gemeinde|obec|gmina|miasto)\s*(.+)$/i;
const PLACE_SUFFIX =
  /^(.+?)\s+(?:county council|city (?:&|and) county council|city council|borough council|district council|shire council|town council|community council|regional council|municipal council|council|municipality|municipalité|commune|ville|stadt|gemeinde|kommune|kommun|municipalidad|municipio|prefeitura|câmara municipal|comune|provincia|province|county|borough|district|shire|parish|township|hromada|gromada|oblast|raion|м[іi]ська рада|міської ради|селищна рада|селищної ради|сільська рада|сільської ради|районна рада|районної ради|обласна рада|обласної ради|métropole)$/iu;
const TITLE_PREFIX =
  /^(?:commune|ville|municipalité|municipalidad|municipio|município|prefeitura|province|provincia|departamento|canton|région)\s+(?:(?:de|du|des|of|del|da|do|di|la)\s+|d['’])?(.+?)(?:\s*[–—:|(].*)?$/i;
const GENERIC_PLACE =
  /^(?:department|ministry|ministère|office|service|direction|agency|authority|commission|bureau|institut|institute|centre|center|national|federal|central|government|gouvernement|state|country|regional|régional|régionale|environment|health|education|transport|statistics|stats|data|the environment|open data)$/i;
const ADMIN_TAIL =
  /(?:\s+(?:council|county|district|borough|shire|municipality|municipalité|commune|ville|city|open data|data hub|data|metropolitan|métropole))$/i;

function cleanPlace(value) {
  let text = cutLabel(value);
  for (let guard = 0; guard < 4; guard += 1) {
    const next = text.replace(ADMIN_TAIL, '');
    if (next === text) break;
    text = next;
  }
  text = text
    .replace(
      /^(?:виконавчий комітет|виконком|управління|департамент|секретаріат|відділ|комунальне підприємство|служба|інспекція|адміністрація|міська рада|обласна рада|районна рада)\s+/iu,
      '',
    )
    .replace(/\s+(?:&|and)\s*$/i, '')
    .replace(/['’]s$/i, '')
    .trim();
  if (text.length < 2 || text.length > 80) return null;
  if (GENERIC_PLACE.test(text)) return null;
  if (/^(?:the|la|le|les|de|du|des|of|and|et|au|aux)\b/i.test(text)) return null;
  const words = text.split(/\s+/).filter(Boolean);
  if (!words.length || words.length > 6) return null;
  return text;
}

function placeFromOrganization(value) {
  const original = textOf(value, 160);
  if (!original) return null;
  const first = original.split(/\s+\|\s+/)[0].trim();
  let match = PLACE_PREFIX.exec(first);
  if (match) {
    const place = cleanPlace(match[1].replace(/\s+(?:council|open data|data hub)$/i, ''));
    if (place) return { place, original, query: place };
  }
  match = PLACE_SUFFIX.exec(first);
  if (match) {
    const place = cleanPlace(match[1]);
    if (!place) return null;
    // En cyrillique, la requête complète (« Вінницька міська рада ») donne
    // souvent la ville ; le radical seul serait une oblast.
    const query = /[\u0400-\u04FF]/.test(original) ? original : place;
    return { place, original, query };
  }
  return null;
}

function placeFromTitle(value) {
  const original = textOf(value, 160);
  if (!original) return null;
  const match = TITLE_PREFIX.exec(original);
  if (!match) return null;
  const place = cleanPlace(match[1]);
  if (!place) return null;
  return { place, original, query: place };
}

function addressInText(value) {
  const text = textOf(value, 1500);
  if (!text) return null;
  const match = ADDRESS_IN_TEXT.exec(text);
  if (!match) return null;
  const address = match[0].replace(/^[\s,(]+/, '').trim().slice(0, 160);
  return address.length >= 6 ? address : null;
}

/**
 * Le candidat de localisation d'un jeu, dans l'ordre du plus précis au plus
 * général : adresse déclarée, lieu déclaré (extras), emprise ou lieu publié
 * dans `spatial`, adresse dans le texte, éditeur local, titre local.
 */
export function locationCandidateOf(row = {}) {
  const extras = extrasOf(row.extras);
  for (const key of ADDRESS_KEYS) {
    const address = textOf(extras[key] ?? row[key], 240);
    if (!address) continue;
    const city = textOf(extras.city || extras.ville || extras.locality || extras.commune, 120);
    const text = city && !address.toLowerCase().includes(city.toLowerCase()) ? `${address}, ${city}` : address;
    return { kind: 'address', text, original: text, query: text, field: `extras.${key}` };
  }
  for (const key of PLACE_KEYS) {
    const place = textOf(extras[key], 160);
    if (!place || spatialPosition(place)) continue;
    return { kind: 'place', text: place, original: place, query: place, field: `extras.${key}` };
  }
  const spatialText = textOf(row.spatial, 1200);
  if (spatialText) {
    const position = spatialPosition(spatialText);
    const valid = validCoordinates(position);
    if (valid)
      return {
        kind: 'emprise',
        point: valid,
        text: spatialText.slice(0, 160),
        original: spatialText.slice(0, 160),
        field: 'spatial',
      };
    return {
      kind: 'place',
      text: spatialText,
      original: spatialText,
      query: spatialText,
      field: 'spatial',
    };
  }
  const address = addressInText(`${row.title || ''} ${row.notes || ''}`);
  if (address)
    return { kind: 'address', text: address, original: address, query: address, field: 'texte' };
  const organization = placeFromOrganization(row.organization || row.publisher);
  if (organization)
    return {
      kind: 'place',
      text: organization.place,
      original: organization.original,
      query: organization.query,
      field: 'editeur',
    };
  const title = placeFromTitle(row.title);
  if (title)
    return {
      kind: 'place',
      text: title.place,
      original: title.original,
      query: title.query,
      field: 'titre',
    };
  return null;
}

export function geocodeKey(country, candidate) {
  const code = String(country || '').toUpperCase();
  const kind = candidate?.kind || 'place';
  const query = String(candidate?.query || candidate?.text || '').toLowerCase().trim();
  return `${code}|${kind}|${query}`;
}

/**
 * Nominatim (OpenStreetMap) : géocodeur mondial. Aucune table locale de
 * villes. Le pays est passé en filtre (`countrycodes`) et le centre du pays
 * en biais (`viewbox`) ; le cache et le rythme d'un appel par seconde sont
 * tenus par `geocodeCatalogueLocations`.
 */
export async function nominatimGeocoder({ query, country, centre, fetchImpl = fetch, timeoutMs = 10000, language = null, polygon = false }) {
  const text = textOf(query, 240);
  if (!text) return [];
  const url = new URL(NOMINATIM_URL);
  url.searchParams.set('q', text);
  url.searchParams.set('format', 'jsonv2');
  url.searchParams.set('limit', '5');
  url.searchParams.set('addressdetails', '1');
  if (language) url.searchParams.set('accept-language', language);
  if (polygon) {
    url.searchParams.set('polygon_geojson', '1');
    url.searchParams.set('polygon_threshold', '0.02');
  }
  if (country) url.searchParams.set('countrycodes', String(country).toLowerCase());
  if (centre && Number.isFinite(Number(centre.lat)) && Number.isFinite(Number(centre.lon))) {
    const span = 8;
    const west = Math.max(-180, Number(centre.lon) - span);
    const east = Math.min(180, Number(centre.lon) + span);
    const south = Math.max(-90, Number(centre.lat) - span);
    const north = Math.min(90, Number(centre.lat) + span);
    url.searchParams.set('viewbox', `${west},${north},${east},${south}`);
  }
  const signal = typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(timeoutMs) : undefined;
  const res = await fetchImpl(url.href, {
    headers: {
      'User-Agent': 'Sextant-catalogue/1.0 (https://github.com/Jazzyrux/sextant)',
      Accept: 'application/json',
    },
    signal,
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = await res.json();
  const out = [];
  for (const item of Array.isArray(body) ? body : []) {
    const valid = validCoordinates({ lat: item?.lat, lon: item?.lon });
    if (!valid) continue;
    const display = textOf(item.display_name, 300);
    const firstName = display.split(',')[0].trim();
    const addresstype = textOf(item.addresstype, 40).toLowerCase() || null;
    out.push({
      ...valid,
      name: textOf(item.name || firstName || display, 160) || text.slice(0, 160),
      label: display || text.slice(0, 160),
      countryCode:
        textOf(item.address?.country_code || item.country_code, 8).toUpperCase() || null,
      type: addresstype || textOf(item.type || item.category, 40).toLowerCase() || null,
      addresstype,
      geometry:
        polygon && item?.geojson && ['Polygon', 'MultiPolygon'].includes(item.geojson.type)
          ? item.geojson
          : null,
      importance: Number.isFinite(Number(item.importance)) ? Number(item.importance) : 0,
      placeRank: Number.isFinite(Number(item.place_rank)) ? Number(item.place_rank) : 99,
    });
  }
  return out;
}

const CONTEXT_STOP = new Set([
  'the',
  'and',
  'of',
  'de',
  'la',
  'le',
  'les',
  'des',
  'du',
  'et',
  'city',
  'county',
  'council',
  'ville',
  'commune',
  'municipality',
  'municipalite',
  'municipalidad',
  'municipio',
  'data',
  'open',
  'dataset',
  'department',
  'office',
]);

function tokensOf(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9\u0400-\u04ff]+/i)
    .filter((token) => token.length >= 3 && !CONTEXT_STOP.has(token));
}

function distanceKm(a, b) {
  const rad = (deg) => (deg * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}

const PLACE_TYPES =
  /^(?:country|state|region|province|county|district|city|town|village|municipality|borough|suburb|locality|island|hamlet)$/;

/**
 * Résout un candidat avec le contexte du jeu. Un nom ambigu est départagé par
 * le pays, le type de résultat et les mots du titre/éditeur/couverture ; s'il
 * reste deux positions éloignées sans arbitre, on rend `ok:false` pour laisser
 * le repli pays parler, plutôt que d'inventer un point.
 */
export async function resolveGeocoded(candidate, {
  country = null,
  row = {},
  geocoder = nominatimGeocoder,
  geocoderName = GEOCODER_NAME,
} = {}) {
  if (!candidate || candidate.kind === 'emprise') return { ok: false, reason: 'aucun nom à géocoder' };
  const code = String(country || '').toUpperCase() || null;
  const centre = code ? countryCentre(code) : null;
  const queries = [String(candidate.query || candidate.text || '').trim()];
  const cleaned = String(candidate.text || '').trim();
  if (cleaned && !queries.some((q) => q.toLowerCase() === cleaned.toLowerCase())) queries.push(cleaned);
  let results = [];
  let lastError = null;
  for (const query of queries) {
    if (!query) continue;
    try {
      const found = await geocoder({ query, country: code, centre, candidate, row });
      if (Array.isArray(found) && found.length) {
        results = found;
        break;
      }
    } catch (error) {
      lastError = error;
    }
  }
  if (!results.length && lastError) {
    return {
      ok: false,
      transient: true,
      reason: `géocodeur indisponible (${String(lastError?.message || lastError).slice(0, 120)})`,
    };
  }
  const valid = (Array.isArray(results) ? results : [])
    .map((result) => ({ ...result, ...(validCoordinates(result) || {}) }))
    .filter((result) => validCoordinates(result) && !(Number(result.lat) === 0 && Number(result.lon) === 0));
  const inCountry = code
    ? valid.filter((result) => !result.countryCode || String(result.countryCode).toUpperCase() === code)
    : valid;
  if (!inCountry.length)
    return { ok: false, reason: valid.length ? `aucun résultat dans le pays ${code}` : 'aucun résultat' };

  const context = new Set(
    tokensOf(`${row.title || ''} ${row.organization || row.publisher || ''} ${row.spatial || ''} ${row.notes || ''}`),
  );
  const queryText = String(candidate.query || candidate.text || '').toLowerCase().trim();
  const scored = inCountry.map((result) => {
    const type = String(result.type || '').toLowerCase();
    let score = PLACE_TYPES.test(type) ? 30 : /^(?:house|street|other)$/.test(type) ? -10 : 0;
    if (result.name && String(result.name).toLowerCase().trim() === queryText) score += 8;
    if (Number.isFinite(Number(result.importance)))
      score += Math.min(15, Math.max(0, Number(result.importance) * 20));
    if (Number.isFinite(Number(result.placeRank))) {
      const rank = Number(result.placeRank);
      if (rank <= 16) score += 5;
      else if (rank <= 20) score += 2;
    }
    const labelTokens = new Set(tokensOf(`${result.label || ''} ${result.name || ''}`));
    for (const token of labelTokens) if (context.has(token)) score += 3;
    return { ...result, score };
  });
  scored.sort((left, right) => right.score - left.score || String(left.label || '').localeCompare(String(right.label || '')));
  const top = scored[0];
  const rivals = scored
    .slice(1)
    .filter((result) => distanceKm(top, result) > 75 && result.score >= top.score - 3);
  if (rivals.length && top.score <= rivals[0].score)
    return { ok: false, reason: `nom ambigu (${scored.length} résultats)` };

  return {
    ok: true,
    lat: Number(top.lat),
    lon: Number(top.lon),
    name: top.name || top.label || candidate.text,
    label: top.label || top.name || candidate.text,
    kind: candidate.kind === 'address' ? 'adresse' : 'lieu',
    text: candidate.original || candidate.text,
    geocoder: geocoderName,
    matched: top.label || top.name || candidate.text,
    precision: candidate.kind === 'address' ? 'adresse géocodée (approximatif)' : 'approximatif (nom de lieu géocodé)',
    geometry: top.geometry || null,
  };
}

/**
 * Construit la géographie d'une entrée : point publié, sinon point dérivé
 * (emprise, nom/adresse géocodé, centre du pays). Sans pays reconnu, renvoie
 * un blocage explicite au lieu d'un point inventé.
 */
export function deriveGeography(row = {}, { point = null, geocoded = null, geocoderName = GEOCODER_NAME } = {}) {
  const published = validCoordinates(point);
  if (published) {
    return {
      basis: 'point-lu',
      point: { ...published, name: point?.name || null },
    };
  }
  const country = String(row.country || '').toUpperCase() || null;
  const candidate = locationCandidateOf(row);
  if (candidate?.kind === 'emprise' && validCoordinates(candidate.point)) {
    const position = validCoordinates(candidate.point);
    return {
      basis: 'point-derive',
      derived: true,
      country,
      point: { ...position, name: candidate.text.slice(0, 80) || 'emprise publiée' },
      proof: {
        kind: 'emprise',
        text: candidate.text,
        geocoder: SPATIAL_SOURCE,
        matched: 'centroïde de l’emprise publiée',
        precision: 'approximatif — centre de l’emprise publiée',
      },
    };
  }
  const key = country && candidate ? geocodeKey(country, candidate) : null;
  let hit = null;
  if (key && geocoded) {
    hit = geocoded instanceof Map ? geocoded.get(key) : geocoded[key];
    if (!hit && typeof geocoded === 'function') hit = geocoded(key, candidate, row);
  }
  const resolved = validCoordinates(hit);
  if (hit?.ok && resolved) {
    return {
      basis: 'point-derive',
      derived: true,
      country,
      point: { ...resolved, name: hit.name || candidate.text.slice(0, 80) },
      proof: {
        kind: hit.kind || candidate?.kind || 'lieu',
        text: hit.text || candidate?.original || candidate?.text || '',
        geocoder: hit.geocoder || geocoderName,
        matched: hit.matched || hit.label || hit.name || '',
        precision: hit.precision || 'approximatif (point dérivé)',
      },
    };
  }
  const centre = country ? countryCentre(country) : null;
  const centrePoint = validCoordinates(centre);
  if (centrePoint) {
    const proof = {
      kind: 'pays',
      text: centre.name,
      geocoder: COUNTRY_SHAPE_SOURCE,
      matched: `${centre.name} (${centre.code3})`,
      precision: 'approximatif — centre du pays',
    };
    if (candidate && candidate.kind !== 'emprise') {
      const label = String(candidate.original || candidate.text || '').slice(0, 90);
      const reason = hit && !hit.ok ? hit.reason : 'non géocodé dans ce passage';
      proof.note = `lieu « ${label} » non résolu (${reason}) — repli centre du pays`;
    }
    return {
      basis: 'pays-derive',
      derived: true,
      country,
      point: { lat: centrePoint.lat, lon: centrePoint.lon, name: centre.name },
      proof,
    };
  }
  const reason = candidate
    ? `nom « ${String(candidate.original || candidate.text || '').slice(0, 90)} » non géocodé${hit && !hit.ok ? ` (${hit.reason})` : ''} et pays « ${country || '?'} » sans centre connu`
    : `aucune coordonnée, aucun lieu lisible et pays « ${country || '?'} » sans centre connu`;
  return {
    basis: 'aucune',
    country,
    blocked: {
      cause: reason,
      needed: 'ajouter un code pays ISO reconnu ou une ressource publiant une géométrie ou des coordonnées',
    },
  };
}

/**
 * Géocode en lot les candidats des jeux qui n'ont pas de point publié.
 * Le cache (fichier JSON) évite de redemander le même lieu au passage suivant ;
 * `budget` borne les appels réseau d'un passage, les autres jeux gardent le
 * repli centre du pays, déjà posé par `deriveGeography`.
 */
export async function geocodeCatalogueLocations({
  db,
  geocoder = nominatimGeocoder,
  geocoderName = GEOCODER_NAME,
  cacheFile = null,
  budget = 300,
  delayMs = 1100,
  concurrency = 1,
  fetchImpl = fetch,
} = {}) {
  if (!db) return new Map();
  let cache = null;
  if (cacheFile && fs.existsSync(cacheFile)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
      if (parsed && typeof parsed.entries === 'object' && parsed.entries)
        cache = parsed;
    } catch {
      cache = null;
    }
  }
  const entries = cache?.entries || {};
  let changed = false;
  const select = db.prepare(`
    SELECT d.id, d.portal, d.title, d.organization, d.notes, d.spatial, d.extras,
           d.country, d.points, p.lat AS point_lat, p.lon AS point_lon
    FROM census_datasets d
    LEFT JOIN census_points p
      ON p.dataset_id = d.id
     AND p.seq = (SELECT MIN(seq) FROM census_points WHERE dataset_id = d.id)
    WHERE d.resources IS NOT NULL AND d.resources <> '[]'
  `);
  const pending = new Map();
  for (const row of select.iterate()) {
    if (validCoordinates({ lat: row.point_lat, lon: row.point_lon })) continue;
    const candidate = locationCandidateOf(row);
    if (!candidate || candidate.kind === 'emprise') continue;
    const code = String(row.country || '').toUpperCase();
    if (!code) continue;
    const key = geocodeKey(code, candidate);
    if (Object.prototype.hasOwnProperty.call(entries, key)) continue;
    if (!pending.has(key)) pending.set(key, { key, candidate, row: { ...row, country: code }, count: 0 });
    pending.get(key).count += 1;
  }
  // Les noms qui couvrent le plus de jeux passent d'abord : un passage borné
  // pose ainsi le plus de points précis possible.
  const queue = [...pending.values()].sort((left, right) => right.count - left.count);
  let used = 0;
  const saveCache = () => {
    if (!cacheFile || !changed) return;
    fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
    fs.writeFileSync(cacheFile, JSON.stringify({ version: 1, entries }));
  };
  // Un seul appel à la fois vers le géocodeur public, quel que soit le nombre
  // de travailleurs : Nominatim demande au plus une requête par seconde.
  let nextCallAt = 0;
  const politeGeocoder = async (args) => {
    const now = Date.now();
    const wait = Math.max(0, nextCallAt - now);
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    nextCallAt = Date.now() + Math.max(0, delayMs);
    return geocoder({ ...args, fetchImpl });
  };
  const runOne = async (item) => {
    if (used >= budget) return;
    used += 1;
    const result = await resolveGeocoded(item.candidate, {
      country: item.row.country,
      row: item.row,
      geocoder: politeGeocoder,
      geocoderName,
    });
    // Un échec réseau est passager : on ne le fige pas dans le cache, le
    // passage suivant redemandera le lieu.
    if (!result.transient) {
      entries[item.key] = result;
      changed = true;
      if (used % 25 === 0) saveCache();
    }
  };
  if (concurrency <= 1) {
    for (const item of queue) {
      if (used >= budget) break;
      await runOne(item);
    }
  } else {
    let cursor = 0;
    const workers = Array.from({ length: Math.max(1, Math.min(concurrency, queue.length)) }, async () => {
      for (;;) {
        if (used >= budget) return;
        const item = queue[cursor++];
        if (!item) return;
        await runOne(item);
      }
    });
    await Promise.all(workers);
  }
  saveCache();
  const map = new Map();
  for (const [key, value] of Object.entries(entries)) map.set(key, value);
  return map;
}
