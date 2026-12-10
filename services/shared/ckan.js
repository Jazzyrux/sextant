/**
 * CKAN — les gestes partagés par le pipeline et le silo StarNet.
 *
 * Une seule version de chaque règle : refus d'une URL privée (SSRF), lecture
 * des noms d'axes, lecture seule du silo SQLite. Le pipeline expose ces gestes
 * comme outils génériques, le silo d'extraction les utilise pour remplir et
 * relire le même fichier ; aucun des deux ne doit redéfinir la règle.
 *
 * Ce module ne crée aucun silo et n'invente aucune coordonnée : `readSiloPoints`
 * compte les lignes lues, `pointFromRecord` refuse une ligne sans axe explicite.
 */

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/* ------------------------------------------------------------------ */
/* URLs publiques                                                      */
/* ------------------------------------------------------------------ */

function isPrivateHost(hostname) {
  const host = String(hostname || '')
    .toLowerCase()
    .replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host.endsWith('.localhost')) return true;
  if (host.endsWith('.local') || host.endsWith('.internal')) return true;
  if (/^\d+$/.test(host)) return true; // decimal-encoded IPv4 (2130706433)
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (
    host === '::1' ||
    host === '::' ||
    host.startsWith('fc') ||
    host.startsWith('fd')
  )
    return true;
  if (/^fe[89ab]/.test(host)) return true;
  if (host.startsWith('::ffff:')) return isPrivateHost(host.slice(7));
  return false;
}

/** Une URL http(s) publique, sans identifiants et sans hôte privé (SSRF). */
export function assertPublicUrl(value) {
  let url;
  try {
    url = new URL(String(value || ''));
  } catch {
    throw new Error('URL CKAN illisible');
  }
  if (!/^https?:$/.test(url.protocol))
    throw new Error('Seul http(s) est accepté');
  if (url.username || url.password)
    throw new Error('URL avec identifiants refusée');
  if (isPrivateHost(url.hostname))
    throw new Error('Adresse non publique refusée (SSRF)');
  return url;
}

/** L'URL d'une action CKAN, paramètres vides retirés. */
export function ckanUrl(target, action, params = {}) {
  const url = new URL(`${target.actionBase}/${action}`);
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    url.searchParams.set(key, String(value));
  }
  return url.href;
}

/**
 * La fiche d'un jeu, avec ses ressources telles que le portail les publie.
 * La lecture et la cible sont fournies par l'appelant : les deux familles ont
 * leur propre `parseCkanTarget` et leur propre `ckanAction`.
 */
export function createPackageWithResources({ parseTarget, ckanAction }) {
  return async function packageWithResources({
    target,
    packageId,
    fetchImpl = globalThis.fetch,
    signal = null,
  } = {}) {
    const parsed = typeof target === 'string' ? parseTarget(target) : target;
    const id = packageId || parsed.packageId;
    if (!id) throw new Error('Aucun identifiant de jeu CKAN');
    const dataset = await ckanAction(
      parsed,
      'package_show',
      { id },
      { fetchImpl, signal },
    );
    return { target: parsed, dataset };
  };
}

export function packageUrl(portal, dataset) {
  const slug = dataset?.name || dataset?.id;
  return slug ? `${portal}/dataset/${encodeURIComponent(slug)}` : portal;
}

export function resourceUrl(portal, dataset, resource) {
  const slug = dataset?.name || dataset?.id;
  if (!slug || !resource?.id) return resource?.url || null;
  return `${portal}/dataset/${encodeURIComponent(slug)}/resource/${encodeURIComponent(resource.id)}`;
}

/* ------------------------------------------------------------------ */
/* Silo SQLite — lecture seulement                                     */
/* ------------------------------------------------------------------ */

export function siloPath() {
  const file = process.env.GEV_CKAN_SILO;
  if (file && file.trim()) return path.resolve(process.cwd(), file.trim());
  const dir = process.env.GEV_CKAN_DIR
    ? path.resolve(process.cwd(), process.env.GEV_CKAN_DIR.trim())
    : path.resolve(process.cwd(), '.gev', 'pipeline', 'ckan');
  return path.join(dir, 'silo.sqlite');
}

/* ------------------------------------------------------------------ */
/* Couche géographique : les lignes qui portent des coordonnées        */
/* ------------------------------------------------------------------ */

// Only explicit latitude/longitude names are accepted. `x`/`y` are left out on
// purpose: in a projected dataset they are metres, not degrees, and drawing
// them as lon/lat would put the whole layer in the wrong place.
const LATITUDE_KEYS = new Set([
  'lat',
  'latitude',
  'latitudedeg',
  'latitudedd',
  'latitudedecimal',
  'latitudewgs84',
  'latwgs84',
]);
const LONGITUDE_KEYS = new Set([
  'lon',
  'lng',
  'long',
  'longitude',
  'longitudedeg',
  'longitudedd',
  'longitudedecimal',
  'longitudewgs84',
  'lonwgs84',
]);
const LABEL_KEYS = [
  'companyname',
  'name',
  'title',
  'label',
  'nom',
  'libelle',
  'designation',
  'station',
  'site',
];

