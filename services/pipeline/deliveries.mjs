/* Couche 3 — les livraisons de données : un dossier de livraison parmi les
 * autres sources. Un fichier `atlas-delivery/1` porte une mesure datée,
 * une zone, une source, un bureau, un agent et une tâche d'origine. Le module
 * découvre les dossiers, géocode la zone et publie une couche unique.
 * Aucun producteur n'est nommé ici : un dossier de livraison reste un dossier
 * de livraison parmi les autres.
 *
 * Géocodage : une coordonnée lue dans la livraison est gardée telle quelle ;
 * sinon le nom de lieu (ville, province, région, libellé) est géocodé par
 * Nominatim (OpenStreetMap), sans table locale de lieux, avec le pays et le
 * centre du pays comme biais. Le résultat garde sa preuve (géocodeur, libellé
 * reconnu) et, si OSM rend un contour de région, la forme est publiée avec le
 * point. Un échec réel replie sur le centre du pays et le dit :
 * « position dérivée : centre du pays ». */

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { ROOT } from './config.mjs';
import { countryCentre } from './countryCentre.mjs';
import { GEOCODER_NAME, nominatimGeocoder, resolveGeocoded, validCoordinates } from './cataloguePoint.mjs';

export const DELIVERIES_LAYER_ID = 'deliveries';
export const DELIVERY_SCHEMA = 'atlas-delivery/1';
export const POSITION_COUNTRY_CENTRE = 'position dérivée : centre du pays';
export const COUNTRY_CENTRE_SOURCE = 'Natural Earth 1:10m (country-centre)';

export function deliveriesDirs(env = process.env) {
  const raw = String(env.GEV_DELIVERIES_DIR || '').trim();
  const roots = raw
    ? raw.split(path.delimiter).map((entry) => entry.trim()).filter(Boolean)
    : [path.join(ROOT, 'data', 'deliveries')];
  return roots.map((entry) => path.resolve(ROOT, entry));
}

function jsonFiles(dir, out = [], depth = 0) {
  if (depth > 3) return out;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) jsonFiles(file, out, depth + 1);
    else if (entry.isFile() && entry.name.endsWith('.json')) out.push(file);
  }
  return out;
}

function fileSignature(file) {
  try {
    const stat = fs.statSync(file, { bigint: true });
    return `${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}`;
  } catch {
    return null;
  }
}

/** Ce qui manque à une livraison pour être lisible, ou null si elle est valide. */
export function deliveryProblem(item) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return 'objet attendu';
  if (item.schema !== DELIVERY_SCHEMA) return `schéma attendu ${DELIVERY_SCHEMA}`;
  for (const key of ['id', 'theme', 'unit']) {
    if (typeof item[key] !== 'string' || !item[key].trim()) return `${key} absent`;
  }
  if (typeof item.value !== 'number' || !Number.isFinite(item.value)) return 'valeur non numérique';
  if (!item.measuredAt || !Number.isFinite(Date.parse(item.measuredAt))) return 'date de mesure absente';
  if (!item.zone || typeof item.zone !== 'object') return 'zone absente';
  if (!item.source || typeof item.source !== 'object' || !String(item.source.name || '').trim()) return 'source absente';
  if (!item.bureau || !String(item.bureau.id || '').trim()) return 'bureau absent';
  if (!item.agent || !String(item.agent.name || '').trim()) return 'agent absent';
  if (!item.task || !Number.isFinite(Number(item.task.id))) return 'tâche d’origine absente';
  return null;
}

/** Résumé par fichier gardé en mémoire : jamais les coordonnées, seulement de
 * quoi construire la fiche et retrouver le fichier quand la géométrie est demandée. */
const summaryCache = new Map();

/** Empreinte d'un passage : liste des fichiers, leur taille et leur date, plus
 * le cache de géocodage. Une livraison qui arrive change l'empreinte. */
export function deliveriesSignature({ dirs, env = process.env } = {}) {
  const roots = Array.isArray(dirs) ? dirs : deliveriesDirs(env);
  const hash = createHash('sha1');
  let count = 0;
  for (const root of roots) {
    for (const file of jsonFiles(root).sort()) {
      const signature = fileSignature(file);
      if (!signature) continue;
      count += 1;
      hash.update(file);
      hash.update('\0');
      hash.update(signature);
      hash.update('\n');
    }
  }
  const cacheFile = defaultCacheFile(env);
  hash.update('cache\0');
  hash.update(cacheFile || '');
  hash.update('\0');
  hash.update((cacheFile && fileSignature(cacheFile)) || 'absent');
  return `${count}:${hash.digest('hex')}`;
}

