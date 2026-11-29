/**
 * Défibrillateurs — une couche thématique construite depuis des jeux CKAN.
 *
 * Le catalogue CKAN ne devient pas une couche générique « GeoJSON » : trois
 * publications réelles et géolocalisées sont nommées, lues et consolidées en
 * une seule lecture, « Défibrillateurs ».
 *
 *  - Trafford Data Lab (data.gov.uk), 185 sites publiés en GeoJSON ;
 *  - Calderdale Council (data.gov.uk), les défibrillateurs municipaux ;
 *  - Basel-Stadt (opendata.swiss), le cadastre des défibrillateurs.
 *
 * Chaque point garde sa source, son jeu, sa commune, son adresse et sa
 * disponibilité. Une géométrie qui n'est pas un point, une coordonnée absente
 * ou hors bornes est comptée dans `skipped` : elle n'est jamais déplacée vers
 * (0, 0) ni complétée par une position inventée. Une source en échec n'efface
 * pas les points des autres : l'erreur est consignée dans `errors`.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const DEFAULT_CACHE = path.join(
  process.env.GEV_PIPELINE_DEFIBRILLATORS_DIR ||
    path.join(ROOT, '.gev', 'pipeline', 'defibrillators'),
  'defibrillators.json',
);
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const USER_AGENT = 'Sextant pipeline defibrillators';
const MAX_BYTES = 8 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 45_000;

/**
 * Les trois jeux retenus, avec la fiche qui les publie et les colonnes que
 * chaque producteur utilise réellement. Aucun champ n'est supposé présent :
 * une colonne absente laisse la valeur à null.
 */
export const DEFIBRILLATOR_SOURCES = Object.freeze([
  {
    id: 'trafford-data-lab',
    label: 'Trafford Data Lab',
    country: 'GB',
    area: 'Trafford',
    portal: 'https://data.gov.uk',
    dataset: 'Defibrillators in Trafford',
    datasetUrl: 'https://data.gov.uk/dataset/defibrillators-in-trafford',
    resourceUrl:
      'https://www.trafforddatalab.io/open_data/defibrillators/trafford_defibrillators.geojson',
    licence: 'UK Open Government Licence (OGL)',
    fields: {
      name: ['Location'],
      street: ['Address1'],
      locality: ['Address2', 'Address3'],
      postcode: ['Postcode'],
      notes: ['Notes'],
    },
  },
  {
    id: 'calderdale-council',
    label: 'Calderdale Council',
    country: 'GB',
    area: 'Calderdale',
    portal: 'https://data.gov.uk',
    dataset: 'Defibrillators',
    datasetUrl: 'https://data.gov.uk/dataset/defibrillators1',
    resourceUrl:
      'https://dataworks.calderdale.gov.uk/download/e6xdw/b1z/Council%20owned%20defibrillators%202025.geojson',
    licence: null,
    fields: {
      name: ['Premises'],
      street: ['Address'],
      locality: ['Town'],
      postcode: ['Postcode'],
      availability: ['Restricted access or available 24/7'],
      notes: ['Where sited', 'COMMENTS'],
    },
  },
  {
    id: 'basel-stadt',
    label: 'Basel-Stadt',
    country: 'CH',
    area: 'Basel-Stadt',
    portal: 'https://opendata.swiss',
    dataset: 'Defibrillatoren',
    datasetUrl: 'https://opendata.swiss/de/dataset/defibrillatoren',
    resourceUrl:
      'https://data.bs.ch/api/v2/catalog/datasets/100019/exports/geojson',
    licence: null,
    fields: {
      name: ['standort'],
      street: ['strasse'],
      houseNumber: ['hausnummer'],
      locality: ['ort'],
      postcode: ['plz'],
      availability: ['verfuegbarkeit'],
      notes: ['bemerkungen'],
    },
  },
]);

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
  return fold(value).replace(/\s+/g, '-').slice(0, 120) || 'site';
}

/**
 * L'accès réellement publié. « 24/7 », « libre accès » ou « öffentlich »
 * signifient un accès public ; une plage horaire, « restricted » ou le
 * dispositif « via 999 » décrivent un accès restreint. Sans information,
 * l'accès reste `unknown` — il n'est jamais supposé public.
 */
