/**
 * Lieux publics — deux couches thématiques construites depuis des jeux CKAN.
 *
 *  - Bibliothèques : les 13 bibliothèques publiées par Trafford Council ;
 *  - Pharmacies : les 57 pharmacies de Trafford publiées par Trafford Data Lab.
 *
 * Chaque point garde sa source, son jeu, sa catégorie, sa commune, son adresse
 * et son code postal. Une géométrie qui n'est pas un point, une coordonnée
 * absente ou hors bornes est comptée dans `skipped` : elle n'est jamais
 * déplacée vers (0, 0). Une source en échec n'efface pas les autres points.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const DEFAULT_CACHE_DIR = path.join(ROOT, '.gev', 'pipeline', 'places');
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const USER_AGENT = 'Sextant pipeline places';
const MAX_BYTES = 8 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 45_000;

/**
 * Les deux thèmes, avec la fiche qui les publie et les colonnes réellement
 * utilisées. Une colonne absente laisse la valeur à null.
 */
export const PLACE_SOURCES = Object.freeze([
  {
    id: 'libraries',
    label: 'Bibliothèques',
    theme: 'services',
    country: 'GB',
    area: 'Trafford',
    portal: 'https://data.gov.uk',
    dataset: 'Trafford Council - Libraries',
    datasetUrl: 'https://www.data.gov.uk/dataset/trafford-council-libraries',
    resourceUrl:
      'https://www.trafforddatalab.io/council_open_data/assets/libraries/libraries.geojson',
    licence: 'UK Open Government Licence (OGL)',
    fields: {
      name: ['name'],
      street: ['address'],
      locality: [],
      postcode: ['postcode'],
      category: ['type'],
      notes: ['email', 'website'],
    },
  },
  {
    id: 'pharmacies',
    label: 'Pharmacies',
    theme: 'health',
    country: 'GB',
    area: 'Trafford',
    portal: 'https://www.trafforddatalab.io/open_data/pharmacies/',
    dataset: 'Pharmacies in Trafford and Greater Manchester',
    datasetUrl: 'https://www.trafforddatalab.io/open_data/pharmacies/',
    resourceUrl:
      'https://www.trafforddatalab.io/open_data/pharmacies/trafford_pharmacies.geojson',
    licence: 'OGL v3.0',
    fields: {
      name: ['pharmacy_name'],
      street: ['address'],
      locality: ['locality'],
      postcode: ['postcode'],
      category: ['ward_name'],
      notes: [
        'organisation_data_service_code',
        'health_and_wellbeing_board',
        'opening_hours_monday',
        'opening_hours_tuesday',
        'opening_hours_wednesday',
        'opening_hours_thursday',
        'opening_hours_friday',
        'opening_hours_saturday',
        'opening_hours_sunday',
      ],
    },
  },
]);

