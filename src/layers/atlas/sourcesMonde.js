/* ATLAS — couches réelles par pays pour les simulations étrangères (étape 20).
 *
 * Aucune table de pays et aucun chiffre figé : chaque couche est lue à l'appel
 * dans une source ouverte réelle, pour le territoire résolu par
 * `geocodageMonde.js` :
 *   - population : Eurostat (NUTS), population publiée par Nominatim, puis
 *     Banque mondiale `SP.POP.TOTL` en repli ;
 *   - commerces/services, adresses et voiries : comptages exacts OpenStreetMap
 *     via Overpass (plusieurs serveurs en repli) ;
 *   - risques localisés : signaux mesurés Open-Meteo (météo actuelle et
 *     qualité de l'air CAMS) aux seuils documentés ;
 *   - marchés publics : avis TED (Commission européenne) sur 12 mois.
 *
 * Les couches France sans équivalent mondial ouvert (DVF, cadastre, permis)
 * restent bloquées avec un motif nommé et chiffré : jamais de valeur inventée.
 */
import {
  NATURAL_EARTH_PATH,
  USER_AGENT_GEOCODAGE,
  fournisseurInfos,
  paysNaturalEarthContenant,
  requeteJsonMonde as requeteJsonMondeGeocodage,
} from './geocodageMonde.js';

export const EUROSTAT_POPULATION_ENDPOINT = 'https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/demo_r_pjanaggr3';
export const WORLD_BANK_API = 'https://api.worldbank.org/v2';
export const OPEN_METEO_FORECAST_ENDPOINT = 'https://api.open-meteo.com/v1/forecast';
export const OPEN_METEO_AIR_ENDPOINT = 'https://air-quality-api.open-meteo.com/v1/air-quality';
export const TED_SEARCH_ENDPOINT = 'https://api.ted.europa.eu/v3/notices/search';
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

const RAISONS_COUCHES_NON_SUPPORTEES = Object.freeze({
  dvf: 'Aucune source mondiale ouverte de ventes immobilières géolocalisées (DVF) n’est disponible pour ce pays ; la couche France ne s’applique pas hors France.',
  cadastre: 'Aucune source mondiale ouverte de parcelles cadastrales n’est disponible pour ce pays ; la couche France ne s’applique pas hors France.',
  permis: 'Aucune source mondiale ouverte des permis de construire n’est disponible pour ce pays ; la couche France ne s’applique pas hors France.',
});

export function resetSourcesMondeCaches() {
  CACHE_SOURCES.clear();
}

const maintenant = (options = {}) => (typeof options.clock === 'function' ? Number(options.clock()) : Date.now());
const arrondir = (value, digits = 6) => {
  const factor = 10 ** digits;
  return Math.round(Number(value) * factor) / factor;
};

