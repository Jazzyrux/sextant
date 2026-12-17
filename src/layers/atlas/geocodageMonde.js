/* ATLAS — géocodage mondial des territoires (étape 20).
 *
 * Module PUR (aucun import Node) : résout un pays, une région ou une ville
 * hors France sans table figée ni liste de pays codée en dur. Fournisseurs en
 * repli, interrogés dans cet ordre :
 *   1. OpenStreetMap / Nominatim (point, population et code NUTS publiés) ;
 *   2. Photon / OpenStreetMap (point et pays) ;
 *   3. Open-Meteo Geocoding (point, population) ;
 *   4. Natural Earth 1:10m déjà publié dans `public/data/natural-earth/`
 *      (centre et emprise du pays quand les services en ligne manquent).
 *
 * Une région non résolue retombe explicitement sur le centre du pays résolu
 * (`forme: 'centre du pays (région non résolue)'`), dit dans l'origine de la
 * fiche : jamais sur une adresse homonyme d'un autre pays.
 */
export const NOMINATIM_ENDPOINT = 'https://nominatim.openstreetmap.org/search';
export const PHOTON_ENDPOINT = 'https://photon.komoot.io/api/';
export const OPEN_METEO_GEOCODING_ENDPOINT = 'https://geocoding-api.open-meteo.com/v1/search';
export const NATURAL_EARTH_PATH = '/data/natural-earth/countries-10m.json';
export const WIKIDATA_API_ENDPOINT = 'https://www.wikidata.org/w/api.php';
export const USER_AGENT_GEOCODAGE = 'Sextant-ATLAS/1.0 (https://github.com/Jazzyrux/sextant)';
export const RAYON_ETUDE_ETRANGER_DEG = 0.02;
export const NOMINATIM_INTERVALLE_MS = 1100;

const CACHE_LIEUX = new Map();
const CACHE_PAYS = new Map();
const CACHE_WIKIDATA_TERRITOIRE = new Map();
const CACHE_WIKIDATA_PAYS = new Map();
const CACHE_MAX = 512;
const CACHE_TTL_MS = 30 * 60 * 1000;
const NATURAL_EARTH_CACHE = new WeakMap();

let nominatimChaine = Promise.resolve();
let nominatimDernierAppel = 0;

export function resetGeocodageMondeCaches() {
  CACHE_LIEUX.clear();
  CACHE_PAYS.clear();
  CACHE_WIKIDATA_TERRITOIRE.clear();
  CACHE_WIKIDATA_PAYS.clear();
  nominatimDernierAppel = 0;
  nominatimChaine = Promise.resolve();
}

const arrondir = (value, digits = 6) => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

const maintenant = (options = {}) => (typeof options.clock === 'function' ? Number(options.clock()) : Date.now());

