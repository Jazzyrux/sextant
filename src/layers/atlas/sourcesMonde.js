/* ATLAS — couches réelles par pays pour les simulations étrangères (étapes 20 et 22).
 *
 * Aucune table de pays et aucun chiffre figé : chaque couche est lue à l'appel
 * dans une source ouverte réelle, pour le territoire résolu par
 * `geocodageMonde.js` :
 *   - population : Eurostat (NUTS), population publiée par Nominatim, Banque
 *     mondiale `SP.POP.TOTL`, puis REST Countries en dernier repli ;
 *   - commerces/services, adresses et voiries : OpenStreetMap via Overpass
 *     (plusieurs serveurs en repli, cache et nouvelles tentatives). Pour les
 *     primitives tournée/isochrone/matrice, des objets OSM géolocalisés réels
 *     sont renvoyés ; leur classe est déduite du secteur/activité du cas via
 *     la découverte de tags Taginfo (repli générique POI) ;
 *   - risques localisés : signaux mesurés Open-Meteo (météo actuelle et
 *     qualité de l'air CAMS) aux seuils documentés ;
 *   - marchés publics : avis TED (Commission européenne) sur 12 mois.
 *
 * Les couches France DVF, cadastre et permis sont rapprochées dynamiquement
 * d'équivalents ouverts mondiaux (OpenStreetMap : patrimoine bâti, parc
 * résidentiel, objets de construction). Chaque substitution indique sa source,
 * son origine et sa licence ; si la source ouverte est absente ou vide pour
 * la zone, le blocage nommé `source_bloquee` est conservé, chiffré, sans
 * aucune valeur inventée.
 */
import { msg } from '../../i18n/marker.js';
import {
  NATURAL_EARTH_PATH,
  USER_AGENT_GEOCODAGE,
  fournisseurInfos,
  paysNaturalEarthContenant,
  requeteJsonMonde as requeteJsonMondeGeocodage,
  resoudreTerritoireWikidata,
} from './geocodageMonde.js';

export const EUROSTAT_POPULATION_ENDPOINT = 'https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/demo_r_pjanaggr3';
export const WORLD_BANK_API = 'https://api.worldbank.org/v2';
export const OPEN_METEO_FORECAST_ENDPOINT = 'https://api.open-meteo.com/v1/forecast';
export const OPEN_METEO_AIR_ENDPOINT = 'https://air-quality-api.open-meteo.com/v1/air-quality';
export const TED_SEARCH_ENDPOINT = 'https://api.ted.europa.eu/v3/notices/search';
export const TAGINFO_SEARCH_ENDPOINT = 'https://taginfo.openstreetmap.org/api/4/search/by_keyword';
export const REST_COUNTRIES_ENDPOINT = 'https://restcountries.com/v3.1/alpha';
export const OVERPASS_VK_ENDPOINT = 'https://maps.vk.com/osm/tools/overpass/api/interpreter';
export const OVERPASS_DRESEL_BASE = 'https://ovp.dresel.systems';
export const OVERPASS_ENDPOINTS = Object.freeze([
  OVERPASS_VK_ENDPOINT,
  'https://overpass-api.de/api/interpreter',
  'https://overpass.openstreetmap.fr/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
]);

/** Endpoint régional d'ovp.dresel.systems (extraits Geofabrik par continent) ; null hors couverture. */
export function endpointDreselPourBbox(bbox) {
  if (!Array.isArray(bbox) || bbox.length !== 4) return null;
  const [w, s, e, n] = bbox.map(Number);
  if (![w, s, e, n].every(Number.isFinite)) return null;
  const lon = (w + e) / 2;
  const lat = (s + n) / 2;
  // Amérique centrale avant Amérique du Nord (recouvrement Mexique/Sud).
  if (lat >= 7 && lat <= 18 && lon >= -92 && lon <= -77) return `${OVERPASS_DRESEL_BASE}/api-ca/interpreter`;
  if (lat >= 15 && lat <= 83 && lon >= -170 && lon <= -50) return `${OVERPASS_DRESEL_BASE}/api-na/interpreter`;
  if (lat >= -56 && lat <= 15 && lon >= -82 && lon <= -34) return `${OVERPASS_DRESEL_BASE}/api-sa/interpreter`;
  if (lat >= -48 && lat <= 0 && lon >= 110 && lon <= 180) return `${OVERPASS_DRESEL_BASE}/api-oc/interpreter`;
  if (lat >= 35 && lat <= 72 && lon >= -25 && lon <= 45) return `${OVERPASS_DRESEL_BASE}/api/interpreter`;
  if (lat >= -36 && lat <= 37 && lon >= -20 && lon <= 55) return `${OVERPASS_DRESEL_BASE}/api-af/interpreter`;
  if (lat >= -12 && lat <= 80 && lon >= 40 && lon <= 180) return `${OVERPASS_DRESEL_BASE}/api-as/interpreter`;
  return null;
}

export function endpointsOverpassPourBbox(bbox) {
  const dresel = endpointDreselPourBbox(bbox);
  const liste = [];
  if (dresel) liste.push(dresel);
  for (const endpoint of OVERPASS_ENDPOINTS) {
    if (!liste.includes(endpoint)) liste.push(endpoint);
  }
  return liste;
}

const CACHE_SOURCES = new Map();
const CACHE_MAX = 512;
const CACHE_TTL_MS = 30 * 60 * 1000;

export const SEUILS_RISQUES_OPEN_METEO = Object.freeze({
  pm2_5_ug_m3: 15,
  pm10_ug_m3: 45,
  precipitation_mm: 10,
  vent_kmh: 60,
  chaleur_c: 35,
  froid_c: -10,
});

/** Sélecteurs OSM génériques servant de repli quand Taginfo ne répond pas. */
export const SELECTEURS_POI_GENERIQUES = Object.freeze([
  'nwr["shop"]',
  'nwr["amenity"]',
  'nwr["office"]',
  'nwr["craft"]',
  'nwr["tourism"]',
  'nwr["leisure"]',
  'nwr["healthcare"]',
]);

/**
 * Équivalents ouverts mondiaux des couches réservées à la France. Aucune
 * entrée par pays : le même sélecteur OSM s'applique à toute bbox résolue et
 * chaque résultat porte sa source, son origine et sa licence. Ces substituts
 * mesurent des objets réels (bâtiments, constructions) et jamais des ventes ou
 * des parcelles légales.
 */
export const EQUIVALENTS_MONDE = Object.freeze({
  dvf: Object.freeze({
    nom: 'OpenStreetMap / Overpass — parc résidentiel (substitut DVF)',
    titre: 'Parc bâti résidentiel OpenStreetMap (substitut ouvert DVF)',
    selecteurs: Object.freeze([
      'way["building"~"^(residential|apartments|house|terrace|detached|semidetached_house|bungalow|dormitory|static_caravan|hut|cabin)$"]',
      'relation["building"~"^(residential|apartments|house|terrace|detached|semidetached_house|bungalow|dormitory|static_caravan|hut|cabin)$"]',
    ]),
    propriete: 'ventes',
    origine: 'Bâtiments résidentiels OpenStreetMap dans la bbox (substitut ouvert mondial des ventes DVF ; ce n’est ni un acte de vente ni un prix).',
    licence: 'ODbL 1.0 (OpenStreetMap)',
  }),
  cadastre: Object.freeze({
    nom: 'OpenStreetMap / Overpass — patrimoine bâti (substitut cadastre)',
    titre: 'Patrimoine bâti OpenStreetMap (substitut ouvert cadastre)',
    selecteurs: Object.freeze([
      'way["building"]',
      'relation["building"]',
    ]),
    propriete: 'parcelles',
    origine: 'Bâtiments OpenStreetMap dans la bbox (substitut ouvert mondial du cadastre ; ce ne sont pas des parcelles légales).',
    licence: 'ODbL 1.0 (OpenStreetMap)',
  }),
  permis: Object.freeze({
    nom: 'OpenStreetMap / Overpass — construction (substitut permis)',
    titre: 'Objets de construction OpenStreetMap (substitut ouvert permis)',
    selecteurs: Object.freeze([
      'nwr["building"="construction"]',
      'nwr["construction"]',
      'way["landuse"="construction"]',
      'nwr["man_made"="construction"]',
    ]),
    propriete: 'permis',
    origine: 'Objets de construction OpenStreetMap dans la bbox (substitut ouvert mondial des permis ; ce n’est pas un permis officiel).',
    licence: 'ODbL 1.0 (OpenStreetMap)',
  }),
});

export function raisonEquivalentAbsent(layer, pays, detail = null) {
  const nomPays = pays || 'ce pays';
  const suffixe = detail ? ` Détail : ${detail}.` : '';
  if (layer === 'dvf') {
    return `Aucune source mondiale ouverte de ventes immobilières géolocalisées (DVF) n’est disponible pour ${nomPays} : substitut OSM parc résidentiel absent ou vide.${suffixe}`;
  }
  if (layer === 'cadastre') {
    return `Aucune source mondiale ouverte de parcelles cadastrales n’est disponible pour ${nomPays} : substitut OSM patrimoine bâti absent ou vide.${suffixe}`;
  }
  if (layer === 'permis') {
    return `Aucune source mondiale ouverte des permis de construire n’est disponible pour ${nomPays} : substitut OSM construction absent ou vide.${suffixe}`;
  }
  return `Aucune source mondiale ouverte pour la couche « ${layer} » n’est disponible pour ${nomPays}.${suffixe}`;
}

export function resetSourcesMondeCaches() {
  CACHE_SOURCES.clear();
}

const maintenant = (options = {}) => (typeof options.clock === 'function' ? Number(options.clock()) : Date.now());
const arrondir = (value, digits = 6) => {
  const factor = 10 ** digits;
  return Math.round(Number(value) * factor) / factor;
};

function cacheActif(options) {
  if (options.cacheActif === true) return options.cache !== false;
  return options.fetchImpl === undefined && options.cache !== false;
}

function cacheLire(key, options) {
  if (!cacheActif(options)) return null;
  const entry = CACHE_SOURCES.get(key);
  if (!entry) return null;
  if (entry.expires <= maintenant(options)) {
    CACHE_SOURCES.delete(key);
    return null;
  }
  return entry.value;
}

function cacheEcrire(key, value, options, ttlMs = CACHE_TTL_MS) {
  if (!cacheActif(options)) return;
  if (CACHE_SOURCES.size >= CACHE_MAX) CACHE_SOURCES.delete(CACHE_SOURCES.keys().next().value);
  CACHE_SOURCES.set(key, { value, expires: maintenant(options) + ttlMs });
}

function nombreOuNull(value) {
  if (value == null || value === '') return null;
  const number = Number(String(value).replace(',', '.'));
  return Number.isFinite(number) ? number : null;
}

async function requeteJson(url, options = {}, extra = {}) {
  const fetchImpl = options.fetchImpl || ((...args) => fetch(...args));
  return requeteJsonMondeGeocodage(url, {
    fetchImpl,
    timeoutMs: extra.timeoutMs ?? options.timeoutMs ?? 12000,
    method: extra.method || 'GET',
    headers: { 'User-Agent': USER_AGENT_GEOCODAGE, ...(extra.headers || {}) },
    body: extra.body,
  });
}