/** Découvre les livraisons de tous les dossiers ; une même identité garde la plus récente.
 * Chaque fichier est lu seul, son résumé est gardé, ses coordonnées sont relâchées. */
export function discoverDeliveries({ dirs, env = process.env } = {}) {
  const roots = Array.isArray(dirs) ? dirs : deliveriesDirs(env);
  const byId = new Map();
  const errors = [];
  const seen = new Set();
  let files = 0;
  for (const root of roots) {
    for (const file of jsonFiles(root).sort()) {
      files += 1;
      seen.add(file);
      const signature = fileSignature(file);
      if (!signature) {
        errors.push({ file, reason: 'fichier disparu pendant la lecture' });
        summaryCache.delete(file);
        continue;
      }
      let cached = summaryCache.get(file);
      if (!cached || cached.signature !== signature) {
        let item;
        try {
          item = JSON.parse(fs.readFileSync(file, 'utf8'));
        } catch {
          errors.push({ file, reason: 'JSON illisible' });
          summaryCache.delete(file);
          continue;
        }
        const problem = deliveryProblem(item);
        if (problem) {
          errors.push({ file, reason: problem });
          summaryCache.delete(file);
          continue;
        }
        let record;
        try {
          record = summarizeDelivery(item, file);
        } catch {
          errors.push({ file, reason: 'livraison illisible' });
          summaryCache.delete(file);
          continue;
        }
        cached = { signature, record };
        summaryCache.set(file, cached);
      }
      const record = cached.record;
      const id = record.item.id;
      const previous = byId.get(id);
      const stamp = Date.parse(record.item.writtenAt || record.item.measuredAt) || 0;
      const previousStamp = previous ? Date.parse(previous.item.writtenAt || previous.item.measuredAt) || 0 : -1;
      if (!previous || stamp >= previousStamp) byId.set(id, record);
    }
  }
  if (summaryCache.size > seen.size + 500) {
    for (const key of summaryCache.keys()) if (!seen.has(key)) summaryCache.delete(key);
  }
  return { roots, files, deliveries: [...byId.values()], errors };
}

const POLYGON_TYPES = new Set(['Polygon', 'MultiPolygon']);

/**
 * Géométrie Polygon/MultiPolygon portée par la livraison, gardée entière :
 * aucun point retiré, aucune simplification, aucun plafond.
 */
export function zoneGeometry(zone) {
  const geometry = zone?.geometry;
  if (!geometry || typeof geometry !== 'object' || !POLYGON_TYPES.has(geometry.type)) return null;
  const coordinates = geometry.coordinates;
  if (!Array.isArray(coordinates) || !coordinates.length) return null;
  const rings = geometry.type === 'Polygon' ? coordinates : coordinates.flatMap((polygon) => (Array.isArray(polygon) ? polygon : []));
  return rings.some((ring) => Array.isArray(ring) && ring.length >= 3) ? geometry : null;
}

/** Nombre de sommets d'une géométrie Polygon/MultiPolygon (tous anneaux comptés). */
export function geometryPoints(geometry) {
  const count = (ring) => (Array.isArray(ring) ? ring.length : 0);
  if (geometry?.type === 'Polygon') return (Array.isArray(geometry.coordinates) ? geometry.coordinates : []).reduce((sum, ring) => sum + count(ring), 0);
  if (geometry?.type === 'MultiPolygon') {
    return (Array.isArray(geometry.coordinates) ? geometry.coordinates : []).reduce(
      (sum, polygon) => sum + (Array.isArray(polygon) ? polygon : []).reduce((inner, ring) => inner + count(ring), 0),
      0,
    );
  }
  return 0;
}

/** Boîte englobante [ouest, sud, est, nord] d’une géométrie Polygon/MultiPolygon. */
export function geometryBBox(geometry) {
  let west = Infinity, south = Infinity, east = -Infinity, north = -Infinity;
  const visit = (node) => {
    if (!Array.isArray(node)) return;
    if (node.length >= 2 && typeof node[0] === 'number' && typeof node[1] === 'number') {
      const [lon, lat] = node;
      if (Number.isFinite(lon) && Number.isFinite(lat) && Math.abs(lon) <= 180 && Math.abs(lat) <= 90) {
        west = Math.min(west, lon); east = Math.max(east, lon);
        south = Math.min(south, lat); north = Math.max(north, lat);
      }
      return;
    }
    for (const child of node) visit(child);
  };
  visit(geometry?.coordinates);
  return Number.isFinite(west) ? [west, south, east, north] : null;
}

