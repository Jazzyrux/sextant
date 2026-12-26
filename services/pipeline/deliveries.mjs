/* Couche 3 — les livraisons de données : un dossier de livraison parmi les
 * autres sources. Un fichier `atlas-delivery/1` porte une mesure datée,
 * une zone, une source, un bureau, un agent et une tâche d'origine. Le module
 * découvre les dossiers, géocode la zone et publie une couche unique.
 * Aucun producteur n'est nommé ici : un dossier de livraison reste un dossier
 * de livraison parmi les autres. */

import fs from 'node:fs';
import path from 'node:path';

import { ROOT } from './config.mjs';
import { countryCentre } from './countryCentre.mjs';

export const DELIVERIES_LAYER_ID = 'deliveries';
export const DELIVERY_SCHEMA = 'atlas-delivery/1';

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
    if (centre) return { lat: centre.lat, lon: centre.lon, basis: 'country-centre' };
  }
  return null;
}

export function zoneLabel(zone) {
  if (!zone || typeof zone !== 'object') return 'zone inconnue';
  if (zone.label) return String(zone.label);
  return [zone.region, zone.country].filter(Boolean).join(' · ') || String(zone.country || '');
}

export function deliveryPoint(item) {
  const point = zonePoint(item.zone);
  if (!point) return null;
  const label = zoneLabel(item.zone);
  return {
    lat: point.lat, lon: point.lon,
    id: item.id,
    label: `${label} · ${item.theme} · ${item.value} ${item.unit}`,
    theme: item.theme, value: item.value, unit: item.unit,
    zone: item.zone, zoneLabel: label,
    measuredAt: item.measuredAt, writtenAt: item.writtenAt || null,
    source: item.source.name, dataset: item.source.dataset || '',
    producer: item.agent.name, agentId: item.agent.id,
    bureau: item.bureau.label || item.bureau.id,
    taskId: item.task.id, taskTitle: item.task.titre || '',
    positionBasis: point.basis,
  };
}

/** La couche unique et son entrée de catalogue, calculées depuis les fichiers. */
export function deliveriesView({ dirs, env } = {}) {
  const scan = discoverDeliveries({ dirs, env });
  const points = [];
  const unlocated = [];
  for (const item of scan.deliveries) {
    const point = deliveryPoint(item);
    if (point) points.push(point);
    else unlocated.push({ id: item.id, reason: 'zone non géocodable' });
  }
  const deliveries = scan.deliveries
    .map((item) => ({
      id: item.id, theme: item.theme, zone: item.zone, zoneLabel: zoneLabel(item.zone),
      value: item.value, unit: item.unit, measuredAt: item.measuredAt, writtenAt: item.writtenAt || null,
      source: item.source.name, dataset: item.source.dataset || '',
      bureau: item.bureau.label || item.bureau.id, producer: item.agent.name, agentId: item.agent.id,
      taskId: item.task.id, taskTitle: item.task.titre || '', file: item.file,
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
  if (!deliveries.length) return { ok: true, scanned: scan.files, roots: scan.roots, deliveries: [], unlocated, errors: scan.errors, catalog: null, layer: null };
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
    count: points.length, points,
    meta: { deliveries: deliveries.length, unlocated: unlocated.length, producers, sources, themes, errors: scan.errors.length, files: scan.files },
  };
  const catalog = points.length
    ? {
        id: DELIVERIES_LAYER_ID, label: 'Livraisons de données', unit: 'mesures',
        count: points.length, points: points.length, records: 0,
        readAt, measuredAt, source: sourceLabel, producer: producerLabel,
        description: `${deliveries.length} livraison(s) · ${themes.join(', ')} · agent(s) ${producerLabel}`,
        url: `/api/pipeline/deliveries/layer?id=${DELIVERIES_LAYER_ID}`,
      }
    : null;
  return { ok: true, scanned: scan.files, roots: scan.roots, deliveries, unlocated, errors: scan.errors, catalog, layer };
}
