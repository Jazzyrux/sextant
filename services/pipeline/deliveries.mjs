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

/** Découvre les livraisons de tous les dossiers ; une même identité garde la plus récente. */
export function discoverDeliveries({ dirs = deliveriesDirs(), env = process.env } = {}) {
  const roots = Array.isArray(dirs) ? dirs : deliveriesDirs(env);
  const byId = new Map();
  const errors = [];
  let files = 0;
  for (const root of roots) {
    for (const file of jsonFiles(root)) {
      files += 1;
      let item;
      try {
        item = JSON.parse(fs.readFileSync(file, 'utf8'));
      } catch {
        errors.push({ file, reason: 'JSON illisible' });
        continue;
      }
      const problem = deliveryProblem(item);
      if (problem) {
        errors.push({ file, reason: problem });
        continue;
      }
      const previous = byId.get(item.id);
      const stamp = Date.parse(item.writtenAt || item.measuredAt) || 0;
      const previousStamp = previous ? Date.parse(previous.writtenAt || previous.measuredAt) || 0 : -1;
      if (!previous || stamp >= previousStamp) byId.set(item.id, { ...item, file });
    }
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

function withDeliveredOutline(zone, position) {
  if (!position) return position;
  const outline = zoneGeometry(zone);
  if (outline) return { ...position, outline, outlineOrigin: 'delivery' };
  return position;
}

/** Position d'une zone : coordonnée lue, sinon géocodage du nom, sinon centre du pays. */
export function positionFromRecord(zone, hit = null) {
  const explicit = zonePoint(zone);
  const delivered = zoneGeometry(zone);
  if (explicit && explicit.basis !== 'country-centre') {
    return delivered ? { ...explicit, outline: delivered, outlineOrigin: 'delivery' } : explicit;
  }
  const place = zonePlace(zone);
  if (!place) return withDeliveredOutline(zone, countryFallback(zone, 'zone sans nom de lieu'));
  if (hit?.ok && validCoordinates(hit)) {
    const geocodedOutline = hit.geometry && POLYGON_TYPES.has(hit.geometry.type) ? hit.geometry : null;
    const outline = delivered || geocodedOutline;
    return {
      lat: Number(hit.lat), lon: Number(hit.lon), basis: 'place-geocoded',
      proof: {
        kind: 'lieu', text: hit.text || place,
        geocoder: hit.geocoder || GEOCODER_NAME,
        matched: hit.matched || hit.label || hit.name || place,
        precision: hit.precision || 'approximatif (nom de lieu géocodé)',
      },
      ...(outline ? { outline, outlineOrigin: delivered ? 'delivery' : 'geocoder' } : {}),
    };
  }
  const why = hit && hit.ok === false ? (hit.reason || 'aucun résultat') : 'non géocodé';
  return withDeliveredOutline(zone, countryFallback(zone, `lieu « ${place} » non résolu (${why}) — repli centre du pays`));
}

/** Chemin suivi pour obtenir le contour, en clair pour la fiche. */
export function contourText(zone, position) {
  if (!position?.outline) return 'aucun contour';
  if (position.outlineOrigin === 'delivery') {
    const points = geometryPoints(position.outline);
    const shape = `${position.outline.type}${points ? `, ${points} points` : ''}`;
    const source = zone?.contourSource;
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
  for (const item of deliveries) {
    const zone = item.zone;
    const explicit = zonePoint(zone);
    if (explicit && explicit.basis !== 'country-centre') {
      positions.set(item.id, withDeliveredOutline(zone, explicit));
      continue;
    }
    const place = zonePlace(zone);
    if (!place) {
      const fallback = positionFromRecord(zone, null);
      if (fallback) positions.set(item.id, fallback);
      continue;
    }
    const country = String(zone.country || '').toUpperCase() || null;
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
    const position = positionFromRecord(zone, hit);
    if (position) positions.set(item.id, position);
  }
  save();
  return positions;
}

/** Construit la vue (couche + catalogue) à partir des livraisons et de leurs positions.
 * La couche ne porte jamais la géométrie complète : une feature légère par livraison
 * (bbox, centre, nombre de points, lien vers la route de géométrie). Les géométries
 * entières restent dans `geometries` (hors réponse JSON) pour la route à la demande. */
export function buildDeliveriesView({ scan, positions = null }) {
  const points = [];
  const features = [];
  const unlocated = [];
  const zones = new Map();
  const geometries = { byId: new Map(), byZone: new Map() };
  const zoneOutlines = new Map();
  for (const item of scan.deliveries) {
    const position = withDeliveredOutline(item.zone, positions?.get(item.id) || zonePoint(item.zone));
    const point = deliveryPoint(item, position);
    if (!point) {
      unlocated.push({ id: item.id, reason: 'zone non géocodable' });
      continue;
    }
    points.push(point);
    const contour = contourText(item.zone, position);
    if (!zones.has(point.zoneLabel)) {
      zones.set(point.zoneLabel, { zone: point.zoneLabel, position: point.position, basis: point.positionBasis, source: point.positionSource, contours: [] });
    }
    const zoneEntry = zones.get(point.zoneLabel);
    if (!zoneEntry.contours.includes(contour)) zoneEntry.contours.push(contour);
    if (position?.outline) {
      const zoneKey = point.zoneLabel;
      let shape = zoneOutlines.get(zoneKey);
      if (!shape) {
        const bbox = geometryBBox(position.outline);
        shape = {
          zone: zoneKey,
          geometry: position.outline,
          geometryType: position.outline.type,
          geometryPoints: geometryPoints(position.outline),
          bbox,
          center: bbox ? { lat: (bbox[1] + bbox[3]) / 2, lon: (bbox[0] + bbox[2]) / 2 } : null,
          contour,
          contourSource: item.zone?.contourSource || null,
          ids: [],
        };
        zoneOutlines.set(zoneKey, shape);
        geometries.byZone.set(zoneKey, shape);
      }
      shape.ids.push(item.id);
      const data = {
        geometry: shape.geometry,
        geometryType: shape.geometryType,
        geometryPoints: shape.geometryPoints,
        bbox: shape.bbox,
        center: shape.center,
        contour: shape.contour,
        contourSource: shape.contourSource,
      };
      geometries.byId.set(item.id, { id: item.id, zone: zoneKey, data });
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
        contourSource: shape.contourSource,
        geometryType: shape.geometryType,
        geometryPoints: shape.geometryPoints,
        bbox: shape.bbox, center: shape.center,
        contour: shape.contour,
        position: point.position, positionBasis: point.positionBasis,
        geometryUrl: `/api/pipeline/deliveries/geometry?zone=${encodeURIComponent(zoneKey)}`,
      });
    }
  }
  const positionSummary = [...zones.values()].map((zone) => `${zone.zone} : ${zone.position}`).join(' ; ');
  const contourSummary = [...zones.values()].map((zone) => `${zone.zone} : ${zone.contours.join(' ; ')}`).join(' ; ');
  const deliveries = scan.deliveries
    .map((item) => {
      const position = positions?.get(item.id) || zonePoint(item.zone);
      return {
        id: item.id, theme: item.theme, zone: publicZone(item.zone), zoneLabel: zoneLabel(item.zone),
        value: item.value, unit: item.unit, measuredAt: item.measuredAt, writtenAt: item.writtenAt || null,
        source: item.source.name, dataset: item.source.dataset || '',
        bureau: item.bureau.label || item.bureau.id, producer: item.agent.name, agentId: item.agent.id,
        taskId: item.task.id, taskTitle: item.task.titre || '', file: item.file,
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
      outlines: features.length,
      positions: [...zones.values()].map(({ zone, position, basis, source }) => ({ zone, position, basis, source })),
      contours: [...zones.values()].map(({ zone, contours }) => ({ zone, contour: contours.join(' ; ') })),
    },
  };
  const catalog = points.length
    ? {
        id: DELIVERIES_LAYER_ID, label: 'Livraisons de données', unit: 'mesures',
        count: points.length, points: points.length, records: 0,
        outlines: features.length,
        readAt, measuredAt, source: sourceLabel, producer: producerLabel,
        position: positionSummary,
        contour: contourSummary,
        description: `${deliveries.length} livraison(s) · ${themes.join(', ')} · agent(s) ${producerLabel}`,
        url: `/api/pipeline/deliveries/layer?id=${DELIVERIES_LAYER_ID}`,
      }
    : null;
  return { ok: true, scanned: scan.files, roots: scan.roots, deliveries, unlocated, errors: scan.errors, catalog, layer, geometries };
}

/** Géométrie complète, entière, des zones ou livraisons demandées (celle du fichier livré). */
export function deliveriesGeometry(view, { ids = [], zones = [] } = {}) {
  const byId = view?.geometries?.byId;
  const byZone = view?.geometries?.byZone;
  const items = [];
  const missing = { ids: [], zones: [] };
  for (const id of ids) {
    const entry = byId?.get(id);
    if (!entry) {
      missing.ids.push(id);
      continue;
    }
    items.push({ id: entry.id, zone: entry.zone, ids: [entry.id], ...entry.data });
  }
  for (const zone of zones) {
    const entry = byZone?.get(zone);
    if (!entry) {
      missing.zones.push(zone);
      continue;
    }
    items.push({
      id: entry.ids[0], zone: entry.zone, ids: [...entry.ids],
      geometry: entry.geometry, geometryType: entry.geometryType,
      geometryPoints: entry.geometryPoints, bbox: entry.bbox, center: entry.center,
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