/** Zone publiable sans géométrie ni coordonnées : la forme reste derrière la route de géométrie. */
export function publicZone(zone) {
  if (!zone || typeof zone !== 'object') return zone;
  const out = {};
  for (const [key, value] of Object.entries(zone)) {
    if (key === 'geometry' || key === 'coordinates' || key === 'geom') continue;
    out[key] = value;
  }
  return out;
}

function geometryPoint(geometry) {
  const type = geometry?.type;
  const coordinates = geometry?.coordinates;
  const valid = (lon, lat) => Number.isFinite(lon) && Number.isFinite(lat) && Math.abs(lon) <= 180 && Math.abs(lat) <= 90 && !(Math.abs(lon) < 1e-3 && Math.abs(lat) < 1e-3);
  const fromPair = (pair) => {
    const [lon, lat] = Array.isArray(pair) ? pair.map(Number) : [];
    return valid(lon, lat) ? { lat, lon } : null;
  };
  const fromRing = (ring) => {
    const rows = (Array.isArray(ring) ? ring : []).map((pair) => (Array.isArray(pair) ? pair.map(Number) : null)).filter((pair) => pair && valid(pair[0], pair[1]));
    if (!rows.length) return null;
    return { lat: rows.reduce((sum, p) => sum + p[1], 0) / rows.length, lon: rows.reduce((sum, p) => sum + p[0], 0) / rows.length };
  };
  if (type === 'Point') return fromPair(coordinates);
  if (type === 'MultiPoint' || type === 'LineString') {
    const rows = (Array.isArray(coordinates) ? coordinates : []).map(fromPair).filter(Boolean);
    if (!rows.length) return null;
    return { lat: rows.reduce((sum, p) => sum + p.lat, 0) / rows.length, lon: rows.reduce((sum, p) => sum + p.lon, 0) / rows.length };
  }
  if (type === 'Polygon') return fromRing(coordinates?.[0]);
  if (type === 'MultiPolygon') return fromRing(coordinates?.[0]?.[0]);
  return null;
}

/**
 * Géocode la zone : coordonnée fournie d'abord, puis géométrie, puis centre du
 * pays déclaré. Jamais (0, 0) et jamais une position plus fine que la source.
 * Version synchrone, sans nom de lieu : le nom est résolu par
 * `resolveDeliveriesPositions` (géocodeur mondial).
 */
export function zonePoint(zone) {
  if (!zone || typeof zone !== 'object') return null;
  const lat = Number(zone.lat);
  const lon = Number(zone.lon);
  if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(Math.abs(lat) < 1e-3 && Math.abs(lon) < 1e-3)) {
    return { lat, lon, basis: 'zone-point' };
  }
  if (Array.isArray(zone.coordinates) && zone.coordinates.length >= 2) {
    const point = geometryPoint({ type: 'Point', coordinates: zone.coordinates });
    if (point) return { ...point, basis: 'zone-point' };
  }
  if (zone.geometry) {
    const point = geometryPoint(zone.geometry);
    if (point) return { ...point, basis: 'zone-geometry' };
  }
  if (zone.country) {
    const centre = countryCentre(zone.country);
    if (centre) {
      return {
        lat: centre.lat, lon: centre.lon, basis: 'country-centre',
        proof: { kind: 'pays', geocoder: COUNTRY_CENTRE_SOURCE, matched: `${centre.name} (${centre.code3})`, precision: 'approximatif — centre du pays' },
      };
    }
  }
  return null;
}

/**
 * Nom du lieu porté par la zone, à géocoder : ville, puis province, puis
 * région, puis libellé. Un code numérique (région ISTAT « 18 »), un code pays
 * ou une zone de portée « ville » (label du producteur, pas un lieu) ne sont
 * pas des noms de lieu.
 */
export function zonePlace(zone) {
  if (!zone || typeof zone !== 'object') return null;
  if (zone.lat != null || zone.lon != null || zone.coordinates || zone.geometry) return null;
  if (['ville', 'country', 'pays', 'pays entier'].includes(String(zone.scope || '').toLowerCase())) return null;
  const country = String(zone.country || '').toUpperCase();
  for (const key of ['city', 'town', 'village', 'commune', 'municipality', 'locality', 'province', 'county', 'region', 'state', 'department', 'label']) {
    const value = typeof zone[key] === 'string' ? zone[key].trim() : '';
    if (!value) continue;
    if (/^[\d\s.,-]+$/.test(value)) continue;
    if (country && value.toUpperCase() === country) continue;
    return value;
  }
  return null;
}

