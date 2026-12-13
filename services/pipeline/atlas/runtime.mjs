import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import {
  ATLAS_GLOBAL_LAYERS,
  INDICATOR_BY_SOURCE,
} from '../../../src/layers/atlas/indicators.js';
import { finite } from '../../shared/numbers.js';
import { insideBbox } from '../../shared/bbox.js';
import {
  CKAN_CENSUS_SOURCE_DEFS,
  COUNTRY_LABELS,
  textOf,
} from './sources.mjs';
import { LOCAL_SOURCE_LAYERS } from './localLayers.mjs';
import { PORTAL_SOURCE_LAYERS } from './portalLayers.mjs';
import { FRANCE_SOURCE_LAYERS } from './france/index.mjs';
import { AUSTRALIA_SOURCE_LAYERS } from './australia/index.mjs';

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../..',
);
const DEFAULT_CACHE_DIR = path.join(ROOT, '.gev', 'pipeline', 'atlas');
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const USER_AGENT = 'Sextant pipeline atlas';
const MAX_BYTES = 12 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 45_000;

const SOURCE_LAYER_DEFS = Object.freeze([
  ...LOCAL_SOURCE_LAYERS,
  ...PORTAL_SOURCE_LAYERS,
  ...FRANCE_SOURCE_LAYERS,
  ...AUSTRALIA_SOURCE_LAYERS,
  ...CKAN_CENSUS_SOURCE_DEFS,
]);

/**
 * Les jeux sources restent la vérité de lecture : chacun porte un seul pays,
 * une licence et un niveau. Le catalogue public, lui, expose uniquement les
 * indicateurs mondiaux ci-dessous.
 */
export const ATLAS_SOURCE_LAYERS = Object.freeze(
  SOURCE_LAYER_DEFS.map((layer) => {
    const link = INDICATOR_BY_SOURCE.get(layer.id);
    if (!link)
      throw new Error(`source atlas sans indicateur mondial : ${layer.id}`);
    return Object.freeze({
      ...layer,
      indicator: link.indicator.id,
      level: link.level,
      levelLabel:
        link.indicator.levels[link.level] || `Niveau ${link.level}`,
    });
  }),
);

const declaredSources = new Set(ATLAS_SOURCE_LAYERS.map((layer) => layer.id));
const missingSources = [...INDICATOR_BY_SOURCE.keys()].filter(
  (id) => !declaredSources.has(id),
);
if (missingSources.length)
  throw new Error(
    `indicateur atlas sans source déclarée : ${missingSources.join(', ')}`,
  );

export const ATLAS_LAYERS = ATLAS_GLOBAL_LAYERS;

export const ATLAS_SOURCE_BY_ID = new Map(
  ATLAS_SOURCE_LAYERS.map((layer) => [layer.id, layer]),
);
export const ATLAS_BY_ID = new Map(
  ATLAS_LAYERS.map((layer) => [layer.id, layer]),
);

export function atlasLayer(id) {
  return ATLAS_BY_ID.get(String(id || '')) || null;
}

export function atlasSourceLayer(id) {
  return ATLAS_SOURCE_BY_ID.get(String(id || '')) || null;
}

function cacheFileFor(id) {
  return path.join(DEFAULT_CACHE_DIR, `${id}.json`);
}

function readJson(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}


function pick(properties, keys = []) {
  for (const key of keys) {
    const value = textOf(properties?.[key]);
    if (value) return value.slice(0, 240);
  }
  return null;
}

/** Un titre CKAN peut être multilingue : on garde une chaîne, jamais un objet. */
function datasetTitle(dataset) {
  const title = dataset?.title;
  if (typeof title === 'string' && title.trim()) return title.trim();
  if (title && typeof title === 'object') {
    for (const key of ['fr', 'en', 'de', 'it']) {
      const value = title[key];
      if (typeof value === 'string' && value.trim()) return value.trim();
    }
    const first = Object.values(title).find(
      (value) => typeof value === 'string' && value.trim(),
    );
    if (first) return first.trim();
  }
  return dataset?.name || dataset?.id || null;
}

function pickNumber(properties, keys = []) {
  for (const key of keys) {
    const value = finite(properties?.[key]);
    if (value !== null) return value;
  }
  return null;
}

/** Centroïde d'un anneau, avec la formule du lacet. */
function ringCentroid(ring) {
  let twiceArea = 0;
  let x = 0;
  let y = 0;
  let count = 0;
  for (let index = 0; index < ring.length; index += 1) {
    const [x1, y1] = ring[index] || [];
    const [x2, y2] = ring[(index + 1) % ring.length] || [];
    if (![x1, y1, x2, y2].every(Number.isFinite)) continue;
    const cross = x1 * y2 - x2 * y1;
    twiceArea += cross;
    x += (x1 + x2) * cross;
    y += (y1 + y2) * cross;
    count += 1;
  }
  if (!count) return null;
  if (Math.abs(twiceArea) < 1e-12) {
    // Anneau dégénéré (ligne) : moyenne des sommets, jamais un point inventé.
    const sum = ring.reduce(
      (acc, [lon, lat]) =>
        Number.isFinite(lon) && Number.isFinite(lat)
          ? { lon: acc.lon + lon, lat: acc.lat + lat, n: acc.n + 1 }
          : acc,
      { lon: 0, lat: 0, n: 0 },
    );
    return sum.n ? { lon: sum.lon / sum.n, lat: sum.lat / sum.n } : null;
  }
  const area = twiceArea / 2;
  return { lon: x / (6 * area), lat: y / (6 * area) };
}

