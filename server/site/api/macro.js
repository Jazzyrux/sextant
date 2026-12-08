// Macro Data, servi par le Worker publié.
//
// La couche `src/layers/macro` lit quatre routes ; le pipeline local les
// remplissait depuis `.gev/` (snapshot Banque mondiale, recensements INSEE,
// comtés chinois), un dossier qu'un build statique n'a pas. Cette édition les
// remplit donc à la source, avec deux publications réelles et keyless :
//
//  - Banque mondiale (WDI, `SP.POP.TOTL`) : un point par économie, à son
//    étiquette Natural Earth, au niveau **pays** ;
//  - INSEE, API Géo : toutes les communes (population légale + centre publiés)
//    donnent la maille **région** (somme des communes de la région, position
//    au barycentre des communes pondéré par la population) et la maille
//    **ville** (communes de 5 000 habitants et plus).
//
// Rien n'est interpolé : une commune sans population ou sans centre ne produit
// aucun point et se retrouve comptée dans `status.withoutCoordinates`. Les
// comtés chinois et les points GeoNames du pipeline local n'ont pas d'équivalent
// publié ici, et ne sont donc pas inventés : la couche le voit dans `status`.
import labels from './geo-labels.json' with { type: 'json' };
import { fetchJson, loadIndicator, loadWorldBankCountries } from './gdp.js';

const PREFIX = '/api/pipeline/macro';
const POPULATION_INDICATOR = 'SP.POP.TOTL';
const POPULATION_YEAR = 2023;
const INSEE_COMMUNES =
  'https://geo.api.gouv.fr/communes?fields=nom,code,population,centre,codeRegion&format=json';
const INSEE_REGIONS = 'https://geo.api.gouv.fr/regions?fields=nom,code';
/** Sous ce seuil une commune est un hameau, pas une maille de carte. */
export const CITY_MIN_POPULATION = 5000;
const WORLD_TTL_MS = 6 * 60 * 60 * 1000;
const INSEE_TTL_MS = 24 * 60 * 60 * 1000;
const INSEE_TIMEOUT_MS = 30_000;
const MAX_LIMIT = 60_000;

export const routes = Object.freeze([
  { path: `${PREFIX}/points`, methods: ['GET'] },
  { path: `${PREFIX}/world/points`, methods: ['GET'] },
  { path: `${PREFIX}/regions/points`, methods: ['GET'] },
  { path: `${PREFIX}/countries/points`, methods: ['GET'] },
]);

export const SOURCES = Object.freeze([
  {
    id: 'world-bank-wdi',
    label: 'Banque mondiale — WDI (population)',
    levels: ['country'],
    url: 'https://data.worldbank.org/indicator/SP.POP.TOTL',
    licence: 'CC BY 4.0',
  },
  {
    id: 'insee-geo-api',
    label: 'INSEE — API Géo (communes, populations légales)',
    levels: ['region', 'city'],
    url: 'https://geo.api.gouv.fr/decoupage-administratif',
    licence: 'Licence Ouverte 2.0',
  },
]);

const cache = new Map();

export function resetCacheForTests() {
  cache.clear();
  lastGood.clear();
}

/** La dernière réponse réellement mesurée, même expirée. */
const lastGood = new Map();

function cached(key, ttlMs, load) {
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && now - hit.at < ttlMs) return hit.value;
  const value = Promise.resolve()
    .then(load)
    .then((result) => {
      if (result && !result.error) {
        lastGood.set(key, result);
        return result;
      }
      // Une panne d'amont ne jette pas une mesure déjà acquise : la réponse
      // précédente revient, marquée `stale`, plutôt qu'un 502 sans données.
      const previous = lastGood.get(key);
      if (previous) {
        const stale = { ...previous, stale: true };
        cache.set(key, { at: now, value: Promise.resolve(stale) });
        return stale;
      }
      cache.delete(key);
      return result;
    })
    .catch((error) => {
      const previous = lastGood.get(key);
      if (previous) return { ...previous, stale: true };
      cache.delete(key);
      throw error;
    });
  cache.set(key, { at: now, value });
  return value;
}

/** Une source qui tombe ne doit pas emporter l'autre : on rend son motif. */
async function settled(load) {
  try {
    return await load();
  } catch (error) {
    return { error: String(error?.message || error).slice(0, 200) };
  }
}