export function zoneLabel(zone) {
  if (!zone || typeof zone !== 'object') return 'zone inconnue';
  if (zone.label) return String(zone.label);
  return [zone.region, zone.country].filter(Boolean).join(' · ') || String(zone.country || '');
}

/** Chemin suivi pour poser le point, en clair pour la fiche. */
export function positionText(position) {
  if (!position) return 'position inconnue';
  const proof = position.proof || {};
  if (position.basis === 'zone-point' || position.basis === 'zone-geometry') return 'position lue dans la livraison';
  if (position.basis === 'country-centre') {
    return proof.note ? `${POSITION_COUNTRY_CENTRE} (${proof.note})` : POSITION_COUNTRY_CENTRE;
  }
  const matched = proof.matched ? ` — ${proof.matched}` : '';
  const note = proof.note ? ` (${proof.note})` : '';
  return `position géocodée : ${proof.geocoder || GEOCODER_NAME}${matched}${note}`;
}

export function positionSource(position) {
  if (!position) return '';
  const proof = position.proof || {};
  if (position.basis === 'zone-point' || position.basis === 'zone-geometry') return 'livraison';
  if (position.basis === 'country-centre') return proof.geocoder || COUNTRY_CENTRE_SOURCE;
  return proof.geocoder || GEOCODER_NAME;
}

export function deliveryPoint(item, position = null) {
  const point = position || zonePoint(item.zone);
  if (!point) return null;
  const label = zoneLabel(item.zone);
  return {
    lat: point.lat, lon: point.lon,
    id: item.id,
    label: `${label} · ${item.theme} · ${item.value} ${item.unit}`,
    theme: item.theme, value: item.value, unit: item.unit,
    zone: publicZone(item.zone), zoneLabel: label,
    measuredAt: item.measuredAt, writtenAt: item.writtenAt || null,
    source: item.source.name, dataset: item.source.dataset || '',
    producer: item.agent.name, agentId: item.agent.id,
    bureau: item.bureau.label || item.bureau.id,
    taskId: item.task.id, taskTitle: item.task.titre || '',
    positionBasis: point.basis,
    position: positionText(point),
    positionSource: positionSource(point),
  };
}

/** Repli documenté : le centre du pays, avec le motif dans la preuve. */
function countryFallback(zone, note = '') {
  const country = String(zone?.country || '').toUpperCase() || null;
  const centre = country ? countryCentre(country) : null;
  const valid = validCoordinates(centre);
  if (!valid) return null;
  return {
    lat: valid.lat, lon: valid.lon, basis: 'country-centre',
    proof: {
      kind: 'pays', geocoder: COUNTRY_CENTRE_SOURCE, matched: `${centre.name} (${centre.code3})`,
      precision: 'approximatif — centre du pays', ...(note ? { note } : {}),
    },
  };
}

/** Résumé d’un contour : type, nombre de points, boîte, source — jamais les coordonnées. */
function outlineSummary(zone, geometry) {
  if (!geometry) return null;
  const bbox = geometryBBox(geometry);
  return {
    geometryType: geometry.type,
    geometryPoints: geometryPoints(geometry),
    bbox,
    center: bbox ? { lat: (bbox[1] + bbox[3]) / 2, lon: (bbox[0] + bbox[2]) / 2 } : null,
    contourSource: zone?.contourSource || null,
  };
}

function deliveryOutlineRef(summary) {
  if (!summary) return null;
  return { ...summary, origin: 'delivery' };
}

function geocodedOutlineRef(geometry) {
  const bbox = geometryBBox(geometry);
  return {
    geometryType: geometry.type,
    geometryPoints: geometryPoints(geometry),
    bbox,
    center: bbox ? { lat: (bbox[1] + bbox[3]) / 2, lon: (bbox[0] + bbox[2]) / 2 } : null,
    contourSource: null,
    origin: 'geocoder',
  };
}

/** Attend un résumé léger par livraison ; accepte encore une livraison brute. */
function asRecord(entry) {
  if (entry && entry.item && typeof entry.item === 'object' && Object.prototype.hasOwnProperty.call(entry, 'outline')) return entry;
  const zone = entry.zone;
  const geometry = zoneGeometry(zone);
  return {
    item: { ...entry, zone: publicZone(zone) },
    file: entry.file || null,
    zoneLabel: zoneLabel(zone),
    country: String(zone?.country || '').toUpperCase() || null,
    point: zonePoint(zone),
    place: zonePlace(zone),
    outline: outlineSummary(zone, geometry),
  };
}