function cacheActif(options) {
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

async function requeteJsonReessai(url, options = {}, extra = {}) {
  const essais = Math.max(1, Math.trunc(Number(extra.essais) || 2));
  let derniere = null;
  for (let i = 0; i < essais; i += 1) {
    derniere = await requeteJson(url, options, extra);
    if (derniere.ok && derniere.data != null) return derniere;
  }
  return derniere;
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
  const res = await requeteJsonReessai(url, options, { essais: 2 });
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
    title: `Population — ${origine?.region || origine?.pays || origine?.label || 'territoire'}`,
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
    const res = await requeteJsonReessai(url, options, { essais: 2, timeoutMs: 12000 });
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
        endpoint: url,
        license: 'CC BY 4.0 (Banque mondiale)',
        bytes: res.bytes,
        latencyMs: res.latencyMs,
        responseStatus: res.status,
        note: note || `Population nationale du pays (${meta?.nom || code})${row?.date ? ` (${row.date})` : ''}`,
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

/** Comptages exacts OpenStreetMap (commerces/services, adresses, voiries) via Overpass. */
export async function comptesOsmMonde(bbox, options = {}) {
  if (!Array.isArray(bbox) || bbox.length !== 4 || bbox.map(Number).some((n) => !Number.isFinite(n))) {
    return { ok: false, reason: 'bbox invalide pour le comptage OpenStreetMap', bytes: 0, latencyMs: 0, responseStatus: null, attempts: [] };
  }
  const key = `osm:${bbox.map((n) => arrondir(n, 5)).join(',')}`;
  const cached = cacheLire(key, options);
  if (cached) return cached;
  const fetchImpl = options.fetchImpl || ((...args) => fetch(...args));
  const query = requeteOverpassComptes(bbox);
  const endpoints = Array.isArray(options.overpassEndpoints) && options.overpassEndpoints.length
    ? options.overpassEndpoints
    : endpointsOverpassPourBbox(bbox);
  const attempts = [];
  let totalBytes = 0;
  let totalLatency = 0;
  for (let index = 0; index < endpoints.length; index += 1) {
    const endpoint = endpoints[index];
    const timeoutMs = endpoint.includes('maps.vk.com') ? 45000 : endpoint.includes('ovp.dresel.systems') ? 35000 : 20000;
    const res = await requeteJson(endpoint, options, {
      method: 'POST',
      timeoutMs,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `data=${encodeURIComponent(query)}`,
    });
    totalBytes += res.bytes;
    totalLatency += res.latencyMs;
    const elements = res.ok && Array.isArray(res.data?.elements) ? res.data.elements : [];
    const counts = elements
      .filter((element) => element?.type === 'count')
      .map((element) => {
        const total = Number(element?.tags?.total);
        return Number.isFinite(total) && total >= 0 ? total : null;
      });
    const valide = counts.length >= 3 && counts.slice(0, 3).every((value) => value != null);
    attempts.push({
      endpoint,
      ok: valide,
      httpStatus: res.status,
      reason: valide ? null : (res.error || 'Réponse Overpass sans les trois comptages'),
      bytes: res.bytes,
      latencyMs: res.latencyMs,
    });
    if (valide) {
      const resultat = {
        ok: true,
        affaires: counts[0],
        adresses: counts[1],
        routes: counts[2],
        endpoint,
        timestamp: res.data?.osm3s?.timestamp_osm_base || null,
        bytes: totalBytes,
        latencyMs: totalLatency,
        responseStatus: res.status,
        attempts,
      };
      cacheEcrire(key, resultat, options, 15 * 60 * 1000);
      return resultat;
    }
  }
  return {
    ok: false,
    reason: `Comptage OpenStreetMap indisponible sur tous les serveurs Overpass (${attempts.map((a) => `${a.endpoint}:${a.reason || 'échec'}`).join(' ; ')})`,
    bytes: totalBytes,
    latencyMs: totalLatency,
    responseStatus: attempts[attempts.length - 1]?.httpStatus ?? null,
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
      title: 'Signaux météo et qualité de l’air mesurés (Open-Meteo)',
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
      title: `Marchés publics TED — ${origine?.pays || iso3} (depuis ${depuis})`,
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
      label: 'TED',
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

function entreeDepuisFeature(resultat, layerId) {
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
export async function collecterDonneesMonde({ origine, bbox, recipe, env, options = {} }) {
  const couches = {};
  const wfs = {};
  const zones = {};
  const contexte = { ...options, env: options.env || env };
  const couchesDemandees = Array.isArray(recipe?.couches) ? recipe.couches : [];
  const wfsDemandes = Array.isArray(recipe?.wfs) ? recipe.wfs : [];
  const zonesDemandees = Array.isArray(recipe?.zones) ? recipe.zones : [];
  const nonSupportees = [];

  for (const layer of couchesDemandees) {
    if (Object.prototype.hasOwnProperty.call(RAISONS_COUCHES_NON_SUPPORTEES, layer)) {
      nonSupportees.push(layer);
      couches[layer] = entreeBloquee({
        reason: RAISONS_COUCHES_NON_SUPPORTEES[layer],
        objectsRead: 0,
        pages: 0,
        bytes: 0,
        latencyMs: 0,
        responseStatus: null,
      });
    }
  }

  const besoinPopulation = couchesDemandees.includes('population');
  const besoinOsm = couchesDemandees.some((layer) => layer === 'entreprises' || layer === 'ban')
    || wfsDemandes.includes('roads');
  const besoinRisques = couchesDemandees.includes('georisques');
  const besoinTed = zonesDemandees.includes('marches-publics-boamp');

  const [population, osm, risques, ted, metaPays] = await Promise.all([
    besoinPopulation ? populationMonde(origine, contexte) : Promise.resolve(null),
    besoinOsm ? comptesOsmMonde(bbox, contexte) : Promise.resolve(null),
    besoinRisques ? risquesOpenMeteo(origine, contexte) : Promise.resolve(null),
    besoinTed ? avisTedMonde(origine, contexte) : Promise.resolve(null),
    (origine?.iso3 || besoinTed || besoinPopulation) && (origine?.paysCode || origine?.iso3)
      ? resoudreMetaPaysMonde(origine, contexte)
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
  if (besoinOsm) {
    for (const layer of couchesDemandees) {
      if (layer !== 'entreprises' && layer !== 'ban') continue;
      if (!osm?.ok) {
        couches[layer] = entreeBloquee(osm, 'Comptage OpenStreetMap indisponible');
        continue;
      }
      const valeur = layer === 'entreprises' ? osm.affaires : osm.adresses;
      const propriete = layer === 'entreprises' ? 'etablissements' : 'adresses';
      couches[layer] = {
        ok: true,
        features: [{
          id: `osm:${layer}`,
          title: layer === 'entreprises'
            ? 'Commerces et services OpenStreetMap (comptage exact)'
            : 'Adresses OpenStreetMap (comptage exact)',
          lat: Number(origine.lat),
          lon: Number(origine.lon),
          properties: { [propriete]: valeur, comptage: valeur, osm_timestamp: osm.timestamp },
        }],
        meta: {
          objectsRead: valeur,
          pages: 1,
          bytes: osm.bytes,
          latencyMs: osm.latencyMs,
          responseStatus: osm.responseStatus,
          source: {
            name: layer === 'entreprises'
              ? 'OpenStreetMap / Overpass — commerces et services'
              : 'OpenStreetMap / Overpass — adresses',
            endpoint: osm.endpoint,
            license: 'ODbL 1.0 (OpenStreetMap)',
          },
          fallback: false,
        },
      };
    }
  }
  for (const layer of wfsDemandes) {
    if (layer !== 'roads') {
      wfs[layer] = entreeBloquee({ reason: `Couche WFS mondiale « ${layer} » non supportée hors France.` });
      continue;
    }
    if (!osm?.ok) {
      wfs.roads = entreeBloquee(osm, 'Voirie OpenStreetMap indisponible');
      continue;
    }
    wfs.roads = {
      ok: true,
      features: [{
        id: 'osm:roads',
        title: 'Voirie OpenStreetMap (comptage exact)',
        lat: Number(origine.lat),
        lon: Number(origine.lon),
        properties: { routes: osm.routes, comptage: osm.routes, osm_timestamp: osm.timestamp },
      }],
      meta: {
        objectsRead: osm.routes,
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
  return {
    couches,
    wfs,
    zones,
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
      note: 'Couches mondiales réelles lues par pays/territoire ; aucune valeur France réutilisée hors France.',
    },
  };
}