/** Milieu d'un tracé, à mi-longueur, sur un segment réel. */
function lineMidpoint(coordinates) {
  const rows = (Array.isArray(coordinates) ? coordinates : []).filter(
    (point) => Number.isFinite(point?.[0]) && Number.isFinite(point?.[1]),
  );
  if (!rows.length) return null;
  if (rows.length === 1) return { lon: rows[0][0], lat: rows[0][1] };
  const lengths = [];
  let total = 0;
  for (let index = 1; index < rows.length; index += 1) {
    const [x1, y1] = rows[index - 1];
    const [x2, y2] = rows[index];
    const length = Math.hypot(x2 - x1, y2 - y1);
    lengths.push(length);
    total += length;
  }
  if (!(total > 0)) return { lon: rows[0][0], lat: rows[0][1] };
  let remaining = total / 2;
  for (let index = 0; index < lengths.length; index += 1) {
    const length = lengths[index];
    if (remaining <= length) {
      const ratio = length ? remaining / length : 0;
      const [x1, y1] = rows[index];
      const [x2, y2] = rows[index + 1];
      return { lon: x1 + (x2 - x1) * ratio, lat: y1 + (y2 - y1) * ratio };
    }
    remaining -= length;
  }
  const [lon, lat] = rows[rows.length - 1];
  return { lon, lat };
}

function positionOf(geometry) {
  if (!geometry || typeof geometry !== 'object') return null;
  const type = geometry.type;
  const coordinates = geometry.coordinates;
  if (type === 'Point') {
    const [lon, lat] = coordinates || [];
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null;
    return { lon, lat, basis: 'published-point', estimated: false };
  }
  if (type === 'MultiPoint') {
    const rows = (Array.isArray(coordinates) ? coordinates : []).filter(
      (point) => Number.isFinite(point?.[0]) && Number.isFinite(point?.[1]),
    );
    if (!rows.length) return null;
    const lon = rows.reduce((sum, point) => sum + point[0], 0) / rows.length;
    const lat = rows.reduce((sum, point) => sum + point[1], 0) / rows.length;
    return { lon, lat, basis: 'multipoint-centroid', estimated: true };
  }
  if (type === 'LineString') {
    const midpoint = lineMidpoint(coordinates);
    if (!midpoint) return null;
    return { ...midpoint, basis: 'line-midpoint', estimated: true };
  }
  if (type === 'MultiLineString') {
    const lines = Array.isArray(coordinates) ? coordinates : [];
    let best = null;
    let bestLength = -1;
    for (const line of lines) {
      const midpoint = lineMidpoint(line);
      if (!midpoint) continue;
      const length = Array.isArray(line) ? line.length : 0;
      if (length > bestLength) {
        bestLength = length;
        best = midpoint;
      }
    }
    if (!best) return null;
    return { ...best, basis: 'multiline-midpoint', estimated: true };
  }
  if (type === 'Polygon') {
    const ring = Array.isArray(coordinates) ? coordinates[0] : null;
    const centroid = Array.isArray(ring) ? ringCentroid(ring) : null;
    if (!centroid) return null;
    return { ...centroid, basis: 'polygon-centroid', estimated: true };
  }
  if (type === 'MultiPolygon') {
    const polygons = Array.isArray(coordinates) ? coordinates : [];
    let best = null;
    let bestArea = -1;
    for (const polygon of polygons) {
      const ring = Array.isArray(polygon) ? polygon[0] : null;
      if (!Array.isArray(ring) || ring.length < 3) continue;
      const centroid = ringCentroid(ring);
      if (!centroid) continue;
      if (ring.length > bestArea) {
        bestArea = ring.length;
        best = centroid;
      }
    }
    if (!best) return null;
    return { ...best, basis: 'multipolygon-centroid', estimated: true };
  }
  return null;
}

/**
 * Convertit une FeatureCollection en points d'une couche. Une surface est
 * réduite à son centroïde, un tracé à son milieu ; les deux sont signalés
 * comme estimés.
 */