function summarizeDelivery(item, file) {
  const zone = item.zone;
  const geometry = zoneGeometry(zone);
  return {
    item: { ...item, zone: publicZone(zone) },
    file,
    zoneLabel: zoneLabel(zone),
    country: String(zone?.country || '').toUpperCase() || null,
    point: zonePoint(zone),
    place: zonePlace(zone),
    outline: outlineSummary(zone, geometry),
  };
}

/** Position d'une zone à partir de son résumé : coordonnée/géométrie lue, puis
 * nom de lieu géocodé, puis centre du pays. Le contour reste un résumé léger. */
function resolvePosition({ zone, explicit, place, outline }, hit = null) {
  const delivered = deliveryOutlineRef(outline);
  if (explicit && explicit.basis !== 'country-centre') {
    return delivered ? { ...explicit, outline: delivered } : explicit;
  }
  if (!place) {
    const fallback = countryFallback(zone, 'zone sans nom de lieu');
    if (!fallback) return null;
    return delivered ? { ...fallback, outline: delivered } : fallback;
  }
  if (hit?.ok && validCoordinates(hit)) {
    const geocoded = hit.geometry && POLYGON_TYPES.has(hit.geometry.type) && geometryPoints(hit.geometry) > 0 ? hit.geometry : null;
    const outlineRef = delivered || (geocoded ? geocodedOutlineRef(geocoded) : null);
    return {
      lat: Number(hit.lat), lon: Number(hit.lon), basis: 'place-geocoded',
      proof: {
        kind: 'lieu', text: hit.text || place,
        geocoder: hit.geocoder || GEOCODER_NAME,
        matched: hit.matched || hit.label || hit.name || place,
        precision: hit.precision || 'approximatif (nom de lieu géocodé)',
      },
      ...(outlineRef ? { outline: outlineRef } : {}),
      ...(!delivered && geocoded ? { outlineGeometry: geocoded } : {}),
    };
  }
  const why = hit && hit.ok === false ? (hit.reason || 'aucun résultat') : 'non géocodé';
  const fallback = countryFallback(zone, `lieu « ${place} » non résolu (${why}) — repli centre du pays`);
  if (!fallback) return null;
  return delivered ? { ...fallback, outline: delivered } : fallback;
}

/** Position d'une zone brute : coordonnée lue, sinon géocodage du nom, sinon centre du pays. */
export function positionFromRecord(zone, hit = null) {
  const geometry = zoneGeometry(zone);
  return resolvePosition({
    zone: publicZone(zone),
    explicit: zonePoint(zone),
    place: zonePlace(zone),
    outline: outlineSummary(zone, geometry),
  }, hit);
}

/** Chemin suivi pour obtenir le contour, en clair pour la fiche. */
export function contourText(zone, position) {
  const outline = position?.outline;
  if (!outline) return 'aucun contour';
  if (outline.origin === 'delivery') {
    const points = Number(outline.geometryPoints) || 0;
    const shape = `${outline.geometryType}${points ? `, ${points} points` : ''}`;
    const source = outline.contourSource || zone?.contourSource;
    if (source && typeof source === 'object' && String(source.dataset || '').trim()) {
      const level = String(source.level || '').trim() ? ` (${String(source.level).trim()})` : '';
      return `géométrie livrée — ${String(source.dataset).trim()}${level} : ${shape}`;
    }
    return `géométrie livrée : ${shape}`;
  }
  const proof = position.proof || {};
  const matched = proof.matched ? ` — ${proof.matched}` : '';
  return `contour géocodé simplifié : ${proof.geocoder || GEOCODER_NAME}${matched}`;
}

export function geocodeKey(country, place) {
  return `${String(country || '').toUpperCase()}|${String(place || '').toLowerCase().trim()}`;
}

function defaultCacheFile(env = process.env) {
  const configured = String(env.GEV_DELIVERIES_GEOCODE_CACHE || '').trim();
  return configured || path.join(ROOT, '.gev', 'deliveries-geocode.json');
}

function readGeocodeCache(file) {
  if (!file) return {};
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return parsed && typeof parsed.entries === 'object' && parsed.entries ? parsed.entries : {};
  } catch {
    return {};
  }
}

/**
 * Géocode les zones nommées des livraisons. Un seul appel réseau à la fois
 * vers Nominatim (un par seconde au plus) ; le résultat est gardé en cache
 * (fichier JSON) pour les passages suivants. Un échec réseau n'est pas mis en
 * cache : le passage suivant redemande le lieu.
 */