export function normaliserNomLieu(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function parseLibelleTerritoire(label) {
  const text = String(label ?? '').trim();
  const match = /^(.+?)\s+[—–]\s+(.+)$/.exec(text);
  if (!match) return { complet: false, pays: null, region: text };
  return { complet: true, pays: match[1].trim(), region: match[2].trim() };
}

export function bboxAutourPoint(lat, lon, rayonDeg = RAYON_ETUDE_ETRANGER_DEG) {
  const latNum = Number(lat);
  const lonNum = Number(lon);
  const rayon = Number(rayonDeg);
  if (![latNum, lonNum, rayon].every(Number.isFinite) || rayon <= 0) return null;
  if (Math.abs(latNum) > 85 || Math.abs(lonNum) > 180) return null;
  const dLon = rayon / Math.max(0.2, Math.cos((latNum * Math.PI) / 180));
  const bbox = [
    Math.max(-180, arrondir(lonNum - dLon, 5)),
    Math.max(-85, arrondir(latNum - rayon, 5)),
    Math.min(180, arrondir(lonNum + dLon, 5)),
    Math.min(85, arrondir(latNum + rayon, 5)),
  ];
  if (bbox[0] >= bbox[2] || bbox[1] >= bbox[3]) return null;
  return bbox;
}

function nombreOuNull(value) {
  if (value == null || value === '') return null;
  const number = Number(String(value).replace(',', '.'));
  return Number.isFinite(number) ? number : null;
}

function latLonValides(lat, lon) {
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
}

async function fetchJson(url, { fetchImpl, timeoutMs = 10000, method = 'GET', headers = {}, body } = {}) {
  const started = Date.now();
  const signal = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
    ? AbortSignal.timeout(timeoutMs)
    : undefined;
  try {
    const response = await fetchImpl(url, {
      method,
      headers: {
        Accept: 'application/json',
        'User-Agent': USER_AGENT_GEOCODAGE,
        ...headers,
      },
      ...(body !== undefined ? { body } : {}),
      ...(signal ? { signal } : {}),
    });
    const text = typeof response?.text === 'function' ? await response.text() : '';
    let data = null;
    try { data = JSON.parse(text); } catch { data = null; }
    return {
      ok: Boolean(response?.ok),
      status: Number.isFinite(Number(response?.status)) ? Number(response.status) : null,
      data,
      text,
      bytes: text.length,
      latencyMs: Math.max(0, Date.now() - started),
      error: response?.ok ? null : `HTTP ${response?.status ?? '?'}`,
    };
  } catch (error) {
    return {
      ok: false,
      status: null,
      data: null,
      text: '',
      bytes: 0,
      latencyMs: Math.max(0, Date.now() - started),
      error: String(error?.message || error).slice(0, 180),
    };
  }
}

async function attendreNominatim(intervalleMs) {
  if (!Number.isFinite(intervalleMs) || intervalleMs <= 0) return;
  const previous = nominatimChaine;
  let release;
  nominatimChaine = new Promise((resolve) => { release = resolve; });
  await previous;
  const wait = Math.max(0, nominatimDernierAppel + intervalleMs - Date.now());
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  nominatimDernierAppel = Date.now();
  release();
}

function libellePhoton(props) {
  const parts = [];
  for (const field of ['name', 'district', 'city', 'state', 'country']) {
    const value = String(props?.[field] || '').trim();
    if (value && !parts.includes(value)) parts.push(value);
  }
  return parts.filter(Boolean).join(', ');
}

async function photonRechercher(query, options = {}) {
  const fetchImpl = options.fetchImpl || ((...args) => fetch(...args));
  const url = new URL(PHOTON_ENDPOINT);
  url.searchParams.set('q', query);
  url.searchParams.set('limit', '5');
  url.searchParams.set('lang', 'fr');
  const res = await fetchJson(url.href, { fetchImpl, timeoutMs: options.timeoutMs ?? 7000 });
  if (!res.ok || !Array.isArray(res.data?.features)) {
    return { ok: false, fournisseur: 'photon', endpoint: url.href, reason: res.error || 'Réponse Photon illisible', httpStatus: res.status, bytes: res.bytes, latencyMs: res.latencyMs, candidats: [] };
  }
  const candidats = res.data.features.map((feature) => {
    const props = feature?.properties || {};
    const coords = feature?.geometry?.coordinates;
    const lon = Number(coords?.[0]);
    const lat = Number(coords?.[1]);
    if (!latLonValides(lat, lon)) return null;
    return {
      fournisseur: 'photon',
      nom: String(props.name || '').trim() || null,
      libelle: libellePhoton(props) || String(props.name || '').trim(),
      lat,
      lon,
      paysCode: String(props.countrycode || '').toUpperCase() || null,
      type: props.type || props.osm_value || null,
      categorie: props.osm_key === 'boundary' ? 'boundary' : props.osm_key === 'place' ? 'place' : (props.osm_key || null),
      osmCle: props.osm_key || null,
      osmValeur: props.osm_value || null,
      population: nombreOuNull(props.population),
      nuts: typeof props['ref:nuts'] === 'string' ? props['ref:nuts'] : null,
      boundingbox: Array.isArray(props.extent) && props.extent.length === 4 ? [
        Number(props.extent[0]), Number(props.extent[3]), Number(props.extent[2]), Number(props.extent[1]),
      ] : null,
      url: url.href,
    };
  }).filter(Boolean);
  return { ok: true, fournisseur: 'photon', endpoint: url.href, httpStatus: res.status, bytes: res.bytes, latencyMs: res.latencyMs, candidats };
}

async function nominatimRechercher(query, options = {}) {
  const fetchImpl = options.fetchImpl || ((...args) => fetch(...args));
  const url = new URL(NOMINATIM_ENDPOINT);
  url.searchParams.set('q', query);
  url.searchParams.set('format', 'jsonv2');
  url.searchParams.set('limit', '5');
  url.searchParams.set('addressdetails', '1');
  url.searchParams.set('extratags', '1');
  url.searchParams.set('accept-language', 'fr');
  if (options.featureType) url.searchParams.set('featuretype', options.featureType);
  const intervalle = options.nominatimIntervalleMs ?? (options.fetchImpl === undefined ? NOMINATIM_INTERVALLE_MS : 0);
  await attendreNominatim(intervalle);
  const res = await fetchJson(url.href, { fetchImpl, timeoutMs: options.timeoutMs ?? 10000 });
  if (!res.ok || !Array.isArray(res.data)) {
    return { ok: false, fournisseur: 'nominatim', endpoint: url.href, reason: res.error || 'Réponse Nominatim illisible', httpStatus: res.status, bytes: res.bytes, latencyMs: res.latencyMs, candidats: [] };
  }
  const candidats = res.data.map((row) => {
    const lat = Number(row?.lat);
    const lon = Number(row?.lon);
    if (!latLonValides(lat, lon)) return null;
    const address = row?.address || {};
    const extratags = row?.extratags || {};
    const bbox = Array.isArray(row?.boundingbox) && row.boundingbox.length === 4
      ? row.boundingbox.map(Number)
      : null;
    const bboxValide = bbox && bbox.every(Number.isFinite) ? [bbox[2], bbox[0], bbox[3], bbox[1]] : null;
    return {
      fournisseur: 'nominatim',
      nom: String(row?.name || row?.display_name?.split(',')[0] || '').trim() || null,
      libelle: String(row?.display_name || row?.name || '').trim(),
      lat,
      lon,
      paysCode: String(address.country_code || '').toUpperCase() || null,
      type: row?.type || row?.addresstype || null,
      addresstype: row?.addresstype || null,
      categorie: row?.category || null,
      population: nombreOuNull(extratags.population),
      nuts: typeof extratags['ref:nuts'] === 'string' ? extratags['ref:nuts'] : null,
      boundingbox: bboxValide,
      url: url.href,
    };
  }).filter(Boolean);
  return { ok: true, fournisseur: 'nominatim', endpoint: url.href, httpStatus: res.status, bytes: res.bytes, latencyMs: res.latencyMs, candidats };
}

async function openMeteoRechercher(query, options = {}) {
  const fetchImpl = options.fetchImpl || ((...args) => fetch(...args));
  const url = new URL(OPEN_METEO_GEOCODING_ENDPOINT);
  url.searchParams.set('name', query);
  url.searchParams.set('count', '5');
  url.searchParams.set('language', 'fr');
  url.searchParams.set('format', 'json');
  const res = await fetchJson(url.href, { fetchImpl, timeoutMs: options.timeoutMs ?? 7000 });
  if (!res.ok || !Array.isArray(res.data?.results)) {
    return { ok: false, fournisseur: 'open-meteo', endpoint: url.href, reason: res.error || 'Réponse Open-Meteo illisible', httpStatus: res.status, bytes: res.bytes, latencyMs: res.latencyMs, candidats: [] };
  }
  const candidats = res.data.results.map((row) => {
    const lat = Number(row?.latitude);
    const lon = Number(row?.longitude);
    if (!latLonValides(lat, lon)) return null;
    const code = String(row?.feature_code || '');
    const type = /^PCL/.test(code) ? 'country' : /^PPL/.test(code) ? 'city' : (row?.admin1 ? 'region' : 'locality');
    return {
      fournisseur: 'open-meteo',
      nom: String(row?.name || '').trim() || null,
      libelle: [row?.name, row?.admin1, row?.country].filter(Boolean).join(', '),
      lat,
      lon,
      paysCode: String(row?.country_code || '').toUpperCase() || null,
      type,
      categorie: type === 'city' ? 'place' : 'boundary',
      featureCode: row?.feature_code || null,
      population: nombreOuNull(row?.population),
      nuts: null,
      boundingbox: null,
      url: url.href,
    };
  }).filter(Boolean);
  return { ok: true, fournisseur: 'open-meteo', endpoint: url.href, httpStatus: res.status, bytes: res.bytes, latencyMs: res.latencyMs, candidats };
}

function chargerNaturalEarth(env, fetchImpl) {
  if (env && typeof env === 'object') {
    const cached = NATURAL_EARTH_CACHE.get(env);
    if (cached) return cached;
  }
  const fetcher = env?.ASSETS?.fetch ? env.ASSETS.fetch.bind(env.ASSETS) : null;
  if (!fetcher) return Promise.resolve(null);
  const promise = (async () => {
    try {
      const response = await fetcher(new Request(`https://atlas.internal${NATURAL_EARTH_PATH}`, { method: 'GET' }));
      if (!response?.ok) return null;
      const text = await response.text();
      const payload = JSON.parse(text);
      return Array.isArray(payload?.countries) ? payload : null;
    } catch {
      return null;
    }
  })();
  if (env && typeof env === 'object') NATURAL_EARTH_CACHE.set(env, promise);
  return promise;
}

function anneauInfos(ring) {
  if (!Array.isArray(ring) || ring.length < 3) return null;
  let area = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < ring.length; i += 1) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    if (!Array.isArray(a) || !Array.isArray(b)) continue;
    const x1 = Number(a[0]);
    const y1 = Number(a[1]);
    const x2 = Number(b[0]);
    const y2 = Number(b[1]);
    if (![x1, y1, x2, y2].every(Number.isFinite)) continue;
    const cross = x1 * y2 - x2 * y1;
    area += cross;
    cx += (x1 + x2) * cross;
    cy += (y1 + y2) * cross;
  }
  area /= 2;
  if (!Number.isFinite(area) || Math.abs(area) < 1e-12) return null;
  return {
    area: Math.abs(area),
    lon: cx / (6 * area),
    lat: cy / (6 * area),
  };
}