export function pointsFromGeojson(layer, geojson) {
  const features = Array.isArray(geojson?.features) ? geojson.features : [];
  const points = [];
  const skipped = {};
  const geometryTypes = {};
  const categories = {};
  const note = (reason) => {
    skipped[reason] = (skipped[reason] || 0) + 1;
  };
  let index = 0;
  for (const feature of features) {
    index += 1;
    const type = feature?.geometry?.type || 'none';
    geometryTypes[type] = (geometryTypes[type] || 0) + 1;
    const position = positionOf(feature?.geometry);
    if (!position) {
      note('sans géométrie exploitable');
      continue;
    }
    const { lon, lat } = position;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      note('coordonnée non numérique');
      continue;
    }
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      note('coordonnée hors bornes');
      continue;
    }
    // Null island is a data defect, not a place: a point within ~100 m of
    // (0, 0) is refused like an absent coordinate, never published as real.
    if (Math.abs(lat) < 1e-3 && Math.abs(lon) < 1e-3) {
      note('coordonnée nulle');
      continue;
    }
    const properties = feature?.properties || {};
    const fields = layer.fields || {};
    const country = layer.countryFor?.(properties) || layer.country;
    if (layer.keepOnlyOwnCountry && country !== layer.country) {
      note('station hors du pays de la couche');
      continue;
    }
    // Une source sans coordonnée est posée à un point dérivé, et le dit :
    // `positionBasis` fixe par la couche (centre de commune, géocodage BAN).
    const positionBasis = layer.positionBasis || position.basis;
    const positionSource = layer.positionBasis ? layer.positionSource || null : null;
    const name = pick(properties, fields.name || []);
    const category = pick(properties, fields.category || []);
    if (category) categories[category] = (categories[category] || 0) + 1;
    const metrics = {};
    for (const [key, columns] of Object.entries(layer.metrics || {})) {
      const value = pickNumber(properties, columns);
      if (value !== null) metrics[key] = value;
    }
    points.push({
      id: `${layer.id}:${String(properties.id || properties.ID || index)}`,
      layerId: layer.id,
      layerLabel: layer.label,
      indicatorId: layer.indicator || null,
      sourceLayerId: layer.id,
      level: layer.level || 3,
      levelLabel: layer.levelLabel || 'Site',
      theme: layer.theme,
      country,
      countryLabel: COUNTRY_LABELS[country] || country,
      area: layer.area || null,
      name,
      label: name || `${layer.label} · ${layer.area || country}`,
      category,
      street: pick(properties, fields.street || []),
      locality: pick(properties, fields.locality || []),
      postcode: pick(properties, fields.postcode || []),
      notes: (fields.notes || [])
        .map((key) => [key, textOf(properties[key])])
        .filter(([, value]) => value)
        .map(([key, value]) => `${key}: ${value}`),
      metrics,
      lat,
      lon,
      positionBasis,
      positionEstimated: layer.positionBasis ? true : position.estimated,
      positionSource,
      source: layer.dataset,
      sourceUrl: layer.datasetUrl,
      resourceUrl: layer.resourceUrl,
      licence: layer.licence,
      portal: layer.portal,
      fetchedAt: null,
    });
  }
  return {
    points,
    skipped,
    geometryTypes,
    categories,
    features: features.length,
    withoutCoordinates: features.length - points.length,
  };
}

/** Transforme des lignes du carnet StarNet en GeoJSON ponctuel. */
export function businessRowsToGeojson(rows, layer = {}) {
  const features = [];
  for (const row of Array.isArray(rows) ? rows : []) {
    const lat = Number(row?.lat);
    const lon = Number(row?.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) continue;
    if (!row?.name || !String(row.name).trim()) continue;
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [lon, lat] },
      properties: {
        id: row.id,
        name: String(row.name).trim(),
        address: row.address || null,
        city: row.city || null,
        postal_code: row.postal_code || null,
        activity: row.industry || row.naf || row.sector || null,
        status: row.status || null,
        registration: row.registration || null,
        source: row.source || null,
        website: row.website || null,
        uri: row.registry_url || null,
      },
    });
  }
  return { type: 'FeatureCollection', features };
}

function businessGeojson(layer) {
  const file =
    process.env.GEV_BUSINESS_DB || path.join(ROOT, '.gev', 'business.sqlite');
  if (!fs.existsSync(file))
    throw new Error('carnet StarNet absent (GEV_BUSINESS_DB)');
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const rows = db
      .prepare(
        `SELECT id, name, address, city, postal_code, industry, naf, sector,
                status, registration, source, website, registry_url, lat, lon
           FROM companies
          WHERE demo = 0 AND country = ?
            AND lat IS NOT NULL AND lon IS NOT NULL
            AND name IS NOT NULL AND TRIM(name) <> ''
          ORDER BY id`,
      )
      .all(layer.businessCountry);
    return businessRowsToGeojson(rows, layer);
  } finally {
    db.close();
  }
}