export function defibrillatorAccessOf({ availability, notes } = {}) {
  const haystack = fold(`${availability || ''} ${notes || ''}`);
  if (!haystack) return 'unknown';
  if (
    /\b(24 7|24 h|24h|24 hours|24 stunden|rund um die uhr|libre acces|public access|publicly accessible|offentlich|always open)\b/.test(
      haystack,
    )
  )
    return 'public';
  if (
    /\b(restricted|restreint|nicht offentlich|via 999|999 offer|emergency services|staff only|residents only)\b/.test(
      haystack,
    )
  )
    return 'restricted';
  // Une plage horaire (« 08:00-17:00 »), une consigne ou un commentaire décrit
  // une disponibilité conditionnelle : l'accès n'est pas public.
  return 'restricted';
}

function featuresOf(payload) {
  if (!payload || typeof payload !== 'object') return [];
  if (payload.type === 'FeatureCollection' && Array.isArray(payload.features))
    return payload.features;
  if (payload.type === 'Feature') return [payload];
  if (Array.isArray(payload)) return payload.flatMap(featuresOf);
  return [];
}

/**
 * Le point qu'une feature GeoJSON porte, ou la raison de son absence. Seules
 * les géométries ponctuelles sont acceptées : une commune ou un polygone n'est
 * pas transformé en point par un centroïde implicite.
 */