export function centreGeometriePays(geometry) {
  if (!geometry || !Array.isArray(geometry.coordinates)) return null;
  const polys = geometry.type === 'Polygon' ? [geometry.coordinates]
    : geometry.type === 'MultiPolygon' ? geometry.coordinates : [];
  let minLon = Infinity, minLat = Infinity, maxLon = -Infinity, maxLat = -Infinity;
  let meilleur = null;
  for (const poly of polys) {
    const rings = Array.isArray(poly) ? poly : [];
    for (const ring of rings) {
      for (const point of Array.isArray(ring) ? ring : []) {
        const lon = Number(point?.[0]);
        const lat = Number(point?.[1]);
        if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
        if (lon < minLon) minLon = lon;
        if (lon > maxLon) maxLon = lon;
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
      }
    }
    const infos = anneauInfos(rings[0]);
    if (infos && (!meilleur || infos.area > meilleur.area)) meilleur = infos;
  }
  if (![minLon, minLat, maxLon, maxLat].every(Number.isFinite) || !meilleur) return null;
  if (!latLonValides(meilleur.lat, meilleur.lon)) return null;
  return {
    lat: arrondir(meilleur.lat, 6),
    lon: arrondir(meilleur.lon, 6),
    bounds: [arrondir(minLon, 6), arrondir(minLat, 6), arrondir(maxLon, 6), arrondir(maxLat, 6)],
  };
}