async function fetchGeojson(
  url,
  { fetchImpl = globalThis.fetch, maxBytes = MAX_BYTES } = {},
) {
  const response = await fetchImpl(url, {
    headers: {
      Accept: 'application/geo+json,application/json,*/*',
      'User-Agent': USER_AGENT,
    },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    redirect: 'follow',
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const cap = Math.max(1024, Number(maxBytes) || MAX_BYTES);
  const declared = Number(response.headers?.get?.('content-length'));
  if (Number.isFinite(declared) && declared > cap)
    throw new Error(
      `fichier de ${Math.round(declared / (1024 * 1024))} Mo (plafond ${Math.round(cap / (1024 * 1024))} Mo)`,
    );
  const body = await response.text();
  if (body.length > cap) throw new Error('fichier au-delà du plafond');
  try {
    return JSON.parse(body);
  } catch {
    throw new Error('réponse non GeoJSON');
  }
}

function summarize(layer, points, extra) {
  const byCategory = {};
  for (const point of points)
    byCategory[point.category || 'non classé'] =
      (byCategory[point.category || 'non classé'] || 0) + 1;
  return {
    version: 1,
    layerId: layer.id,
    label: layer.label,
    indicator: layer.indicator || null,
    level: layer.level || null,
    levelLabel: layer.levelLabel || null,
    country: layer.country,
    countryLabel: COUNTRY_LABELS[layer.country] || layer.country,
    area: layer.area || null,
    theme: layer.theme,
    icon: layer.icon,
    color: layer.color,
    schema: 'layer-point/1',
    count: points.length,
    categories: byCategory,
    geometryTypes: extra.geometryTypes,
    skipped: extra.skipped,
    features: extra.features,
    withoutCoordinates: extra.withoutCoordinates,
    source: layer.dataset,
    sourceUrl: layer.datasetUrl,
    resourceUrl: layer.resourceUrl,
    licence: layer.licence,
    portal: layer.portal,
  };
}

export function atlasStatus(snapshot) {
  if (!snapshot) return { ok: false, layerId: null, error: 'couche inconnue' };
  return {
    ok: true,
    ...snapshot,
    points: undefined,
  };
}

/**
 * Charge une couche, avec cache. `force` refait la lecture ; une erreur laisse
 * le cache daté lisible plutôt que de vider la carte.
 */
export async function loadSourceSnapshot(
  id,
  {
    force = false,
    fetchImpl = globalThis.fetch,
    cacheFile = null,
    now = new Date(),
  } = {},
) {
  const layer = atlasSourceLayer(id);
  if (!layer) throw new Error(`Source d'atlas inconnue : ${id}`);
  // Une couche volumineuse (la BAN : toute la France) n'a pas de tableau de
  // points en JSON : elle porte un magasin et rend son index. Rien n'est
  // recopié ici, et rien n'est coupé.
  if (typeof layer.storeSnapshot === 'function') {
    const snapshot = await layer.storeSnapshot({ fetchImpl, now });
    const file = cacheFile || cacheFileFor(layer.id);
    if (file) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const temporary = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(temporary, JSON.stringify(snapshot));
      fs.renameSync(temporary, file);
    }
    return { ...snapshot, cached: false };
  }
  if (layer.snapshotFile) {
    const snapshot = readJson(path.resolve(ROOT, layer.snapshotFile), null);
    if (!snapshot || !Array.isArray(snapshot.points))
      throw new Error(`${layer.id} : snapshot local absent ou illisible`);
    return { ...snapshot, cached: false, stale: false };
  }
  const file = cacheFile || cacheFileFor(layer.id);
  const cached = readJson(file, null);
  const ttl = (Number(layer.ttlHours) || CACHE_TTL_MS / 3_600_000) * 3_600_000;
  const age = cached?.generatedAt
    ? now.getTime() - Date.parse(cached.generatedAt)
    : Infinity;
  if (!force && cached && Array.isArray(cached.points) && age >= 0 && age < ttl)
    return { ...cached, cached: true };
  try {
    const urls =
      Array.isArray(layer.resourceUrls) && layer.resourceUrls.length
        ? layer.resourceUrls
        : [layer.resourceUrl];
    const maxBytes = Math.max(
      1024,
      Number(layer.maxBytes) || MAX_BYTES,
    );
    let geojson;
    if (typeof layer.read === 'function') {
      // Une source qui n'est pas un fichier GeoJSON (CSV, WFS, protobuf) porte
      // son propre lecteur ; il rend une FeatureCollection, jamais des points
      // déjà comptés. Le reste du chemin reste identique pour toutes.
      geojson = await layer.read({ fetchImpl, maxBytes });
    } else if (layer.businessCountry) {
      geojson = businessGeojson(layer);
    } else if (urls.length === 1) {
      geojson = await fetchGeojson(urls[0], { fetchImpl, maxBytes });
    } else {
      // Une couche consolidée peut lire plusieurs ressources de même schéma
      // (par exemple les demandes d'urbanisme actives et annoncées).
      const features = [];
      for (const url of urls) {
        const part = await fetchGeojson(url, { fetchImpl, maxBytes });
        if (Array.isArray(part?.features)) features.push(...part.features);
      }
      geojson = { type: 'FeatureCollection', features };
    }
    const built = pointsFromGeojson(layer, geojson);
    const generatedAt = now.toISOString();
    const snapshot = {
      ...summarize(layer, built.points, built),
      generatedAt,
      errors: [],
      // Ce qui est lu est posé : il n'y a plus de plafond de dessin. Si la
      // source annonce plus de lignes que la lecture n'en a rendu, le relevé
      // le dit (`truncated`) au lieu de le présenter comme complet.
      stored: built.points.length,
      truncated:
        geojson?.truncated === true ||
        (Number.isFinite(Number(geojson?.published)) &&
          Number(geojson.published) > built.points.length),
      lu: built.points.length,
      publie: Number.isFinite(Number(geojson?.published))
        ? Number(geojson.published)
        : built.points.length,
      pagesLues: Number(geojson?.pages) || 1,
      points: built.points.map((point) => ({ ...point, fetchedAt: generatedAt })),
      cached: false,
    };
    if (file) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const temporary = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(temporary, JSON.stringify(snapshot));
      fs.renameSync(temporary, file);
    }
    return snapshot;
  } catch (error) {
    const message = String(error?.message || error).slice(0, 300);
    if (cached && Array.isArray(cached.points))
      return { ...cached, cached: true, stale: true, error: message };
    throw new Error(`${layer.id} : ${message}`);
  }
}

function mergeCounts(target, source) {
  for (const [key, value] of Object.entries(source || {}))
    target[key] = (target[key] || 0) + (Number(value) || 0);
  return target;
}

/**
 * Charge une couche mondiale : elle agrège ses sources sans jamais perdre le
 * pays, la licence, le niveau ni l'identifiant du jeu d'origine de chaque
 * point. Une source absente fait échouer la couche entière : on ne publie pas
 * un indicateur mondial partiel en le faisant passer pour complet.
 */