export async function resolveDeliveriesPositions(deliveries, {
  geocoder = nominatimGeocoder,
  fetchImpl = fetch,
  cacheFile = defaultCacheFile(),
  delayMs = 1100,
  timeoutMs = 12000,
} = {}) {
  const entries = readGeocodeCache(cacheFile);
  let changed = false;
  let nextCallAt = 0;
  const positions = new Map();
  const save = () => {
    if (!changed || !cacheFile) return;
    try {
      fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
      fs.writeFileSync(cacheFile, JSON.stringify({ version: 1, entries }));
    } catch {}
  };
  for (const entry of deliveries) {
    const record = asRecord(entry);
    const item = record.item;
    const zone = item.zone;
    const explicit = record.point || zonePoint(zone);
    if (explicit && explicit.basis !== 'country-centre') {
      positions.set(item.id, resolvePosition({ zone, explicit, place: record.place, outline: record.outline }));
      continue;
    }
    const place = record.place ?? zonePlace(zone);
    if (!place) {
      const fallback = resolvePosition({ zone, explicit, place: null, outline: record.outline });
      if (fallback) positions.set(item.id, fallback);
      continue;
    }
    const country = record.country ?? (String(zone.country || '').toUpperCase() || null);
    const key = geocodeKey(country, place);
    let hit = entries[key];
    if (hit === undefined) {
      const wait = Math.max(0, nextCallAt - Date.now());
      if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
      nextCallAt = Date.now() + Math.max(0, delayMs);
      const centre = country ? countryCentre(country) : null;
      try {
        hit = await resolveGeocoded(
          { kind: 'place', text: place, query: place, original: place },
          {
            country,
            row: { title: place, spatial: zone.label || '' },
            geocoderName: GEOCODER_NAME,
            geocoder: (args) => geocoder({ ...args, centre, polygon: true, fetchImpl, timeoutMs }),
          },
        );
      } catch (error) {
        hit = { ok: false, transient: true, reason: String(error?.message || error).slice(0, 120) };
      }
      if (!hit?.transient) {
        entries[key] = hit;
        changed = true;
      }
    }
    const position = resolvePosition({ zone, explicit, place, outline: record.outline }, hit);
    if (position) positions.set(item.id, position);
  }
  save();
  return positions;
}

/** Construit la vue (couche + catalogue) à partir des livraisons et de leurs positions.
 * La couche ne porte jamais la géométrie complète : une feature légère par livraison
 * (bbox, centre, nombre de points, lien vers la route de géométrie, ou `noContour` pour
 * une zone sans contour). Les géométries entières ne sont pas gardées : la route
 * dédiée relit le fichier de la zone demandée. */