function pointDansAnneau(lon, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const xi = Number(ring[i]?.[0]);
    const yi = Number(ring[i]?.[1]);
    const xj = Number(ring[j]?.[0]);
    const yj = Number(ring[j]?.[1]);
    if (![xi, yi, xj, yj].every(Number.isFinite)) continue;
    const intersect = ((yi > lat) !== (yj > lat))
      && (lon < ((xj - xi) * (lat - yi)) / ((yj - yi) || 1e-12) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

export function pointDansPays(geometry, lon, lat) {
  if (!geometry || !Array.isArray(geometry.coordinates)) return false;
  const polys = geometry.type === 'Polygon' ? [geometry.coordinates]
    : geometry.type === 'MultiPolygon' ? geometry.coordinates : [];
  for (const poly of polys) {
    const rings = Array.isArray(poly) ? poly : [];
    if (!rings.length || !pointDansAnneau(lon, lat, rings[0])) continue;
    if (rings.slice(1).some((hole) => pointDansAnneau(lon, lat, hole))) continue;
    return true;
  }
  return false;
}

async function naturalEarthRechercherPays(paysLabel, options = {}) {
  const data = await chargerNaturalEarth(options.env, options.fetchImpl);
  if (!data) {
    return { ok: false, fournisseur: 'natural-earth', endpoint: NATURAL_EARTH_PATH, reason: 'Référentiel Natural Earth absent des assets', candidats: [] };
  }
  const cible = normaliserNomLieu(paysLabel);
  const exact = data.countries.find((country) => normaliserNomLieu(country?.name) === cible);
  const debut = !exact && cible.length >= 4
    ? data.countries.find((country) => normaliserNomLieu(country?.name).startsWith(`${cible} `))
    : null;
  const pays = exact || debut;
  if (!pays) {
    return { ok: false, fournisseur: 'natural-earth', endpoint: NATURAL_EARTH_PATH, reason: 'Pays absent du référentiel Natural Earth', candidats: [] };
  }
  const centre = centreGeometriePays(pays.geometry);
  if (!centre) {
    return { ok: false, fournisseur: 'natural-earth', endpoint: NATURAL_EARTH_PATH, reason: 'Géométrie du pays sans centre exploitable', candidats: [] };
  }
  return {
    ok: true,
    fournisseur: 'natural-earth',
    endpoint: NATURAL_EARTH_PATH,
    candidats: [{
      fournisseur: 'natural-earth',
      nom: pays.name,
      libelle: pays.name,
      lat: centre.lat,
      lon: centre.lon,
      paysCode: null,
      iso3: pays.iso || null,
      type: 'country',
      categorie: 'boundary',
      population: null,
      nuts: null,
      boundingbox: centre.bounds,
      geometry: pays.geometry,
      url: NATURAL_EARTH_PATH,
    }],
  };
}

export async function paysNaturalEarthContenant({ env, lat, lon }) {
  const data = await chargerNaturalEarth(env, undefined);
  if (!data) return null;
  const latNum = Number(lat);
  const lonNum = Number(lon);
  if (!latLonValides(latNum, lonNum)) return null;
  const pays = data.countries.find((country) => pointDansPays(country?.geometry, lonNum, latNum));
  if (!pays) return null;
  const centre = centreGeometriePays(pays.geometry);
  return {
    iso3: pays.iso || null,
    nom: pays.name || null,
    lat: centre?.lat ?? null,
    lon: centre?.lon ?? null,
    bounds: centre?.bounds || null,
    endpoint: NATURAL_EARTH_PATH,
  };
}

const FOURNISSEURS = Object.freeze({
  nominatim: { label: 'OpenStreetMap / Nominatim', license: 'ODbL 1.0 (OpenStreetMap)', endpoint: NOMINATIM_ENDPOINT }, // i18n-ignore: nom de fournisseur affiché tel quel
  photon: { label: 'Photon / OpenStreetMap', license: 'ODbL 1.0 (OpenStreetMap)', endpoint: PHOTON_ENDPOINT }, // i18n-ignore: nom de fournisseur affiché tel quel
  'open-meteo': { label: 'Open-Meteo Geocoding', license: 'CC BY 4.0 (Open-Meteo)', endpoint: OPEN_METEO_GEOCODING_ENDPOINT }, // i18n-ignore: nom de fournisseur affiché tel quel
  wikidata: { label: 'Wikidata — entité territoriale', license: 'CC0 1.0 (Wikidata)', endpoint: WIKIDATA_API_ENDPOINT }, // i18n-ignore: nom de fournisseur affiché tel quel
  'natural-earth': { label: 'Natural Earth 1:10m admin-0', license: 'Domaine public (Natural Earth)', endpoint: NATURAL_EARTH_PATH }, // i18n-ignore: nom de fournisseur affiché tel quel
});

export function fournisseurInfos(nom) {
  return FOURNISSEURS[nom] || { label: String(nom || 'fournisseur inconnu'), license: null, endpoint: null };
}

function tentativeDepuis(resultat) {
  return {
    fournisseur: resultat.fournisseur,
    ok: Boolean(resultat.ok),
    httpStatus: resultat.httpStatus ?? null,
    candidats: Array.isArray(resultat.candidats) ? resultat.candidats.length : 0,
    raison: resultat.reason || null,
    bytes: Number(resultat.bytes || 0),
    latencyMs: Number(resultat.latencyMs || 0),
  };
}

function candidatEstPays(candidat) {
  const type = String(candidat?.type || '').toLowerCase();
  const osmValeur = String(candidat?.osmValeur || '').toLowerCase();
  return type === 'country' || osmValeur === 'country';
}

function candidatAcceptable(candidat) {
  const categorie = String(candidat?.categorie || '').toLowerCase();
  const type = String(candidat?.type || '').toLowerCase();
  if (['boundary', 'place'].includes(categorie)) return true;
  return ['administrative', 'country', 'region', 'state', 'county', 'city', 'town', 'village', 'municipality', 'locality', 'hamlet', 'suburb', 'borough', 'island', 'farm'].includes(type);
}

function scoreCandidat(candidat, cible) {
  const target = normaliserNomLieu(cible);
  if (!target) return 0;
  const noms = [candidat?.nom, candidat?.libelle].map(normaliserNomLieu).filter(Boolean);
  let score = 0;
  if (noms.some((nom) => nom === target)) score += 50;
  else if (noms.some((nom) => nom.startsWith(`${target} `) || target.startsWith(`${nom} `))) score += 30;
  else if (noms.some((nom) => nom.includes(target) || target.includes(nom))) score += 12;
  if (['boundary', 'place'].includes(String(candidat?.categorie || '').toLowerCase())) score += 10;
  if (['administrative', 'region', 'state', 'county', 'city', 'town', 'village', 'municipality', 'locality', 'hamlet', 'country'].includes(String(candidat?.type || '').toLowerCase())) score += 8;
  if (Number.isFinite(candidat?.population) && candidat.population > 0) score += 1;
  return score;
}

function choisirCandidat(candidats, { iso2 = null, cible = null, accepterPays = false, exigerPays = false } = {}) {
  const liste = (Array.isArray(candidats) ? candidats : []).filter((candidat) => {
    if (!candidat) return false;
    if (iso2 && candidat.paysCode && candidat.paysCode !== iso2) return false;
    if (exigerPays) return candidatEstPays(candidat);
    if (!accepterPays && candidatEstPays(candidat)) return false;
    return candidatAcceptable(candidat);
  });
  if (!liste.length) return null;
  return liste
    .map((candidat, index) => ({ candidat, index, score: scoreCandidat(candidat, cible) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)[0].candidat;
}

function paysDepuisCandidat(candidat, resultat) {
  const infos = fournisseurInfos(candidat.fournisseur);
  return {
    ok: true,
    pays: candidat.nom || candidat.libelle || null,
    iso2: candidat.paysCode || null,
    iso3: candidat.iso3 || null,
    lat: candidat.lat,
    lon: candidat.lon,
    bounds: candidat.boundingbox || null,
    fournisseur: candidat.fournisseur,
    source: infos.label,
    endpoint: candidat.url || resultat?.endpoint || infos.endpoint,
    license: infos.license,
    attempts: [],
  };
}

export { fetchJson as requeteJsonMonde };

export async function resoudrePaysMonde(paysLabel, options = {}) {
  const label = String(paysLabel ?? '').trim();
  if (!label) {
    return { ok: false, pays: null, attempts: [], blocked: { reason: 'Nom de pays vide', fournisseursTestes: 0, fournisseursRepondus: 0, candidatsTrouves: 0 } };
  }
  const cacheActif = options.fetchImpl === undefined && options.cache !== false;
  const cacheKey = `pays:${normaliserNomLieu(label)}`;
  if (cacheActif) {
    const cached = CACHE_PAYS.get(cacheKey);
    if (cached && cached.expires > maintenant(options)) return { ...cached.value, attempts: [] };
  }
  const attempts = [];
  // 1. Photon (rapide, sans quota ; premier repli quand Nominatim ne répond pas).
  const photon = await photonRechercher(label, options);
  attempts.push(tentativeDepuis(photon));
  if (photon.ok) {
    const candidat = choisirCandidat(photon.candidats, { cible: label, exigerPays: true })
      || photon.candidats.find(candidatEstPays)
      || null;
    if (candidat) {
      const pays = paysDepuisCandidat(candidat, photon);
      pays.attempts = attempts;
      if (cacheActif) {
        if (CACHE_PAYS.size >= CACHE_MAX) CACHE_PAYS.delete(CACHE_PAYS.keys().next().value);
        CACHE_PAYS.set(cacheKey, { value: pays, expires: maintenant(options) + CACHE_TTL_MS });
      }
      return pays;
    }
  }
  // 2. Nominatim (données OSM complètes, rythme respecté).
  const nominatim = await nominatimRechercher(label, { ...options, featureType: 'country' });
  attempts.push(tentativeDepuis(nominatim));
  if (nominatim.ok) {
    const candidat = choisirCandidat(nominatim.candidats, { cible: label, exigerPays: true })
      || nominatim.candidats.find((candidat) => candidat.paysCode && candidatAcceptable(candidat))
      || null;
    if (candidat) {
      const pays = paysDepuisCandidat(candidat, nominatim);
      pays.attempts = attempts;
      if (cacheActif) {
        if (CACHE_PAYS.size >= CACHE_MAX) CACHE_PAYS.delete(CACHE_PAYS.keys().next().value);
        CACHE_PAYS.set(cacheKey, { value: pays, expires: maintenant(options) + CACHE_TTL_MS });
      }
      return pays;
    }
  }
  // 3. Open-Meteo Geocoding : accepte un résultat pays (feature_code PCL*).
  const openMeteo = await openMeteoRechercher(label, options);
  attempts.push(tentativeDepuis(openMeteo));
  if (openMeteo.ok) {
    const candidat = choisirCandidat(openMeteo.candidats, { cible: label, exigerPays: true });
    if (candidat) {
      const pays = paysDepuisCandidat(candidat, openMeteo);
      pays.attempts = attempts;
      if (cacheActif) {
        if (CACHE_PAYS.size >= CACHE_MAX) CACHE_PAYS.delete(CACHE_PAYS.keys().next().value);
        CACHE_PAYS.set(cacheKey, { value: pays, expires: maintenant(options) + CACHE_TTL_MS });
      }
      return pays;
    }
  }
  // 4. Natural Earth 1:10m publié localement (domaine public).
  const naturalEarth = await naturalEarthRechercherPays(label, options);
  attempts.push(tentativeDepuis(naturalEarth));
  if (naturalEarth.ok && naturalEarth.candidats[0]) {
    const candidat = naturalEarth.candidats[0];
    const infos = fournisseurInfos('natural-earth');
    return {
      ok: true,
      pays: candidat.nom,
      iso2: null,
      iso3: candidat.iso3 || null,
      lat: candidat.lat,
      lon: candidat.lon,
      bounds: candidat.boundingbox || null,
      fournisseur: 'natural-earth',
      source: infos.label,
      endpoint: NATURAL_EARTH_PATH,
      license: infos.license,
      centre: 'centre de la plus grande polygone (Natural Earth 1:10m)',
      attempts,
    };
  }
  const repondus = attempts.filter((entry) => entry.httpStatus != null || entry.candidats > 0).length;
  return {
    ok: false,
    pays: null,
    attempts,
    blocked: {
      reason: `Pays « ${label} » introuvable auprès des fournisseurs de géocodage mondial (Photon, Nominatim, Open-Meteo, Natural Earth).`,
      fournisseursTestes: attempts.length,
      fournisseursRepondus: repondus,
      candidatsTrouves: 0,
    },
  };
}

async function codesPaysWikidata(id, options = {}) {
  const cle = String(id || '');
  if (!cle) return [];
  if (CACHE_WIKIDATA_PAYS.has(cle)) return CACHE_WIKIDATA_PAYS.get(cle);
  const url = `${WIKIDATA_API_ENDPOINT}?action=wbgetentities&ids=${encodeURIComponent(cle)}&props=claims&format=json`;
  const res = await fetchJson(url, {
    fetchImpl: options.fetchImpl || ((...args) => fetch(...args)),
    timeoutMs: options.officielTimeoutMs || 6000,
  });
  const claims = res.ok ? res.data?.entities?.[cle]?.claims || {} : {};
  const codes = [];
  for (const prop of ['P297', 'P298']) {
    for (const claim of Array.isArray(claims[prop]) ? claims[prop] : []) {
      const valeur = claim?.mainsnak?.datavalue?.value;
      if (valeur != null && String(valeur).trim()) codes.push(String(valeur).trim().toUpperCase());
    }
  }
  if (codes.length) CACHE_WIKIDATA_PAYS.set(cle, codes);
  return codes;
}

/**
 * Résout une entité territoriale (région, province, État, canton) par son nom
 * via l'API Wikidata : coordonnée P625, pays P17 et portails open data P8402.
 * Aucune table pays/région : la recherche est générique et filtrée par le code
 * pays déjà résolu.
 */
export async function resoudreTerritoireWikidata({ region, paysLabel = null, paysCode = null, iso3 = null } = {}, options = {}) {
  const label = String(region || '').trim();
  if (!label) return { ok: false, reason: 'Nom de territoire vide' };
  const cacheActif = options.fetchImpl === undefined && options.cache !== false;
  const cleCache = `wikidata:territoire:${normaliserNomLieu(label)}:${String(paysCode || iso3 || '').toUpperCase()}`;
  if (cacheActif) {
    const cached = CACHE_WIKIDATA_TERRITOIRE.get(cleCache);
    if (cached && cached.expires > maintenant(options)) return cached.value;
  }
  const fetchImpl = options.fetchImpl || ((...args) => fetch(...args));
  const timeoutMs = options.officielTimeoutMs || 6000;
  let recherche = [];
  for (const langue of ['fr', 'en']) {
    const url = `${WIKIDATA_API_ENDPOINT}?action=wbsearchentities&search=${encodeURIComponent(label)}&language=${langue}&uselang=${langue}&format=json&limit=6&type=item`;
    const res = await fetchJson(url, { fetchImpl, timeoutMs });
    if (res.ok && Array.isArray(res.data?.search) && res.data.search.length) {
      recherche = res.data.search;
      break;
    }
  }
  if (!recherche.length) return { ok: false, reason: 'Entité territoriale introuvable sur Wikidata' };
  const ids = [...new Set(recherche.map((row) => row?.id).filter(Boolean))].slice(0, 6);
  if (!ids.length) return { ok: false, reason: 'Entité territoriale sans identifiant Wikidata' };
  const urlEntites = `${WIKIDATA_API_ENDPOINT}?action=wbgetentities&ids=${ids.join('|')}&props=claims|labels|descriptions&languages=fr|en&format=json`;
  const resEntites = await fetchJson(urlEntites, { fetchImpl, timeoutMs });
  if (!resEntites.ok || !resEntites.data?.entities) return { ok: false, reason: 'Entités Wikidata illisibles' };
  const codeAttendu = String(paysCode || iso3 || '').trim().toUpperCase();
  const candidats = [];
  for (const id of ids) {
    const entite = resEntites.data.entities[id];
    if (!entite) continue;
    const coord = entite.claims?.P625?.[0]?.mainsnak?.datavalue?.value;
    const lat = Number(coord?.latitude);
    const lon = Number(coord?.longitude);
    if (!latLonValides(lat, lon)) continue;
    const paysIds = (entite.claims?.P17 || [])
      .map((claim) => claim?.mainsnak?.datavalue?.value?.id).filter(Boolean);
    if (codeAttendu) {
      let paysOk = false;
      for (const paysId of paysIds) {
        const codes = await codesPaysWikidata(paysId, options);
        if (codes.includes(codeAttendu)) { paysOk = true; break; }
      }
      if (!paysOk) continue;
    }
    const portailIds = (entite.claims?.P8402 || [])
      .map((claim) => claim?.mainsnak?.datavalue?.value?.id).filter(Boolean);
    const portails = [];
    const vusPortails = new Set();
    const ajouterPortails = async (ids, niveau, parentLabel = null) => {
      if (!ids.length) return;
      const urlPortails = `${WIKIDATA_API_ENDPOINT}?action=wbgetentities&ids=${ids.join('|')}&props=claims|labels&languages=fr|en&format=json`;
      const resPortails = await fetchJson(urlPortails, { fetchImpl, timeoutMs });
      for (const portailId of ids) {
        const portail = resPortails.data?.entities?.[portailId];
        if (!portail) continue;
        const urls = (portail.claims?.P856 || [])
          .map((claim) => claim?.mainsnak?.datavalue?.value)
          .filter((url) => typeof url === 'string' && /^https?:\/\//i.test(url));
        for (const url of urls) {
          let host = '';
          try { host = new URL(url).host.toLowerCase(); } catch { continue; }
          if (!host || vusPortails.has(host)) continue;
          vusPortails.add(host);
          portails.push({
            nom: portail.labels?.fr?.value || portail.labels?.en?.value || host,
            url,
            host,
            niveau,
            ...(parentLabel ? { territoireParent: parentLabel } : {}),
          });
        }
      }
    };
    await ajouterPortails(portailIds, 'entite');
    // Portails des territoires parents (P131) : une sous-région sans P8402
    // hérite ainsi du portail officiel de sa région/Province/État (zéro table pays).
    const parentIds = [...new Set((entite.claims?.P131 || [])
      .map((claim) => claim?.mainsnak?.datavalue?.value?.id).filter(Boolean))].slice(0, 4);
    if (parentIds.length) {
      const urlParents = `${WIKIDATA_API_ENDPOINT}?action=wbgetentities&ids=${parentIds.join('|')}&props=claims|labels&languages=fr|en&format=json`;
      const resParents = await fetchJson(urlParents, { fetchImpl, timeoutMs });
      if (resParents.ok && resParents.data?.entities) {
        const idsPortailsParents = [];
        const labelsParents = new Map();
        for (const parentId of parentIds) {
          const parent = resParents.data.entities[parentId];
          if (!parent) continue;
          const parentLabel = parent.labels?.fr?.value || parent.labels?.en?.value || parentId;
          for (const claim of parent.claims?.P8402 || []) {
            const portailId = claim?.mainsnak?.datavalue?.value?.id;
            if (!portailId) continue;
            if (!labelsParents.has(portailId)) {
              idsPortailsParents.push(portailId);
              labelsParents.set(portailId, parentLabel);
            }
          }
        }
        for (const portailId of idsPortailsParents) {
          await ajouterPortails([portailId], 'parent', labelsParents.get(portailId));
        }
      }
    }
    const infoRecherche = recherche.find((row) => row?.id === id) || {};
    candidats.push({
      id,
      label: entite.labels?.fr?.value || entite.labels?.en?.value || infoRecherche.label || label,
      description: entite.descriptions?.fr?.value || entite.descriptions?.en?.value || infoRecherche.description || '',
      lat,
      lon,
      portails,
    });
  }
  if (!candidats.length) return { ok: false, reason: 'Aucune entité territoriale avec coordonnée pour ce pays' };
  const candidat = candidats.find((entry) => entry.portails.length) || candidats[0];
  const resultat = {
    ok: true,
    ...candidat,
    source: 'Wikidata — entité territoriale (P625)',
    license: 'CC0 1.0 (Wikidata)',
    endpoint: WIKIDATA_API_ENDPOINT,
  };
  if (cacheActif) {
    if (CACHE_WIKIDATA_TERRITOIRE.size >= CACHE_MAX) CACHE_WIKIDATA_TERRITOIRE.delete(CACHE_WIKIDATA_TERRITOIRE.keys().next().value);
    CACHE_WIKIDATA_TERRITOIRE.set(cleCache, { value: resultat, expires: maintenant(options) + CACHE_TTL_MS });
  }
  return resultat;
}

async function rechercherRegion(region, paysLabel, paysInfo, options = {}) {
  const attempts = [];
  const iso2 = paysInfo?.iso2 || null;
  const queries = [
    { type: 'nominatim', query: `${region}, ${paysLabel}`, fn: (q) => nominatimRechercher(q, options) },
    { type: 'photon', query: `${region}, ${paysLabel}`, fn: (q) => photonRechercher(q, options) },
  ];
  // L'ordre demandé pour un lieu : Nominatim (richesse), Photon, puis Wikidata
  // (entité administrative + coordonnée P625 + portail P8402), Open-Meteo.
  let candidatLocalite = null;
  for (const fournisseur of queries) {
    const resultat = await fournisseur.fn(fournisseur.query);
    attempts.push(tentativeDepuis(resultat));
    if (!resultat.ok) continue;
    let candidat = choisirCandidat(resultat.candidats, { iso2, cible: region });
    if (!candidat && iso2) {
      candidat = resultat.candidats.find((row) => row.paysCode === iso2
        && normaliserNomLieu(row.libelle).includes(normaliserNomLieu(region))) || null;
    }
    // Un lieu-dit, une parcelle ou un bâtiment homonyme ne représente pas la
    // région demandée : on préfère alors l'entité administrative Wikidata.
    if (candidat && /^(farm|plot|building|yes|house|apartments|commercial|industrial|retail|school|hospital|park|wood|forest|water|road|street|path|track|bridge|tunnel)$/i.test(String(candidat.type || ''))) {
      candidat = null;
    }
    // Un hameau ou une localité homonyme (ex. Wimmera, Queensland pour la
    // sous-région Wimmera de Victoria) n'est retenu qu'en dernier recours si
    // Wikidata ne trouve aucune entité administrative.
    if (candidat && /^(locality|hamlet|isolated_dwelling|neighbourhood|suburb|quarter)$/i.test(String(candidat.type || ''))) {
      if (!candidatLocalite) candidatLocalite = candidat;
      candidat = null;
    }
    if (candidat) return { ok: true, candidat, attempts };
  }
  const wikidata = await resoudreTerritoireWikidata({
    region, paysLabel, paysCode: paysInfo?.iso2 || null, iso3: paysInfo?.iso3 || null,
  }, options).catch(() => ({ ok: false }));
  attempts.push({
    fournisseur: 'wikidata', ok: Boolean(wikidata.ok), httpStatus: wikidata.ok ? 200 : null,
    candidats: wikidata.ok ? 1 : 0, raison: wikidata.reason || null, bytes: 0, latencyMs: 0,
  });
  if (!wikidata.ok && candidatLocalite) return { ok: true, candidat: { ...candidatLocalite, fournisseur: candidatLocalite.fournisseur || 'photon' }, attempts };
  if (wikidata.ok) {
    return {
      ok: true,
      candidat: {
        fournisseur: 'wikidata',
        nom: wikidata.label,
        libelle: `${wikidata.label}, ${paysLabel}`,
        lat: wikidata.lat,
        lon: wikidata.lon,
        paysCode: paysInfo?.iso2 || null,
        type: 'territoire',
        categorie: 'boundary',
        population: null,
        nuts: null,
        boundingbox: null,
        url: wikidata.endpoint,
        wikidataId: wikidata.id,
        wikidataPortails: wikidata.portails || [],
      },
      attempts,
    };
  }
  const openMeteo = await openMeteoRechercher(region, options);
  attempts.push(tentativeDepuis(openMeteo));
  if (openMeteo.ok) {
    let candidat = choisirCandidat(openMeteo.candidats, { iso2, cible: region });
    if (!candidat && iso2) {
      candidat = openMeteo.candidats.find((row) => row.paysCode === iso2
        && normaliserNomLieu(row.libelle).includes(normaliserNomLieu(region))) || null;
    }
    if (candidat) return { ok: true, candidat, attempts };
  }
  return { ok: false, candidat: null, attempts };
}

function origineDepuisCandidat({ candidat, paysLabel, regionLabel, paysInfo, attempts, forme }) {
  const infos = fournisseurInfos(candidat.fournisseur);
  const paysCode = paysInfo?.iso2 || candidat.paysCode || null;
  return {
    lat: candidat.lat,
    lon: candidat.lon,
    label: candidat.libelle || candidat.nom || `${paysLabel} — ${regionLabel}`,
    source: infos.label,
    endpoint: candidat.url || infos.endpoint,
    license: infos.license,
    fournisseur: candidat.fournisseur,
    pays: paysLabel || candidat.pays || null,
    paysCode,
    iso3: paysInfo?.iso3 || candidat.iso3 || null,
    region: regionLabel || null,
    type: candidat.type || candidat.categorie || null,
    forme,
    population: candidat.population ?? null,
    nuts: candidat.nuts ?? null,
    ...(candidat.wikidataId ? { wikidataId: candidat.wikidataId, wikidataPortails: candidat.wikidataPortails || [] } : {}),
    tentatives: attempts,
  };
}

export async function resoudreTerritoireMonde(zoneLabel, options = {}) {
  const label = String(zoneLabel ?? '').trim();
  if (!label) {
    return {
      ok: false,
      blocked: {
        reason: 'Libellé de territoire vide',
        fournisseursTestes: 0,
        fournisseursRepondus: 0,
        candidatsTrouves: 0,
      },
    };
  }
  const cacheActif = options.fetchImpl === undefined && options.cache !== false;
  const cacheKey = `territoire:${label}`;
  if (cacheActif) {
    const cached = CACHE_LIEUX.get(cacheKey);
    if (cached && cached.expires > maintenant(options)) return cached.value;
  }
  const resultat = await resoudreTerritoireMondeBrut(label, options);
  if (cacheActif && resultat.ok) {
    if (CACHE_LIEUX.size >= CACHE_MAX) CACHE_LIEUX.delete(CACHE_LIEUX.keys().next().value);
    CACHE_LIEUX.set(cacheKey, { value: resultat, expires: maintenant(options) + CACHE_TTL_MS });
  }
  return resultat;
}

async function resoudreTerritoireMondeBrut(label, options = {}) {
  const parsed = parseLibelleTerritoire(label);
  const attempts = [];
  if (!parsed.complet) {
    // Libellé simple : ville, région ou pays. On interroge d'abord les
    // fournisseurs de lieux, puis le géocodage pays (Natural Earth compris).
    const candidats = [];
    for (const [nom, fn] of [
      ['nominatim', () => nominatimRechercher(label, options)],
      ['photon', () => photonRechercher(label, options)],
      ['open-meteo', () => openMeteoRechercher(label, options)],
    ]) {
      const res = await fn();
      attempts.push(tentativeDepuis(res));
      if (res.ok) candidats.push(...res.candidats.map((candidat) => ({ ...candidat, fournisseur: nom })));
      const paysCandidat = candidats.find(candidatEstPays);
      if (paysCandidat) {
        const paysInfo = { ...paysDepuisCandidat(paysCandidat, res), attempts: attempts.slice() };
        const bbox = bboxAutourPoint(paysCandidat.lat, paysCandidat.lon);
        return {
          ok: true,
          origine: {
            lat: paysCandidat.lat,
            lon: paysCandidat.lon,
            label: paysCandidat.libelle || paysCandidat.nom || label,
            source: fournisseurInfos(paysCandidat.fournisseur).label,
            endpoint: paysCandidat.url || paysInfo.endpoint,
            license: fournisseurInfos(paysCandidat.fournisseur).license,
            fournisseur: paysCandidat.fournisseur,
            pays: paysCandidat.nom || label,
            paysCode: paysCandidat.paysCode || paysInfo.iso2 || null,
            iso3: paysInfo.iso3 || null,
            region: null,
            type: 'pays',
            forme: 'centre du pays',
            population: paysCandidat.population ?? null,
            nuts: paysCandidat.nuts ?? null,
            tentatives: attempts.slice(),
          },
          bbox,
          paysInfo,
          attempts: attempts.slice(),
        };
      }
      const candidat = choisirCandidat(candidats, { cible: label });
      if (candidat) {
        const bbox = bboxAutourPoint(candidat.lat, candidat.lon);
        return {
          ok: true,
          origine: origineDepuisCandidat({
            candidat,
            paysLabel: candidat.nom || label,
            regionLabel: null,
            paysInfo: null,
            attempts: attempts.slice(),
            forme: 'point de la ville ou de la région',
          }),
          bbox,
          paysInfo: null,
          attempts: attempts.slice(),
        };
      }
    }
    const pays = await resoudrePaysMonde(label, options);
    attempts.push(...(pays.attempts || []));
    if (pays.ok) {
      const bbox = bboxAutourPoint(pays.lat, pays.lon);
      return {
        ok: true,
        origine: {
          lat: pays.lat,
          lon: pays.lon,
          label: pays.pays || label,
          source: pays.source,
          endpoint: pays.endpoint,
          license: pays.license,
          fournisseur: pays.fournisseur,
          pays: pays.pays || label,
          paysCode: pays.iso2 || null,
          iso3: pays.iso3 || null,
          region: null,
          type: 'pays',
          forme: 'centre du pays',
          population: null,
          nuts: null,
          tentatives: attempts.slice(),
        },
        bbox,
        paysInfo: pays,
        attempts: attempts.slice(),
      };
    }
    const repondus = attempts.filter((entry) => entry.httpStatus != null || entry.candidats > 0).length;
    return {
      ok: false,
      blocked: {
        reason: `Géocodage mondial de « ${label} » impossible auprès de Nominatim, Photon, Open-Meteo et Natural Earth.`,
        fournisseursTestes: attempts.length,
        fournisseursRepondus: repondus,
        candidatsTrouves: 0,
      },
      attempts,
    };
  }

  // « Pays — Région » : le pays est résolu d'abord pour contrôler le pays de
  // chaque candidat et empêcher un homonyme d'un autre pays.
  const pays = await resoudrePaysMonde(parsed.pays, options);
  attempts.push(...(pays.attempts || []));
  const paysInfo = pays.ok ? pays : null;
  const region = await rechercherRegion(parsed.region, parsed.pays, paysInfo, options);
  attempts.push(...(region.attempts || []));
  if (region.ok && region.candidat) {
    const bbox = bboxAutourPoint(region.candidat.lat, region.candidat.lon);
    return {
      ok: true,
      origine: origineDepuisCandidat({
        candidat: region.candidat,
        paysLabel: parsed.pays,
        regionLabel: parsed.region,
        paysInfo,
        attempts: attempts.slice(),
        forme: 'point de la ville ou de la région',
      }),
      bbox,
      paysInfo: paysInfo || null,
      attempts: attempts.slice(),
    };
  }
  const wikidata = await resoudreTerritoireWikidata({
    region: parsed.region,
    paysLabel: parsed.pays,
    paysCode: paysInfo?.iso2 || null,
    iso3: paysInfo?.iso3 || null,
  }, options).catch(() => ({ ok: false }));
  attempts.push({
    fournisseur: 'wikidata',
    ok: Boolean(wikidata.ok),
    httpStatus: wikidata.ok ? 200 : null,
    candidats: wikidata.ok ? 1 : 0,
    raison: wikidata.reason || null,
    bytes: 0,
    latencyMs: 0,
  });
  if (wikidata.ok) {
    const bbox = bboxAutourPoint(wikidata.lat, wikidata.lon);
    return {
      ok: true,
      origine: {
        lat: wikidata.lat,
        lon: wikidata.lon,
        label: `${parsed.pays} — ${parsed.region}`,
        source: wikidata.source,
        endpoint: wikidata.endpoint,
        license: wikidata.license,
        fournisseur: 'wikidata',
        pays: parsed.pays,
        paysCode: paysInfo?.iso2 || null,
        iso3: paysInfo?.iso3 || null,
        region: parsed.region,
        type: 'territoire',
        forme: 'point du territoire résolu (Wikidata)',
        population: null,
        nuts: null,
        wikidataId: wikidata.id,
        wikidataPortails: wikidata.portails || [],
        tentatives: attempts.slice(),
      },
      bbox,
      paysInfo: paysInfo || null,
      attempts: attempts.slice(),
    };
  }
  if (paysInfo) {
    const bbox = bboxAutourPoint(paysInfo.lat, paysInfo.lon);
    return {
      ok: true,
      origine: {
        lat: paysInfo.lat,
        lon: paysInfo.lon,
        label: `${parsed.pays} — ${parsed.region}`,
        source: paysInfo.source,
        endpoint: paysInfo.endpoint,
        license: paysInfo.license,
        fournisseur: paysInfo.fournisseur,
        pays: parsed.pays,
        paysCode: paysInfo.iso2 || null,
        iso3: paysInfo.iso3 || null,
        region: parsed.region,
        type: 'pays',
        forme: 'centre du pays (région non résolue)',
        population: paysInfo.population ?? null,
        nuts: paysInfo.nuts ?? null,
        tentatives: attempts.slice(),
        note: `La région « ${parsed.region} » n’a pas été résolue par les fournisseurs ; le centre du pays « ${parsed.pays} » est utilisé et signalé.`,
      },
      bbox,
      paysInfo,
      attempts: attempts.slice(),
    };
  }
  const repondus = attempts.filter((entry) => entry.httpStatus != null || entry.candidats > 0).length;
  return {
    ok: false,
    blocked: {
      reason: `Géocodage mondial de « ${parsed.pays} — ${parsed.region} » impossible : pays et région introuvables auprès de Nominatim, Photon, Open-Meteo et Natural Earth.`,
      fournisseursTestes: attempts.length,
      fournisseursRepondus: repondus,
      candidatsTrouves: 0,
    },
    attempts,
  };
}