export function normalizePointKey(key) {
  return String(key || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

export function coordinateNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (!text) return null;
  // A French CSV writes 53,70838; JSON writes 53.70838. Only the unambiguous
  // decimal-comma form is rewritten, never a thousands separator.
  const normalized = /^-?\d+,\d+$/.test(text) ? text.replace(',', '.') : text;
  const numeric = Number(normalized);
  return Number.isFinite(numeric) ? numeric : null;
}

/** Le point qu'une ligne CKAN porte, ou null. EPSG:4326 seulement. */
export function pointFromRecord(record) {
  if (!record || typeof record !== 'object' || Array.isArray(record))
    return null;
  let lat = null;
  let lon = null;
  let label = null;
  for (const [key, value] of Object.entries(record)) {
    const normalized = normalizePointKey(key);
    if (lat === null && LATITUDE_KEYS.has(normalized))
      lat = coordinateNumber(value);
    else if (lon === null && LONGITUDE_KEYS.has(normalized))
      lon = coordinateNumber(value);
    if (label === null && LABEL_KEYS.includes(normalized)) {
      const text =
        value === null || value === undefined ? '' : String(value).trim();
      if (text) label = text.slice(0, 120);
    }
  }
  if (lat === null || lon === null) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  return { lat, lon, label };
}

export function insideBbox(lat, lon, bbox) {
  if (!Array.isArray(bbox) || bbox.length !== 4) return true;
  const [west, south, east, north] = bbox.map(Number);
  if (![west, south, east, north].every(Number.isFinite)) return true;
  if (lat < south || lat > north) return false;
  // A box that crosses the antimeridian has west > east.
  return west <= east ? lon >= west && lon <= east : lon >= west || lon <= east;
}

/** Les lignes géoréférencées du silo, dans la forme `layer-point/1`. */
export function readSiloPoints({
  file = siloPath(),
  portal = null,
  dataset = null,
  resource = null,
  limit = 20_000,
  scanLimit = 50_000,
  bbox = null,
} = {}) {
  if (file !== ':memory:' && !fs.existsSync(file))
    return {
      ok: false,
      reason: 'silo absent',
      schema: 'layer-point/1',
      total: 0,
      scanned: 0,
      georeferenced: 0,
      matching: 0,
      withoutCoordinates: 0,
      plotted: 0,
      truncated: false,
      points: [],
      portals: [],
      datasets: [],
    };
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const clauses = [];
    const params = [];
    if (portal) {
      clauses.push('portal = ?');
      params.push(portal);
    }
    if (dataset) {
      clauses.push('dataset = ?');
      params.push(dataset);
    }
    if (resource) {
      clauses.push('resource = ?');
      params.push(resource);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const total =
      Number(
        db
          .prepare(`SELECT COUNT(*) AS total FROM records ${where}`)
          .get(...params)?.total,
      ) || 0;
    const scan = Math.max(1, Math.min(Number(scanLimit) || 50_000, 200_000));
    const cap = Math.max(1, Math.min(Number(limit) || 20_000, 50_000));
    const rows = db
      .prepare(
        `SELECT uid, portal, dataset, resource, row FROM records ${where} ORDER BY first_seen ASC LIMIT ?`,
      )
      .all(...params, scan);
    const points = [];
    const portals = new Set();
    const datasets = new Set();
    let scanned = 0;
    let georeferenced = 0;
    let matching = 0;
    for (const row of rows) {
      scanned += 1;
      let record;
      try {
        record = JSON.parse(row.row);
      } catch {
        continue;
      }
      const point = pointFromRecord(record);
      if (!point) continue;
      georeferenced += 1;
      if (row.portal) portals.add(row.portal);
      if (row.dataset) datasets.add(row.dataset);
      if (!insideBbox(point.lat, point.lon, bbox)) continue;
      matching += 1;
      if (points.length >= cap) continue;
      points.push({
        id: `ckan:${String(row.uid).slice(0, 24)}`,
        uid: row.uid,
        portal: row.portal,
        dataset: row.dataset,
        resource: row.resource,
        label: point.label,
        lat: point.lat,
        lon: point.lon,
      });
    }
    return {
      ok: true,
      schema: 'layer-point/1',
      total,
      scanned,
      georeferenced,
      matching,
      withoutCoordinates: scanned - georeferenced,
      plotted: points.length,
      truncated: scanned < total || matching > points.length,
      points,
      portals: [...portals],
      datasets: [...datasets],
    };
  } finally {
    db.close();
  }
}