export function buildDeliveriesView({ scan, positions = null }) {
  const records = scan.deliveries.map(asRecord);
  const points = [];
  const features = [];
  const unlocated = [];
  const zones = new Map();
  const geometries = { byId: new Map(), byZone: new Map() };
  const zoneOutlines = new Map();
  const syncPosition = (record) => resolvePosition({
    zone: record.item.zone,
    explicit: record.point,
    place: record.place,
    outline: record.outline,
  });
  for (const record of records) {
    const item = record.item;
    const position = positions?.get(item.id) || syncPosition(record);
    const point = deliveryPoint(item, position);
    if (!point) {
      unlocated.push({ id: item.id, reason: 'zone non géocodable' });
      continue;
    }
    points.push(point);
    const zoneKey = point.zoneLabel;
    const contour = contourText(item.zone, position);
    if (!zones.has(zoneKey)) {
      zones.set(zoneKey, { zone: zoneKey, position: point.position, basis: point.positionBasis, source: point.positionSource, contours: [] });
    }
    const zoneEntry = zones.get(zoneKey);
    if (!zoneEntry.contours.includes(contour)) zoneEntry.contours.push(contour);

    const outline = position?.outline || null;
    const geometryData = outline
      ? {
          geometryType: outline.geometryType,
          geometryPoints: outline.geometryPoints,
          bbox: outline.bbox,
          center: outline.center,
          contour,
          contourSource: outline.contourSource || item.zone?.contourSource || null,
          origin: outline.origin,
          file: record.file || null,
          ...(outline.origin === 'geocoder' && position.outlineGeometry ? { geometry: position.outlineGeometry } : {}),
        }
      : null;

    if (geometryData) {
      let shape = zoneOutlines.get(zoneKey);
      if (!shape) {
        shape = {
          zone: zoneKey,
          geometry: geometryData.origin === 'geocoder' ? geometryData.geometry || null : null,
          geometryType: geometryData.geometryType,
          geometryPoints: geometryData.geometryPoints,
          bbox: geometryData.bbox,
          center: geometryData.center,
          contour: geometryData.contour,
          contourSource: geometryData.contourSource,
          ids: [],
          files: [],
        };
        zoneOutlines.set(zoneKey, shape);
        geometries.byZone.set(zoneKey, shape);
      }
      shape.ids.push(item.id);
      if (geometryData.origin === 'delivery' && geometryData.file && !shape.files.includes(geometryData.file)) {
        shape.files.push(geometryData.file);
      }
      geometries.byId.set(item.id, { id: item.id, zone: zoneKey, data: geometryData });
    }

    features.push({
      id: item.id, name: point.label,
      zone: zoneKey, zoneLabel: zoneKey,
      zoneType: item.zone?.type || null,
      value: point.value, unit: point.unit,
      source: point.source, dataset: point.dataset,
      agent: point.producer, producer: point.producer,
      theme: item.theme,
      date: item.writtenAt || item.measuredAt,
      measuredAt: item.measuredAt, writtenAt: item.writtenAt || null,
      contourSource: geometryData ? geometryData.contourSource : null,
      geometryType: geometryData ? geometryData.geometryType : null,
      geometryPoints: geometryData ? geometryData.geometryPoints : 0,
      bbox: geometryData ? geometryData.bbox : null,
      center: geometryData ? geometryData.center : null,
      contour,
      noContour: !geometryData,
      position: point.position, positionBasis: point.positionBasis,
      geometryUrl: geometryData ? `/api/pipeline/deliveries/geometry?zone=${encodeURIComponent(zoneKey)}` : null,
    });
  }
  const outlineCount = features.filter((feature) => !feature.noContour).length;
  const positionSummary = [...zones.values()].map((zone) => `${zone.zone} : ${zone.position}`).join(' ; ');
  const contourSummary = [...zones.values()].map((zone) => `${zone.zone} : ${zone.contours.join(' ; ')}`).join(' ; ');
  const deliveries = records
    .map((record) => {
      const item = record.item;
      const position = positions?.get(item.id) || syncPosition(record);
      return {
        id: item.id, theme: item.theme, zone: publicZone(item.zone), zoneLabel: item.zoneLabel || zoneLabel(item.zone),
        value: item.value, unit: item.unit, measuredAt: item.measuredAt, writtenAt: item.writtenAt || null,
        source: item.source.name, dataset: item.source.dataset || '',
        bureau: item.bureau.label || item.bureau.id, producer: item.agent.name, agentId: item.agent.id,
        taskId: item.task.id, taskTitle: item.task.titre || '', file: record.file,
        position: positionText(position), positionBasis: position?.basis || null,
        positionSource: positionSource(position),
      };
    })
    .sort((a, b) => a.id.localeCompare(b.id));
  if (!deliveries.length) {
    return { ok: true, scanned: scan.files, roots: scan.roots, deliveries: [], unlocated, errors: scan.errors, catalog: null, layer: null, geometries };
  }
  const readAt = deliveries.map((d) => d.writtenAt || d.measuredAt).sort().at(-1);
  const measuredAt = deliveries.map((d) => d.measuredAt).sort().at(-1);
  const sources = [...new Set(deliveries.map((d) => [d.source, d.dataset].filter(Boolean).join(' · ')))];
  const producers = [...new Set(deliveries.map((d) => d.producer))];
  const themes = [...new Set(deliveries.map((d) => d.theme))];
  const sourceLabel = sources.join(' ; ');
  const producerLabel = producers.join(', ');
  const layer = {
    ok: true, id: DELIVERIES_LAYER_ID, schema: 'layer-point/1',
    label: 'Livraisons de données', readAt, measuredAt,
    provider: sourceLabel, sourceUrl: '/api/pipeline/deliveries', license: themes.join(', '), attribution: sourceLabel,
    count: points.length, points, features,
    position: positionSummary,
    contour: contourSummary,
    meta: {
      deliveries: deliveries.length, unlocated: unlocated.length, producers, sources, themes,
      errors: scan.errors.length, files: scan.files,
      outlines: outlineCount,
      noContour: features.length - outlineCount,
      positions: [...zones.values()].map(({ zone, position, basis, source }) => ({ zone, position, basis, source })),
      contours: [...zones.values()].map(({ zone, contours }) => ({ zone, contour: contours.join(' ; ') })),
    },
  };
  const catalog = points.length
    ? {
        id: DELIVERIES_LAYER_ID, label: 'Livraisons de données', unit: 'mesures',
        count: points.length, points: points.length, records: 0,
        outlines: outlineCount,
        readAt, measuredAt, source: sourceLabel, producer: producerLabel,
        position: positionSummary,
        contour: contourSummary,
        description: `${deliveries.length} livraison(s) · ${themes.join(', ')} · agent(s) ${producerLabel}`,
        url: `/api/pipeline/deliveries/layer?id=${DELIVERIES_LAYER_ID}`,
      }
    : null;
  return { ok: true, scanned: scan.files, roots: scan.roots, deliveries, unlocated, errors: scan.errors, catalog, layer, geometries };
}