export async function loadAtlasSnapshot(
  id,
  {
    force = false,
    fetchImpl = globalThis.fetch,
    cacheFile = null,
    now = new Date(),
  } = {},
) {
  const layer = atlasLayer(id);
  if (!layer) throw new Error(`Couche d'atlas inconnue : ${id}`);
  const file = cacheFile || cacheFileFor(layer.id);
  const parts = [];
  for (const source of layer.sourceLevels) {
    const snapshot = await loadSourceSnapshot(source.layerId, {
      force,
      fetchImpl,
      now,
    });
    parts.push({ source, snapshot });
  }
  const sourceStamp = parts
    .map(({ source, snapshot }) =>
      `${source.layerId}:${snapshot.generatedAt || ''}:${snapshot.count || 0}`,
    )
    .join('|');
  const cached = readJson(file, null);
  if (
    !force &&
    cached &&
    Array.isArray(cached.points) &&
    cached.sourceStamp === sourceStamp
  )
    return { ...cached, cached: true };

  const points = [];
  const sources = [];
  let externalTotal = 0;
  const skipped = {};
  const geometryTypes = {};
  const categories = {};
  const countries = new Set();
  for (const { source, snapshot } of parts) {
    const sourceLayer = atlasSourceLayer(source.layerId);
    const external = snapshot.external === true;
    if (external) externalTotal += Number(snapshot.stored) || 0;
    const rows = !external && Array.isArray(snapshot.points) ? snapshot.points : [];
    countries.add(sourceLayer.country);
    for (const point of rows) {
      const pointLevel = Number.isFinite(Number(point.level))
        ? Number(point.level)
        : source.level;
      points.push({
        ...point,
        layerId: layer.id,
        layerLabel: layer.label,
        indicatorId: layer.id,
        sourceLayerId: source.layerId,
        sourceLayerLabel: snapshot.label || sourceLayer.label,
        level: pointLevel,
        levelLabel:
          point.levelLabel ||
          layer.levels?.[pointLevel] ||
          layer.levelList?.find((entry) => entry.value === pointLevel)?.label ||
          `Niveau ${pointLevel}`,
      });
      categories[point.category || 'non classé'] =
        (categories[point.category || 'non classé'] || 0) + 1;
    }
    mergeCounts(skipped, snapshot.skipped);
    mergeCounts(geometryTypes, snapshot.geometryTypes);
    sources.push({
      id: source.layerId,
      label: snapshot.label || sourceLayer.label,
      country: sourceLayer.country,
      countryLabel: COUNTRY_LABELS[sourceLayer.country] || sourceLayer.country,
      level: source.level,
      levelLabel:
        layer.levelList?.find((entry) => entry.value === source.level)?.label ||
        `Niveau ${source.level}`,
      points: external ? Number(snapshot.stored) || 0 : rows.length,
      source: snapshot.source || sourceLayer.dataset || null,
      sourceUrl: snapshot.sourceUrl || sourceLayer.datasetUrl || null,
      licence: snapshot.licence || sourceLayer.licence || null,
      generatedAt: snapshot.generatedAt || null,
      stale: snapshot.stale === true,
    });
  }
  const generatedAt = now.toISOString();
  const snapshot = {
    version: 1,
    schema: 'indicator-point/1',
    layerId: layer.id,
    label: layer.label,
    icon: layer.icon,
    color: layer.color,
    theme: layer.theme,
    kind: 'indicator',
    country: 'WORLD',
    countryLabel: COUNTRY_LABELS.WORLD,
    area: null,
    countries: [...countries].sort(),
    levels: layer.levelList,
    count: points.length + externalTotal,
    features: parts.reduce(
      (sum, part) => sum + (Number(part.snapshot.features) || 0),
      0,
    ),
    stored: points.length + externalTotal,
    external: externalTotal > 0,
    truncated: parts.some((part) => part.snapshot.truncated === true),
    categories,
    geometryTypes,
    skipped,
    sources,
    source: `${sources.length} source${sources.length > 1 ? 's' : ''} · ${countries.size} pays`,
    licence: 'Licences par source',
    generatedAt,
    sourceStamp,
    errors: parts
      .filter((part) => part.snapshot.error)
      .map((part) => ({ source: part.source.layerId, error: part.snapshot.error })),
    points: points.map((point) => ({ ...point, fetchedAt: generatedAt })),
    cached: false,
  };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(snapshot));
  fs.renameSync(temporary, file);
  return snapshot;
}

/** Caches présents, sans réseau : l'analyse pays reste bon marché. */
const snapshotCache = new Map();

export function readCachedSnapshot(id) {
  const file = cacheFileFor(id);
  try {
    const stat = fs.statSync(file);
    const cached = snapshotCache.get(file);
    if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size)
      return cached.value;
    const value = JSON.parse(fs.readFileSync(file, 'utf8'));
    snapshotCache.set(file, { mtimeMs: stat.mtimeMs, size: stat.size, value });
    return value;
  } catch {
    return null;
  }
}

/** Un snapshot de source, qu'il vienne du cache réseau ou du census local. */
function readSourceCache(id) {
  const layer = atlasSourceLayer(id);
  if (layer?.snapshotFile)
    return readJson(path.resolve(ROOT, layer.snapshotFile), null);
  return readCachedSnapshot(id);
}

/**
 * Les points de la couche qui passent les filtres, dans l'ordre du snapshot.
 *
 * Aucun plafond ici : le filtre ne choisit que ce qui correspond, il ne coupe
 * jamais la couche. La page se fait après, par `filterAtlasPoints`.
 */
export function matchingAtlasPoints(
  snapshot,
  { country = null, theme = null, category = null, bbox = null } = {},
) {
  const countries = country
    ? String(country)
        .split(',')
        .map((value) => value.trim().toUpperCase())
        .filter(Boolean)
    : null;
  const themes = theme
    ? String(theme)
        .split(',')
        .map((value) => value.trim())
        .filter(Boolean)
    : null;
  const categories = category
    ? String(category)
        .split(',')
        .map((value) => value.trim())
        .filter(Boolean)
    : null;
  const box = Array.isArray(bbox) && bbox.length === 4 ? bbox.map(Number) : null;
  return (snapshot?.points || [])
    .filter((point) => !countries || countries.includes(point.country))
    .filter((point) => !themes || themes.includes(point.theme))
    .filter((point) => !categories || categories.includes(point.category))
    .filter((point) => !box || insideBbox(point.lat, point.lon, box));
}