export function pointFromFeature(feature, source) {
  const properties = feature?.properties || {};
  const geometry = feature?.geometry;
  if (geometry?.type !== 'Point')
    return {
      reason: geometry?.type ? 'géométrie non ponctuelle' : 'géométrie absente',
    };
  const coordinates = geometry.coordinates;
  const lon = Array.isArray(coordinates) ? finite(coordinates[0]) : null;
  const lat = Array.isArray(coordinates) ? finite(coordinates[1]) : null;
  if (lat === null || lon === null)
    return { reason: 'coordonnée absente' };
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180)
    return { reason: 'coordonnée invalide' };

  const fields = source.fields || {};
  const name =
    pick(properties, fields.name) ||
    pick(properties, ['name', 'title', 'label']) ||
    'Défibrillateur';
  const street = pick(properties, fields.street);
  const houseNumber = pick(properties, fields.houseNumber);
  const locality = pick(properties, fields.locality);
  const postcode = pick(properties, fields.postcode);
  const availability = pick(properties, fields.availability);
  const notes = pickAll(properties, fields.notes);
  const address = [street, houseNumber].filter(Boolean).join(' ').trim();
  const nativeId = textOf(
    properties.id ?? properties.OBJECTID ?? properties.objectid,
  );
  const identity =
    nativeId || `${name}|${address}|${postcode}|${locality}|${lat}|${lon}`;

  return {
    point: {
      id: `defib:${source.id}:${nativeId || slug(identity)}`,
      name,
      label: [name, locality || postcode].filter(Boolean).join(' · '),
      address: address || null,
      locality: locality || null,
      postcode: postcode || null,
      country: source.country || null,
      area: source.area || null,
      level: 'site',
      metric: 'aed',
      access: defibrillatorAccessOf({ availability, notes }),
      availability: availability || null,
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
  if (Buffer.byteLength(body) > MAX_BYTES) throw new Error('fichier au-delà du plafond');
  return body;
}

function publicSource(source) {
  return {
    id: source.id,
    label: source.label,
    country: source.country || null,
    area: source.area || null,
    portal: source.portal || null,
    dataset: source.dataset || null,
    datasetUrl: source.datasetUrl || null,
    resourceUrl: source.resourceUrl || null,
    licence: source.licence || null,
  };
}

function summarize(
  points,
  skipped,
  errors,
  generatedAt,
  duplicates,
  sourceCatalog,
) {
  const countries = {};
  const sources = {};
  const access = {};
  for (const point of points) {
    if (point.country) countries[point.country] = (countries[point.country] || 0) + 1;
    sources[point.sourceId] = (sources[point.sourceId] || 0) + 1;
    access[point.access] = (access[point.access] || 0) + 1;
  }
  return {
    version: 1,
    generatedAt,
    theme: 'health',
    layerId: 'defibrillators',
    label: 'Défibrillateurs',
    schema: 'layer-point/1',
    count: points.length,
    countries,
    sources,
    access,
    skipped,
    withoutCoordinates: skipped.filter((row) =>
      /coordonn|géométrie absente/i.test(row.reason),
    ).length,
    duplicates,
    sourceCatalog: sourceCatalog || DEFIBRILLATOR_SOURCES.map(publicSource),
    errors,
  };
}

/**
 * Construit le snapshot consolidé. Les sources sont lues en parallèle ; une
 * erreur est consignée par source et les autres points restent publiés.
 */
export async function buildDefibrillatorSnapshot({
  fetchImpl = globalThis.fetch,
  cacheFile = DEFAULT_CACHE,
  now = new Date(),
  sources = DEFIBRILLATOR_SOURCES,
} = {}) {
  const points = [];
  const skipped = [];
  const errors = [];
  await Promise.all(
    sources.map(async (source) => {
      try {
        const body = await fetchText(source.resourceUrl, { fetchImpl });
        const features = featuresOf(JSON.parse(body));
        if (!features.length) throw new Error('aucune feature GeoJSON');
        for (const feature of features) {
          const result = pointFromFeature(feature, source);
          if (!result.point) {
            skipped.push({
              source: source.id,
              name:
                textOf(feature?.properties?.name) ||
                textOf(feature?.properties?.Location) ||
                textOf(feature?.properties?.standort) ||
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
          source: source.id,
          error: String(error?.message || error).slice(0, 240),
        });
      }
    }),
  );

  const unique = new Map();
  let duplicates = 0;
  for (const point of points) {
    if (unique.has(point.id)) {
      duplicates += 1;
      continue;
    }
    unique.set(point.id, point);
  }
  const sorted = [...unique.values()].sort((left, right) => {
    if (left.country !== right.country)
      return String(left.country).localeCompare(String(right.country));
    if (left.source !== right.source)
      return String(left.source).localeCompare(String(right.source));
    return String(left.name).localeCompare(String(right.name), 'fr');
  });
  const snapshot = summarize(
    sorted,
    skipped,
    errors,
    now.toISOString(),
    duplicates,
    sources.map(publicSource),
  );
  snapshot.points = sorted;
  snapshot.cached = false;
  if (cacheFile) {
    fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
    const temporary = `${cacheFile}.${process.pid}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify(snapshot));
    fs.renameSync(temporary, cacheFile);
  }
  return snapshot;
}

function readCached(cacheFile) {
  const cached = readJson(cacheFile, null);
  if (!cached || !Array.isArray(cached.points)) return null;
  return cached;
}

/** Lit le cache frais, sinon reconstruit ; une erreur laisse un cache daté. */
export async function loadDefibrillatorSnapshot({
  force = false,
  fetchImpl = globalThis.fetch,
  cacheFile = DEFAULT_CACHE,
  now = new Date(),
  sources = DEFIBRILLATOR_SOURCES,
} = {}) {
  const cached = readCached(cacheFile);
  const age = cached?.generatedAt
    ? now.getTime() - Date.parse(cached.generatedAt)
    : Infinity;
  if (!force && cached && Number.isFinite(age) && age >= 0 && age < CACHE_TTL_MS)
    return { ...cached, cached: true };
  try {
    return await buildDefibrillatorSnapshot({
      fetchImpl,
      cacheFile,
      now,
      sources,
    });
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

export function filterDefibrillatorPoints(
  snapshot,
  { country = null, source = null, bbox = null, limit = 5000 } = {},
) {
  const countries = country
    ? String(country)
        .split(',')
        .map((value) => value.trim().toUpperCase())
        .filter(Boolean)
    : null;
  const sources = source
    ? String(source)
        .split(',')
        .map((value) => value.trim())
        .filter(Boolean)
    : null;
  const box = Array.isArray(bbox) && bbox.length === 4 ? bbox.map(Number) : null;
  return (snapshot?.points || [])
    .filter(
      (point) => !countries || countries.includes(String(point.country)),
    )
    .filter((point) => !sources || sources.includes(String(point.sourceId)))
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

export function defibrillatorStatus(snapshot) {
  return {
    ok: true,
    layerId: 'defibrillators',
    label: 'Défibrillateurs',
    generatedAt: snapshot.generatedAt || null,
    cached: snapshot.cached === true,
    stale: snapshot.stale === true,
    count: snapshot.count || 0,
    countries: snapshot.countries || {},
    sources: snapshot.sources || {},
    access: snapshot.access || {},
    skipped: snapshot.skipped || [],
    withoutCoordinates: snapshot.withoutCoordinates || 0,
    duplicates: snapshot.duplicates || 0,
    errors: snapshot.errors || [],
    sourceCatalog: snapshot.sourceCatalog || DEFIBRILLATOR_SOURCES.map(publicSource),
  };
}

export { DEFAULT_CACHE as DEFIBRILLATOR_CACHE_FILE };