/** Relit la géométrie entière d'un fichier livré, sans simplification ni arrondi. */
function geometryFromFile(file, zone) {
  if (!file) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (zone && zoneLabel(parsed.zone) !== zone) return null;
    return zoneGeometry(parsed.zone);
  } catch {
    return null;
  }
}

function geometryFromData(data, zone) {
  if (!data) return null;
  if (data.origin === 'geocoder') return data.geometry || null;
  const files = [];
  if (data.file) files.push(data.file);
  for (const file of data.files || []) if (!files.includes(file)) files.push(file);
  for (const file of files) {
    const geometry = geometryFromFile(file, zone || null);
    if (geometry) return geometry;
  }
  return null;
}

/** Géométrie complète, entière, des zones ou livraisons demandées (celle du fichier livré). */
export function deliveriesGeometry(view, { ids = [], zones = [] } = {}) {
  const byId = view?.geometries?.byId;
  const byZone = view?.geometries?.byZone;
  const items = [];
  const missing = { ids: [], zones: [] };
  for (const id of ids) {
    const entry = byId?.get(id);
    const geometry = entry ? geometryFromData(entry.data) : null;
    if (!entry || !geometry) {
      missing.ids.push(id);
      continue;
    }
    items.push({
      id: entry.id, zone: entry.zone, ids: [entry.id],
      geometry,
      geometryType: entry.data.geometryType || geometry.type,
      geometryPoints: entry.data.geometryPoints || geometryPoints(geometry),
      bbox: entry.data.bbox, center: entry.data.center,
      contour: entry.data.contour, contourSource: entry.data.contourSource,
    });
  }
  for (const zone of zones) {
    const entry = byZone?.get(zone);
    let geometry = null;
    if (entry) {
      if (entry.geometry) geometry = entry.geometry;
      else geometry = geometryFromData({ origin: 'delivery', files: entry.files || [] }, zone);
    }
    if (!entry || !geometry) {
      missing.zones.push(zone);
      continue;
    }
    items.push({
      id: entry.ids[0], zone: entry.zone, ids: [...entry.ids],
      geometry, geometryType: entry.geometryType, geometryPoints: entry.geometryPoints,
      bbox: entry.bbox, center: entry.center,
      contour: entry.contour, contourSource: entry.contourSource,
    });
  }
  return { ok: true, schema: 'delivery-geometry/1', requested: { ids, zones }, count: items.length, items, missing };
}

/** Vue synchrone : coordonnées lues ou centre du pays, sans appel réseau. */
export function deliveriesView({ dirs, env } = {}) {
  return buildDeliveriesView({ scan: discoverDeliveries({ dirs, env }) });
}

let pendingResolution = null;

/**
 * Vue complète : les zones nommées sont géocodées (Nominatim), avec cache et
 * contours de région. Les requêtes simultanées partagent le même passage.
 */
export async function deliveriesResolved({
  dirs, env, geocoder, fetchImpl, cacheFile, delayMs, timeoutMs,
} = {}) {
  if (pendingResolution) return pendingResolution;
  pendingResolution = (async () => {
    const scan = discoverDeliveries({ dirs, env });
    const positions = await resolveDeliveriesPositions(scan.deliveries, {
      ...(geocoder ? { geocoder } : {}),
      ...(fetchImpl ? { fetchImpl } : {}),
      ...(cacheFile !== undefined ? { cacheFile } : { cacheFile: defaultCacheFile(env) }),
      ...(delayMs !== undefined ? { delayMs } : {}),
      ...(timeoutMs !== undefined ? { timeoutMs } : {}),
    });
    return buildDeliveriesView({ scan, positions });
  })();
  try {
    return await pendingResolution;
  } finally {
    pendingResolution = null;
  }
}