async function attendre(ms, options = {}) {
  if (!(ms > 0) || options.fetchImpl) return;
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function requeteJsonReessai(url, options = {}, extra = {}) {
  const essais = Math.max(1, Math.trunc(Number(extra.essais) || 2));
  let derniere = null;
  for (let i = 0; i < essais; i += 1) {
    derniere = await requeteJson(url, options, extra);
    if (derniere.ok && derniere.data != null) return derniere;
    if (i < essais - 1) await attendre(Number(options.retryDelayMs ?? 150) * (i + 1), options);
  }
  return derniere;
}

/** Requête Banque mondiale : cache, nouvelles tentatives et variantes d'URL. */
async function requeteBanqueMondiale(url, options = {}, extra = {}) {
  const variantes = [url, ...(Array.isArray(extra.altUrls) ? extra.altUrls : [])];
  const essais = Math.max(1, Math.min(4, Math.trunc(Number(extra.essais) || 3)));
  let derniere = null;
  const attempts = [];
  for (const candidate of variantes) {
    const key = `wb:${candidate}`;
    const cached = cacheLire(key, options);
    if (cached) {
      const copie = { ...cached, cached: true };
      copie.attempts = [...(cached.attempts || []), ...attempts];
      return copie;
    }
    for (let i = 0; i < essais; i += 1) {
      const res = await requeteJson(candidate, options, { timeoutMs: extra.timeoutMs ?? 12000 });
      attempts.push({
        url: candidate,
        ok: Boolean(res.ok && res.data != null),
        httpStatus: res.status ?? null,
        erreur: res.error || null,
      });
      derniere = res;
      if (res.ok && res.data != null) {
        const resultat = { ...res, attempts: attempts.slice() };
        cacheEcrire(key, resultat, options, 30 * 60 * 1000);
        return resultat;
      }
      if (i < essais - 1) await attendre(Number(options.retryDelayMs ?? 150) * (i + 1), options);
    }
  }
  return { ...(derniere || {}), attempts };
}

/** Texte JSON-stat Eurostat → population totale la plus récente (sexe T, âge TOTAL). */
export function lirePopulationEurostat(json) {
  if (!json || typeof json !== 'object' || !Array.isArray(json.id) || !Array.isArray(json.size)) return null;
  const dims = json.id;
  const sizes = json.size.map((size) => Number(size));
  if (sizes.some((size) => !Number.isFinite(size) || size <= 0)) return null;
  const dimensions = json.dimension || {};
  const codeParPosition = dims.map((dim) => {
    const index = dimensions[dim]?.category?.index;
    if (!index || typeof index !== 'object') return null;
    const inverse = new Array(sizes[dims.indexOf(dim)]).fill(null);
    for (const [code, position] of Object.entries(index)) {
      const pos = Number(position);
      if (Number.isInteger(pos) && pos >= 0 && pos < inverse.length) inverse[pos] = code;
    }
    return inverse;
  });
  const values = json.value && typeof json.value === 'object' ? json.value : {};
  let meilleur = null;
  for (const [flatKey, rawValue] of Object.entries(values)) {
    const value = Number(rawValue);
    if (!Number.isFinite(value) || value <= 0) continue;
    let reste = Number(flatKey);
    if (!Number.isInteger(reste) || reste < 0) continue;
    const coords = new Array(dims.length).fill(0);
    for (let d = dims.length - 1; d >= 0; d -= 1) {
      coords[d] = reste % sizes[d];
      reste = Math.floor(reste / sizes[d]);
    }
    const codes = {};
    let lisible = true;
    for (let d = 0; d < dims.length; d += 1) {
      const code = codeParPosition[d]?.[coords[d]];
      if (code == null) { lisible = false; break; }
      codes[dims[d]] = String(code);
    }
    if (!lisible) continue;
    if (codes.sex && codes.sex !== 'T') continue;
    if (codes.age && codes.age !== 'TOTAL') continue;
    if (codes.unit && codes.unit !== 'NR') continue;
    const annee = /^\d{4}$/.test(codes.time || '') ? Number(codes.time) : null;
    if (!meilleur || (annee || 0) > (meilleur.annee || 0)) {
      meilleur = { population: value, annee, geo: codes.geo || null };
    }
  }
  return meilleur;
}

async function resoudreMetaPaysMonde(origine, options = {}) {
  const code = origine?.paysCode || origine?.iso3 || null;
  if (!code) return { ok: false, reason: 'Code pays absent de l’origine géocodée' };
  const key = `wb:meta:${code}`;
  const cached = cacheLire(key, options);
  if (cached) return cached;
  const url = `${WORLD_BANK_API}/country/${encodeURIComponent(code)}?format=json`;
  const res = await requeteBanqueMondiale(url, options, { essais: 3 });
  const row = Array.isArray(res.data) && Array.isArray(res.data[1]) ? res.data[1][0] : null;
  let resultat = null;
  if (res.ok && row) {
    resultat = {
      ok: true,
      iso3: row.id || origine.iso3 || null,
      iso2: row.iso2Code || origine.paysCode || null,
      nom: row.name || origine.pays || null,
      capitale: row.capitalCity || null,
      lat: nombreOuNull(row.latitude),
      lon: nombreOuNull(row.longitude),
      region: row.region?.value || null,
      income: row.incomeLevel?.value || null,
      source: 'Banque mondiale — référentiel pays',
      endpoint: url,
      license: 'CC BY 4.0 (Banque mondiale)',
      bytes: res.bytes,
      latencyMs: res.latencyMs,
      responseStatus: res.status,
    };
  } else if (origine.lat != null && origine.lon != null) {
    const ne = await paysNaturalEarthContenant({ env: options.env, lat: origine.lat, lon: origine.lon });
    if (ne?.iso3) {
      resultat = {
        ok: true,
        iso3: ne.iso3,
        iso2: origine.paysCode || null,
        nom: ne.nom || origine.pays || null,
        capitale: null,
        lat: ne.lat,
        lon: ne.lon,
        region: null,
        income: null,
        source: 'Natural Earth 1:10m — appartenance du point au pays',
        endpoint: NATURAL_EARTH_PATH,
        license: 'Domaine public (Natural Earth)',
        bytes: 0,
        latencyMs: res.latencyMs,
        responseStatus: res.status,
      };
    }
  }
  if (resultat) cacheEcrire(key, resultat, options);
  return resultat || {
    ok: false,
    reason: `Référentiel pays indisponible (${res.error || `HTTP ${res.status ?? '?'}`})`,
    bytes: res.bytes,
    latencyMs: res.latencyMs,
    responseStatus: res.status,
  };
}

function sourceBlocage(details, fallbackReason = 'Source réelle indisponible') {
  return {
    reason: details?.reason || fallbackReason,
    objectsRead: Number(details?.objectsRead ?? 0),
    pages: Number(details?.pages ?? 0),
    bytes: Number(details?.bytes ?? 0),
    latencyMs: Number(details?.latencyMs ?? 0),
    responseStatus: details?.responseStatus ?? null,
    ...(Array.isArray(details?.portailsTestes) && details.portailsTestes.length
      ? { portailsTestes: details.portailsTestes }
      : {}),
  };
}

/** Population réelle : Eurostat (NUTS) → Nominatim → Banque mondiale. */
export async function populationMonde(origine, options = {}) {
  const lat = Number(origine?.lat);
  const lon = Number(origine?.lon);
  const cacheKey = `pop:${origine?.paysCode || origine?.iso3 || ''}:${origine?.nuts || ''}:${origine?.population ?? ''}:${arrondir(lat, 4)},${arrondir(lon, 4)}`;
  const cached = cacheLire(cacheKey, options);
  if (cached) return cached;
  const tentatives = [];
  const baseFeature = (value, extra = {}) => ({
    id: `population:${origine?.paysCode || origine?.iso3 || 'pays'}`,
    title: msg(`Population — ${origine?.region || origine?.pays || origine?.label || 'territoire'}`),
    lat,
    lon,
    properties: {
      population: value,
      portee: extra.portee || null,
      annee: extra.annee ?? null,
      source: extra.source || null,
    },
  });
  const resultatFeature = ({
    value, portee, annee, provider, endpoint, license, bytes = 0, latencyMs = 0, responseStatus = 200, objectsRead = 1, note = null,
  }) => ({
    ok: true,
    feature: baseFeature(value, { portee, annee, source: provider }),
    meta: {
      objectsRead,
      pages: 1,
      bytes,
      responseStatus,
      latencyMs,
      source: { name: provider, endpoint, license },
      fallback: false,
      ...(note ? { note } : {}),
    },
    tentatives,
  });

  // 1. Eurostat par code NUTS publié dans les tags OSM (NUTS 2/3 accepté).
  if (origine?.nuts) {
    const codes = String(origine.nuts).split(/[;,]/).map((code) => code.trim()).filter(Boolean);
    for (const code of codes) {
      const url = `${EUROSTAT_POPULATION_ENDPOINT}?format=JSON&lang=EN&geo=${encodeURIComponent(code)}`;
      const res = await requeteJson(url, options, { timeoutMs: 12000 });
      const lu = res.ok ? lirePopulationEurostat(res.data) : null;
      const ok = Boolean(lu && lu.population > 0);
      tentatives.push({ fournisseur: 'eurostat', code, ok, httpStatus: res.status, population: lu?.population ?? null, annee: lu?.annee ?? null, raison: ok ? null : res.error || 'Population NUTS absente' });
      if (ok) {
        const resultat = resultatFeature({
          value: lu.population,
          portee: `region NUTS ${lu.geo || code}`,
          annee: lu.annee,
          provider: 'Eurostat — demo_r_pjanaggr3 (population NUTS)',
          endpoint: url,
          license: 'Eurostat / Commission européenne — réutilisation ouverte',
          bytes: res.bytes,
          latencyMs: res.latencyMs,
          responseStatus: res.status,
          note: `Population NUTS ${lu.geo || code}${lu.annee ? ` (${lu.annee})` : ''}`,
        });
        cacheEcrire(cacheKey, resultat, options);
        return resultat;
      }
    }
  }

  // 2. Population publiée dans les tags OSM (région ou ville nommée).
  const popNominatim = nombreOuNull(origine?.population);
  if (popNominatim != null && popNominatim > 0) {
    tentatives.push({ fournisseur: 'nominatim', ok: true, httpStatus: 200, population: popNominatim });
    const resultat = resultatFeature({
      value: popNominatim,
      portee: origine?.region ? `region ou ville (${origine.region})` : 'territoire nommé',
      annee: null,
      provider: 'OpenStreetMap / Nominatim — population publiée',
      endpoint: origine?.endpoint || 'https://nominatim.openstreetmap.org/search',
      license: 'ODbL 1.0 (OpenStreetMap)',
      bytes: 0,
      latencyMs: 0,
      note: `Population publiée dans OpenStreetMap pour ${origine?.region || origine?.pays || origine?.label || 'le territoire'}`,
    });
    cacheEcrire(cacheKey, resultat, options);
    return resultat;
  }

  // 3. Banque mondiale : population nationale réelle en repli.
  const meta = await resoudreMetaPaysMonde(origine, options);
  const code = meta.ok ? (meta.iso3 || origine?.iso3 || origine?.paysCode) : (origine?.iso3 || origine?.paysCode);
  if (code) {
    const url = `${WORLD_BANK_API}/country/${encodeURIComponent(code)}/indicator/SP.POP.TOTL?format=json&per_page=5`;
    const altUrls = [
      `${WORLD_BANK_API}/country/${encodeURIComponent(code)}/indicator/SP.POP.TOTL?format=json&per_page=15`,
      `${WORLD_BANK_API}/country/${encodeURIComponent(code)}/indicator/SP.POP.TOTL?format=json&per_page=5&date=2015:2030`,
    ];
    const res = await requeteBanqueMondiale(url, options, { essais: 3, timeoutMs: 12000, altUrls });
    const rows = res.ok && Array.isArray(res.data) && Array.isArray(res.data[1]) ? res.data[1] : [];
    const row = rows.find((item) => nombreOuNull(item?.value) != null && Number(item.value) > 0) || null;
    const value = nombreOuNull(row?.value);
    tentatives.push({ fournisseur: 'worldbank', code, ok: Boolean(value), httpStatus: res.status, population: value, annee: row?.date ?? null, raison: value ? null : res.error || 'Indicateur SP.POP.TOTL absent' });
    if (value != null && value > 0) {
      const note = origine?.region ? `Population nationale du pays (${meta?.nom || code}) : pas de population régionale publiée disponible ; la portée est indiquée dans la source.` : null;
      const resultat = resultatFeature({
        value,
        portee: 'pays (Banque mondiale)',
        annee: /^\d{4}$/.test(String(row?.date || '')) ? Number(row.date) : null,
        provider: 'Banque mondiale — SP.POP.TOTL',
        endpoint: res.cached && res.attempts?.[0]?.url ? res.attempts[0].url : url,
        license: 'CC BY 4.0 (Banque mondiale)',
        bytes: res.bytes,
        latencyMs: res.latencyMs,
        responseStatus: res.status,
        note: note || `Population nationale du pays (${meta?.nom || code})${row?.date ? ` (${row.date})` : ''}`,
      });
      cacheEcrire(cacheKey, resultat, options);
      return resultat;
    }
    // Dernier repli ouvert mondial : REST Countries (population nationale).
    const codeRest = meta?.iso3 || origine?.iso3 || code;
    const urlRest = `${REST_COUNTRIES_ENDPOINT}/${encodeURIComponent(codeRest)}?fields=cca3,population,name`;
    const resRest = await requeteJsonReessai(urlRest, options, { essais: 2, timeoutMs: 10000 });
    const fiche = resRest.ok && Array.isArray(resRest.data) ? resRest.data[0] : resRest.data;
    const popRest = nombreOuNull(fiche?.population);
    tentatives.push({ fournisseur: 'restcountries', code: codeRest, ok: Boolean(popRest && popRest > 0), httpStatus: resRest.status, population: popRest ?? null, raison: popRest ? null : resRest.error || 'Population absente' });
    if (popRest != null && popRest > 0) {
      const resultat = resultatFeature({
        value: popRest,
        portee: 'pays (REST Countries)',
        annee: null,
        provider: 'REST Countries — population nationale (repli Banque mondiale)',
        endpoint: urlRest,
        license: 'CC BY 4.0 (REST Countries)',
        bytes: resRest.bytes,
        latencyMs: resRest.latencyMs,
        responseStatus: resRest.status,
        note: `Population nationale du pays (${fiche?.name?.common || meta?.nom || codeRest}) — repli REST Countries, pas de population régionale disponible.`,
      });
      cacheEcrire(cacheKey, resultat, options);
      return resultat;
    }
  } else {
    tentatives.push({ fournisseur: 'worldbank', ok: false, raison: meta.reason || 'Code pays absent' });
  }

  const dernier = tentatives[tentatives.length - 1] || {};
  const resultat = {
    ok: false,
    blocked: sourceBlocage({
      reason: `Population réelle introuvable pour ce territoire (Eurostat, Nominatim, Banque mondiale) : ${tentatives.map((t) => `${t.fournisseur}:${t.ok ? 'ok' : (t.raison || 'absent')}`).join(' ; ')}`,
      bytes: Number(dernier.bytes || 0),
      latencyMs: Number(dernier.latencyMs || 0),
      responseStatus: dernier.httpStatus ?? null,
    }),
    tentatives,
  };
  return resultat;
}

function echapperOverpass(bbox) {
  const [w, s, e, n] = bbox.map(Number);
  return [arrondir(s, 5), arrondir(w, 5), arrondir(n, 5), arrondir(e, 5)].join(',');
}

function requeteOverpassComptes(bbox) {
  const box = echapperOverpass(bbox);
  return [
    '[out:json][timeout:40];',
    `(nwr["shop"](${box});nwr["office"](${box});nwr["craft"](${box});`,
    `nwr["amenity"~"restaurant|cafe|bar|fast_food|bank|pharmacy|hospital|clinic|school|college|university|fuel|marketplace|library|cinema|theatre|doctors|dentist|veterinary"](${box});`,
    `nwr["tourism"~"hotel|guest_house|hostel|motel|museum"](${box}););`,
    'out count;',
    `nwr["addr:housenumber"](${box});`,
    'out count;',
    `way["highway"](${box});`,
    'out count;',
  ].join('\n');
}

function echapperValeurOverpass(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function empreinteTexte(texte) {
  let hash = 2166136261;
  for (let i = 0; i < texte.length; i += 1) {
    hash ^= texte.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16);
}

/**
 * Exécute une requête Overpass : cache, nouvelles tentatives par serveur puis
 * repli sur les serveurs suivants. Les tentatives par serveur sont résumées
 * dans `attempts` (une entrée par endpoint, avec `tentatives`).
 */
async function executerRequeteOverpass(query, bbox, options = {}, extra = {}) {
  const cle = `osm:${bbox.map((n) => arrondir(n, 5)).join(',')}:${empreinteTexte(query)}`;
  const cached = cacheLire(cle, options);
  if (cached) return { ...cached, cached: true };
  const echecCache = cacheLire(`${cle}:echec`, options);
  if (echecCache) return { ...echecCache, cached: true };
  const endpoints = Array.isArray(options.overpassEndpoints) && options.overpassEndpoints.length
    ? options.overpassEndpoints
    : endpointsOverpassPourBbox(bbox);
  const essais = Math.max(1, Math.min(4, Math.trunc(Number(extra.essais ?? options.overpassEssais ?? 2))));
  const attempts = [];
  let totalBytes = 0;
  let totalLatency = 0;
  const timeoutForce = Number(options.overpassTimeoutMs);
  for (const endpoint of endpoints) {
    const timeoutMs = Number.isFinite(timeoutForce) && timeoutForce > 0 ? timeoutForce
      : endpoint.includes('maps.vk.com') ? 30000
        : endpoint.includes('ovp.dresel.systems') ? 30000
          : 18000;
    let res = null;
    let reussi = false;
    let tentatives = 0;
    let bytesEndpoint = 0;
    let latencyEndpoint = 0;
    for (let essai = 0; essai < essais; essai += 1) {
      tentatives += 1;
      res = await requeteJson(endpoint, options, {
        method: 'POST',
        timeoutMs,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `data=${encodeURIComponent(query)}`,
      });
      bytesEndpoint += Number(res.bytes || 0);
      latencyEndpoint += Number(res.latencyMs || 0);
      totalBytes += Number(res.bytes || 0);
      totalLatency += Number(res.latencyMs || 0);
      if (res.ok && res.data != null) {
        reussi = true;
        break;
      }
      if (essai < essais - 1) await attendre(Number(options.retryDelayMs ?? 150) * (essai + 1), options);
    }
    attempts.push({
      endpoint,
      ok: reussi,
      httpStatus: res?.status ?? null,
      reason: reussi ? null : (res?.error || `HTTP ${res?.status ?? '?'}`),
      bytes: bytesEndpoint,
      latencyMs: latencyEndpoint,
      tentatives,
    });
    if (reussi) {
      const resultat = {
        ok: true,
        data: res.data,
        endpoint,
        bytes: totalBytes,
        latencyMs: totalLatency,
        responseStatus: res.status,
        attempts,
      };
      cacheEcrire(cle, resultat, options, 15 * 60 * 1000);
      return resultat;
    }
  }
  const rapides = attempts
    .filter((a) => !a.ok && a.tentatives > 0 && (a.latencyMs / a.tentatives) < 8000)
    .map((a) => a.endpoint);
  if (rapides.length && !extra.secondePasse) {
    await attendre(350, options);
    const seconde = await executerRequeteOverpass(query, bbox, { ...options, overpassEndpoints: rapides }, {
      ...extra,
      secondePasse: true,
      essais: 1,
    });
    if (seconde.ok) {
      return {
        ...seconde,
        attempts: [...attempts, ...(seconde.attempts || [])],
        bytes: totalBytes + Number(seconde.bytes || 0),
        latencyMs: totalLatency + Number(seconde.latencyMs || 0),
      };
    }
  }
  const echec = {
    ok: false,
    reason: `Overpass indisponible sur tous les serveurs (${attempts.map((a) => `${a.endpoint}:${a.reason || 'échec'}`).join(' ; ')})`,
    bytes: totalBytes,
    latencyMs: totalLatency,
    responseStatus: attempts[attempts.length - 1]?.httpStatus ?? null,
    attempts,
  };
  cacheEcrire(`${cle}:echec`, echec, options, 2 * 60 * 1000);
  return echec;
}

/** Comptages exacts OpenStreetMap (commerces/services, adresses, voiries) via Overpass. */
export async function comptesOsmMonde(bbox, options = {}) {
  if (!Array.isArray(bbox) || bbox.length !== 4 || bbox.map(Number).some((n) => !Number.isFinite(n))) {
    return { ok: false, reason: 'bbox invalide pour le comptage OpenStreetMap', bytes: 0, latencyMs: 0, responseStatus: null, attempts: [] };
  }
  const query = requeteOverpassComptes(bbox);
  const res = await executerRequeteOverpass(query, bbox, options);
  if (!res.ok) {
    return {
      ok: false,
      reason: `Comptage OpenStreetMap indisponible sur tous les serveurs Overpass (${(res.attempts || []).map((a) => `${a.endpoint}:${a.reason || 'échec'}`).join(' ; ')})`,
      bytes: res.bytes,
      latencyMs: res.latencyMs,
      responseStatus: res.responseStatus,
      attempts: res.attempts,
    };
  }
  const elements = Array.isArray(res.data?.elements) ? res.data.elements : [];
  const counts = elements
    .filter((element) => element?.type === 'count')
    .map((element) => {
      const total = Number(element?.tags?.total);
      return Number.isFinite(total) && total >= 0 ? total : null;
    });
  if (counts.length >= 3 && counts.slice(0, 3).every((value) => value != null)) {
    return {
      ok: true,
      affaires: counts[0],
      adresses: counts[1],
      routes: counts[2],
      endpoint: res.endpoint,
      timestamp: res.data?.osm3s?.timestamp_osm_base || null,
      bytes: res.bytes,
      latencyMs: res.latencyMs,
      responseStatus: res.responseStatus,
      attempts: res.attempts,
      cached: Boolean(res.cached),
    };
  }
  const attempts = (res.attempts || []).map((entry, index) => (index === (res.attempts || []).length - 1
    ? { ...entry, ok: false, reason: 'Réponse Overpass sans les trois comptages' }
    : entry));
  return {
    ok: false,
    reason: `Comptage OpenStreetMap indisponible sur tous les serveurs Overpass (${attempts.map((a) => `${a.endpoint}:${a.reason || 'échec'}`).join(' ; ')})`,
    bytes: res.bytes,
    latencyMs: res.latencyMs,
    responseStatus: res.responseStatus,
    attempts,
  };
}

const CLES_TAGS_IGNOREES = new Set([
  'name', 'description', 'wikipedia', 'website', 'note', 'source', 'ref', 'operator',
  'brand', 'phone', 'opening_hours', 'wikidata', 'image', 'email', 'url',
]);

function normaliserTexte(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function categorieDepuisSelecteur(selecteur) {
  const match = /^(?:nwr|node|way|relation)\["([^"]+)"(?:([=~])"([^"]+)")?\]/.exec(String(selecteur || ''));
  if (!match) return null;
  const [, key, operateur, valeur] = match;
  if (!operateur) return { key, value: null, values: null };
  if (operateur === '=') return { key, value: valeur, values: [valeur] };
  const valeurs = valeur.replace(/^\^?\(?/, '').replace(/\)?\$?$/, '').split('|').map((item) => item.trim()).filter(Boolean);
  return { key, value: valeurs[0] || null, values: valeurs };
}

/** Thésaurus lexical générique : mots du secteur/activité du catalogue → tags OSM. */
const LEXIQUE_OSM = Object.freeze([
  { motifs: /boulanger|patiss|viennois/, selecteurs: ['nwr["shop"="bakery"]', 'nwr["shop"="pastry"]', 'nwr["craft"="bakery"]'] },
  { motifs: /restaur|fast.?food|food.?court|brasserie|traiteur/, selecteurs: ['nwr["amenity"~"restaurant|cafe|fast_food|food_court|bar|pub"]'] },
  { motifs: /commerce|alimentaire|grande distribution|proximite|supermarche|epicerie|franchise|maraichage|circuits courts/, selecteurs: ['nwr["shop"~"supermarket|convenience|greengrocer|butcher|bakery|farm|grocery"]', 'nwr["amenity"="marketplace"]'] },
  { motifs: /immobili|bailleur|promotion|logement social|courtage|gestion locative|agence/, selecteurs: ['nwr["office"="estate_agent"]', 'nwr["office"="property_management"]'] },
  { motifs: /banque|assurance|credit|recouvrement|inclusion financiere|finance|bank/, selecteurs: ['nwr["amenity"="bank"]', 'nwr["office"~"financial|insurance|financial_advisor|company"]'] },
  { motifs: /sante|hopital|clinique|ehpad|personnes agees|officine|pharmacie|maison de sante|telemedecine|soins|medical|medico/, selecteurs: ['nwr["amenity"~"hospital|clinic|doctors|pharmacy|dentist|social_facility|nursing_home"]', 'nwr["healthcare"]'] },
  { motifs: /enseignement|formation|ecole|scolaire|periscolaire|creche|petite enfance|recherche|universite|apprentissage|medecine/, selecteurs: ['nwr["amenity"~"school|college|university|kindergarten|language_school|childcare|library"]', 'nwr["office"="research"]'] },
  { motifs: /sport|fitness|aquatique|thermal|bien.?etre|equipement.*sport|parc de loisirs|loisirs|evenementiel/, selecteurs: ['nwr["leisure"~"fitness_centre|sports_centre|stadium|pitch|swimming_pool|water_park|ice_rink|sports_hall"]', 'nwr["amenity"~"events_centre|spa"]'] },
  { motifs: /culture|cinema|audiovisuel|theatre|spectacle|musee|patrimoine|mediatheque|edition|presse|radio|media|publicite/, selecteurs: ['nwr["amenity"~"cinema|theatre|arts_centre|library|studio|community_centre"]', 'nwr["tourism"~"museum|gallery|attraction"]', 'nwr["office"~"newspaper|publisher|media"]'] },
  { motifs: /tourisme|hotel|hebergement|camping|plein air|hotellerie|chalet|residence/, selecteurs: ['nwr["tourism"~"hotel|motel|guest_house|hostel|chalet|camp_site|caravan_site|apartment"]'] },
  { motifs: /logistique|entrepot|entreposage|stockage|messagerie|transporteur|transport routier|livraison|dernier kilometre/, selecteurs: ['nwr["office"="logistics"]', 'nwr["building"="warehouse"]', 'nwr["industrial"~"warehouse|depot"]', 'nwr["building"="industrial"]', 'nwr["landuse"="industrial"]'] },
  { motifs: /transport public|ferroviaire|gares|gare|mobilite|parking|stationnement|velo|recharge|electrique|taxi|voirie/, selecteurs: ['nwr["railway"~"station|halt|tram_stop"]', 'nwr["public_transport"="station"]', 'nwr["amenity"~"bus_station|parking|bicycle_parking|bicycle_rental|car_rental|charging_station|fuel|taxi"]'] },
  { motifs: /aerien|aeroport|aeronautique|fret aerien|compagnie aérienne|satellite|drone|spatial/, selecteurs: ['nwr["aeroway"~"aerodrome|terminal|heliport|hanger"]', 'nwr["office"~"company|research"]'] },
  { motifs: /maritime|port|plaisance|capitainerie|peche|aquaculture|chantier naval|naval/, selecteurs: ['nwr["harbour"]', 'nwr["leisure"="marina"]', 'nwr["waterway"="boatyard"]', 'nwr["shop"="boat"]', 'nwr["craft"="boatbuilder"]'] },
  { motifs: /agricole|agriculture|viticulture|maraichage|elevage|cooperative|agroalimentaire|oenologie/, selecteurs: ['nwr["landuse"~"farmland|farmyard|vineyard|orchard|greenhouse"]', 'nwr["shop"~"farm|garden_centre|greengrocer"]', 'nwr["craft"="winery"]', 'nwr["amenity"="marketplace"]'] },
  { motifs: /industrie|manufacturiere|agroalimentaire|production|fabrication|manufacture/, selecteurs: ['nwr["landuse"="industrial"]', 'nwr["building"~"industrial|manufacture|factory"]', 'nwr["man_made"="works"]', 'nwr["industrial"]'] },
  { motifs: /photovoltaique|methanisation|renouvelable|energie|reseau de chaleur|efficacite energetique|electricite|eolien|gaz/, selecteurs: ['nwr["power"~"plant|substation|generator"]', 'nwr["man_made"="works"]', 'nwr["office"~"energy|company"]', 'nwr["craft"="electrician"]'] },
  { motifs: /batiment|travaux publics|genie civil|renovation|demolition|ouvrages d.art|btp|construction|depollution|desamiantage/, selecteurs: ['nwr["office"="construction_company"]', 'nwr["craft"~"builder|electrician|plumber|painter|hvac|roofer|carpenter"]', 'nwr["shop"~"trade|doityourself|hardware"]', 'nwr["building"="construction"]'] },
  { motifs: /collectivite|commune|departement|intercommunal|epci|services municipaux|services publics|solidarites|action sociale/, selecteurs: ['nwr["amenity"~"townhall|community_centre|police|fire_station|post_office|library|courthouse|social_facility"]', 'nwr["office"="government"]'] },
  { motifs: /securite|pompier|secours|incendie|videoprotection|surete|protection.*infrastructure|secours et incendie|civile|gestion de crise/, selecteurs: ['nwr["amenity"~"fire_station|police|ranger_station"]', 'nwr["emergency"~"ambulance_station|rescue_station"]', 'nwr["office"~"security|company"]'] },
  { motifs: /eau|assainissement|dechet|economie circulaire|environnement|biodiversite|depollution des sols|risques naturels/, selecteurs: ['nwr["amenity"~"recycling|waste_transfer_station|waste_disposal"]', 'nwr["man_made"~"wastewater_plant|water_works|water_tower"]', 'nwr["office"~"government|company"]'] },
  { motifs: /numerique|cybersecurite|data center|cloud|telecom|fibre|reseaux electriques/, selecteurs: ['nwr["office"~"it|telecommunication|company"]', 'nwr["telecom"]', 'nwr["building"="data_center"]', 'nwr["man_made"="street_cabinet"]'] },
  { motifs: /comptabilite|expertise|conseil|ingenierie|assurance|gestion des risques|services aux entreprises/, selecteurs: ['nwr["office"~"accountant|consulting|company|financial_advisor|insurance"]'] },
  { motifs: /recouvrement|inclusion financiere|credit immobilier/, selecteurs: ['nwr["office"~"financial|financial_advisor|company"]'] },
  { motifs: /arret|tournee|maintenance|nettoyage|facility|securite privee|interim/, selecteurs: ['nwr["office"~"company|cleaning|security|employment_agency"]', 'nwr["shop"~"cleaning|company"]'] },
  { motifs: /salle de sport|fitness|equipements et evenements sportifs/, selecteurs: ['nwr["leisure"~"fitness_centre|sports_centre|stadium|pitch|sports_hall"]'] },
  { motifs: /vitivinicole|vignoble|vinicole/, selecteurs: ['nwr["landuse"="vineyard"]', 'nwr["craft"="winery"]'] },
]);

function selecteursLexique({ secteur = null, activite = null, famille = null, type = null } = {}) {
  const texte = normaliserTexte([activite, secteur, famille, type].filter(Boolean).join(' '));
  if (!texte) return { selecteurs: [], categories: [] };
  const selecteurs = [];
  const vus = new Set();
  for (const regle of LEXIQUE_OSM) {
    if (!regle.motifs.test(texte)) continue;
    for (const selecteur of regle.selecteurs) {
      if (vus.has(selecteur)) continue;
      vus.add(selecteur);
      selecteurs.push(selecteur);
    }
  }
  const categories = selecteurs.map(categorieDepuisSelecteur).filter(Boolean);
  return { selecteurs: selecteurs.slice(0, 10), categories };
}

function selecteursDepuisTaginfo(data) {
  const lignes = Array.isArray(data) ? data : [];
  const candidats = [];
  for (const entry of lignes) {
    const key = String(entry?.key || '').trim();
    const value = String(entry?.value ?? '').trim();
    if (!key || !value || value === '*' || CLES_TAGS_IGNOREES.has(key)) continue;
    if (!/^[A-Za-z0-9_]+$/.test(key) || key.includes(':') && /^addr:/.test(key)) continue;
    if (!/^[A-Za-z0-9_ .'/-]+$/.test(value)) continue;
    if (key === 'type' || key === 'route' || key === 'boundary') continue;
    const poids = (Number(entry?.count_nodes) || 0) + (Number(entry?.count_ways) || 0)
      + (Number(entry?.count_relations) || 0) + (Number(entry?.total) || 0);
    candidats.push({ key, value, poids });
  }
  candidats.sort((a, b) => b.poids - a.poids || a.key.localeCompare(b.key) || a.value.localeCompare(b.value));
  const uniques = [];
  const vus = new Set();
  for (const candidat of candidats) {
    const signature = `${candidat.key}=${candidat.value}`;
    if (vus.has(signature)) continue;
    vus.add(signature);
    uniques.push(candidat);
    if (uniques.length >= 6) break;
  }
  return {
    categories: uniques.map(({ key, value }) => ({ key, value })),
    selecteurs: uniques.map(({ key, value }) => `nwr["${echapperValeurOverpass(key)}"="${echapperValeurOverpass(value)}"]`),
  };
}

/**
 * Découvre dynamiquement les tags OSM d'une classe d'objets à partir du
 * secteur/activité du cas (Taginfo par mot-clé, sans table de catégories par
 * secteur). Si Taginfo est indisponible ou vide, repli sur les POI génériques.
 */
export async function decouvrirCategoriesOsm({ secteur = null, activite = null, famille = null, type = null } = {}, options = {}) {
  const libelle = String(activite || secteur || famille || type || '').trim();
  if (!libelle) {
    return {
      ok: false,
      source: 'repli',
      selecteurs: SELECTEURS_POI_GENERIQUES.slice(),
      categories: [],
      raison: 'Libellé de secteur/activité absent : repli sur les POI génériques OpenStreetMap',
    };
  }
  const cle = `taginfo:${libelle.toLowerCase()}`;
  const cached = cacheLire(cle, options);
  if (cached) return cached;
  const interroger = async (mot) => requeteJson(
    `${TAGINFO_SEARCH_ENDPOINT}?query=${encodeURIComponent(mot)}&rp=12`,
    options,
    { timeoutMs: 8000 },
  );
  let res = await interroger(libelle);
  let data = res.ok && Array.isArray(res.data?.data) ? res.data.data : [];
  if (!data.length) {
    const jetons = libelle.split(/[^A-Za-zÀ-ÿ0-9]+/).map((mot) => mot.trim()).filter((mot) => mot.length >= 4).slice(0, 2);
    let bytes = res.bytes;
    let latencyMs = res.latencyMs;
    let status = res.status;
    for (const jeton of jetons) {
      const autre = await interroger(jeton);
      bytes += Number(autre.bytes || 0);
      latencyMs += Number(autre.latencyMs || 0);
      status = autre.status ?? status;
      if (autre.ok && Array.isArray(autre.data?.data)) data = data.concat(autre.data.data);
    }
    res = { ...res, bytes, latencyMs, status };
  }
  const taginfo = selecteursDepuisTaginfo(data);
  const lexique = selecteursLexique({ secteur, activite, famille, type });
  const categoriesTaginfo = taginfo.selecteurs.map(categorieDepuisSelecteur).filter(Boolean);
  const taginfoPertinent = taginfo.selecteurs.length > 0
    && (!lexique.selecteurs.length || taginfo.selecteurs.some((selecteur) => lexique.selecteurs.includes(selecteur)));
  let resultat;
  if (taginfo.selecteurs.length && taginfoPertinent) {
    resultat = {
      ok: true,
      source: 'taginfo',
      libelle,
      selecteurs: taginfo.selecteurs,
      categories: categoriesTaginfo,
      endpoint: `${TAGINFO_SEARCH_ENDPOINT}?query=${encodeURIComponent(libelle)}`,
      bytes: Number(res.bytes || 0),
      latencyMs: Number(res.latencyMs || 0),
      responseStatus: res.status ?? null,
    };
  } else if (lexique.selecteurs.length) {
    resultat = {
      ok: true,
      source: 'lexique',
      libelle,
      selecteurs: lexique.selecteurs,
      categories: lexique.categories,
      endpoint: `${TAGINFO_SEARCH_ENDPOINT}?query=${encodeURIComponent(libelle)}`,
      bytes: Number(res.bytes || 0),
      latencyMs: Number(res.latencyMs || 0),
      responseStatus: res.status ?? null,
      ...(taginfo.selecteurs.length ? { raison: 'Tags Taginfo sans recoupement avec le thésaurus du secteur ; thésaurus lexical retenu.' } : {}),
    };
  } else {
    resultat = {
      ok: false,
      source: 'repli',
      libelle,
      selecteurs: SELECTEURS_POI_GENERIQUES.slice(),
      categories: [],
      endpoint: `${TAGINFO_SEARCH_ENDPOINT}?query=${encodeURIComponent(libelle)}`,
      bytes: Number(res.bytes || 0),
      latencyMs: Number(res.latencyMs || 0),
      responseStatus: res.status ?? null,
      raison: res.ok ? 'Aucun tag OSM trouvé par Taginfo pour ce libellé' : `Taginfo indisponible (${res.error || `HTTP ${res.status ?? '?'}`})`,
    };
  }
  cacheEcrire(cle, resultat, options, 24 * 60 * 60 * 1000);
  return resultat;
}

function construireRequeteOsmMonde({ bbox, besoinComptes, besoinObjetsEntreprises, besoinObjetsBan, selecteurs, equivalents }) {
  const box = echapperOverpass(bbox);
  const parts = ['[out:json][timeout:45];'];
  const countLabels = [];
  if (besoinComptes) {
    parts.push(`(nwr["shop"](${box});nwr["office"](${box});nwr["craft"](${box});`);
    parts.push(`nwr["amenity"~"restaurant|cafe|bar|fast_food|bank|pharmacy|hospital|clinic|school|college|university|fuel|marketplace|library|cinema|theatre|doctors|dentist|veterinary"](${box});`);
    parts.push(`nwr["tourism"~"hotel|guest_house|hostel|motel|museum"](${box}););`);
    parts.push('out count;');
    parts.push(`nwr["addr:housenumber"](${box});`);
    parts.push('out count;');
    parts.push(`way["highway"](${box});`);
    parts.push('out count;');
    countLabels.push('affaires', 'adresses', 'routes');
  }
  for (const layer of equivalents) {
    const selecteursEquivalent = EQUIVALENTS_MONDE[layer]?.selecteurs || [];
    if (!selecteursEquivalent.length) continue;
    parts.push(`(${selecteursEquivalent.map((s) => `${s}(${box});`).join('')});`);
    parts.push('out count;');
    countLabels.push(`eq:${layer}`);
  }
  const selecteursObjets = [];
  if (besoinObjetsEntreprises) selecteursObjets.push(...selecteurs);
  if (besoinObjetsBan) selecteursObjets.push('nwr["addr:housenumber"]');
  if (selecteursObjets.length) {
    const uniques = [...new Set(selecteursObjets)];
    parts.push(`(${uniques.map((s) => `${s}(${box});`).join('')});`);
    parts.push('out center 300;');
  }
  return { query: parts.join('\n'), countLabels };
}

const CLES_POI = Object.freeze(['shop', 'amenity', 'office', 'craft', 'tourism', 'leisure', 'healthcare', 'industrial', 'man_made', 'landuse']);

function tagsReduits(tags = {}) {
  const out = {};
  for (const key of ['name', 'shop', 'amenity', 'office', 'craft', 'tourism', 'leisure', 'healthcare', 'industrial', 'man_made', 'landuse', 'building', 'construction', 'addr:housenumber', 'addr:street', 'addr:city']) {
    if (tags[key] != null) out[key] = String(tags[key]);
  }
  return out;
}

function tagCorrespond(tags, categorie) {
  if (!categorie || !(categorie.key in tags)) return false;
  if (Array.isArray(categorie.values) && categorie.values.length) {
    return categorie.values.includes(String(tags[categorie.key]));
  }
  if (categorie.value != null) return String(tags[categorie.key]) === categorie.value;
  return true;
}

function featuresDepuisElements(elements, { besoinObjetsEntreprises, besoinObjetsBan, categories = [] }) {
  const entreprises = [];
  const ban = [];
  for (const element of elements) {
    if (!element || element.type === 'count') continue;
    const lat = Number(element.type === 'node' ? element.lat : element.center?.lat);
    const lon = Number(element.type === 'node' ? element.lon : element.center?.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
    const tags = element.tags && typeof element.tags === 'object' ? element.tags : {};
    const identifiant = `osm:${element.type}:${element.id}`;
    const categorie = categories.find((c) => tagCorrespond(tags, c)) || null;
    const estPoi = Boolean(categorie) || CLES_POI.some((key) => tags[key] != null);
    if (besoinObjetsEntreprises && estPoi) {
      const nom = tags.name || tags.brand || (categorie ? `${categorie.key}=${tags[categorie.key] ?? categorie.value}` : `Objet OSM ${element.type} ${element.id}`);
      entreprises.push({
        id: `${identifiant}:etablissement`,
        title: nom,
        lat,
        lon,
        properties: {
          etablissements: 1,
          osm_type: element.type,
          osm_id: element.id,
          nom,
          categorie_osm: categorie ? `${categorie.key}=${tags[categorie.key] ?? categorie.value}` : null,
          tags_osm: tagsReduits(tags),
        },
      });
    }
    if (besoinObjetsBan && tags['addr:housenumber'] != null) {
      const rue = tags['addr:street'] ? ` ${tags['addr:street']}` : '';
      const nom = `${tags['addr:housenumber']}${rue}${tags['addr:city'] ? `, ${tags['addr:city']}` : ''}`.trim();
      ban.push({
        id: `${identifiant}:adresse`,
        title: nom,
        lat,
        lon,
        properties: {
          adresses: 1,
          osm_type: element.type,
          osm_id: element.id,
          nom,
          tags_osm: tagsReduits(tags),
        },
      });
    }
  }
  return { entreprises, ban };
}

function cellulesDistinctes(features, bbox, colonnes = 6, lignes = 6) {
  const [w, s, e, n] = bbox.map(Number);
  if (![w, s, e, n].every(Number.isFinite) || w >= e || s >= n) return 0;
  const dx = (e - w) / colonnes;
  const dy = (n - s) / lignes;
  const cellules = new Set();
  for (const feature of features) {
    const lat = Number(feature.lat);
    const lon = Number(feature.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const col = Math.min(colonnes - 1, Math.max(0, Math.floor((lon - w) / dx)));
    const row = Math.min(lignes - 1, Math.max(0, Math.floor((lat - s) / dy)));
    cellules.add(`${row}:${col}`);
  }
  return cellules.size;
}

async function objetsOsmGeneriques(bbox, options = {}) {
  const box = echapperOverpass(bbox);
  const query = [
    '[out:json][timeout:40];',
    `(${SELECTEURS_POI_GENERIQUES.map((s) => `${s}(${box});`).join('')});`,
    'out center 200;',
  ].join('\n');
  const res = await executerRequeteOverpass(query, bbox, options);
  if (!res.ok) return { ok: false, reason: res.reason, bytes: res.bytes, latencyMs: res.latencyMs, responseStatus: res.responseStatus, attempts: res.attempts };
  const elements = Array.isArray(res.data?.elements) ? res.data.elements.filter((e) => e?.type !== 'count') : [];
  const features = featuresDepuisElements(elements, {
    besoinObjetsEntreprises: true,
    besoinObjetsBan: false,
    categories: [],
  }).entreprises;
  return {
    ok: true,
    features,
    endpoint: res.endpoint,
    timestamp: res.data?.osm3s?.timestamp_osm_base || null,
    bytes: res.bytes,
    latencyMs: res.latencyMs,
    responseStatus: res.responseStatus,
    attempts: res.attempts,
  };
}

/**
 * Dernier repli pour les primitives de trajet : sommets réels de géométries
 * OSM linéaires (routes) dans la bbox, quand aucun commerce/adresse n'existe
 * (zones rurales ou centres administratifs sans POI). Aucun point inventé :
 * chaque point est une coordonnée réelle d'un way OSM.
 */
async function pointsOsmLineaires(bbox, options = {}) {
  const box = echapperOverpass(bbox);
  const query = [
    '[out:json][timeout:30];',
    `way["highway"](${box});`,
    'out geom;',
  ].join('\n');
  const res = await executerRequeteOverpass(query, bbox, options);
  if (!res.ok) return { ok: false, pointsReels: [], bytes: res.bytes, latencyMs: res.latencyMs, responseStatus: res.responseStatus, attempts: res.attempts };
  const [w, s, e, n] = bbox.map(Number);
  const pointsReels = [];
  const elements = Array.isArray(res.data?.elements) ? res.data.elements.filter((el) => el?.type === 'way' && Array.isArray(el.geometry)) : [];
  for (const element of elements) {
    if (pointsReels.length >= 12) break;
    const geometry = element.geometry
      .map((point) => ({ lon: Number(point?.lon), lat: Number(point?.lat) }))
      .filter((point) => Number.isFinite(point.lat) && Number.isFinite(point.lon)
        && point.lon >= w && point.lon <= e && point.lat >= s && point.lat <= n);
    if (geometry.length < 2) continue;
    const picks = [...new Set([
      0,
      Math.floor((geometry.length - 1) / 4),
      Math.floor((geometry.length - 1) / 2),
      Math.floor(((geometry.length - 1) * 3) / 4),
      geometry.length - 1,
    ])].filter((index) => index >= 0 && index < geometry.length);
    const nom = element.tags?.name || element.tags?.ref || `Route OSM ${element.id}`;
    for (const index of picks) {
      const point = geometry[index];
      pointsReels.push({
        id: `osm:way:${element.id}:pt${index}`,
        title: nom,
        lat: point.lat,
        lon: point.lon,
        properties: {
          points_osm: 1,
          osm_type: 'way',
          osm_id: element.id,
          nom,
          highway: element.tags?.highway || null,
        },
      });
      if (pointsReels.length >= 12) break;
    }
  }
  return {
    ok: pointsReels.length > 0,
    pointsReels,
    endpoint: res.endpoint,
    timestamp: res.data?.osm3s?.timestamp_osm_base || null,
    bytes: res.bytes,
    latencyMs: res.latencyMs,
    responseStatus: res.responseStatus,
    attempts: res.attempts,
  };
}

export const WIKIDATA_SPARQL_ENDPOINT = 'https://query.wikidata.org/sparql';
export const DATA_EUROPA_SEARCH_ENDPOINT = 'https://data.europa.eu/api/hub/search/search';
export const NOMINATIM_TERRITOIRE_ENDPOINT = 'https://nominatim.openstreetmap.org/search';
export const ARCGIS_HUB_SEARCH_ENDPOINT = 'https://hub.arcgis.com/api/search/v1/collections/all/items';
export const ARCGIS_ONLINE_SEARCH_ENDPOINT = 'https://www.arcgis.com/sharing/rest/search';
export const SOCRATA_DISCOVERY_ENDPOINT = 'https://api.us.socrata.com/api/catalog/v1';
export const OPENDATASOFT_CATALOG_ENDPOINT = 'https://data.opendatasoft.com/api/explore/v2.1/catalog/datasets';

const CACHE_OFFICIEL_TTL_MS = 6 * 60 * 60 * 1000;
const MOTS_CLES_OFFICIELS = Object.freeze({
  dvf: Object.freeze([
    'property price', 'property sales', 'ventes immobilieres', 'precios vivienda',
    'prezzo immobiliare', 'huizenprijzen', 'preco imobiliario', 'fastighetspriser',
    'eiendomssalg', 'boligpriser', 'immobilienpreise', 'vendas imobiliarias',
    'prezzi immobiliari', 'compravendite', 'property transactions', 'real estate transactions',
    'house prices', 'land transactions', 'sales register', 'property price register',
    'transactions immobilieres', 'mutations foncieres', 'actes de vente', 'prix immobilier',
    'ventas inmobiliarias', 'compraventa', 'woningverkopen', 'grundstueckspreise', 'kaufpreise',
  ]),
  cadastre: Object.freeze([
    'cadastre', 'cadastral parcels', 'parcels', 'parzellen', 'liegenschaften', 'parcel map', 'parcelas catastrales',
    'catastro', 'cadastro', 'cadastro predial', 'kadaster', 'grundstuecke',
    'parcelles cadastrales', 'matrikkel', 'fastighetskarta', 'land parcels', 'land registry',
    'registre foncier', 'plan cadastral', 'flurstuecke', 'percelen', 'tomtegrunnlag',
    'ewidencja gruntow', 'cadastral map', 'property boundaries', 'grundbuch',
  ]),
  permis: Object.freeze([
    'building permits', 'permis de construire', 'baugenehmigung', 'baubewilligung',
    'baugesuch', 'planning applications', 'building approvals', 'licencias de obra',
    'permisos de construccion', 'development applications', 'construction permits', 'building permit',
    'permisos de edificacion', 'licencias de edificacion', 'autorisation de construire',
    'autorisations de construire', 'demande de permis de construire', 'demandes de permis de construire',
    'permis d urbanisme', 'autorisation d urbanisme', 'autorisations urbanisme', 'baugesuche',
    'bauvorhaben', 'bauantrag', 'bouwvergunning', 'omgevingsvergunning', 'bygglov',
    'permesso di costruire', 'permessi di costruire', 'pratiche edilizie', 'titoli edilizi',
    'concessioni edilizie', 'concessione edilizia', 'licenza edilizia',
    'alvara de construcao', 'licenca de construcao', 'planning permits', 'development permits',
    'building approval', 'construction certificate', 'complying development certificate',
    'byggetillatelse', 'byggetilladelse', 'pozwolenie na budowe', 'bouwtoelating',
    'licencia de construccion', 'licencias urbanisticas', 'construction permit', 'development permit',
  ]),
});
const TITRES_OFFICIELS = Object.freeze({
  dvf: /(property\s+(price|prices|sales?|register|transaction)|house\s+prices?|residential\s+propert|real\s+estate\s+(price|sales?|transaction)|land\s+(sales|registry|transaction)|sales\s+register|immobili|inmueble|imobili|woning|vastgoed|fastighet|eiendom|bolig|grundstueck|kaufpreis|notar|mutat|mutac|transakc|transacc|transacci|compravend|compraventa|venta|venda|vente|prix|precio|prezz|preis|prijs|pris|pre[çc]o|sprzeda|kupn|prodaj)/i,
  cadastre: /(cadastr|catastr|katastr|kadastr|kataster|parcel|parcell|parcela|parzell|perceel|percelen|groundstueck|grundst|flurst|liegenschaft|grundbuch|fastighetskarta|matrikkel|matrikel|pozem|ewidencja|land registry|registre foncier|property boundaries|parcelario)/i,
  permis: /(building|construction|planning|development|permis|permess|pratiche edilizie|titoli edilizi|autorizz|licen[cs]|baugenehm|baubewill|baugesuch|bauvorhaben|bauantrag|bouwverg|omgevingsverg|bygglov|byggetill|pozwol|alvar|edificaci|concessi|urbanisme|urbanistic|autorisation|demande.*permis|complying development|construction certificate)/i,
});
const FILTRES_OFFICIELS = Object.freeze({
  dvf: /^(?![\s\S]*(?:charging|borne|bornes|electric vehicle|owner type|type de propriétaire|propriétaire|eigentümertyp))(?=[\s\S]*(?:(?:property|house|home|residential|real[- ]estate|land|immobilier|immobili[eè]re?|foncier|notarial|notaire|inmueble|vivienda|imobili|imóvel|woning|huis|bolig|fastighet|ejendom)[\s\S]{0,100}(?:price|prices|sales?|transactions?|ventes?|mutations?|register|registre|index|prix|prix?|precio|precios|preço|preços|prezzo|prezzi|preis|prijs|pris|compra|venda|vente)|(?:price|prices|prix|prix?|precio|precios|preço|preços|prezzo|prezzi|preis|prijs|pris|sales?|transactions?|ventes?|mutations?|compraventa)[\s\S]{0,100}(?:property|house|home|residential|real[- ]estate|immobilier|immobili[eè]re?|foncier|land|inmueble|vivienda|imobili|imóvel|woning|huis|bolig|fastighet|ejendom)|notarial|notaire|compraventa|kaufpreis))/i,
  cadastre: /^(?![\s\S]*(?:cadastre des risques|risk cadastre|cadastre des? risques?|risques? majeurs?|gefahrenkarte|hazard|inondation|flood|bruit|noise|pollu|radon|sismique|s[ée]isme|altlasten|belasteter standorte|sites? contamin|viticol|viticole|vignoble|vineyard|weinberg|weinbau|olivier?|olive|forestier|for[eê]t|forest|cadastre technique|sous-sol|ctss|sonde|chauffage|chaudi[èe]re|boiler|combustion|g[ée]othermie|geothermie|puits|forage|borehole|utilit|r[ée]seaux?|network|baumkataster|tree cadastre|catasto (?:cave|rifiuti|scarichi|impianti)|cadastre des (?:r[ée]seaux|installations|b[âa]timents|arbres)|historique|historisch|historical|archiv|archive|plan ancien|ancien cadastre|cadastre napol[ée]onien|napol[ée]onien|\b(?:1[5-8]\d\d|19[0-5]\d)\b|\bgrange\b|fac-simil|\bterrier\b|manuscrit|gravure|planche))(?=[\s\S]*(?:cadastr|parcels?|parcelles?|parzell|liegenschaft|grundbuch|land registry|registre foncier|catastro|cadastro|foncier|grundst[uü]ck|flurst[uü]ck|kadaster|kadastr|kataster|parcela|parcelle|percelen|matrikkel|fastighetskarta|ewidencja|property boundaries|parcel map|cadastral map))/i,
  permis: /^(?![\s\S]*(?:approval authority|planning boards?|municipalities and planning|zoning by-?law|official plan|planning scheme|planning policy|planning strategy|planning framework|planning committee|planning commission|planning department|planning guide|planning report|r[ée]gions? de la direction|r[ée]gions? des autorisations?|r[ée]gions? d.autoris|authority regions?|approval regions?|directorate regions?))(?=[\s\S]*(?:building permits?|construction permits?|planning permits?|development permits?|building approvals?|development applications?|planning applications?|construction certificates?|complying development|permis de construire|permis d'urbanisme|autorisations? de construire|autorisations? d'urbanisme|demandes? de permis|permisos? de construcci[oó]n|licen[cs]as? de (?:obra|construcci[oó]n|edificaci[oó]n|urban[ií]sticas?)|licen[cs]es? de construire|edificaci[oó]n|baugenehmigung|baubewilligung|baugesuch|baugesuche|bauvorhaben|bauantrag|bouwvergunning|omgevingsvergunning|permesso di costruire|permessi di costruire|pratiche edilizie|titoli edilizi|concessione edilizia|concessioni edilizie|bygglov|byggetillatelse|byggetilladelse|pozwolenie na budow[eę]|alvar[aá] de constru[cç][aã]o|bouwtoelating))/i,
});

function bboxValide(bbox) {
  if (!Array.isArray(bbox) || bbox.length !== 4) return false;
  const [w, s, e, n] = bbox.map(Number);
  return [w, s, e, n].every(Number.isFinite) && w < e && s < n;
}

function bboxEtendue(bbox, margeDeg = 0.25) {
  const [w, s, e, n] = bbox.map(Number);
  const cx = (w + e) / 2;
  const cy = (s + n) / 2;
  const demi = Math.max((e - w) / 2, (n - s) / 2, margeDeg);
  return [
    arrondir(Math.max(-180, cx - demi), 6),
    arrondir(Math.max(-90, cy - demi), 6),
    arrondir(Math.min(180, cx + demi), 6),
    arrondir(Math.min(90, cy + demi), 6),
  ];
}

function texteLocalise(value) {
  if (value == null) return '';
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  if (Array.isArray(value)) return value.map(texteLocalise).filter(Boolean).join(' ');
  if (typeof value === 'object') return Object.values(value).map(texteLocalise).filter(Boolean).join(' ');
  return '';
}

/** Portails open data officiels découverts via Wikidata (P8402) par code pays : zéro table pays. */
export async function decouvrirPortailsOfficiels(origine, options = {}) {
  const code = String(origine?.paysCode || origine?.iso3 || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{2,3}$/.test(code)) return { ok: false, portails: [], reason: 'code pays absent ou invalide' };
  const key = `off:portails:${code}:${normaliserTexte(origine?.region || '')}`;
  const cached = cacheLire(key, options);
  if (cached) return cached;
  const prop = code.length === 2 ? 'P297' : 'P298';
  const sparql = `SELECT ?portail ?portailLabel ?url WHERE { ?country wdt:${prop} "${code}" . ?country wdt:P8402 ?portail . OPTIONAL { ?portail wdt:P856 ?url . } SERVICE wikibase:label { bd:serviceParam wikibase:language "en,fr". } }`;
  const endpoint = `${WIKIDATA_SPARQL_ENDPOINT}?format=json&query=${encodeURIComponent(sparql)}`;
  const res = await requeteJson(endpoint, options, { timeoutMs: options.officielTimeoutMs || 8000 });
  const portails = [];
  const vus = new Set();
  if (res.ok && Array.isArray(res.data?.results?.bindings)) {
    for (const row of res.data.results.bindings) {
      const url = String(row?.url?.value || '').trim();
      if (!/^https?:\/\//i.test(url)) continue;
      let host = '';
      try { host = new URL(url).host.toLowerCase(); } catch { continue; }
      if (!host || vus.has(host)) continue;
      vus.add(host);
      portails.push({
        nom: String(row?.portailLabel?.value || host),
        url,
        host,
        type: 'portail',
        origine: 'Wikidata P8402 (open data portal), site officiel P856',
      });
    }
  }
  let territoireRegion = null;
  if (origine?.region) {
    const portailsRegion = Array.isArray(origine.wikidataPortails) && origine.wikidataPortails.length
      ? origine.wikidataPortails
      : (territoireRegion = await resoudreTerritoireWikidata({
        region: origine.region,
        paysLabel: origine.pays,
        paysCode: origine.paysCode,
        iso3: origine.iso3,
      }, options).catch(() => null))?.portails || [];
    for (const portailRegion of portailsRegion) {
      const url = String(portailRegion?.url || '').trim();
      if (!/^https?:\/\//i.test(url)) continue;
      let host = '';
      try { host = new URL(url).host.toLowerCase(); } catch { continue; }
      if (!host || vus.has(host)) continue;
      vus.add(host);
      const nomParent = portailRegion?.territoireParent ? ` (${portailRegion.territoireParent})` : '';
      portails.push({
        nom: `${String(portailRegion?.nom || host)}${nomParent}`,
        url,
        host,
        type: 'portail',
        niveau: portailRegion?.niveau || 'entite',
        origine: portailRegion?.niveau === 'parent'
          ? 'Wikidata P8402 (portail du territoire parent), site officiel P856'
          : 'Wikidata P8402 (portail régional), site officiel P856',
      });
    }
    // Portails P8402 des sous-régions administratives directes (P131) : un
    // territoire régional agrège ainsi les portails locaux officiels sans table pays.
    const regionId = origine.wikidataId || territoireRegion?.id || null;
    if (regionId && /^Q\d+$/.test(String(regionId))) {
      const sparqlSousRegions = `SELECT DISTINCT ?portail ?portailLabel ?url WHERE { ?sub wdt:P131 wd:${regionId} . ?sub wdt:P8402 ?portail . ?portail wdt:P856 ?url . SERVICE wikibase:label { bd:serviceParam wikibase:language "en,fr". } } LIMIT 12`;
      const resSousRegions = await requeteJson(`${WIKIDATA_SPARQL_ENDPOINT}?format=json&query=${encodeURIComponent(sparqlSousRegions)}`, options, { timeoutMs: options.officielTimeoutMs || 8000 });
      if (resSousRegions.ok && Array.isArray(resSousRegions.data?.results?.bindings)) {
        for (const row of resSousRegions.data.results.bindings) {
          const url = String(row?.url?.value || '').trim();
          if (!/^https?:\/\//i.test(url)) continue;
          let host = '';
          try { host = new URL(url).host.toLowerCase(); } catch { continue; }
          if (!host || vus.has(host)) continue;
          vus.add(host);
          portails.push({
            nom: String(row?.portailLabel?.value || host),
            url,
            host,
            type: 'portail',
            niveau: 'sous-region',
            origine: 'Wikidata P8402 (sous-région), site officiel P856',
          });
        }
      }
    }
  }
  if (code.length === 2) {
    portails.push({
      nom: 'data.europa.eu — hub DCAT européen',
      url: 'https://data.europa.eu/',
      host: 'data.europa.eu',
      type: 'dcat',
      origine: 'Catalogue DCAT de data.europa.eu',
    });
  }
  const resultat = {
    ok: portails.length > 0,
    portails,
    endpoint: WIKIDATA_SPARQL_ENDPOINT,
    source: 'Wikidata — portails open data officiels (P8402)',
    license: 'CC0 1.0 (Wikidata)',
    bytes: Number(res.bytes || 0),
    latencyMs: Number(res.latencyMs || 0),
    responseStatus: res.status ?? res.responseStatus ?? null,
    ...(res.ok ? {} : { reason: res.error || `Wikidata HTTP ${res.status ?? '?'}` }),
  };
  cacheEcrire(key, resultat, options, CACHE_OFFICIEL_TTL_MS);
  return resultat;
}

async function detecterCkan(portail, options = {}) {
  if (!portail?.url) return null;
  let origin;
  try { origin = new URL(portail.url).origin; } catch { return null; }
  const key = `off:ckan:${origin}`;
  const cached = cacheLire(key, options);
  if (cached) return cached;
  const bases = [...new Set([
    `${origin}/api/3/action`,
    `${origin}/data/api/3/action`,
    `${origin}/opendata/api/3/action`,
    `${origin}/api/3`,
  ])];
  let resultatTrouve = null;
  for (const base of bases) {
    const res = await requeteJson(`${base}/package_search?q=cadastre&rows=1`, options, { timeoutMs: 5000 });
    if (res.ok && res.data?.success === true && res.data?.result) {
      resultatTrouve = { base, portail, bytes: Number(res.bytes || 0), latencyMs: Number(res.latencyMs || 0) };
      break;
    }
  }
  // Portail vitrine (ex. www.data.<territoire>) dont l'API CKAN vit sur un
  // sous-domaine générique « discover. » ou « catalogue. » (zéro table pays).
  if (!resultatTrouve) {
    let host = '';
    try { host = new URL(portail.url).host.toLowerCase(); } catch { host = ''; }
    if (host) {
      const sansWww = host.replace(/^www\d*\./i, '');
      const prefixes = ['discover', 'catalogue', 'data', 'opendata'];
      const candidats = [...new Set(prefixes.map((prefix) => `https://${prefix}.${sansWww}/api/3/action`))];
      const reponses = await Promise.all(candidats.map((base) =>
        requeteJson(`${base}/package_search?q=cadastre&rows=1`, options, { timeoutMs: 2500 })));
      const index = reponses.findIndex((res) => res.ok && res.data?.success === true && res.data?.result);
      if (index >= 0) {
        const res = reponses[index];
        resultatTrouve = { base: candidats[index], portail, bytes: Number(res.bytes || 0), latencyMs: Number(res.latencyMs || 0) };
      }
    }
  }
  if (resultatTrouve) {
    cacheEcrire(key, resultatTrouve, options, CACHE_OFFICIEL_TTL_MS);
    return resultatTrouve;
  }
  cacheEcrire(key, { none: true }, options, 30 * 60 * 1000);
  return null;
}

async function detecterOds(portail, options = {}) {
  if (!portail?.url) return null;
  let origin;
  try { origin = new URL(portail.url).origin; } catch { return null; }
  const key = `off:odsdetect:${origin}`;
  const cached = cacheLire(key, options);
  if (cached) return cached;
  const base = `${origin}/api/explore/v2.1/catalog/datasets`;
  const res = await requeteJson(`${base}?limit=1`, options, { timeoutMs: 2000 });
  if (res.ok && Array.isArray(res.data?.results)) {
    const resultat = { base, host: new URL(origin).host.toLowerCase(), portail, bytes: Number(res.bytes || 0), latencyMs: Number(res.latencyMs || 0) };
    cacheEcrire(key, resultat, options, CACHE_OFFICIEL_TTL_MS);
    return resultat;
  }
  cacheEcrire(key, { none: true }, options, 30 * 60 * 1000);
  return null;
}

async function requeteTexte(url, options = {}, extra = {}) {
  const fetchImpl = options.fetchImpl || ((...args) => fetch(...args));
  try {
    const res = await fetchImpl(url, {
      method: 'GET',
      headers: { 'User-Agent': USER_AGENT_GEOCODAGE, Accept: 'application/xml,text/xml,text/plain,*/*', ...(extra.headers || {}) },
      signal: AbortSignal.timeout(extra.timeoutMs ?? options.timeoutMs ?? 6000),
    });
    const text = await res.text();
    return { ok: res.ok, status: res.status, text };
  } catch (error) {
    return { ok: false, status: null, error: error?.message || 'fetch failed', text: '' };
  }
}

async function extraitTexte(url, options = {}, maxBytes = 1500000, timeoutMs = 6000) {
  const fetchImpl = options.fetchImpl || ((...args) => fetch(...args));
  try {
    const res = await fetchImpl(url, {
      method: 'GET',
      headers: { 'User-Agent': USER_AGENT_GEOCODAGE, Accept: 'text/csv,application/json,text/plain,*/*' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res?.ok) return { ok: false, status: res?.status ?? null, text: '' };
    const reader = res.body && typeof res.body.getReader === 'function' ? res.body.getReader() : null;
    if (!reader) {
      const texte = await res.text();
      return { ok: true, status: res.status, text: String(texte || '').slice(0, maxBytes) };
    }
    const decoder = new TextDecoder();
    let texte = '';
    let bytes = 0;
    while (bytes < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value?.byteLength || 0;
      texte += decoder.decode(value, { stream: true });
    }
    try { await reader.cancel(); } catch { /* flux déjà fermé */ }
    return { ok: true, status: res.status, text: texte.slice(0, maxBytes) };
  } catch (error) {
    return { ok: false, status: null, error: error?.message || 'fetch failed', text: '' };
  }
}

function decouperLigneCsv(ligne, delim) {
  const cellules = [];
  let courant = '';
  let guillemet = false;
  for (let i = 0; i < ligne.length; i += 1) {
    const ch = ligne[i];
    if (ch === '"') {
      if (guillemet && ligne[i + 1] === '"') { courant += '"'; i += 1; } else guillemet = !guillemet;
    } else if (ch === delim && !guillemet) {
      cellules.push(courant); courant = '';
    } else courant += ch;
  }
  cellules.push(courant);
  return cellules.map((c) => c.trim());
}

function compterCsvDansBbox(texte, bbox) {
  if (!bboxValide(bbox) || !texte) return null;
  const lignes = String(texte).split(/\r?\n/).filter((l) => l.trim());
  if (lignes.length < 2) return null;
  const delim = (lignes[0].match(/;/g) || []).length > (lignes[0].match(/,/g) || []).length ? ';'
    : (lignes[0].includes('\t') ? '\t' : ',');
  const entetes = decouperLigneCsv(lignes[0], delim).map((h) => h.replace(/^"|"$/g, ''));
  const norm = entetes.map((h) => normaliserTexte(h).replace(/[^a-z0-9]+/g, '_'));
  let iLat = norm.findIndex((h) => /^(lat|latitude|y|latitud|latitude_wgs84|lat_wgs84|coord_lat|y_wgs84)$/.test(h));
  if (iLat < 0) iLat = norm.findIndex((h) => /(^|_)lat($|_)/.test(h) && !/plat|flat|plate/.test(h));
  let iLon = norm.findIndex((h) => /^(lon|lng|longitude|x|longitud|longitude_wgs84|lon_wgs84|coord_lon|x_wgs84)$/.test(h));
  if (iLon < 0) iLon = norm.findIndex((h) => /(^|_)(lon|lng)($|_)/.test(h));
  if (iLat < 0 || iLon < 0 || iLat === iLon) return null;
  const [w, s, e, n] = bbox.map(Number);
  let count = 0;
  let lignesLues = 0;
  for (let i = 1; i < lignes.length && lignesLues < 60000; i += 1, lignesLues += 1) {
    const cols = decouperLigneCsv(lignes[i], delim);
    if (cols.length <= Math.max(iLat, iLon)) continue;
    const lat = Number(String(cols[iLat]).replace(',', '.'));
    const lon = Number(String(cols[iLon]).replace(',', '.'));
    if (Number.isFinite(lat) && Number.isFinite(lon) && lat >= s && lat <= n && lon >= w && lon <= e) count += 1;
  }
  return count;
}

function compterJsonTabulaireBbox(data, bbox) {
  if (!bboxValide(bbox) || data == null || typeof data !== 'object') return null;
  const [w, s, e, n] = bbox.map(Number);
  const lignes = Array.isArray(data) ? data
    : (Array.isArray(data.records) ? data.records
      : (Array.isArray(data.results) ? data.results
        : (Array.isArray(data.data) ? data.data : null)));
  if (!lignes || !lignes.length || typeof lignes[0] !== 'object' || lignes[0] === null) return null;
  const cles = Object.keys(lignes[0]);
  const latKey = cles.find((k) => /^(lat|latitude|y|latitud|latitude_wgs84|lat_wgs84)$/i.test(k))
    || cles.find((k) => /lat/i.test(k) && !/plat|flat|plate/i.test(k));
  const lonKey = cles.find((k) => /^(lon|lng|longitude|x|longitud|longitude_wgs84|lon_wgs84)$/i.test(k))
    || cles.find((k) => /lon|lng/i.test(k));
  if (!latKey || !lonKey || latKey === lonKey) return null;
  let count = 0;
  for (const ligne of lignes.slice(0, 100000)) {
    const lat = Number(ligne?.[latKey]);
    const lon = Number(ligne?.[lonKey]);
    if (Number.isFinite(lat) && Number.isFinite(lon) && lat >= s && lat <= n && lon >= w && lon <= e) count += 1;
  }
  return count;
}

async function compterFichierTabulaire(url, format, bbox, options = {}) {
  const cible = String(url || '');
  if (!/^https?:\/\//i.test(cible) || /\.zip(?:$|[?#])/i.test(cible)) return null;
  const formatNorm = normaliserTexte(format);
  const estCsv = /csv|tsv|text\/csv|text\/tab/.test(formatNorm) || /\.(csv|tsv)(?:$|[?#])/i.test(cible);
  const estJson = /\bjson\b/.test(formatNorm) || /\.json(?:$|[?#])/i.test(cible);
  if (!estCsv && !estJson) return null;
  const extrait = await extraitTexte(cible, options, estCsv ? 1800000 : 1500000, 6000);
  if (!extrait.ok || !extrait.text) return null;
  let count = null;
  if (estCsv) count = compterCsvDansBbox(extrait.text, bbox);
  if (count == null && estJson) {
    let data = null;
    try { data = JSON.parse(extrait.text); } catch { data = null; }
    if (data) count = compterGeoJsonDansBbox(data, bbox);
    if (count == null && data) count = compterJsonTabulaireBbox(data, bbox);
  }
  if (count == null) return null;
  return { count, portee: 'bbox du territoire résolu', method: estCsv ? 'csv_lignes_bbox' : 'json_lignes_bbox' };
}

async function compterDatastoreCkan(base, resource, dataset, contexte, bbox, options = {}) {
  if (!resource?.id) return null;
      const res = await requeteJson(`${base}/datastore_search?id=${encodeURIComponent(resource.id)}&limit=1`, options, { timeoutMs: 3500 });
  if (!res.ok || res.data?.success !== true || !res.data?.result) return null;
  const result = res.data.result;
  const total = Number(result.total);
  if (!Number.isFinite(total) || total <= 0) return null;
  const fields = (Array.isArray(result.fields) ? result.fields : [])
    .map((field) => String(field?.id || field?.name || '')).filter(Boolean);
  let count = null;
  let portee = null;
  let method = null;
  if (bboxValide(bbox)) {
    const [w, s, e, n] = bbox.map(Number);
    const latKey = fields.find((f) => /^(lat|latitude|y|latitud|coord_lat|lat_wgs84|latitude_wgs84)$/i.test(f))
      || fields.find((f) => /lat/i.test(f));
    const lonKey = fields.find((f) => /^(lon|lng|longitude|x|longitud|coord_lon|lon_wgs84|longitude_wgs84)$/i.test(f))
      || fields.find((f) => /lon|lng/i.test(f));
    if (latKey && lonKey) {
      const sql = `SELECT count(*) AS total FROM "${String(resource.id).replace(/"/g, '""')}" WHERE "${latKey.replace(/"/g, '""')}" BETWEEN ${s} AND ${n} AND "${lonKey.replace(/"/g, '""')}" BETWEEN ${w} AND ${e}`;
      const sqlRes = await requeteJson(`${base}/datastore_search_sql?sql=${encodeURIComponent(sql)}`, options, { timeoutMs: 4000 });
      const records = sqlRes.data?.result?.records;
      const rec = Array.isArray(records) && records.length ? records[0] : null;
      const c = Number(rec?.total ?? rec?.count ?? rec?.COUNT);
      if (Number.isFinite(c) && c >= 0) {
        count = c;
        portee = 'bbox du territoire résolu';
        method = 'ckan_datastore_sql';
      }
    }
    if (count == null) {
      const lieu = [contexte?.region, contexte?.ville, contexte?.label].filter(Boolean);
      const champsLieu = fields.filter((f) => /(region|province|territoire|territory|commune|municip|city|ville|departement|state|county)/i.test(f));
      for (const champ of champsLieu) {
        for (const valeur of lieu) {
          const filtres = encodeURIComponent(JSON.stringify({ [champ]: valeur }));
          const filtreRes = await requeteJson(`${base}/datastore_search?id=${encodeURIComponent(resource.id)}&limit=1&filters=${filtres}`, options, { timeoutMs: 4500 });
          const c = Number(filtreRes.data?.result?.total);
          if (filtreRes.ok && filtreRes.data?.success === true && Number.isFinite(c) && c > 0) {
            count = c;
            portee = `filtre officiel ${champ}=${valeur} (territoire résolu)`;
            method = 'ckan_datastore_filtre';
            break;
          }
        }
        if (count != null) break;
      }
    }
  }
  if (count == null) {
    const titre = normaliserTexte(texteLocalise([dataset?.title, dataset?.name, dataset?.notes]));
    const lieu = [contexte?.region, contexte?.ville, contexte?.label].filter(Boolean).map(normaliserTexte);
    if (lieu.some((value) => value && titre.includes(value))) {
      count = total;
      portee = `jeu de données régional ciblant ${contexte?.region || contexte?.label}`;
      method = 'ckan_datastore_total_regional';
    }
  }
  if (count == null || count <= 0) return null;
  return {
    count,
    portee,
    method,
    endpoint: `${base}/datastore_search?id=${encodeURIComponent(resource.id)}`,
  };
}

function compterGeoJsonDansBbox(data, bbox) {
  if (!bboxValide(bbox)) return null;
  const [w, s, e, n] = bbox.map(Number);
  const features = Array.isArray(data?.features) ? data.features : (Array.isArray(data) ? data : null);
  if (!features) return null;
  const dansBbox = (coords) => {
    if (!Array.isArray(coords)) return false;
    if (typeof coords[0] === 'number' && typeof coords[1] === 'number') {
      return coords[0] >= w && coords[0] <= e && coords[1] >= s && coords[1] <= n;
    }
    return coords.some((child) => dansBbox(child));
  };
  let count = 0;
  for (const feature of features.slice(0, 200000)) {
    const geometry = feature?.geometry || feature;
    if (dansBbox(geometry?.coordinates ?? (geometry?.type === 'GeometryCollection' ? geometry.geometries : null))) count += 1;
  }
  return count;
}

async function compterArcGis(url, bbox, options = {}, hint = /./i) {
  if (!bboxValide(bbox)) return null;
  const target = String(url || '').split('?')[0].replace(/\/query\/?$/i, '').replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(target)) return null;
  const [w, s, e, n] = bbox.map(Number);
  const interroger = async (candidat) => {
    const params = new URLSearchParams({
      where: '1=1', geometry: `${w},${s},${e},${n}`, geometryType: 'esriGeometryEnvelope',
      inSR: '4326', spatialRel: 'esriSpatialRelIntersects', returnCountOnly: 'true', f: 'json',
    });
    const res = await requeteJson(`${candidat}/query?${params.toString()}`, options, { timeoutMs: 3000 });
    const count = Number(res.data?.count);
    return res.ok && Number.isFinite(count) && count >= 0 ? count : null;
  };
  if (/\/\d+$/.test(target)) {
    const layerMeta = await requeteJson(`${target}?f=json`, options, { timeoutMs: 2500 });
    if (!layerMeta.ok || !layerMeta.data?.geometryType) return null;
    const count = await interroger(target);
    if (count == null || count <= 0) return null;
    return { count, portee: 'bbox du territoire résolu', method: 'arcgis_rest_query' };
  }
  const meta = await requeteJson(`${target}?f=json`, options, { timeoutMs: 3500 });
  if (!meta.ok) return null;
  const layers = Array.isArray(meta.data?.layers)
    ? meta.data.layers.filter((l) => l?.id != null && l?.type !== 'Table' && l?.type !== 'Raster Layer' && l?.type !== 'Group Layer')
    : [];
  const candidats = layers.length
    ? layers.slice().sort((a, b) => {
      const aLeaf = Array.isArray(a.subLayerIds) && a.subLayerIds.length ? 1 : 0;
      const bLeaf = Array.isArray(b.subLayerIds) && b.subLayerIds.length ? 1 : 0;
      const aMatch = hint.test(`${a.name || ''} ${a.id}`) ? 1 : 0;
      const bMatch = hint.test(`${b.name || ''} ${b.id}`) ? 1 : 0;
      return (aLeaf - bLeaf) || (bMatch - aMatch);
    }).map((l) => `${target}/${l.id}`)
    : [];
  if (!candidats.length) candidats.push(target);
  for (const candidat of candidats.slice(0, 6)) {
    const count = await interroger(candidat);
    if (count != null && count > 0) {
      return {
        count,
        portee: 'bbox du territoire résolu',
        method: 'arcgis_rest_query',
        endpoint: `${candidat}/query`,
      };
    }
  }
  return null;
}

async function compterWfs(url, bbox, options = {}, hint = /./i) {
  if (!bboxValide(bbox)) return null;
  let parsed;
  try { parsed = new URL(url); } catch { return null; }
  let typeName = parsed.searchParams.get('typeName') || parsed.searchParams.get('typeNames')
    || parsed.searchParams.get('typename') || parsed.searchParams.get('layers');
  if (!typeName) {
    const caps = new URL(parsed.toString());
    caps.search = '';
    caps.searchParams.set('service', 'WFS');
    caps.searchParams.set('request', 'GetCapabilities');
    const capsRes = await requeteTexte(caps.toString(), options, { timeoutMs: 6000 });
    const raw = capsRes.text || '';
    const featureTypes = [...raw.matchAll(/<(?:\w+:)?FeatureType\b[\s\S]*?<(?:\w+:)?Name>([^<]+)<\/(?:\w+:)?Name>/gi)]
      .map((m) => m[1].trim()).filter(Boolean);
    const noms = featureTypes.length
      ? featureTypes
      : [...raw.matchAll(/<Name>([^<]+)<\/Name>/gi)].map((m) => m[1].trim())
        .filter((name) => name && !/^(WFS|GetCapabilities|DescribeFeatureType|GetFeature|Transaction)$/i.test(name));
    typeName = noms.find((name) => hint.test(name)) || noms[0] || null;
  }
  if (!typeName) return null;
  const [w, s, e, n] = bbox.map(Number);
  const params = new URLSearchParams({
    service: 'WFS', version: '2.0.0', request: 'GetFeature', typeNames: typeName,
    resultType: 'hits', outputFormat: 'application/json', bbox: `${w},${s},${e},${n},EPSG:4326`,
  });
  const res = await requeteJson(`${parsed.origin}${parsed.pathname}?${params.toString()}`, options, { timeoutMs: 6000 });
  const raw = res.data;
  const count = Number(raw?.numberMatched ?? raw?.totalFeatures ?? raw?.numberReturned ?? raw?.features?.length);
  if (!res.ok || !Number.isFinite(count) || count < 0) return null;
  return { count, portee: 'bbox du territoire résolu', method: 'wfs_getfeature_hits', endpoint: `${parsed.origin}${parsed.pathname}?${params.toString()}` };
}

async function compterDistributionOfficielle({ url, format = '', baseCkan = null, resource = null, dataset = null, contexte, bbox, options = {}, hint = /./i }) {
  if (!url && !resource?.id) return null;
  const cible = String(url || '');
  const formatNorm = normaliserTexte(format);
  let resultat = null;
  try {
    if (baseCkan && resource?.id) {
      resultat = await compterDatastoreCkan(baseCkan, resource, dataset, contexte, bbox, options);
      if (resultat) return resultat;
    }
    if (/arcgis|esri|featureserver|mapserver/i.test(`${formatNorm} ${cible}`)) {
      resultat = await compterArcGis(cible, bbox, options, hint);
      if (resultat) return resultat;
    }
    if (/wfs/i.test(`${formatNorm} ${cible}`) || /[?&]service=wfs/i.test(cible)) {
      resultat = await compterWfs(cible, bbox, options, hint);
      if (resultat) return resultat;
    }
    if (/geojson|\bjson\b/i.test(formatNorm) || /\.(geojson|json)(?:$|[?#])/i.test(cible)) {
      if (/\.zip(?:$|[?#])/i.test(cible)) return null;
      if (!/wms|wfs|arcgis|csw|xml/i.test(formatNorm)) {
        const res = await requeteJson(cible, options, { timeoutMs: 6000 });
        if (res.ok) {
          const count = compterGeoJsonDansBbox(res.data, bbox);
          if (count != null) return { count, portee: 'bbox du territoire résolu', method: 'geojson_features_bbox' };
          const countTab = compterJsonTabulaireBbox(res.data, bbox);
          if (countTab != null) return { count: countTab, portee: 'bbox du territoire résolu', method: 'json_lignes_bbox' };
        }
      }
    }
    if (/csv|tsv|text\/csv|text\/tab/i.test(formatNorm) || /\.(csv|tsv)(?:$|[?#])/i.test(cible)) {
      resultat = await compterFichierTabulaire(cible, formatNorm || 'csv', bbox, options);
      if (resultat) return resultat;
    }
  } catch {
    return null;
  }
  return null;
}

async function chercherCkanOfficiel(layer, portail, ckanBase, contexte, bbox, options = {}) {
  const mots = MOTS_CLES_OFFICIELS[layer] || [];
  const filtre = FILTRES_OFFICIELS[layer];
  if (!mots.length || !filtre) return null;
  const cacheKey = `off:ckansearch:${new URL(ckanBase).host}:${layer}:${normaliserTexte(contexte.region || contexte.label || '')}`;
  let datasets = cacheLire(cacheKey, options);
  if (!datasets) {
    const region = contexte.region || contexte.label || '';
    const pays = contexte.pays || '';
    const alias = Array.isArray(contexte.alias) && contexte.alias.length ? contexte.alias : [region];
    const requetes = [...new Set([
      ...alias.slice(0, 2).map((a) => `${mots[0]} ${a}`.trim()),
      `${mots[1] || mots[0]} ${alias[1] || region}`.trim(),
      `${mots[0]} ${pays}`.trim(),
      ...mots.slice(0, 8),
    ].filter(Boolean))].slice(0, 12);
    const reponses = await Promise.all(requetes.map((q) =>
      requeteJson(`${ckanBase}/package_search?q=${encodeURIComponent(q)}&rows=25`, options, { timeoutMs: 5000 })));
    const parCle = new Map();
    for (const res of reponses) {
      const rows = res.ok && Array.isArray(res.data?.result?.results) ? res.data.result.results : [];
      for (const dataset of rows) {
        const cle = dataset?.id || dataset?.name || dataset?.title;
        if (cle && !parCle.has(cle)) parCle.set(cle, dataset);
      }
    }
    datasets = [...parCle.values()];
    cacheEcrire(cacheKey, datasets, options, CACHE_OFFICIEL_TTL_MS);
  }
  const lieu = normaliserTexte(contexte.region || contexte.label || '');
  const paysNorm = normaliserTexte(contexte.pays || '');
  const formatExploitable = /arcgis|esri|featureserver|mapserver|geojson|wfs|service=wfs|csv|tsv|json/i;
  const classes = datasets
    .map((dataset) => {
      const titre = texteLocalise(dataset?.title || dataset?.name || '');
      const texte = `${titre} ${dataset?.name || ''} ${texteLocalise(dataset?.notes)}`;
      if (!filtre.test(texte) || !TITRES_OFFICIELS[layer]?.test(titre) || /(?:^|[^a-z])(demo|démo|sample|test|mock|exemple|example|template|tutoriel|tutorial)(?:[^a-z]|$)/i.test(titre)) return null;
      const exploitable = (dataset?.resources || []).some((r) => r?.datastore_active || formatExploitable.test(`${r?.format || ''} ${r?.url || ''}`));
      const texteNorm = normaliserTexte(texte);
      const score = (lieu && texteNorm.includes(lieu) ? 6 : 0)
        + (paysNorm && texteNorm.includes(paysNorm) ? 2 : 0)
        + (exploitable ? 4 : 0)
        + ((dataset?.resources || []).some((r) => r?.datastore_active) ? 3 : 0)
        + ((dataset?.resources || []).some((r) => /arcgis|esri|featureserver|mapserver|wfs|geojson/i.test(`${r?.format || ''} ${r?.url || ''}`)) ? 3 : 0)
        + (/cadastr|parcel|permit|permis|registry|registre|sales|ventes|transaction|property|price|prix|cadastral|parcela/i.test(texte) ? 2 : 0);
      return { dataset, score };
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score)
    .slice(0, 10);
  let essais = 0;
  const deadline = Date.now() + Number(options.officielBudgetMs || 7000);
  for (const { dataset } of classes) {
    if (essais >= 9 || Date.now() > deadline) break;
    const resources = (dataset.resources || []).slice()
      .filter((r) => r?.datastore_active || formatExploitable.test(`${r?.format || ''} ${r?.url || ''}`))
      .sort((a, b) => {
        const rang = (r) => (r?.datastore_active ? 0 : 1)
          + (/arcgis|esri|featureserver|mapserver|wfs|geojson/i.test(`${r?.format || ''} ${r?.url || ''}`) ? 0 : 2)
          + (/\.zip(?:$|[?#])/i.test(`${r?.url || ''}`) ? 5 : 0);
        return rang(a) - rang(b);
      })
      .slice(0, 3);
    for (const resource of resources) {
      if (essais >= 9 || Date.now() > deadline) break;
      essais += 1;
      const format = resource?.format || resource?.mimetype || '';
      const url = resource?.url || resource?.access_url || '';
      const compteur = await compterDistributionOfficielle({
        url, format, baseCkan: ckanBase, resource, dataset, contexte, bbox, options, hint: filtre,
      });
      if (compteur && compteur.count > 0) {
        const titre = texteSansHtml(dataset?.title) || texteSansHtml(dataset?.name) || 'jeu de données officiel';
        const organisation = texteSansHtml(dataset?.organization?.title) || texteSansHtml(dataset?.organization?.name) || texteSansHtml(dataset?.publisher);
        const licence = texteSansHtml(dataset?.license_title) || texteSansHtml(dataset?.license_id) || texteSansHtml(resource?.license) || 'Licence non précisée';
        const datasetUrl = String((typeof dataset?.url === 'string' && dataset.url) || `${new URL(portail.url).origin}/dataset/${dataset?.name || ''}`);
        return {
          type: 'officielle',
          sourceNom: `Portail officiel ${portail.nom} (CKAN) — ${titre}`,
          sourceUrl: datasetUrl,
          datasetUrl,
          endpoint: compteur.endpoint || url,
          licence,
          origine: `Jeu de données officiel « ${titre} »${organisation ? ` publié par ${organisation}` : ''} sur ${portail.url} (source ${portail.origine || 'portail open data officiel'})`,
          portee: compteur.portee,
          method: compteur.method,
          count: compteur.count,
          dataset: { titre, organisation, portail: portail.nom, portailUrl: portail.url, licence, ressource: resource?.name || resource?.id || null },
        };
      }
    }
  }
  return null;
}

async function chercherDataEuropaOfficiel(layer, contexte, bbox, options = {}) {
  const iso2 = String(contexte.paysCode || '').trim().toLowerCase();
  const mots = MOTS_CLES_OFFICIELS[layer] || [];
  const filtre = FILTRES_OFFICIELS[layer];
  if (iso2.length !== 2 || !mots.length || !filtre) return null;
  const deadline = Date.now() + Number(options.officielBudgetMs || 10000);
  const alias = [contexte.region, ...(Array.isArray(contexte.alias) ? contexte.alias : [])]
    .filter((a, i, arr) => a && arr.indexOf(a) === i).slice(0, 2);
  const requetes = [...new Set([
    ...mots.slice(0, 10),
    ...alias.map((a) => `${mots[1] || mots[0]} ${a}`.trim()),
  ].filter(Boolean))].slice(0, 12);
  const parCle = new Map();
  for (const mot of requetes) {
    if (Date.now() > deadline - 5000) break;
    const cacheKey = `off:europa:${iso2}:${layer}:${normaliserTexte(mot)}`;
    let rows = cacheLire(cacheKey, options);
    if (!rows) {
      const facets = encodeURIComponent(JSON.stringify({ country: [iso2] }));
      const url = `${DATA_EUROPA_SEARCH_ENDPOINT}?q=${encodeURIComponent(mot)}&filters=dataset&facets=${facets}&limit=6`;
      const res = await requeteJson(url, options, { timeoutMs: 2500 });
      rows = res.ok && Array.isArray(res.data?.result?.results) ? res.data.result.results : [];
      cacheEcrire(cacheKey, rows, options, CACHE_OFFICIEL_TTL_MS);
    }
    for (const dataset of rows) {
      const cle = dataset?.page || texteLocalise(dataset?.identifier?.[0]) || texteLocalise(dataset?.title) || dataset?.id;
      if (cle && !parCle.has(cle)) parCle.set(cle, dataset);
    }
  }
  if (!parCle.size) return null;
  const arret = new Set(['commu', 'depar', 'provi', 'regio', 'terri', 'pays', 'etats', 'state', 'count', 'united', 'grand', 'canto']);
  const racinesPays = new Set(normaliserTexte(contexte.pays || '').split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 5).map((w) => w.slice(0, 5)));
  const racines = [...new Set(alias
    .flatMap((a) => normaliserTexte(a).split(/[^a-z0-9]+/))
    .filter((w) => w.length >= 5)
    .map((w) => w.slice(0, 5))
    .filter((r) => r.length === 5 && !arret.has(r) && !racinesPays.has(r)))];
  const classesParTitre = new Map();
  for (const dataset of parCle.values()) {
    const titreDataset = textePrefere(dataset?.title);
    const editeur = textePrefere(dataset?.publisher?.name) || textePrefere(dataset?.creator?.name) || '';
    const texte = `${titreDataset} ${texteLocalise(dataset?.description)} ${editeur}`;
    if (!filtre.test(texte) || !TITRES_OFFICIELS[layer]?.test(titreDataset) || /(?:^|[^a-z])(demo|démo|sample|test|mock|exemple|example|template|tutoriel|tutorial)(?:[^a-z]|$)/i.test(titreDataset)) continue;
    const texteNorm = normaliserTexte(`${texte} ${texteLocalise(dataset?.catalog?.title)}`);
    const titreEditeurNorm = normaliserTexte(`${titreDataset} ${editeur}`);
    let score = 0;
    for (const racine of racines) {
      if (titreEditeurNorm.includes(racine)) score += 12;
      else if (texteNorm.includes(racine)) score += 2;
    }
    if ((dataset?.distributions || []).length) score += 1;
    if ((dataset?.distributions || []).some((d) => /arcgis|esri|featureserver|mapserver|wfs/i.test(`${d?.format?.id || ''} ${d?.format?.label || ''} ${JSON.stringify(d?.access_url || '')}`))) score += 2;
    const cleTitre = normaliserTexte(`${titreDataset}|${editeur}`);
    const precedent = classesParTitre.get(cleTitre);
    if (!precedent || precedent.score < score) classesParTitre.set(cleTitre, { dataset, score, titreDataset, editeur });
  }
  const classes = [...classesParTitre.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, 6);
  for (const { dataset, titreDataset, editeur } of classes) {
    if (Date.now() > deadline) break;
    const distributions = Array.isArray(dataset.distributions) ? dataset.distributions : [];
    let essais = 0;
    const dejaVues = new Set();
    for (const dist of distributions.slice(0, 6)) {
      if (essais >= 3 || Date.now() > deadline) break;
      const urls = Array.isArray(dist.access_url) ? dist.access_url : [dist.access_url].filter(Boolean);
      const url = urls[0];
      if (!url || /\.zip(?:$|[?#])/i.test(url)) continue;
      const cleUrl = `${url}`.replace(/([?&])f=[^&]*/i, '$1').replace(/[?&]$/, '');
      if (dejaVues.has(cleUrl)) continue;
      dejaVues.add(cleUrl);
      const format = `${dist.format?.id || ''} ${dist.format?.label || ''} ${dist.media_type || ''}`;
      if (!/arcgis|esri|featureserver|mapserver|geojson|wfs|service=wfs|json|csv|tsv/i.test(`${format} ${url}`) || /wms/i.test(format)) continue;
      essais += 1;
      const compteur = await compterDistributionOfficielle({
        url, format, contexte, bbox, options, hint: filtre,
      });
      if (compteur && compteur.count > 0) {
        const titre = titreDataset.slice(0, 150) || 'jeu de données officiel';
        const catalogue = textePrefere(dataset.catalog?.title) || 'data.europa.eu';
        const licence = licenceLisible(textePrefere(dist.license?.label) || textePrefere(dist.license?.id) || textePrefere(dataset.license?.label)) || 'Licence non précisée';
        const datasetUrl = textePrefere(dataset.page) || textePrefere(dataset.identifier?.[0]) || url;
        const page = /^https?:\/\//i.test(datasetUrl) ? datasetUrl : (textePrefere(dataset.page) || url);
        return {
          type: 'officielle',
          sourceNom: `data.europa.eu — ${titre} (${catalogue})`,
          sourceUrl: page,
          datasetUrl: page,
          endpoint: url,
          licence,
          origine: `Jeu de données officiel « ${titre} »${editeur ? ` publié par ${editeur}` : ''} via le catalogue DCAT data.europa.eu (${textePrefere(dataset.country?.label) || contexte.pays || iso2})`,
          portee: compteur.portee,
          method: compteur.method,
          count: compteur.count,
          dataset: { titre, organisation: editeur, portail: 'data.europa.eu', portailUrl: 'https://data.europa.eu/', licence, ressource: textePrefere(dist.title) || null },
        };
      }
    }
  }
  return null;
}

function textePrefere(value) {
  if (typeof value === 'string') return value.trim();
  if (Array.isArray(value)) return value.map(textePrefere).find(Boolean) || '';
  if (value && typeof value === 'object') {
    for (const cle of ['fr', 'en', ...Object.keys(value)]) {
      const v = value[cle];
      if (typeof v === 'string' && v.trim()) return v.trim();
    }
  }
  return '';
}

function licenceLisible(value) {
  const texte = texteSansHtml(value).slice(0, 180);
  if (!texte) return '';
  const cc = texte.match(/creativecommons\.org\/licenses\/(by(?:-nc)?(?:-sa)?|cc0|zero)\/(\d(?:\.\d)?)/i);
  if (cc) {
    const code = cc[1].toLowerCase();
    if (code === 'cc0' || code === 'zero') return 'CC0 1.0';
    return `CC ${code.toUpperCase()} ${cc[2]}`.trim();
  }
  return texte;
}

function texteSansHtml(value) {
  return texteLocalise(value).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

async function aliasTerritoire(origine, contexte, options = {}) {
  const region = contexte?.region || origine?.region || '';
  const pays = contexte?.pays || origine?.pays || '';
  const base = String(region || contexte?.label || pays || '').trim();
  if (!base) return [];
  const key = `off:alias:${contexte?.paysCode || ''}:${normaliserTexte(region)}:${normaliserTexte(pays)}`;
  const cached = cacheLire(key, options);
  if (cached) return cached;
  const params = new URLSearchParams({
    format: 'jsonv2', limit: '2', namedetails: '1', 'accept-language': 'fr',
    q: [region, pays].filter(Boolean).join(', ') || contexte?.label || base,
  });
  if (contexte?.paysCode) params.set('countrycodes', String(contexte.paysCode).toLowerCase());
  const res = await requeteJson(`${NOMINATIM_TERRITOIRE_ENDPOINT}?${params.toString()}`, options, { timeoutMs: 4000 });
  const row = res.ok && Array.isArray(res.data) ? res.data[0] : null;
  const noms = new Set([region, base].filter(Boolean));
  if (row) {
    const details = row.namedetails || {};
    for (const cle of ['name', 'name:en', 'name:fr', 'name:es', 'name:de', 'name:nl', 'name:pt', 'name:it']) {
      if (details[cle]) noms.add(String(details[cle]).trim());
    }
    if (details.ref) noms.add(String(details.ref).trim());
    if (row.name) noms.add(String(row.name).trim());
    const premier = String(row.display_name || '').split(',')[0]?.trim();
    if (premier) noms.add(premier);
  }
  const resultat = [...noms].filter((n) => n && n.length > 1).slice(0, 8);
  cacheEcrire(key, resultat, options, CACHE_OFFICIEL_TTL_MS);
  return resultat;
}

function producteurSemblePublic(texte) {
  return /(\.gov(\.|$)|\.gouv\.|\.gob\.|\.govt\.|\.gc\.ca$|\.admin\.ch$|\.overheid\.nl$|\.gv\.at$|\.europa\.eu$|government|ministry|ministère|ministere|department|département|regional|district|provincial|federal|national|municipal|municipality|city of|county|state of|authority|agency|commission|board|office|institut|institute|catastro|cadastre|cadastral|registry|registre|registro|dirección|direzione|direção|gemeente|provincie|regione|comune|ayuntamiento|diputación|prefeitura|public|basisregistraties|kadaster|kadastraal|cadastro|cadastral|autorit|govern|minister|comunidad|comunitat|provinc|rijksoverheid|waterschap)/i.test(texte);
}

async function chercherArcGisHubOfficiel(layer, contexte, bbox, options = {}) {
  const mots = MOTS_CLES_OFFICIELS[layer] || [];
  const filtre = FILTRES_OFFICIELS[layer];
  if (!mots.length || !filtre || !bboxValide(bbox)) return null;
  const region = contexte.region || contexte.label || '';
  const pays = contexte.pays || '';
  const cacheKey = `off:arcgishub:${contexte.paysCode || ''}:${layer}:${normaliserTexte(region)}:${normaliserTexte(pays)}`;
  const cacheGenerique = `off:arcgishub:gen:${layer}`;
  let rows = cacheLire(cacheKey, options);
  if (!rows) {
    const alias = Array.isArray(contexte.alias) && contexte.alias.length ? contexte.alias : [region];
    const a0 = alias[0] || region;
    const a1 = alias[1] || a0;
    const requetesRegion = [...new Set([
      `${mots[0]} ${a0}`.trim(), `${mots[0]} ${a1}`.trim(),
      `${mots[2] || mots[0]} ${a0}`.trim(),
      `${mots[3] || mots[0]} ${a1}`.trim(),
    ].filter((q) => q.length > 3))].slice(0, 4);
    let rowsGen = cacheLire(cacheGenerique, options);
    const requetesGen = rowsGen ? [] : [...new Set(mots.slice(0, 5).filter((q) => q && q.length > 3))];
    const [repRegion, repGen] = await Promise.all([
      Promise.all(requetesRegion.map((q) => requeteJson(`${ARCGIS_HUB_SEARCH_ENDPOINT}?q=${encodeURIComponent(q)}&limit=12`, options, { timeoutMs: 4500 }))),
      Promise.all(requetesGen.map((q) => requeteJson(`${ARCGIS_HUB_SEARCH_ENDPOINT}?q=${encodeURIComponent(q)}&limit=12`, options, { timeoutMs: 4500 }))),
    ]);
    const parId = new Map();
    const ajouter = (reponses) => {
      for (const res of reponses) {
        const features = Array.isArray(res.data?.features) ? res.data.features : [];
        for (const feature of features) {
          const props = feature?.properties || feature || {};
          const id = props.id || feature?.id || `${props.title}|${props.url}`;
          if (id && !parId.has(id)) parId.set(id, props);
        }
      }
    };
    ajouter(repRegion);
    if (!rowsGen) {
      rowsGen = [];
      const parGen = new Map();
      for (const res of repGen) {
        const features = Array.isArray(res.data?.features) ? res.data.features : [];
        for (const feature of features) {
          const props = feature?.properties || feature || {};
          const id = props.id || feature?.id || `${props.title}|${props.url}`;
          if (id && !parGen.has(id)) parGen.set(id, props);
        }
      }
      rowsGen = [...parGen.values()];
      cacheEcrire(cacheGenerique, rowsGen, options, CACHE_OFFICIEL_TTL_MS);
    }
    for (const props of rowsGen) {
      const id = props.id || `${props.title}|${props.url}`;
      if (id && !parId.has(id)) parId.set(id, props);
    }
    rows = [...parId.values()];
    cacheEcrire(cacheKey, rows, options, CACHE_OFFICIEL_TTL_MS);
  }
  const deadline = Date.now() + Number(options.officielBudgetMs || 6000);
  const classes = rows.map((props) => {
    const type = String(props?.type || '');
    const url = String(props?.url || '');
    if (!/feature service|map service|feature layer/i.test(type) || !/^https?:\/\//i.test(url)) return null;
    const titre = texteSansHtml(props?.title);
    const texte = `${titre} ${texteSansHtml(props?.description)} ${texteLocalise(props?.source)} ${texteLocalise(props?.owner)}`;
    if (!filtre.test(texte) || !TITRES_OFFICIELS[layer]?.test(titre) || /(?:^|[^a-z])(demo|démo|sample|test|mock|exemple|example|template|tutoriel|tutorial)(?:[^a-z]|$)/i.test(titre)) return null;
    let host = '';
    try { host = new URL(url).host.toLowerCase(); } catch { return null; }
    const publicOk = producteurSemblePublic(`${host} ${props?.source || ''} ${props?.owner || ''} ${texte}`);
    if (!publicOk) return null;
    const texteNorm = normaliserTexte(texte);
    const score = (/feature service|map service/i.test(type) ? 2 : 0)
      + (region && texteNorm.includes(normaliserTexte(region)) ? 4 : 0)
      + (pays && texteNorm.includes(normaliserTexte(pays)) ? 1 : 0)
      + (/\.gov(\.|$)|maps\.gov\.bc\.ca/i.test(host) ? 4 : 0)
      + (/cadastr|parcel|permit|permis|price|sales|ventes|cadastral/i.test(texte) ? 1 : 0);
    return { props, host, score };
  }).filter(Boolean).sort((a, b) => b.score - a.score).slice(0, 5);
  for (const { props, host } of classes) {
    if (Date.now() > deadline) break;
    const compteur = await compterArcGis(String(props.url), bbox, options, filtre);
    if (compteur && compteur.count > 0) {
      const titre = texteSansHtml(props.title).slice(0, 160) || 'service ArcGIS officiel';
      const producteur = texteSansHtml(props.source || props.orgName || props.owner || host).slice(0, 140);
      const licence = texteSansHtml(props.license || props.licenseInfo || props.accessInformation || '').slice(0, 120) || 'Licence non précisée';
      const id = String(props.id || '');
      const page = id ? `https://www.arcgis.com/home/item.html?id=${encodeURIComponent(id)}` : String(props.url);
      return {
        type: 'officielle',
        sourceNom: `ArcGIS Hub — ${titre}`,
        sourceUrl: page,
        datasetUrl: page,
        endpoint: compteur.endpoint || props.url,
        licence,
        origine: `Jeu de données officiel « ${titre} » publié par ${producteur} via ArcGIS Hub (service ${host})`,
        portee: compteur.portee,
        method: 'arcgis_hub_query',
        count: compteur.count,
        dataset: { titre, organisation: producteur, portail: 'ArcGIS Hub', portailUrl: 'https://hub.arcgis.com/', licence, ressource: id || props.url },
      };
    }
  }
  return null;
}

async function chercherArcGisOnlineOfficiel(layer, contexte, bbox, options = {}) {
  const mots = MOTS_CLES_OFFICIELS[layer] || [];
  const filtre = FILTRES_OFFICIELS[layer];
  if (!mots.length || !filtre || !bboxValide(bbox)) return null;
  const region = contexte.region || contexte.label || '';
  const pays = contexte.pays || '';
  const cacheKey = `off:arcgisonline:${contexte.paysCode || ''}:${layer}:${normaliserTexte(region)}:${normaliserTexte(pays)}`;
  let rows = cacheLire(cacheKey, options);
  if (!rows) {
    const alias = Array.isArray(contexte.alias) && contexte.alias.length ? contexte.alias : [region];
    const a0 = alias[0] || region;
    const a1 = alias[1] || a0;
    const requetes = [...new Set([
      `${mots[0]} ${a0}`.trim(), `${mots[1] || mots[0]} ${a1}`.trim(),
      `${mots[5] || mots[0]} ${a0}`.trim(),
    ].filter((q) => q.length > 3))].slice(0, 3);
    const reponses = await Promise.all(requetes.map((q) =>
      requeteJson(`${ARCGIS_ONLINE_SEARCH_ENDPOINT}?f=json&num=20&q=${encodeURIComponent(`${q} AND type:"Feature Service"`)}`, options, { timeoutMs: 3500 })));
    const parId = new Map();
    for (const res of reponses) {
      const list = res.ok && Array.isArray(res.data?.results) ? res.data.results : [];
      for (const item of list) {
        const id = String(item?.id || '').trim();
        if (!id || !parId.has(id)) parId.set(id, item);
      }
    }
    rows = [...parId.values()];
    cacheEcrire(cacheKey, rows, options, CACHE_OFFICIEL_TTL_MS);
  }
  const deadline = Date.now() + Math.min(Number(options.officielBudgetMs || 4500), 4500);
  const classes = rows.map((props) => {
    const type = String(props?.type || '');
    const url = String(props?.url || '');
    if (!/feature service|map service/i.test(type) || !/^https?:\/\//i.test(url)) return null;
    const titre = texteSansHtml(props?.title);
    const texte = `${titre} ${texteSansHtml(props?.snippet)} ${texteSansHtml(props?.description)} ${texteLocalise(props?.tags)} ${texteSansHtml(props?.owner)}`;
    if (!titre || !filtre.test(texte) || !TITRES_OFFICIELS[layer]?.test(titre) || /(?:^|[^a-z])(demo|démo|sample|test|mock|exemple|example|template|tutoriel|tutorial)(?:[^a-z]|$)/i.test(titre)) return null;
    let host = '';
    try { host = new URL(url).host.toLowerCase(); } catch { return null; }
    const producteurTexte = `${props?.owner || ''} ${texteSansHtml(props?.snippet)} ${titre}`;
    if (!producteurSemblePublic(producteurTexte) && !/\.gov(\.|$)|\.gouv\.|\.gob\.|\.gc\.ca$/i.test(host)) return null;
    const texteNorm = normaliserTexte(texte);
    const score = (/feature service/i.test(type) ? 2 : 0)
      + (region && texteNorm.includes(normaliserTexte(region)) ? 5 : 0)
      + (pays && texteNorm.includes(normaliserTexte(pays)) ? 1 : 0)
      + (/\.gov(\.|$)|\.gouv\.|\.gob\.|\.gc\.ca$/i.test(host) ? 3 : 0)
      + (producteurSemblePublic(producteurTexte) ? 2 : 0);
    return { props, host, score, titre, producteurTexte };
  }).filter(Boolean).sort((a, b) => b.score - a.score).slice(0, 3);
  for (const { props, host, titre, producteurTexte } of classes) {
    if (Date.now() > deadline) break;
    const compteur = await compterArcGis(String(props.url), bbox, options, filtre);
    if (compteur && compteur.count > 0) {
      const producteur = texteSansHtml(props.owner || props.source || producteurTexte || host).slice(0, 140);
      const licence = texteSansHtml(props.licenseInfo || props.accessInformation || '').slice(0, 120) || 'Licence non précisée';
      const id = String(props.id || '');
      const page = id ? `https://www.arcgis.com/home/item.html?id=${encodeURIComponent(id)}` : String(props.url);
      const titreCourt = titre.slice(0, 160) || 'service ArcGIS officiel';
      return {
        type: 'officielle',
        sourceNom: `ArcGIS Online — ${titreCourt}`,
        sourceUrl: page,
        datasetUrl: page,
        endpoint: compteur.endpoint || props.url,
        licence,
        origine: `Jeu de données officiel « ${titreCourt} » publié par ${producteur} via ArcGIS Online (service ${host})`,
        portee: compteur.portee,
        method: 'arcgis_online_query',
        count: compteur.count,
        dataset: { titre: titreCourt, organisation: producteur, portail: 'ArcGIS Online', portailUrl: 'https://www.arcgis.com/', licence, ressource: id || props.url },
      };
    }
  }
  return null;
}

async function chercherSocrataOfficiel(layer, contexte, bbox, options = {}) {
  const mots = MOTS_CLES_OFFICIELS[layer] || [];
  const filtre = FILTRES_OFFICIELS[layer];
  if (!mots.length || !filtre || !bboxValide(bbox)) return null;
  const region = contexte.region || contexte.label || '';
  const pays = contexte.pays || '';
  const cacheKey = `off:socrata:${contexte.paysCode || ''}:${layer}:${normaliserTexte(region)}:${normaliserTexte(pays)}`;
  const cacheGenerique = `off:socrata:gen:${layer}`;
  let rows = cacheLire(cacheKey, options);
  if (!rows) {
    const alias = Array.isArray(contexte.alias) && contexte.alias.length ? contexte.alias : [region];
    const a0 = alias[0] || region;
    const a1 = alias[1] || a0;
    const requetesRegion = [...new Set([
      `${mots[0]} ${a0}`.trim(), `${mots[1] || mots[0]} ${a1}`.trim(),
      `${mots[5] || mots[0]} ${a0}`.trim(), `${mots[0]} ${a1}`.trim(),
    ].filter((q) => q.length > 3))].slice(0, 4);
    let rowsGen = cacheLire(cacheGenerique, options);
    const requetesGen = rowsGen ? [] : [...new Set(mots.slice(0, 8).filter((q) => q && q.length > 3))];
    const [repRegion, repGen] = await Promise.all([
      Promise.all(requetesRegion.map((q) => requeteJson(`${SOCRATA_DISCOVERY_ENDPOINT}?q=${encodeURIComponent(q)}&only=dataset&limit=12`, options, { timeoutMs: 4500 }))),
      Promise.all(requetesGen.map((q) => requeteJson(`${SOCRATA_DISCOVERY_ENDPOINT}?q=${encodeURIComponent(q)}&only=dataset&limit=12`, options, { timeoutMs: 4500 }))),
    ]);
    const parCle = new Map();
    const ajouter = (reponses) => {
      for (const res of reponses) {
        const list = Array.isArray(res.data?.results) ? res.data.results : [];
        for (const entry of list) {
          const domain = entry?.metadata?.domain;
          const id = entry?.resource?.id;
          if (!domain || !id) continue;
          const cle = `${domain}|${id}`;
          if (!parCle.has(cle)) parCle.set(cle, { ...entry, _domain: domain, _id: id });
        }
      }
    };
    ajouter(repRegion);
    if (!rowsGen) {
      const parGen = new Map();
      for (const res of repGen) {
        const list = Array.isArray(res.data?.results) ? res.data.results : [];
        for (const entry of list) {
          const domain = entry?.metadata?.domain;
          const id = entry?.resource?.id;
          if (!domain || !id) continue;
          const cle = `${domain}|${id}`;
          if (!parGen.has(cle)) parGen.set(cle, { ...entry, _domain: domain, _id: id });
        }
      }
      rowsGen = [...parGen.values()];
      cacheEcrire(cacheGenerique, rowsGen, options, CACHE_OFFICIEL_TTL_MS);
    }
    for (const entry of rowsGen) {
      const cle = `${entry._domain}|${entry._id}`;
      if (!parCle.has(cle)) parCle.set(cle, entry);
    }
    rows = [...parCle.values()];
    cacheEcrire(cacheKey, rows, options, CACHE_OFFICIEL_TTL_MS);
  }
  const deadline = Date.now() + Number(options.officielBudgetMs || 6000);
  const candidates = rows.map((entry) => {
    const nom = String(entry?.resource?.name || '');
    const texte = `${nom} ${texteLocalise(entry?.resource?.description)} ${texteLocalise(entry?.metadata?.description)}`;
    if (!filtre.test(texte) || !TITRES_OFFICIELS[layer]?.test(nom) || /(?:^|[^a-z])(demo|démo|sample|test|mock|exemple|example|template|tutoriel|tutorial)(?:[^a-z]|$)/i.test(nom)) return null;
    const texteNorm = normaliserTexte(texte);
    const score = (region && texteNorm.includes(normaliserTexte(region)) ? 3 : 0)
      + (pays && texteNorm.includes(normaliserTexte(pays)) ? 1 : 0)
      + (entry?.metadata?.license ? 1 : 0);
    return { entry, nom, score };
  }).filter(Boolean).sort((a, b) => b.score - a.score).slice(0, 5);
  for (const { entry, nom } of candidates) {
    if (Date.now() > deadline) break;
    const domain = entry._domain;
    const id = entry._id;
    const [w, s, e, n] = bbox.map(Number);
    try {
      const vue = await requeteJson(`https://${domain}/api/views/${encodeURIComponent(id)}.json`, options, { timeoutMs: 4000 });
      const colonnes = Array.isArray(vue.data?.columns) ? vue.data.columns : [];
      const noms = colonnes.map((c) => String(c?.fieldName || c?.name || '')).filter(Boolean);
      const latCol = noms.find((c) => /^(latitude|lat)$/i.test(c)) || noms.find((c) => /lat/i.test(c) && !/plat|flat|plate/i.test(c));
      const lonCol = noms.find((c) => /^(longitude|lon|lng)$/i.test(c)) || noms.find((c) => /lon|lng/i.test(c));
      if (!latCol || !lonCol || latCol === lonCol) continue;
      if (!/^[A-Za-z0-9_]+$/.test(latCol) || !/^[A-Za-z0-9_]+$/.test(lonCol)) continue;
      const where = `${latCol} between ${s} and ${n} AND ${lonCol} between ${w} and ${e}`;
      const res = await requeteJson(`https://${domain}/resource/${encodeURIComponent(id)}.json?$select=count(*)&$where=${encodeURIComponent(where)}`, options, { timeoutMs: 4500 });
      const ligne = Array.isArray(res.data) ? res.data[0] : res.data;
      const count = Number(ligne?.count ?? ligne?.COUNT);
      if (!res.ok || !Number.isFinite(count) || count <= 0) continue;
      const licence = texteSansHtml(entry?.metadata?.license?.name || entry?.metadata?.license || entry?.metadata?.licenseId || '').slice(0, 120) || 'Licence non précisée';
      const producteur = texteSansHtml(entry?.metadata?.attribution || entry?.metadata?.author || entry?.metadata?.owner?.display_name || domain).slice(0, 140);
      const page = String(entry?.link || entry?.permalink || `https://${domain}/d/${id}`);
      return {
        type: 'officielle',
        sourceNom: `Socrata — ${nom} (${domain})`,
        sourceUrl: page,
        datasetUrl: page,
        endpoint: `https://${domain}/resource/${id}.json`,
        licence,
        origine: `Jeu de données officiel « ${nom} » publié par ${producteur} sur le portail Socrata ${domain}`,
        portee: 'bbox du territoire résolu',
        method: 'socrata_soda_count_bbox',
        count,
        dataset: { titre: nom, organisation: producteur, portail: 'Socrata', portailUrl: `https://${domain}/`, licence, ressource: id },
      };
    } catch { /* candidat suivant */ }
  }
  return null;
}

async function chercherOdsOfficiel(layer, contexte, bbox, options = {}, portailOds = null) {
  const mots = MOTS_CLES_OFFICIELS[layer] || [];
  const filtre = FILTRES_OFFICIELS[layer];
  if (!mots.length || !filtre || !bboxValide(bbox)) return null;
  const region = contexte.region || contexte.label || '';
  const pays = contexte.pays || '';
  const base = portailOds?.base || OPENDATASOFT_CATALOG_ENDPOINT;
  const cacheKey = portailOds
    ? `off:odsportail:${portailOds.host}:${layer}:${normaliserTexte(region)}:${normaliserTexte(pays)}`
    : `off:ods:${layer}:${normaliserTexte(mots[0])}`;
  let rows = cacheLire(cacheKey, options);
  if (!rows) {
    const requetesMots = [...new Set(mots.slice(0, 10).filter(Boolean))];
    const reponses = await Promise.all(requetesMots.map((mot) => {
      const where = encodeURIComponent(`search("${mot.replace(/"/g, ' ')}")`);
      return requeteJson(`${base}?where=${where}&limit=15`, options, { timeoutMs: 4500 });
    }));
    const parId = new Map();
    for (const res of reponses) {
      const list = res.ok && Array.isArray(res.data?.results) ? res.data.results : [];
      for (const entry of list) {
        const id = String(entry?.dataset_id || '');
        if (id && !parId.has(id)) parId.set(id, entry);
      }
    }
    rows = [...parId.values()];
    cacheEcrire(cacheKey, rows, options, CACHE_OFFICIEL_TTL_MS);
  }
  const deadline = Date.now() + Number(options.officielBudgetMs || 6000);
  const candidates = rows.map((entry) => {
    const meta = entry?.metas?.default || {};
    const titre = texteLocalise(meta.title || entry?.dataset_id);
    const texte = `${titre} ${texteLocalise(meta.description)} ${texteLocalise(meta.keyword)}`;
    if (!filtre.test(texte) || !TITRES_OFFICIELS[layer]?.test(titre) || /(?:^|[^a-z])(demo|démo|sample|test|mock|exemple|example|template|tutoriel|tutorial)(?:[^a-z]|$)/i.test(titre)) return null;
    const texteNorm = normaliserTexte(texte);
    const score = (region && texteNorm.includes(normaliserTexte(region)) ? 3 : 0)
      + (pays && texteNorm.includes(normaliserTexte(pays)) ? 1 : 0);
    // Un catalogue ODS global (hors portail officiel P8402) doit citer le
    // territoire ou le pays pour éviter qu'un jeu frontalier d'un autre pays
    // (ex. Sitadel France) soit compté dans une bbox suisse élargie.
    if (!portailOds && score <= 0) return null;
    return { entry, meta, titre, score };
  }).filter(Boolean).sort((a, b) => b.score - a.score).slice(0, 5);
  for (const { entry, meta, titre } of candidates) {
    if (Date.now() > deadline) break;
    const id = String(entry?.dataset_id || '');
    const domain = String(meta.domain || portailOds?.host || 'data.opendatasoft.com');
    if (!id) continue;
    try {
      const metaRes = await requeteJson(`https://${domain}/api/explore/v2.1/catalog/datasets/${encodeURIComponent(id)}`, options, { timeoutMs: 4000 });
      const fields = Array.isArray(metaRes.data?.fields) ? metaRes.data.fields : [];
      const pointF = fields.find((f) => /geo_point_2d/i.test(String(f?.type || '')));
      const shapeF = fields.find((f) => /geo_shape/i.test(String(f?.type || '')));
      const latF = fields.find((f) => /^(lat|latitude)$/i.test(String(f?.name || '')));
      const lonF = fields.find((f) => /^(lon|lng|longitude)$/i.test(String(f?.name || '')));
      if (!pointF && !shapeF && (!latF || !lonF)) continue;
      const [w, s, e, n] = bbox.map(Number);
      let where;
      if (pointF) {
        where = `in_bbox(${pointF.name}, ${s}, ${w}, ${n}, ${e})`;
      } else if (shapeF) {
        where = `within(${shapeF.name}, geom'POLYGON((${w} ${s}, ${e} ${s}, ${e} ${n}, ${w} ${n}, ${w} ${s}))')`;
      } else {
        where = `${latF.name} between ${s} and ${n} AND ${lonF.name} between ${w} and ${e}`;
      }
      const res = await requeteJson(`https://${domain}/api/explore/v2.1/catalog/datasets/${encodeURIComponent(id)}/records?select=count(*)&where=${encodeURIComponent(where)}`, options, { timeoutMs: 4500 });
      const count = Number(res.data?.results?.[0]?.count ?? res.data?.results?.[0]?.total ?? res.data?.total_count);
      if (!res.ok || !Number.isFinite(count) || count <= 0) continue;
      const licence = texteSansHtml(meta.license || entry.license || '').slice(0, 120) || 'Licence non précisée';
      const producteur = texteSansHtml(meta.publisher || meta.attribution || domain).slice(0, 140);
      const page = `https://${domain}/explore/dataset/${encodeURIComponent(id)}/`;
      return {
        type: 'officielle',
        sourceNom: `Open Data Soft — ${titre} (${domain})`,
        sourceUrl: page,
        datasetUrl: page,
        endpoint: `https://${domain}/api/explore/v2.1/catalog/datasets/${id}`,
        licence,
        origine: `Jeu de données officiel « ${titre} » publié par ${producteur} sur le portail Open Data Soft ${domain}`,
        portee: 'bbox du territoire résolu',
        method: 'opendatasoft_records_bbox',
        count,
        dataset: { titre, organisation: producteur, portail: 'Open Data Soft', portailUrl: `https://${domain}/`, licence, ressource: id },
      };
    } catch { /* candidat suivant */ }
  }
  return null;
}

/** Découverte dynamique couche par couche : portails Wikidata → CKAN/DCAT → ArcGIS Hub / Socrata / Open Data Soft → comptage réel. */
export async function chercherSourcesOfficielles({ origine, bbox, layers = [], contexte = {} } = {}, options = {}) {
  const portails = await decouvrirPortailsOfficiels(origine, options);
  const ctx = {
    pays: origine?.pays || null,
    paysCode: origine?.paysCode || null,
    iso3: origine?.iso3 || null,
    region: contexte.region || origine?.region || null,
    ville: contexte.ville || null,
    label: contexte.label || origine?.label || null,
  };
  const resultats = {};
  const details = {};
  let aliasPromise = null;
  const obtenirAlias = () => {
    if (!aliasPromise) aliasPromise = aliasTerritoire(origine, ctx, options);
    return aliasPromise;
  };
  const ckanBases = new Map();
  const odsBases = new Map();
  await Promise.all((portails.portails || []).map(async (portail) => {
    if (portail.type === 'dcat') { ckanBases.set(portail.host, null); return; }
    const ckan = await detecterCkan(portail, options);
    ckanBases.set(portail.host, ckan);
    if (!ckan?.base) odsBases.set(portail.host, await detecterOds(portail, options));
  }));
  const alias = await obtenirAlias();
  const ctxAlias = { ...ctx, alias };
  await Promise.all(layers.map(async (layer) => {
    let trouve = null;
    for (const portail of portails.portails || []) {
      if (portail.type === 'dcat') {
        trouve = await chercherDataEuropaOfficiel(layer, ctxAlias, bbox, options);
      } else {
        const ckan = ckanBases.get(portail.host);
        if (ckan?.base) {
          trouve = await chercherCkanOfficiel(layer, portail, ckan.base, ctxAlias, bbox, options);
        } else {
          const ods = odsBases.get(portail.host);
          if (ods?.base) trouve = await chercherOdsOfficiel(layer, ctxAlias, bbox, options, ods);
        }
      }
      if (trouve) {
        details[layer] = { ...details[layer], portail: portail.url, portailNom: portail.nom, trouve: true };
        break;
      }
    }
    if (!trouve) {
      const [arcgis, socrata, ods] = await Promise.all([
        chercherArcGisHubOfficiel(layer, ctxAlias, bbox, options).catch(() => null),
        chercherSocrataOfficiel(layer, ctxAlias, bbox, options).catch(() => null),
        chercherOdsOfficiel(layer, ctxAlias, bbox, options).catch(() => null),
      ]);
      trouve = arcgis || socrata || ods || null;
      if (!trouve) {
        trouve = await chercherArcGisOnlineOfficiel(layer, ctxAlias, bbox, options).catch(() => null);
      }
      if (trouve) {
        details[layer] = {
          ...details[layer],
          portail: trouve.sourceUrl || trouve.datasetUrl || trouve.endpoint || null,
          portailNom: trouve.sourceNom,
          fournisseur: trouve.method || null,
          trouve: true,
        };
      }
    }
    if (!trouve) details[layer] = { ...details[layer], trouve: false };
    resultats[layer] = trouve;
  }));
  return {
    ok: true,
    portails: portails.portails || [],
    portailsEndpoint: portails.endpoint || WIKIDATA_SPARQL_ENDPOINT,
    portailsSource: portails.source || null,
    portailsLicense: portails.license || null,
    portailsStatus: portails.responseStatus ?? null,
    resultats,
    details,
  };
}

/** Bbox du territoire résolu (région/commune, jamais le pays entier) via Nominatim. */
export async function bboxTerritoireResolu(origine, bbox, options = {}) {
  const query = [origine?.region, origine?.pays].filter(Boolean).join(', ')
    || origine?.label || origine?.pays || '';
  if (!bboxValide(bbox)) return null;
  const key = `off:bbox:${normaliserTexte(query)}:${bbox.map((n) => arrondir(n, 3)).join(',')}`;
  const cached = cacheLire(key, options);
  if (cached) return cached;
  const params = new URLSearchParams({ format: 'jsonv2', limit: '5', addressdetails: '1', q: query });
  if (origine?.paysCode) params.set('countrycodes', String(origine.paysCode).toLowerCase());
  const endpoint = `${NOMINATIM_TERRITOIRE_ENDPOINT}?${params.toString()}`;
  const res = await requeteJson(endpoint, options, { timeoutMs: options.officielTimeoutMs || 6000 });
  const rows = Array.isArray(res.data) ? res.data : [];
  let candidat = null;
  for (const row of rows) {
    const bb = Array.isArray(row?.boundingbox) ? row.boundingbox.map(Number) : null;
    const type = String(row?.type || row?.addresstype || '').toLowerCase();
    if (!bb || bb.length !== 4 || bb.some((n) => !Number.isFinite(n))) continue;
    if (/^(country|country_code|continent|ocean|sea|farm|plot|building|yes|house|apartments|commercial|industrial|retail|school|hospital|park|wood|forest|water|road|street|path|track|bridge|tunnel)$/.test(type)) continue;
    const [s, n, w, e] = bb;
    if (!(w < e && s < n)) continue;
    candidat = { row, type, bb: [w, s, e, n] };
    break;
  }
  let resultat;
  if (candidat) {
    const [w, s, e, n] = candidat.bb;
    const cx = (w + e) / 2;
    const cy = (s + n) / 2;
    const maxSpan = 0.5;
    const demiLon = Math.min(Math.max((e - w) / 2, 0.1), maxSpan / 2);
    const demiLat = Math.min(Math.max((n - s) / 2, 0.1), maxSpan / 2);
    const elargie = [
      arrondir(Math.max(-180, cx - demiLon), 6),
      arrondir(Math.max(-90, cy - demiLat), 6),
      arrondir(Math.min(180, cx + demiLon), 6),
      arrondir(Math.min(90, cy + demiLat), 6),
    ];
    resultat = {
      ok: true,
      bbox: elargie,
      label: String(candidat.row?.display_name || query),
      type: candidat.type || 'territoire',
      source: 'Nominatim — bbox du territoire résolu',
      endpoint,
      licence: 'ODbL 1.0 (OpenStreetMap)',
    };
  } else {
    const wd = await resoudreTerritoireWikidata({
      region: origine?.region,
      paysLabel: origine?.pays,
      paysCode: origine?.paysCode,
      iso3: origine?.iso3,
    }, options).catch(() => null);
    const latCentre = wd?.ok ? Number(wd.lat) : Number(origine?.lat);
    const lonCentre = wd?.ok ? Number(wd.lon) : Number(origine?.lon);
    const centreValide = Number.isFinite(latCentre) && Number.isFinite(lonCentre)
      && Math.abs(latCentre) <= 90 && Math.abs(lonCentre) <= 180;
    const base = centreValide
      ? [lonCentre - 0.001, latCentre - 0.001, lonCentre + 0.001, latCentre + 0.001]
      : bbox;
    resultat = {
      ok: true,
      bbox: bboxEtendue(base, 0.25),
      label: wd?.ok ? [wd.label, origine?.pays].filter(Boolean).join(', ') : query,
      type: wd?.ok ? 'territoire' : 'zone élargie',
      source: wd?.ok
        ? 'Wikidata — centre du territoire résolu (P625), bbox élargie de 0,25°'
        : 'bbox élargie de 0,25° autour du centre résolu (aucun bbox administratif retourné)',
      endpoint: wd?.ok ? wd.endpoint : endpoint,
      licence: wd?.ok ? wd.license : 'ODbL 1.0 (OpenStreetMap)',
    };
  }
  cacheEcrire(key, resultat, options, CACHE_OFFICIEL_TTL_MS);
  return resultat;
}

/**
 * Une seule requête Overpass par territoire pour : comptages exacts, comptages
 * des équivalents ouverts et, quand la recette le demande, objets OSM
 * géolocalisés réels (catégorie du cas + adresses). Repli POI génériques si la
 * catégorie ne donne pas au moins deux mailles réelles.
 */
export async function donneesOsmMonde({
  bbox,
  besoinComptes = false,
  besoinObjetsEntreprises = false,
  besoinObjetsBan = false,
  selecteurs = [],
  categories = [],
  equivalents = [],
  options = {},
} = {}) {
  if (!Array.isArray(bbox) || bbox.length !== 4 || bbox.map(Number).some((n) => !Number.isFinite(n))) {
    return { ok: false, reason: 'bbox invalide pour les données OpenStreetMap', bytes: 0, latencyMs: 0, responseStatus: null, attempts: [] };
  }
  const equivalentsValides = (Array.isArray(equivalents) ? equivalents : []).filter((layer) => EQUIVALENTS_MONDE[layer]);
  const { query, countLabels } = construireRequeteOsmMonde({
    bbox,
    besoinComptes,
    besoinObjetsEntreprises,
    besoinObjetsBan,
    selecteurs: Array.isArray(selecteurs) && selecteurs.length ? selecteurs : SELECTEURS_POI_GENERIQUES,
    equivalents: equivalentsValides,
  });
  const res = await executerRequeteOverpass(query, bbox, options);
  if (!res.ok) {
    return { ok: false, reason: res.reason, bytes: res.bytes, latencyMs: res.latencyMs, responseStatus: res.responseStatus, attempts: res.attempts };
  }
  const elements = Array.isArray(res.data?.elements) ? res.data.elements : [];
  const countsBruts = elements
    .filter((element) => element?.type === 'count')
    .map((element) => {
      const total = Number(element?.tags?.total);
      return Number.isFinite(total) && total >= 0 ? total : null;
    });
  const countsParLabel = {};
  const comptagesExacts = countsBruts.length === countLabels.length;
  countLabels.forEach((label, index) => {
    // Un comptage de substitut n'est retenu que si la réponse contient
    // exactement les blocs demandés (évite de confondre un comptage France
    // ou un ancien mock avec le comptage du substitut).
    countsParLabel[label] = label.startsWith('eq:') && !comptagesExacts
      ? null
      : (countsBruts[index] ?? null);
  });
  const counts = besoinComptes
    ? { affaires: countsParLabel.affaires, adresses: countsParLabel.adresses, routes: countsParLabel.routes }
    : { affaires: null, adresses: null, routes: null };
  const equivalentCounts = {};
  for (const layer of equivalentsValides) equivalentCounts[layer] = countsParLabel[`eq:${layer}`] ?? null;
  const elementsObjets = elements.filter((element) => element?.type !== 'count');
  let parsed = featuresDepuisElements(elementsObjets, { besoinObjetsEntreprises, besoinObjetsBan, categories });
  let repliGenerique = false;
  let endpoint = res.endpoint;
  let timestamp = res.data?.osm3s?.timestamp_osm_base || null;
  let bytes = res.bytes;
  let latencyMs = res.latencyMs;
  let responseStatus = res.responseStatus;
  let attempts = res.attempts || [];
  if (besoinObjetsEntreprises && cellulesDistinctes(parsed.entreprises, bbox) < 2) {
    const repli = await objetsOsmGeneriques(bbox, options);
    bytes += Number(repli.bytes || 0);
    latencyMs += Number(repli.latencyMs || 0);
    if (repli.ok && repli.features?.length) {
      const vus = new Set(parsed.entreprises.map((feature) => feature.properties?.osm_type && feature.properties?.osm_id
        ? `${feature.properties.osm_type}:${feature.properties.osm_id}` : feature.id));
      for (const feature of repli.features) {
        const cle = `${feature.properties.osm_type}:${feature.properties.osm_id}`;
        if (vus.has(cle)) continue;
        vus.add(cle);
        parsed.entreprises.push(feature);
      }
      repliGenerique = true;
      endpoint = repli.endpoint || endpoint;
      timestamp = repli.timestamp || timestamp;
      responseStatus = repli.responseStatus ?? responseStatus;
      attempts = attempts.concat(repli.attempts || []);
    }
  }
  let pointsReels = [];
  const cellulesPoints = cellulesDistinctes([...parsed.entreprises, ...parsed.ban], bbox);
  if ((besoinObjetsEntreprises || besoinObjetsBan) && cellulesPoints < 2) {
    const lineaire = await pointsOsmLineaires(bbox, options);
    bytes += Number(lineaire.bytes || 0);
    latencyMs += Number(lineaire.latencyMs || 0);
    if (lineaire.ok && lineaire.pointsReels?.length) {
      pointsReels = lineaire.pointsReels;
      endpoint = lineaire.endpoint || endpoint;
      timestamp = lineaire.timestamp || timestamp;
      responseStatus = lineaire.responseStatus ?? responseStatus;
      attempts = attempts.concat(lineaire.attempts || []);
    }
  }
  return {
    ok: true,
    counts,
    equivalentCounts,
    features: parsed,
    pointsReels,
    repliGenerique,
    endpoint,
    timestamp,
    bytes,
    latencyMs,
    responseStatus,
    attempts,
  };
}

function jourMoinsUnAn(clock) {
  const now = typeof clock === 'function' ? new Date(Number(clock())) : new Date();
  const date = Number.isFinite(now.getTime()) ? now : new Date();
  const from = new Date(date.getTime() - 365 * 24 * 60 * 60 * 1000);
  return from.toISOString().slice(0, 10).replace(/-/g, '');
}

/** Risques localisés : signaux mesurés Open-Meteo (météo + qualité de l'air CAMS). */
export async function risquesOpenMeteo(origine, options = {}) {
  const lat = Number(origine?.lat);
  const lon = Number(origine?.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return { ok: false, blocked: sourceBlocage({ reason: 'Coordonnées absentes pour les mesures Open-Meteo' }) };
  }
  const key = `meteo:${arrondir(lat, 4)},${arrondir(lon, 4)}`;
  const cached = cacheLire(key, options);
  if (cached) return cached;
  const forecastUrl = `${OPEN_METEO_FORECAST_ENDPOINT}?latitude=${encodeURIComponent(arrondir(lat, 5))}&longitude=${encodeURIComponent(arrondir(lon, 5))}&current=temperature_2m,precipitation,wind_speed_10m`;
  const airUrl = `${OPEN_METEO_AIR_ENDPOINT}?latitude=${encodeURIComponent(arrondir(lat, 5))}&longitude=${encodeURIComponent(arrondir(lon, 5))}&current=pm2_5,pm10,nitrogen_dioxide,ozone`;
  const [forecast, air] = await Promise.all([
    requeteJson(forecastUrl, options, { timeoutMs: 10000 }),
    requeteJson(airUrl, options, { timeoutMs: 10000 }),
  ]);
  if (!forecast.ok && !air.ok) {
    return {
      ok: false,
      blocked: sourceBlocage({
        reason: `Mesures Open-Meteo indisponibles (météo : ${forecast.error || `HTTP ${forecast.status ?? '?'}`} ; qualité de l'air : ${air.error || `HTTP ${air.status ?? '?'}`})`,
        bytes: forecast.bytes + air.bytes,
        latencyMs: Math.max(forecast.latencyMs, air.latencyMs),
        responseStatus: air.status ?? forecast.status ?? null,
      }),
    };
  }
  const meteo = forecast.ok ? forecast.data?.current || {} : {};
  const airCurrent = air.ok ? air.data?.current || {} : {};
  const temperature = nombreOuNull(meteo.temperature_2m);
  const precipitation = nombreOuNull(meteo.precipitation);
  const vent = nombreOuNull(meteo.wind_speed_10m);
  const pm25 = nombreOuNull(airCurrent.pm2_5);
  const pm10 = nombreOuNull(airCurrent.pm10);
  const no2 = nombreOuNull(airCurrent.nitrogen_dioxide);
  const ozone = nombreOuNull(airCurrent.ozone);
  const signaux = [];
  if (pm25 != null && pm25 > SEUILS_RISQUES_OPEN_METEO.pm2_5_ug_m3) signaux.push(`pm2_5>${SEUILS_RISQUES_OPEN_METEO.pm2_5_ug_m3}`);
  if (pm10 != null && pm10 > SEUILS_RISQUES_OPEN_METEO.pm10_ug_m3) signaux.push(`pm10>${SEUILS_RISQUES_OPEN_METEO.pm10_ug_m3}`);
  if (precipitation != null && precipitation > SEUILS_RISQUES_OPEN_METEO.precipitation_mm) signaux.push(`precipitation>${SEUILS_RISQUES_OPEN_METEO.precipitation_mm}`);
  if (vent != null && vent >= SEUILS_RISQUES_OPEN_METEO.vent_kmh) signaux.push(`vent>=${SEUILS_RISQUES_OPEN_METEO.vent_kmh}`);
  if (temperature != null && (temperature >= SEUILS_RISQUES_OPEN_METEO.chaleur_c || temperature <= SEUILS_RISQUES_OPEN_METEO.froid_c)) signaux.push(`temperature_extreme`);
  const endpoints = [forecast.ok ? forecastUrl : null, air.ok ? airUrl : null].filter(Boolean);
  const resultat = {
    ok: true,
    feature: {
      id: 'open-meteo:risques',
      title: msg('Signaux météo et qualité de l’air mesurés (Open-Meteo)'),
      lat,
      lon,
      properties: {
        risques: signaux.length,
        signaux: signaux.join(' | ') || null,
        temperature_2m: temperature,
        precipitation_mm: precipitation,
        vent_kmh: vent,
        pm2_5: pm25,
        pm10,
        nitrogen_dioxide: no2,
        ozone,
        heure_mesure: meteo.time || airCurrent.time || null,
      },
    },
    meta: {
      objectsRead: 1,
      pages: 1,
      bytes: forecast.bytes + air.bytes,
      latencyMs: Math.max(forecast.latencyMs, air.latencyMs),
      responseStatus: air.status ?? forecast.status ?? null,
      source: {
        name: 'Open-Meteo — météo actuelle et qualité de l’air CAMS',
        endpoint: endpoints[0] || forecastUrl,
        license: 'CC BY 4.0 (Open-Meteo / CAMS)',
      },
      fallback: false,
      seuils: { ...SEUILS_RISQUES_OPEN_METEO },
    },
  };
  cacheEcrire(key, resultat, options, 10 * 60 * 1000);
  return resultat;
}

/** Avis de marchés publics : TED (Commission européenne) sur les 12 derniers mois. */
export async function avisTedMonde(origine, options = {}) {
  const meta = await resoudreMetaPaysMonde(origine, options);
  const iso3 = meta?.iso3 || origine?.iso3 || null;
  if (!iso3) {
    return {
      ok: false,
      blocked: sourceBlocage({
        reason: `Code pays ISO3 introuvable pour interroger TED : ${meta?.reason || 'référentiel pays indisponible'}`,
        bytes: meta?.bytes || 0,
        latencyMs: meta?.latencyMs || 0,
        responseStatus: meta?.responseStatus ?? null,
      }),
    };
  }
  const depuis = jourMoinsUnAn(options.clock);
  const key = `ted:${iso3}:${depuis}`;
  const cached = cacheLire(key, options);
  if (cached) return cached;
  const payload = {
    query: `buyer-country = ${iso3} AND publication-date >= ${depuis}`,
    limit: 1,
    fields: ['publication-number', 'notice-title'],
  };
  const res = await requeteJson(TED_SEARCH_ENDPOINT, options, {
    method: 'POST',
    timeoutMs: 15000,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const total = res.ok && res.data && Number.isFinite(Number(res.data.totalNoticeCount))
    ? Number(res.data.totalNoticeCount)
    : null;
  if (!res.ok || total == null || res.data?.timedOut) {
    return {
      ok: false,
      blocked: sourceBlocage({
        reason: `TED indisponible pour ${iso3} (${res.error || res.data?.message || 'réponse sans totalNoticeCount'})`,
        bytes: res.bytes,
        latencyMs: res.latencyMs,
        responseStatus: res.status,
      }),
    };
  }
  if (total <= 0) {
    return {
      ok: false,
      blocked: sourceBlocage({
        reason: `Aucun avis TED publié pour ${iso3} depuis le ${depuis}.`,
        objectsRead: 0,
        pages: 1,
        bytes: res.bytes,
        latencyMs: res.latencyMs,
        responseStatus: res.status,
      }),
    };
  }
  const resultat = {
    ok: true,
    feature: {
      id: `ted:${iso3}`,
      title: msg(`Marchés publics TED — ${origine?.pays || iso3} (depuis ${depuis})`),
      lat: Number(origine.lat),
      lon: Number(origine.lon),
      properties: { nbval: total, marches: total, pays: iso3, depuis },
    },
    meta: {
      nbvalTotal: total,
      pointsInBounds: 1,
      pointsTotal: 1,
      shards: 1,
      provider: 'TED — Tenders Electronic Daily (Commission européenne)',
      label: msg('TED'),
      endpoint: TED_SEARCH_ENDPOINT,
      license: 'Commission européenne — TED, réutilisation ouverte',
      periodFrom: depuis,
      iso3,
      bytes: res.bytes,
      latencyMs: res.latencyMs,
      responseStatus: res.status,
    },
  };
  cacheEcrire(key, resultat, options, 30 * 60 * 1000);
  return resultat;
}

function entreeDepuisFeature(resultat, _layerId = null) {
  return {
    ok: true,
    features: [resultat.feature],
    meta: {
      ...(resultat.meta || {}),
      source: resultat.meta?.source || null,
      fallback: false,
    },
  };
}

function entreeBloquee(details, fallbackReason) {
  return {
    ok: false,
    features: [],
    meta: null,
    blocked: sourceBlocage(details, fallbackReason),
  };
}

/**
 * Collecte les couches réelles d'une simulation étrangère, uniquement celles
 * que la recette demande. Rend les entrées prêtes pour `runSimulationEngine`.
 */
export async function collecterDonneesMonde({
  origine,
  bbox,
  recipe,
  env,
  options = {},
  cas = null,
  secteur = null,
  activite = null,
  type = null,
  filtres = null,
}) {
  const couches = {};
  const wfs = {};
  const zones = {};
  const contexte = { ...options, env: options.env || env };
  const couchesDemandees = Array.isArray(recipe?.couches) ? recipe.couches : [];
  const wfsDemandes = Array.isArray(recipe?.wfs) ? recipe.wfs : [];
  const zonesDemandees = Array.isArray(recipe?.zones) ? recipe.zones : [];
  const nonSupportees = [];
  const substitutions = [];
  const equivalentsDemandes = couchesDemandees.filter((layer) => Object.prototype.hasOwnProperty.call(EQUIVALENTS_MONDE, layer));
  const equivalentsDistincts = ['dvf', 'cadastre', 'permis'].filter((layer) => equivalentsDemandes.includes(layer));
  const besoinPopulation = couchesDemandees.includes('population');
  const besoinEntreprises = couchesDemandees.includes('entreprises');
  const besoinBan = couchesDemandees.includes('ban');
  const besoinRoads = wfsDemandes.includes('roads');
  const besoinComptes = besoinEntreprises || besoinBan || besoinRoads;
  const primitives = Array.isArray(recipe?.primitives) ? recipe.primitives : [];
  const besoinPoints = primitives.some((primitive) => primitive === 'tournee' || primitive === 'isochrone');
  const besoinObjetsEntreprises = besoinPoints && besoinEntreprises;
  const besoinObjetsBan = besoinPoints && besoinBan;
  const besoinRisques = couchesDemandees.includes('georisques');
  const besoinTed = zonesDemandees.includes('marches-publics-boamp');
  const decouverteOfficielle = options.decouverteOfficielle === true
    || (options.decouverteOfficielle !== false && options.fetchImpl === undefined);
  const lieuContexte = {
    region: origine?.region || (origine?.type && !/pays/i.test(String(origine.type)) ? origine?.label : null),
    ville: origine?.region || origine?.label || null,
    label: origine?.label || [origine?.pays, origine?.region].filter(Boolean).join(' — '),
  };

  let categorie = null;
  if (besoinObjetsEntreprises) {
    categorie = await decouvrirCategoriesOsm({
      secteur: secteur || cas?.secteur || null,
      activite: activite || filtres?.activite || cas?.simulation?.parametres?.filtres?.activite || null,
      famille: cas?.famille || null,
      type: type || cas?.simulation?.type || null,
    }, contexte);
  }
  const besoinOsm = besoinComptes || equivalentsDistincts.length > 0;
  const [population, osm, risques, ted, metaPays, sourcesOfficielles] = await Promise.all([
    besoinPopulation ? populationMonde(origine, contexte) : Promise.resolve(null),
    besoinOsm
      ? donneesOsmMonde({
        bbox,
        besoinComptes,
        besoinObjetsEntreprises,
        besoinObjetsBan,
        selecteurs: categorie?.selecteurs || [],
        categories: categorie?.categories || [],
        equivalents: equivalentsDistincts,
        options: contexte,
      })
      : Promise.resolve(null),
    besoinRisques ? risquesOpenMeteo(origine, contexte) : Promise.resolve(null),
    besoinTed ? avisTedMonde(origine, contexte) : Promise.resolve(null),
    (origine?.iso3 || besoinTed || besoinPopulation) && (origine?.paysCode || origine?.iso3)
      ? resoudreMetaPaysMonde(origine, contexte)
      : Promise.resolve(null),
    equivalentsDistincts.length && decouverteOfficielle
      ? chercherSourcesOfficielles({ origine, bbox, layers: equivalentsDistincts, contexte: lieuContexte }, contexte)
      : Promise.resolve(null),
  ]);

  if (besoinPopulation) {
    couches.population = population?.ok
      ? entreeDepuisFeature(population, 'population')
      : entreeBloquee(population?.blocked, 'Population réelle indisponible');
  }
  if (besoinRisques) {
    couches.georisques = risques?.ok
      ? entreeDepuisFeature(risques, 'georisques')
      : entreeBloquee(risques?.blocked, 'Risques mesurés indisponibles');
  }
  if (besoinEntreprises) {
    if (!osm?.ok) {
      couches.entreprises = entreeBloquee(osm, 'Données OpenStreetMap indisponibles');
    } else {
      const reels = besoinObjetsEntreprises && Array.isArray(osm.features?.entreprises) && osm.features.entreprises.length
        ? osm.features.entreprises
        : null;
      const valeur = osm.counts?.affaires;
      if (reels) {
        const sourceCat = categorie?.source === 'taginfo'
          ? `OpenStreetMap / Overpass — objets géolocalisés (tags déduits par Taginfo : ${(categorie.categories || []).map((c) => `${c.key}=${c.value}`).join(', ')})`
          : categorie?.source === 'lexique'
            ? 'OpenStreetMap / Overpass — objets géolocalisés (classe déduite du secteur/activité du catalogue)'
            : 'OpenStreetMap / Overpass — objets géolocalisés (repli POI génériques)';
        couches.entreprises = {
          ok: true,
          features: reels,
          meta: {
            objectsRead: reels.length,
            pages: 1,
            bytes: osm.bytes,
            latencyMs: osm.latencyMs,
            responseStatus: osm.responseStatus,
            source: {
              name: sourceCat,
              endpoint: osm.endpoint,
              license: 'ODbL 1.0 (OpenStreetMap)',
            },
            fallback: false,
            note: `${reels.length} objet(s) OSM géolocalisé(s) réel(s)${categorie?.libelle ? ` pour le secteur « ${categorie.libelle} »` : ''}${osm.repliGenerique || categorie?.source === 'repli' ? ' — repli POI génériques' : ''}.`,
          },
        };
      } else if (valeur != null) {
        couches.entreprises = {
          ok: true,
          features: [{
            id: 'osm:entreprises',
            title: msg('Commerces et services OpenStreetMap (comptage exact)'),
            lat: Number(origine.lat),
            lon: Number(origine.lon),
            properties: { etablissements: valeur, comptage: valeur, osm_timestamp: osm.timestamp },
          }],
          meta: {
            objectsRead: valeur,
            pages: 1,
            bytes: osm.bytes,
            latencyMs: osm.latencyMs,
            responseStatus: osm.responseStatus,
            source: {
              name: 'OpenStreetMap / Overpass — commerces et services',
              endpoint: osm.endpoint,
              license: 'ODbL 1.0 (OpenStreetMap)',
            },
            fallback: false,
            note: 'Comptage exact agrégé (aucun objet géolocalisé retourné dans la réponse Overpass).',
          },
        };
      } else {
        couches.entreprises = entreeBloquee({ reason: 'Réponse Overpass sans comptage des commerces et services.' }, 'Données OpenStreetMap indisponibles');
      }
    }
  }
  if (besoinBan) {
    if (!osm?.ok) {
      couches.ban = entreeBloquee(osm, 'Données OpenStreetMap indisponibles');
    } else {
      const reels = besoinObjetsBan && Array.isArray(osm.features?.ban) && osm.features.ban.length
        ? osm.features.ban
        : null;
      const valeur = osm.counts?.adresses;
      if (reels) {
        couches.ban = {
          ok: true,
          features: reels,
          meta: {
            objectsRead: reels.length,
            pages: 1,
            bytes: osm.bytes,
            latencyMs: osm.latencyMs,
            responseStatus: osm.responseStatus,
            source: {
              name: 'OpenStreetMap / Overpass — adresses géolocalisées',
              endpoint: osm.endpoint,
              license: 'ODbL 1.0 (OpenStreetMap)',
            },
            fallback: false,
            note: `${reels.length} adresse(s) OSM géolocalisée(s) réelle(s) pour alimenter les points de tournée/isochrone.`,
          },
        };
      } else if (valeur != null) {
        couches.ban = {
          ok: true,
          features: [{
            id: 'osm:ban',
            title: msg('Adresses OpenStreetMap (comptage exact)'),
            lat: Number(origine.lat),
            lon: Number(origine.lon),
            properties: { adresses: valeur, comptage: valeur, osm_timestamp: osm.timestamp },
          }],
          meta: {
            objectsRead: valeur,
            pages: 1,
            bytes: osm.bytes,
            latencyMs: osm.latencyMs,
            responseStatus: osm.responseStatus,
            source: {
              name: 'OpenStreetMap / Overpass — adresses',
              endpoint: osm.endpoint,
              license: 'ODbL 1.0 (OpenStreetMap)',
            },
            fallback: false,
            note: 'Comptage exact agrégé (aucun objet géolocalisé retourné dans la réponse Overpass).',
          },
        };
      } else {
        couches.ban = entreeBloquee({ reason: 'Réponse Overpass sans comptage des adresses.' }, 'Données OpenStreetMap indisponibles');
      }
    }
  }
  for (const layer of wfsDemandes) {
    if (layer !== 'roads') {
      wfs[layer] = entreeBloquee({ reason: `Couche WFS mondiale « ${layer} » non supportée hors France.` });
      continue;
    }
    if (!osm?.ok || osm.counts?.routes == null) {
      wfs.roads = entreeBloquee(osm?.ok ? { reason: 'Réponse Overpass sans comptage de la voirie.' } : osm, 'Voirie OpenStreetMap indisponible');
      continue;
    }
    wfs.roads = {
      ok: true,
      features: [{
        id: 'osm:roads',
        title: msg('Voirie OpenStreetMap (comptage exact)'),
        lat: Number(origine.lat),
        lon: Number(origine.lon),
        properties: { routes: osm.counts.routes, comptage: osm.counts.routes, osm_timestamp: osm.timestamp },
      }],
      meta: {
        objectsRead: osm.counts.routes,
        pages: 1,
        bytes: osm.bytes,
        latencyMs: osm.latencyMs,
        responseStatus: osm.responseStatus,
        source: {
          name: 'OpenStreetMap / Overpass — voirie',
          endpoint: osm.endpoint,
          license: 'ODbL 1.0 (OpenStreetMap)',
        },
        fallback: false,
      },
    };
  }
  let bboxElargiePromise = null;
  const obtenirBboxElargie = () => {
    if (!bboxElargiePromise) bboxElargiePromise = bboxTerritoireResolu(origine, bbox, contexte);
    return bboxElargiePromise;
  };
  const construireSubstitutionOfficielle = (layer, officiel, porteeSurcharge = null) => ({
    couche: layer,
    type: 'officielle',
    source: officiel.sourceNom,
    sourceUrl: officiel.sourceUrl || officiel.datasetUrl || officiel.endpoint || null,
    url: officiel.sourceUrl || officiel.datasetUrl || officiel.endpoint || null,
    datasetUrl: officiel.datasetUrl || null,
    licence: officiel.licence,
    license: officiel.licence,
    origine: officiel.origine,
    endpoint: officiel.endpoint || null,
    methode: officiel.method || null,
    pays: origine?.pays || null,
    paysCode: origine?.paysCode || null,
    iso3: metaPays?.iso3 || origine?.iso3 || null,
    objetsLus: Number(officiel.count),
    portee: porteeSurcharge || officiel.portee,
    dataset: officiel.dataset || null,
  });
  const construireCoucheOfficielle = (layer, officiel, porteeSurcharge = null) => {
    const modele = EQUIVALENTS_MONDE[layer];
    const substitution = construireSubstitutionOfficielle(layer, officiel, porteeSurcharge);
    substitutions.push(substitution);
    return {
      ok: true,
      features: [{
        id: `officiel:${layer}:${officiel.dataset?.ressource || 'source'}`,
        title: `${officiel.sourceNom}`,
        lat: Number(origine.lat),
        lon: Number(origine.lon),
        properties: {
          [modele.propriete]: Number(officiel.count),
          comptage: Number(officiel.count),
          substitution: 'officielle',
          origine_substitution: officiel.origine,
          source_url: officiel.sourceUrl || officiel.datasetUrl || officiel.endpoint || null,
          licence: officiel.licence,
        },
      }],
      meta: {
        objectsRead: Number(officiel.count),
        pages: 1,
        bytes: Number(officiel.bytes || 0),
        latencyMs: Number(officiel.latencyMs || 0),
        responseStatus: officiel.responseStatus ?? null,
        source: {
          name: officiel.sourceNom,
          endpoint: officiel.sourceUrl || officiel.datasetUrl || officiel.endpoint || null,
          url: officiel.sourceUrl || officiel.datasetUrl || officiel.endpoint || null,
          license: officiel.licence,
          origine: officiel.origine,
        },
        fallback: false,
        note: `Source ouverte officielle : ${officiel.sourceNom} — ${officiel.origine} · licence : ${officiel.licence} · portée : ${substitution.portee}.`,
        substitution,
      },
    };
  };
  for (const layer of equivalentsDistincts) {
    const modele = EQUIVALENTS_MONDE[layer];
    const officiel = sourcesOfficielles?.resultats?.[layer] || null;
    if (officiel && Number.isFinite(Number(officiel.count)) && Number(officiel.count) > 0) {
      couches[layer] = construireCoucheOfficielle(layer, officiel);
      continue;
    }
    const count = osm?.ok ? osm.equivalentCounts?.[layer] : null;
    if (osm?.ok && Number.isFinite(count) && count > 0) {
      const substitution = {
        couche: layer,
        type: 'osm',
        source: modele.nom,
        sourceUrl: 'https://www.openstreetmap.org/',
        origine: modele.origine,
        license: modele.licence,
        licence: modele.licence,
        endpoint: osm.endpoint,
        pays: origine?.pays || null,
        paysCode: origine?.paysCode || null,
        iso3: metaPays?.iso3 || origine?.iso3 || null,
        objetsLus: count,
        portee: 'bbox du territoire résolu (source ouverte mondiale, aucune table par pays)',
      };
      substitutions.push(substitution);
      couches[layer] = {
        ok: true,
        features: [{
          id: `osm:${layer}:substitut`,
          title: modele.titre,
          lat: Number(origine.lat),
          lon: Number(origine.lon),
          properties: {
            [modele.propriete]: count,
            comptage: count,
            substitution: layer,
            origine_substitution: modele.origine,
          },
        }],
        meta: {
          objectsRead: count,
          pages: 1,
          bytes: osm.bytes,
          latencyMs: osm.latencyMs,
          responseStatus: osm.responseStatus,
          source: { name: modele.nom, endpoint: osm.endpoint, license: modele.licence },
          fallback: false,
          note: `${modele.origine} Mesure OpenStreetMap réelle, pas un acte officiel.`,
          substitution,
        },
      };
      continue;
    }
    let territoire = null;
    let osmElargi = null;
    let detailElargi = null;
    if ((decouverteOfficielle || options.elargirBbox === true) && (count == null || count <= 0)) {
      territoire = await obtenirBboxElargie();
      if (territoire?.bbox) {
        if (decouverteOfficielle) {
          const offElargi = await chercherSourcesOfficielles({ origine, bbox: territoire.bbox, layers: [layer], contexte: lieuContexte }, contexte);
          const officielElargi = offElargi?.resultats?.[layer] || null;
          if (officielElargi && Number.isFinite(Number(officielElargi.count)) && Number(officielElargi.count) > 0) {
            couches[layer] = construireCoucheOfficielle(
              layer,
              officielElargi,
              `${officielElargi.portee} — bbox élargie au territoire résolu (${territoire.label || lieuContexte.label})`,
            );
            continue;
          }
        }
        osmElargi = await donneesOsmMonde({
          bbox: territoire.bbox,
          besoinComptes: false,
          equivalents: [layer],
          options: {
            ...contexte,
            overpassEssais: 1,
            overpassTimeoutMs: 12000,
            ...(Array.isArray(contexte.overpassEndpoints) && contexte.overpassEndpoints.length
              ? {}
              : { overpassEndpoints: endpointsOverpassPourBbox(territoire.bbox).slice(0, 3) }),
          },
        });
        const countElargi = osmElargi?.ok ? osmElargi.equivalentCounts?.[layer] : null;
        if (osmElargi?.ok && Number.isFinite(countElargi) && countElargi > 0) {
          const portee = `bbox élargie au territoire résolu — fenêtre ${arrondir((territoire.bbox[2] - territoire.bbox[0]), 2)}° × ${arrondir((territoire.bbox[3] - territoire.bbox[1]), 2)}° autour du centre de ${territoire.label || lieuContexte.label}`;
          const substitution = {
            couche: layer,
            type: 'osm',
            source: modele.nom,
            sourceUrl: 'https://www.openstreetmap.org/',
            origine: modele.origine,
            license: modele.licence,
            licence: modele.licence,
            endpoint: osmElargi.endpoint,
            pays: origine?.pays || null,
            paysCode: origine?.paysCode || null,
            iso3: metaPays?.iso3 || origine?.iso3 || null,
            objetsLus: countElargi,
            portee,
          };
          substitutions.push(substitution);
          couches[layer] = {
            ok: true,
            features: [{
              id: `osm:${layer}:substitut-elargi`,
              title: modele.titre,
              lat: Number(origine.lat),
              lon: Number(origine.lon),
              properties: {
                [modele.propriete]: countElargi,
                comptage: countElargi,
                substitution: layer,
                origine_substitution: modele.origine,
              },
            }],
            meta: {
              objectsRead: countElargi,
              pages: 1,
              bytes: osmElargi.bytes,
              latencyMs: osmElargi.latencyMs,
              responseStatus: osmElargi.responseStatus,
              source: { name: modele.nom, endpoint: osmElargi.endpoint, license: modele.licence },
              fallback: false,
              note: `${modele.origine} Mesure OpenStreetMap réelle, pas un acte officiel. Portée : ${portee} (${territoire.source || 'territoire résolu'} ; aucun pays entier).`,
              substitution,
            },
          };
          continue;
        }
        const c = osmElargi?.ok ? osmElargi.equivalentCounts?.[layer] : null;
        detailElargi = osmElargi?.ok
          ? (c == null ? 'comptage Overpass élargi absent' : `0 objet OSM dans la bbox élargie (${territoire.label || lieuContexte.label})`)
          : (osmElargi?.reason || 'Overpass indisponible sur la bbox élargie');
      }
    }
    const detailBase = !osm?.ok
      ? (osm?.reason || 'Overpass indisponible')
      : (count == null ? 'comptage Overpass absent dans la réponse' : '0 objet OSM dans la bbox');
    const detailOfficiel = sourcesOfficielles
      ? (sourcesOfficielles.portails?.length
        ? `portails officiels testés : ${sourcesOfficielles.portails.map((p) => p.nom).join(', ')} ; aucune source officielle ne fournit de comptage réel dans la zone`
        : 'aucun portail open data officiel découvert pour ce pays')
      : 'découverte officielle non exécutée';
    const detail = [detailBase, detailOfficiel, detailElargi].filter(Boolean).join(' ; ');
    nonSupportees.push(layer);
    couches[layer] = entreeBloquee({
      reason: raisonEquivalentAbsent(layer, origine?.pays, detail),
      objectsRead: 0,
      pages: 1,
      bytes: Number(osm?.bytes || 0) + Number(osmElargi?.bytes || 0),
      latencyMs: Number(osm?.latencyMs || 0) + Number(osmElargi?.latencyMs || 0),
      responseStatus: osmElargi?.responseStatus ?? osm?.responseStatus ?? null,
      portailsTestes: (sourcesOfficielles?.portails || []).map((p) => ({
        nom: p.nom, url: p.url, host: p.host, type: p.type, origine: p.origine,
      })),
    }, `Couche ${layer} indisponible`);
  }
  for (const layer of zonesDemandees) {
    if (layer !== 'marches-publics-boamp') {
      zones[layer] = entreeBloquee({ reason: `Couche publiée « ${layer} » indisponible hors France.` });
      continue;
    }
    if (!ted?.ok) {
      zones[layer] = entreeBloquee(ted?.blocked, 'Marchés publics TED indisponibles');
      continue;
    }
    zones[layer] = {
      ok: true,
      features: [ted.feature],
      meta: ted.meta,
    };
  }

  const couchesReelles = [
    ...Object.keys(couches).filter((layer) => couches[layer]?.ok),
    ...(wfs.roads?.ok ? ['wfs:roads'] : []),
    ...(zones['marches-publics-boamp']?.ok ? ['zones:marches-publics-boamp'] : []),
  ];
  const infoFournisseur = fournisseurInfos(origine.fournisseur);
  const pointsReels = Array.isArray(osm?.pointsReels) ? osm.pointsReels : [];
  return {
    couches,
    wfs,
    zones,
    pointsReels,
    etranger: {
      pays: origine.pays || null,
      paysCode: origine.paysCode || null,
      iso3: metaPays?.iso3 || origine.iso3 || null,
      region: origine.region || null,
      forme: origine.forme || 'point',
      fournisseurGeocodage: origine.fournisseur || null,
      sourceGeocodage: origine.source || infoFournisseur.label,
      bbox,
      couchesReelles,
      couchesNonSupportees: nonSupportees,
      substitutions,
      sourcesOfficielles: sourcesOfficielles
        ? {
          active: true,
          portails: (sourcesOfficielles.portails || []).map((p) => ({
            nom: p.nom, url: p.url, host: p.host, type: p.type, origine: p.origine,
          })),
          portailsSource: sourcesOfficielles.portailsSource || null,
          portailsEndpoint: sourcesOfficielles.portailsEndpoint || null,
          portailsLicense: sourcesOfficielles.portailsLicense || null,
          resultats: Object.fromEntries(equivalentsDistincts.map((layer) => {
            const r = sourcesOfficielles.resultats?.[layer];
            return [layer, r
              ? {
                trouve: true,
                source: r.sourceNom,
                url: r.sourceUrl || r.datasetUrl || r.endpoint || null,
                licence: r.licence,
                origine: r.origine,
                portee: r.portee,
                objetsLus: r.count,
                dataset: r.dataset || null,
              }
              : { trouve: false }];
          })),
        }
        : { active: false, portails: [], resultats: {} },
      pointsReelsGeolocalises: pointsReels.length,
      categorieOsm: categorie
        ? {
          libelle: categorie.libelle || null,
          source: categorie.source,
          selecteurs: categorie.selecteurs || [],
          categories: categorie.categories || [],
          repliGenerique: Boolean(osm?.repliGenerique),
          objetsGeolocalises: Number(osm?.features?.entreprises?.length || 0),
          ...(categorie.raison ? { raison: categorie.raison } : {}),
        }
        : null,
      note: 'Couches mondiales réelles lues par pays/territoire ; aucune valeur France réutilisée hors France. DVF/cadastre/permis : sources ouvertes officielles découvertes dynamiquement (Wikidata P8402 → CKAN/DCAT → comptage réel) prioritaires ; repli OpenStreetMap seulement si aucune source officielle exploitable, et signalé alors comme mesure OSM, pas un acte officiel.',
    },
  };
}