function json(status, body, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...headers,
    },
  });
}

function finite(value) {
  if (value === null || value === undefined || value === '') return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

const COUNTRY_LABELS = new Map(labels.countries.map((row) => [row.iso3, row]));

/** Points pays : population WDI + étiquette Natural Earth. */
export function countryPoints(indicators, countries) {
  const points = [];
  const withoutCoordinates = [];
  const byIso3 = new Map(countries.map((row) => [row.iso3, row]));
  for (const row of indicators) {
    const iso3 = String(row?.countryiso3code || '').toUpperCase();
    const country = byIso3.get(iso3);
    if (!country) continue;
    const value = finite(row?.value);
    if (value === null || value <= 0) continue;
    const place = COUNTRY_LABELS.get(iso3);
    if (!place) {
      withoutCoordinates.push({
        name: country.name,
        reason: 'sans coordonnée',
      });
      continue;
    }
    points.push({
      id: `wb:${iso3}`,
      name: country.name,
      label: country.name,
      country: country.iso2,
      iso3,
      level: 'country',
      granularity: 'country',
      metric: 'population',
      value,
      population: value,
      unit: 'people',
      year: finite(row?.date),
      lat: place.lat,
      lon: place.lon,
      positionBasis: 'natural-earth-label',
      positionEstimated: false,
      source: 'World Bank WDI',
      sourceId: 'world-bank-wdi',
      sourceUrl: 'https://data.worldbank.org/indicator/SP.POP.TOTL',
      licence: 'CC BY 4.0',
      region: country.region,
      regionCode: country.regionCode,
    });
  }
  return { points, withoutCoordinates };
}

/**
 * Les communes INSEE deviennent deux mailles :
 *  - `cities` : une commune mesurée, à son centre publié ;
 *  - `regions` : la somme de ses communes, à leur barycentre pondéré par la
 *    population. La somme n'est déclarée complète que si toutes les communes
 *    de la région portent une population : sinon `complete: false`.
 */
export function inseeLevels(communes, regions) {
  const cities = [];
  const withoutCoordinates = [];
  const byRegion = new Map();
  // Une commune écartée rend la somme de sa région incomplète : la couche doit
  // le savoir au lieu de lire un total tronqué comme un total.
  const regionExcluded = new Map();
  for (const commune of Array.isArray(communes) ? communes : []) {
    const coordinates = commune?.centre?.coordinates;
    const lon = finite(coordinates?.[0]);
    const lat = finite(coordinates?.[1]);
    const population = finite(commune?.population);
    const code = String(commune?.code || '');
    if (!code) continue;
    if (population === null || lon === null || lat === null) {
      const codeRegion = String(commune?.codeRegion || '');
      if (codeRegion)
        regionExcluded.set(
          codeRegion,
          (regionExcluded.get(codeRegion) || 0) + 1,
        );
      if (population !== null)
        withoutCoordinates.push({
          name: commune?.nom || code,
          reason: 'sans centre publié',
        });
      continue;
    }
    const regionCode = String(commune?.codeRegion || '');
    const bucket = byRegion.get(regionCode) || {
      population: 0,
      weightLon: 0,
      weightLat: 0,
      communes: 0,
      measured: 0,
    };
    bucket.population += population;
    bucket.weightLon += lon * population;
    bucket.weightLat += lat * population;
    bucket.communes += 1;
    bucket.measured += 1;
    byRegion.set(regionCode, bucket);
    if (population >= CITY_MIN_POPULATION)
      cities.push({
        id: `insee:${code}`,
        name: String(commune?.nom || code),
        label: String(commune?.nom || code),
        country: 'FR',
        region: regionCode || null,
        level: 'city',
        granularity: 'commune',
        metric: 'population',
        value: population,
        population,
        unit: 'people',
        year: null,
        lat,
        lon,
        positionBasis: 'insee-centre',
        positionEstimated: false,
        source: 'INSEE API Géo',
        sourceId: 'insee-geo-api',
        sourceUrl: 'https://geo.api.gouv.fr/communes',
        licence: 'Licence Ouverte 2.0',
      });
  }
  const regionNames = new Map(
    (Array.isArray(regions) ? regions : []).map((row) => [
      String(row?.code || ''),
      String(row?.nom || ''),
    ]),
  );
  const regionPoints = [];
  for (const [code, bucket] of byRegion) {
    if (!bucket.population) continue;
    regionPoints.push({
      id: `insee-region:${code}`,
      name: regionNames.get(code) || `Région ${code}`,
      label: regionNames.get(code) || `Région ${code}`,
      country: 'FR',
      region: code,
      level: 'region',
      granularity: 'region',
      metric: 'population',
      value: bucket.population,
      population: bucket.population,
      unit: 'people',
      year: null,
      lat: Math.round((bucket.weightLat / bucket.population) * 1000) / 1000,
      lon: Math.round((bucket.weightLon / bucket.population) * 1000) / 1000,
      positionBasis: 'insee-commune-population-weighted',
      positionEstimated: false,
      aggregatedFrom: 'communes',
      complete: (regionExcluded.get(code) || 0) === 0,
      communes: bucket.communes,
      source: 'INSEE API Géo',
      sourceId: 'insee-geo-api',
      sourceUrl: 'https://geo.api.gouv.fr/communes',
      licence: 'Licence Ouverte 2.0',
    });
  }
  cities.sort((left, right) => right.population - left.population);
  regionPoints.sort((left, right) => right.population - left.population);
  return { cities, regions: regionPoints, withoutCoordinates };
}

async function loadInsee(fetchImpl) {
  const [communes, regions] = await Promise.all([
    fetchJson(INSEE_COMMUNES, fetchImpl, INSEE_TIMEOUT_MS),
    fetchJson(INSEE_REGIONS, fetchImpl, INSEE_TIMEOUT_MS),
  ]);
  if (!Array.isArray(communes))
    throw new Error('l’API Géo n’a pas rendu une liste de communes');
  return inseeLevels(communes, regions);
}

export async function loadMacro({
  fetchImpl = (...a) => globalThis.fetch(...a),
  // La route pays ne doit pas payer les 5 Mo de communes INSEE : chaque route
  // ne charge que les mailles qu'elle sert.
  need = 'all',
} = {}) {
  const wantsWorld = need === 'all' || need === 'world';
  const wantsFrance = need === 'all' || need === 'france';
  const world = !wantsWorld
    ? null
    : await cached('world', WORLD_TTL_MS, () =>
        settled(async () => {
          const [countries, indicators] = await Promise.all([
            loadWorldBankCountries(fetchImpl),
            loadIndicator(POPULATION_INDICATOR, fetchImpl, POPULATION_YEAR),
          ]);
          const built = countryPoints(indicators, countries);
          return {
            countries: built.points,
            withoutCoordinates: built.withoutCoordinates,
            sourceCountries: countries.length,
            generatedAt: new Date().toISOString(),
          };
        }),
      );
  const france = !wantsFrance
    ? null
    : await cached('insee', INSEE_TTL_MS, () =>
        settled(async () => ({
          ...(await loadInsee(fetchImpl)),
          generatedAt: new Date().toISOString(),
        })),
      );
  return { world, france };
}

function parseBbox(raw) {
  if (!raw) return null;
  const parts = String(raw)
    .split(',')
    .map((value) => Number(value.trim()));
  if (parts.length !== 4 || !parts.every(Number.isFinite)) return null;
  const [west, south, east, north] = parts;
  if (west >= east || south >= north) return null;
  return { west, south, east, north };
}

export function filterPoints(
  points,
  { bbox = null, country = null, limit } = {},
) {
  const wantedCountry = country ? String(country).toUpperCase() : null;
  const kept = [];
  for (const point of points) {
    if (
      wantedCountry &&
      String(point.country || '').toUpperCase() !== wantedCountry
    )
      continue;
    if (
      bbox &&
      (point.lon < bbox.west ||
        point.lon > bbox.east ||
        point.lat < bbox.south ||
        point.lat > bbox.north)
    )
      continue;
    kept.push(point);
  }
  kept.sort((left, right) => (right.value ?? 0) - (left.value ?? 0));
  return kept.slice(0, limit);
}

function statusOf(loaded) {
  // Une maille non chargée par cette route se déclare `null`, jamais `0` :
  // « pas demandée » et « mesurée vide » ne se confondent pas dans la réponse.
  const world = loaded.world || null;
  const france = loaded.france || null;
  return {
    levels: {
      country: world ? (world.countries || []).length : null,
      region: france ? (france.regions || []).length : null,
      city: france ? (france.cities || []).length : null,
    },
    errors: {
      'world-bank-wdi': world ? world.error || null : null,
      'insee-geo-api': france ? france.error || null : null,
    },
    sources: {
      'world-bank-wdi': {
        loaded: Boolean(world),
        points: ((world && world.countries) || []).length,
        countries: (world && world.sourceCountries) ?? 0,
        year: POPULATION_YEAR,
        withoutCoordinates: ((world && world.withoutCoordinates) || []).length,
      },
      'insee-geo-api': {
        loaded: Boolean(france),
        regions: ((france && france.regions) || []).length,
        cities: ((france && france.cities) || []).length,
        withoutCoordinates: ((france && france.withoutCoordinates) || [])
          .length,
        cityThreshold: CITY_MIN_POPULATION,
      },
    },
    absent: {
      chinaCounties: 'pas d’artefact publié dans cette édition',
      geonamesPoints: 'pas d’artefact publié dans cette édition',
      companies:
        'la couche entreprises porte ses propres comptes, jamais ce total',
    },
    generatedAt: new Date().toISOString(),
  };
}

/**
 * Route macro. Quatre chemins, quatre tranches distinctes pour que l'union que
 * fait la couche ne dessine pas deux fois le même point :
 *  - `/countries/points` : les pays mesurés ;
 *  - `/regions/points`   : les régions françaises ;
 *  - `/points`           : les villes mesurées ;
 *  - `/world/points`     : aucune tranche propre — dit pourquoi.
 */
export async function handle(
  request,
  url,
  { fetchImpl = (...a) => globalThis.fetch(...a) } = {},
) {
  if (url.pathname !== PREFIX && !url.pathname.startsWith(`${PREFIX}/`))
    return null;
  if (request.method !== 'GET')
    return json(
      405,
      { ok: false, error: 'method_not_allowed' },
      { Allow: 'GET' },
    );

  const limit = Math.max(
    1,
    Math.min(MAX_LIMIT, Number(url.searchParams.get('limit')) || 20_000),
  );
  const filters = {
    bbox: parseBbox(url.searchParams.get('bbox')),
    country: url.searchParams.get('country'),
    limit,
  };

  const need =
    url.pathname === `${PREFIX}/countries/points` ||
    url.pathname === `${PREFIX}/world/points`
      ? 'world'
      : 'france';
  let loaded;
  try {
    loaded = await loadMacro({ fetchImpl, need });
  } catch (error) {
    return json(502, {
      ok: false,
      error: 'MACRO_UPSTREAM_FAILED',
      reason: String(error?.message || error).slice(0, 200),
    });
  }
  const status = statusOf(loaded);
  const failure = (source, error) =>
    json(502, {
      ok: false,
      layerId: 'macro',
      error: 'MACRO_UPSTREAM_FAILED',
      source,
      reason: error,
    });

  if (url.pathname === `${PREFIX}/world/points`) {
    return json(200, {
      ok: true,
      schema: 'layer-point/1',
      layerId: 'macro',
      label: 'Macro Data',
      level: 'world',
      total: 0,
      truncated: false,
      points: [],
      status: {
        ...status,
        level: 'world',
        available: false,
        reason:
          'la tranche monde est déjà portée par /countries/points : la répéter dessinerait deux fois le même point',
      },
    });
  }

  let points;
  let level;
  if (url.pathname === `${PREFIX}/countries/points`) {
    level = 'country';
    if (loaded.world?.error)
      return failure('world-bank-wdi', loaded.world.error);
    points = filterPoints(loaded.world.countries, filters);
  } else if (url.pathname === `${PREFIX}/regions/points`) {
    level = 'region';
    if (loaded.france?.error)
      return failure('insee-geo-api', loaded.france.error);
    points = filterPoints(loaded.france.regions, filters);
  } else if (url.pathname === `${PREFIX}/points`) {
    level = 'city';
    if (loaded.france?.error)
      return failure('insee-geo-api', loaded.france.error);
    points = filterPoints(loaded.france.cities, filters);
  } else {
    return json(404, { ok: false, error: 'unknown_macro_route' });
  }

  return json(200, {
    ok: true,
    schema: 'layer-point/1',
    layerId: 'macro',
    label: 'Macro Data',
    level,
    total: points.length,
    truncated: points.length >= limit,
    points,
    status: { ...status, level, available: points.length > 0 },
  });
}

export default handle;