export function placeSource(id) {
  return PLACE_SOURCES.find((source) => source.id === id) || null;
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

function finite(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const numeric = Number(String(value).replace(',', '.').trim());
  return Number.isFinite(numeric) ? numeric : null;
}

function textOf(value) {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function pick(properties, keys = []) {
  for (const key of keys) {
    const value = textOf(properties?.[key]);
    if (value) return value;
  }
  return '';
}

function pickAll(properties, keys = []) {
  const values = [];
  for (const key of keys) {
    const value = textOf(properties?.[key]);
    if (value && !values.includes(value)) values.push(value);
  }
  return values.join(' · ');
}

function fold(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function slug(value) {
  return fold(value).replace(/\s+/g, '-').slice(0, 120) || 'place';
}

function featuresOf(payload) {
  if (!payload || typeof payload !== 'object') return [];
  if (payload.type === 'FeatureCollection' && Array.isArray(payload.features))
    return payload.features;
  if (payload.type === 'Feature') return [payload];
  if (Array.isArray(payload)) return payload.flatMap(featuresOf);
  return [];
}

/** Le point qu'une feature GeoJSON porte, ou la raison de son absence. */
export function placeFromFeature(feature, source) {
  const properties = feature?.properties || {};
  const geometry = feature?.geometry;
  if (geometry?.type !== 'Point')
    return {
      reason: geometry?.type ? 'géométrie non ponctuelle' : 'géométrie absente',
    };
  const coordinates = geometry.coordinates;
  const lon = Array.isArray(coordinates) ? finite(coordinates[0]) : null;
  const lat = Array.isArray(coordinates) ? finite(coordinates[1]) : null;
  if (lat === null || lon === null) return { reason: 'coordonnée absente' };
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180)
    return { reason: 'coordonnée invalide' };

  const fields = source.fields || {};
  const name =
    pick(properties, fields.name) ||
    pick(properties, ['name', 'title', 'label']) ||
    'Lieu';
  const street = pick(properties, fields.street);
  const locality = pick(properties, fields.locality);
  const postcode = pick(properties, fields.postcode);
  const category = pick(properties, fields.category);
  const notes = pickAll(properties, fields.notes);
  const nativeId = textOf(
    properties.id ?? properties.OBJECTID ?? properties.objectid,
  );
  const identity =
    nativeId || `${name}|${street}|${postcode}|${locality}|${lat}|${lon}`;

  return {
    point: {
      id: `place:${source.id}:${nativeId || slug(identity)}`,
      name,
      label: [name, locality || postcode].filter(Boolean).join(' · '),
      address: street || null,
      locality: locality || null,
      postcode: postcode || null,
      country: source.country || null,
      area: source.area || null,
      level: 'site',
      metric: source.id,
      kind: source.id,
      category: category || null,
      access: 'unknown',
      notes: notes || null,
      lat,
      lon,
      sourceId: source.id,
      source: source.label,
      dataset: source.dataset || null,
      sourceUrl: source.datasetUrl || null,
      resourceUrl: source.resourceUrl || null,
      licence: source.licence || null,
      fetchedAt: null,
    },
  };
}

async function fetchText(url, { fetchImpl = globalThis.fetch } = {}) {
  const response = await fetchImpl(url, {
    redirect: 'follow',
    headers: {
      Accept: 'application/geo+json, application/json, */*',
      'User-Agent': USER_AGENT,
    },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const declared = Number(response.headers?.get?.('content-length'));
  if (Number.isFinite(declared) && declared > MAX_BYTES)
    throw new Error(
      `fichier de ${Math.round(declared / (1024 * 1024))} Mo (plafond ${Math.round(MAX_BYTES / (1024 * 1024))} Mo)`,
    );
  const body = await response.text();
  if (Buffer.byteLength(body) > MAX_BYTES)
    throw new Error('fichier au-delà du plafond');
  return body;
}

function publicSource(source) {
  return {
    id: source.id,
    label: source.label,
    theme: source.theme || null,
    country: source.country || null,
    area: source.area || null,
    portal: source.portal || null,
    dataset: source.dataset || null,
    datasetUrl: source.datasetUrl || null,
    resourceUrl: source.resourceUrl || null,
    licence: source.licence || null,
  };
}

function summarize(points, skipped, errors, generatedAt, duplicates, source) {
  const countries = {};
  const sources = {};
  const categories = {};
  for (const point of points) {
    if (point.country) countries[point.country] = (countries[point.country] || 0) + 1;
    sources[point.sourceId] = (sources[point.sourceId] || 0) + 1;
    const category = point.category || 'non classé';
    categories[category] = (categories[category] || 0) + 1;
  }
  return {
    version: 1,
    generatedAt,
    theme: source.theme || 'services',
    layerId: source.id,
    label: source.label,
    schema: 'layer-point/1',
    count: points.length,
    countries,
    sources,
    categories,
    skipped,
    withoutCoordinates: skipped.filter((row) =>
      /coordonn|géométrie absente/i.test(row.reason),
    ).length,
    duplicates,
    sourceCatalog: [publicSource(source)],
    errors,
  };
}

/** Construit le snapshot d'un thème. */
export async function buildPlaceSnapshot(
  themeId,
  { fetchImpl = globalThis.fetch, cacheFile, now = new Date(), source } = {},
) {
  const theme = source || placeSource(themeId);
  if (!theme) throw new Error(`thème inconnu : ${themeId}`);
  const points = [];
  const skipped = [];
  const errors = [];
  try {
    const body = await fetchText(theme.resourceUrl, { fetchImpl });
    const features = featuresOf(JSON.parse(body));
    if (!features.length) throw new Error('aucune feature GeoJSON');
    for (const feature of features) {
      const result = placeFromFeature(feature, theme);
      if (!result.point) {
        skipped.push({
          source: theme.id,
          name:
            textOf(feature?.properties?.name) ||
            textOf(feature?.properties?.pharmacy_name) ||
            null,
          reason: result.reason,
        });
        continue;
      }
      result.point.fetchedAt = now.toISOString();
      points.push(result.point);
    }
  } catch (error) {
    errors.push({
      source: theme.id,
      error: String(error?.message || error).slice(0, 240),
    });
  }

  const unique = new Map();
  let duplicates = 0;
  for (const point of points) {
    if (unique.has(point.id)) {
      duplicates += 1;
      continue;
    }
    unique.set(point.id, point);
  }
  const sorted = [...unique.values()].sort((left, right) =>
    String(left.name).localeCompare(String(right.name), 'fr'),
  );
  const snapshot = summarize(
    sorted,
    skipped,
    errors,
    now.toISOString(),
    duplicates,
    theme,
  );
  snapshot.points = sorted;
  snapshot.cached = false;
  const target = cacheFile === undefined ? cacheFileFor(theme.id) : cacheFile;
  // A fetch failure returns no point. Never overwrite a valid snapshot with
  // that empty result: the dated cache stays authoritative until a source
  // answers again. A genuinely empty source is still cached when no error was
  // recorded.
  const worthCaching = snapshot.count > 0 || errors.length === 0;
  if (target && worthCaching) {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const temporary = `${target}.${process.pid}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify(snapshot));
    fs.renameSync(temporary, target);
  }
  return snapshot;
}

/** Lit le cache frais, sinon reconstruit ; une erreur laisse un cache daté. */
export async function loadPlaceSnapshot(
  themeId,
  {
    force = false,
    fetchImpl = globalThis.fetch,
    cacheFile,
    now = new Date(),
    source,
  } = {},
) {
  const theme = source || placeSource(themeId);
  if (!theme) throw new Error(`thème inconnu : ${themeId}`);
  const target = cacheFile === undefined ? cacheFileFor(theme.id) : cacheFile;
  const cached = target ? readJson(target, null) : null;
  const age = cached?.generatedAt
    ? now.getTime() - Date.parse(cached.generatedAt)
    : Infinity;
  if (!force && cached && Number.isFinite(age) && age >= 0 && age < CACHE_TTL_MS)
    return { ...cached, cached: true };
  try {
    const built = await buildPlaceSnapshot(theme.id, {
      fetchImpl,
      cacheFile: target,
      now,
      source: theme,
    });
    // The build already refused to write an empty failed snapshot. Keep the
    // previous valid cache visible as stale instead of serving zero points.
    if (built.count === 0 && built.errors?.length && cached)
      return {
        ...cached,
        cached: true,
        stale: true,
        error: built.errors
          .map((row) => row.error)
          .join('; ')
          .slice(0, 300),
      };
    return built;
  } catch (error) {
    if (cached)
      return {
        ...cached,
        cached: true,
        stale: true,
        error: String(error?.message || error).slice(0, 300),
      };
    throw error;
  }
}

export function filterPlacePoints(
  snapshot,
  { bbox = null, category = null, limit = 5000 } = {},
) {
  const categories = category
    ? String(category)
        .split(',')
        .map((value) => value.trim())
        .filter(Boolean)
    : null;
  const box = Array.isArray(bbox) && bbox.length === 4 ? bbox.map(Number) : null;
  return (snapshot?.points || [])
    .filter((point) => !categories || categories.includes(String(point.category)))
    .filter((point) => {
      if (!box || box.some((value) => !Number.isFinite(value))) return true;
      const [west, south, east, north] = box;
      return (
        point.lat >= south &&
        point.lat <= north &&
        (west <= east
          ? point.lon >= west && point.lon <= east
          : point.lon >= west || point.lon <= east)
      );
    })
    .slice(0, Math.max(1, Math.min(Number(limit) || 5000, 20_000)));
}

export function placeStatus(snapshot) {
  return {
    ok: true,
    layerId: snapshot.layerId || null,
    label: snapshot.label || null,
    theme: snapshot.theme || null,
    generatedAt: snapshot.generatedAt || null,
    cached: snapshot.cached === true,
    stale: snapshot.stale === true,
    count: snapshot.count || 0,
    countries: snapshot.countries || {},
    sources: snapshot.sources || {},
    categories: snapshot.categories || {},
    skipped: snapshot.skipped || [],
    withoutCoordinates: snapshot.withoutCoordinates || 0,
    duplicates: snapshot.duplicates || 0,
    errors: snapshot.errors || [],
    sourceCatalog: snapshot.sourceCatalog || [],
  };
}