/**
 * Une page des points filtrés.
 *
 * `limit` et `offset` paginent une réponse ; ils ne coupent pas la couche.
 * `limit` absent, nul ou négatif rend tous les points correspondants : il n'y a
 * pas de taille de page par défaut cachée, et pas de plafond (les 200 000
 * points d'autrefois sont partis avec le plafond).
 */
export function filterAtlasPoints(
  snapshot,
  {
    country = null,
    theme = null,
    category = null,
    bbox = null,
    limit = null,
    offset = 0,
  } = {},
) {
  const start = Math.max(0, Number(offset) || 0);
  const size = Math.floor(Number(limit));
  const end = Number.isFinite(size) && size > 0 ? start + size : undefined;
  return matchingAtlasPoints(snapshot, { country, theme, category, bbox }).slice(
    start,
    end,
  );
}

/** Le catalogue : une entrée par indicateur mondial, jamais par pays. */
export function atlasCatalog() {
  return ATLAS_LAYERS.map((layer) => {
    const parts = layer.sourceLevels.map((source) => ({
      source,
      cached: readSourceCache(source.layerId),
      layer: atlasSourceLayer(source.layerId),
    }));
    const points = parts.reduce(
      (sum, part) =>
        sum +
        (Array.isArray(part.cached?.points)
          ? Number(part.cached.stored) || part.cached.points.length
          : 0),
      0,
    );
    const countries = [
      ...new Set(parts.map((part) => part.layer?.country).filter(Boolean)),
    ].sort();
    return {
      id: layer.id,
      label: layer.label,
      icon: layer.icon,
      color: layer.color,
      theme: layer.theme,
      country: 'WORLD',
      countryLabel: COUNTRY_LABELS.WORLD,
      area: null,
      kind: 'indicator',
      geometry: 'point',
      source:
        parts.length === 1
          ? parts[0].layer?.dataset || 'source unique'
          : `${parts.length} sources consolidées`,
      sourceCount: parts.length,
      countries,
      countryLabels: countries.map(
        (code) => COUNTRY_LABELS[code] || code,
      ),
      levels: layer.levelList,
      licence: 'Licences par source',
      note: layer.description || null,
      endpoint: `/api/pipeline/atlas/${layer.id}/points`,
      statusEndpoint: `/api/pipeline/atlas/${layer.id}/status`,
      points,
      loaded: parts.length > 0 && parts.every((part) => Array.isArray(part.cached?.points)),
      truncated: parts.some((part) => part.cached?.truncated === true),
      generatedAt:
        parts
          .map((part) => part.cached?.generatedAt)
          .filter(Boolean)
          .sort()
          .at(-1) || null,
    };
  });
}

/**
 * Les points publiés par pays, à partir d'un lecteur de snapshots.
 *
 * Une seule version du compte : la table pays et la répartition par thème
 * lisent la même fonction, donc le même snapshot que la couche. Un snapshot
 * absent ne compte pas zéro point « vrai » : il est simplement hors du total.
 */
export function pointsByCountryFrom(readSnapshot) {
  const totals = {};
  for (const layer of ATLAS_SOURCE_LAYERS) {
    const snapshot = readSnapshot(layer.id);
    if (!Array.isArray(snapshot?.points)) continue;
    // `count` compte les points construits avant le plafond ; `stored` compte
    // ceux que la couche pose. Un total de carte lit `stored`, jamais `count`.
    const count = Number(snapshot.stored) || snapshot.points.length;
    totals[layer.country] = (totals[layer.country] || 0) + count;
  }
  return totals;
}

/** Répartition par thème et par pays source, derrière les indicateurs. */
export function atlasBreakdown() {
  const pointsByCountry = pointsByCountryFrom(readSourceCache);
  const countries = {};
  const themes = {};
  let pointsTotal = 0;
  for (const layer of ATLAS_LAYERS) {
    themes[layer.theme] = (themes[layer.theme] || 0) + 1;
    for (const source of layer.sourceLevels) {
      const sourceLayer = atlasSourceLayer(source.layerId);
      if (!sourceLayer) continue;
      const code = sourceLayer.country;
      if (!countries[code])
        countries[code] = {
          code,
          label: COUNTRY_LABELS[code] || code,
          layers: 0,
          sources: 0,
          themes: {},
          points: 0,
          loadedLayers: 0,
          _indicators: new Set(),
        };
      const country = countries[code];
      country.sources += 1;
      country._indicators.add(layer.id);
      country.themes[layer.theme] = (country.themes[layer.theme] || 0) + 1;
      const cached = readSourceCache(source.layerId);
      if (Array.isArray(cached?.points)) country.loadedLayers += 1;
    }
  }
  for (const [code, points] of Object.entries(pointsByCountry)) {
    if (countries[code]) countries[code].points = points;
    pointsTotal += points;
  }
  return {
    layers: ATLAS_LAYERS.length,
    sources: ATLAS_SOURCE_LAYERS.length,
    points: pointsTotal,
    countries: Object.values(countries).map((country) => {
      const { _indicators, ...rest } = country;
      return { ...rest, layers: _indicators.size };
    }),
    themes,
  };
}

/**
 * Le pays d'un portail. Les portails nationaux ont un identifiant court ; les
 * portails locaux de DataPortals sont nommés un par un, pour qu'une ville
 * brésilienne ne se retrouve pas dans un seau « international ».
 */
const PORTAL_COUNTRY = Object.freeze({
  au: 'AU',
  ca: 'CA',
  uk: 'GB',
  ua: 'UA',
  hk: 'HK',
  il: 'IL',
  cl: 'CL',
  ie: 'IE',
  ch: 'CH',
  'dp:city-of-boston': 'US',
  'dp:city-of-santa-monica': 'US',
  'dp:wprdc': 'US',
  'dp:minnesota_geospatial_commons': 'US',
  'dp:opencom-no': 'NO',
  'dp:lincolnshire-open-data': 'GB',
  'dp:opendatani_info': 'GB',
  'dp:datos-gob-ar': 'AR',
  'dp:open-data-nepal': 'NP',
  'dp:open_nrw': 'DE',
  'dp:rheinland-pfalz': 'DE',
  'dp:opendata-jersey': 'JE',
  'dp:open_data_ps': 'PS',
  'dp:southafrica_vulekamali': 'ZA',
  'dp:brisbane_datastore': 'AU',
  'dp:data-catalogue-suisse-government': 'CH',
  'dp:alagoas-em-dados-e-informacoes': 'BR',
  'dp:dados-abertos-estado-de-mg': 'BR',
  'dp:transparencia-pe': 'BR',
  'dp:dados-abertos-distrito-federal': 'BR',
  'dp:dados-legislativos-senado': 'BR',
  'dp:datapoa': 'BR',
  'dp:dados-abertos-tce-rs': 'BR',
  'dp:dados-recife': 'BR',
  'dp:dados-rs': 'BR',
  'dp:datario': 'BR',
  'dp:dados-natal': 'BR',
  'dp:dados-belo-horizonte': 'BR',
  'dp:dados-sao-paulo': 'BR',
  'dp:portal-dados-urbanos-uff': 'BR',
  'dp:opendata-com-pk': 'PK',
});

const GEO_FORMATS = Object.freeze([
  'GeoJSON',
  'WMS',
  'WFS',
  'KML',
  'SHP',
  'ArcGIS GeoServices REST API',
  'GPKG',
  'GDB',
  'tif',
]);

/**
 * L'analyse par pays : ce que chaque portail du registre annonce réellement,
 * avec ses volumes géo, et ce que l'atlas en publie déjà.
 */
export function countryAnalysis(survey) {
  const countries = {};
  const ensure = (code, label) => {
    if (!countries[code])
      countries[code] = {
        code,
        label: label || COUNTRY_LABELS[code] || code,
        portals: [],
        datasets: 0,
        geoFormats: {},
        reachablePortals: 0,
        failedPortals: 0,
        layers: 0,
        points: 0,
        themes: {},
      };
    return countries[code];
  };
  for (const portal of survey?.portals || []) {
    const code =
      PORTAL_COUNTRY[portal.id] ||
      (/^dp:/.test(portal.id)
        ? 'INTL'
        : String(portal.id).slice(0, 2).toUpperCase());
    const country = ensure(
      code,
      code === 'INTL' ? 'Portails locaux non rattachés' : null,
    );
    country.portals.push({ id: portal.id, label: portal.label, base: portal.base });
    if (portal.ok) {
      country.reachablePortals += 1;
      country.datasets += Number(portal.count) || 0;
      for (const format of GEO_FORMATS) {
        const count = Number(portal.formats?.[format]) || 0;
        if (count)
          country.geoFormats[format] = (country.geoFormats[format] || 0) + count;
      }
    } else country.failedPortals += 1;
  }
  const pointsByCountry = pointsByCountryFrom(readSourceCache);
  for (const layer of ATLAS_SOURCE_LAYERS) {
    const country = ensure(layer.country);
    country.layers += 1;
    country.themes[layer.theme] = (country.themes[layer.theme] || 0) + 1;
    country.points = pointsByCountry[layer.country] || 0;
  }
  return Object.values(countries).sort(
    (left, right) => right.datasets - left.datasets,
  );
}

const DISCOVERY_TTL_MS = 10 * 60 * 1000;
const discoveryCache = new Map();
const DISCOVERY_MAX_BYTES = 6 * 1024 * 1024;

/** Une ressource GeoJSON lisible, pas un service ni une archive. */
function isGeojsonResource(resource) {
  const format = String(resource?.format || '').trim();
  const url = String(resource?.url || '');
  if (!url) return false;
  if (
    /\/(?:wfs|wms|arcgis)\b|\/(?:map|feature|image)server\b|service=(?:wfs|wms)\b|\.(?:zip|kml|kmz|shp|gpkg|7z|gz)(?:\?|$)/i.test(
      url,
    )
  )
    return false;
  return /^geojson$/i.test(format) || /\.geojson(?:\?|$)/i.test(url);
}

async function searchPage(
  base,
  { mode, query, rows, start, fetchImpl },
) {
  const url = new URL(`${base}/api/3/action/package_search`);
  url.searchParams.set('rows', String(rows));
  url.searchParams.set('start', String(start));
  if (mode === 'fq') url.searchParams.set('fq', 'res_format:GeoJSON');
  else if (mode === 'q')
    url.searchParams.set(
      'q',
      query ? `${query} res_format:GeoJSON` : 'res_format:GeoJSON',
    );
  else url.searchParams.set('q', query || 'geojson');
  const response = await fetchImpl(url, {
    headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
    // Some national portals answer a 40-row page in 20–40 s; a shorter guard
    // made a reachable portal look empty.
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

/**
 * Mesure un portail : cherche ses ressources GeoJSON et compte les points
 * réellement publiés. C'est l'étape « on estime et on rapproche » : le nombre
 * annoncé par le portail ne devient un nombre de points qu'après lecture.
 *
 * Trois modes de recherche sont essayés dans l'ordre (`fq`, `q` filtré,
 * recherche libre) : un portail qui n'expose pas le faciété `res_format`
 * reste mesurable. Une ressource lue mais sans point est une ressource
 * rejetée, avec son motif.
 */
export async function discoverPortalPoints({
  portal,
  query = '',
  maxDatasets = 5,
  maxResources = 5,
  maxPages = 1,
  start = 0,
  fetchImpl = globalThis.fetch,
  maxBytes = DISCOVERY_MAX_BYTES,
} = {}) {
  const base = String(portal || '')
    .replace(/\/+$/, '')
    .replace(/\/api\/3(\/action)?$/, '');
  if (!/^https?:\/\//.test(base)) throw new Error('portail http(s) requis');
  const rows = Math.max(1, Math.min(Number(maxDatasets) || 5, 100));
  const pages = Math.max(1, Math.min(Number(maxPages) || 1, 10));
  const offset = Math.max(0, Number(start) || 0);
  const resourceCap = Math.max(1, Math.min(Number(maxResources) || 5, 40));
  const cacheKey = `${base}|${query}|${rows}|${resourceCap}|${pages}|${offset}`;
  const cached = discoveryCache.get(cacheKey);
  if (cached && Date.now() - cached.at < DISCOVERY_TTL_MS)
    return { ...cached.value, cached: true };

  let mode = null;
  let announced = null;
  let payload = null;
  let lastError = null;
  for (const candidate of ['fq', 'q', 'text']) {
    try {
      const attempt = await searchPage(base, {
        mode: candidate,
        query,
        rows: 1,
        start: 0,
        fetchImpl,
      });
      const count = Number(attempt?.result?.count);
      if (!payload) {
        payload = attempt;
        announced = Number.isFinite(count) ? count : null;
        mode = candidate;
      }
      if (Number.isFinite(count) && count > 0) {
        payload = attempt;
        announced = count;
        mode = candidate;
        break;
      }
    } catch (error) {
      lastError = error;
    }
  }
  if (!payload)
    return {
      ok: false,
      portal: base,
      error: String(lastError?.message || lastError || 'recherche impossible').slice(
        0,
        240,
      ),
      datasets: 0,
      resources: [],
      rejected: [],
    };

  const datasets = [];
  let cursor = offset;
  let warning = null;
  for (let page = 0; page < pages; page += 1) {
    let batch;
    try {
      batch = await searchPage(base, {
        mode,
        query,
        rows,
        start: cursor,
        fetchImpl,
      });
    } catch (error) {
      // A slow second page must not erase the datasets already measured.
      warning = String(error?.message || error).slice(0, 240);
      break;
    }
    const results = Array.isArray(batch?.result?.results)
      ? batch.result.results
      : [];
    datasets.push(...results);
    if (results.length < rows) break;
    cursor += results.length;
  }

  const resources = [];
  let inspected = 0;
  for (const dataset of datasets) {
    if (inspected >= resourceCap) break;
    const candidates = (Array.isArray(dataset?.resources) ? dataset.resources : [])
      .filter(isGeojsonResource)
      .slice(0, 1);
    for (const resource of candidates) {
      if (inspected >= resourceCap) break;
      inspected += 1;
      const url = String(resource?.url || '');
      const row = {
        dataset: datasetTitle(dataset),
        datasetId: dataset.id || dataset.name || null,
        datasetUrl: dataset.name
          ? `${base}/dataset/${encodeURIComponent(dataset.name)}`
          : null,
        organisation:
          dataset.organization?.title || dataset.organization?.name || null,
        licence: dataset.license_title || dataset.license_id || null,
        resource: resource.name || resource.id || null,
        format: resource.format || null,
        url,
        features: null,
        points: null,
        geometryTypes: {},
        fields: [],
        error: null,
        reason: null,
      };
      try {
        const geojson = await fetchGeojson(url, { fetchImpl, maxBytes });
        const built = pointsFromGeojson(
          {
            id: `discover:${row.datasetId}`,
            label: row.dataset || 'Ressource',
            theme: 'discovery',
            country: 'INTL',
            fields: {},
          },
          geojson,
        );
        row.features = built.features;
        row.points = built.points.length;
        row.geometryTypes = built.geometryTypes;
        row.fields = Object.keys(geojson?.features?.[0]?.properties || {}).slice(
          0,
          20,
        );
        if (!row.points) {
          if (built.features === 0) row.reason = 'collection vide';
          else if (built.skipped['coordonnée hors bornes'])
            row.reason =
              'coordonnées hors bornes (projection non EPSG:4326 probable)';
          else if (built.skipped['coordonnée nulle'])
            row.reason = 'coordonnées nulles';
          else row.reason = 'aucune géométrie exploitable';
        }
      } catch (error) {
        row.error = String(error?.message || error).slice(0, 200);
        row.reason = row.error;
      }
      resources.push(row);
    }
  }
  const value = {
    ok: true,
    portal: base,
    mode,
    warning,
    announced: Number.isFinite(announced) ? announced : null,
    datasets: datasets.length,
    inspected: resources.length,
    readable: resources.filter((row) => !row.error).length,
    pointResources: resources.filter((row) => Number(row.points) > 0).length,
    points: resources.reduce((sum, row) => sum + (Number(row.points) || 0), 0),
    resources,
    rejected: resources
      .filter((row) => !(Number(row.points) > 0))
      .map((row) => ({
        dataset: row.dataset,
        url: row.url,
        reason: row.reason,
      })),
  };
  discoveryCache.set(cacheKey, { at: Date.now(), value });
  return value;
}

export { DEFAULT_CACHE_DIR as ATLAS_CACHE_DIR };
