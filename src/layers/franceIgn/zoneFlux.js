/**
 * Flux par zone pour les grosses couches françaises hors WFS linéaire :
 * BAN (adresses), Cadastre (parcelles Etalab), DVF (ventes par commune) et
 * Géorisques (dangers, WFS bbox).
 *
 * Aucun typeName ni URL de couche n'est écrit en dur : les couches WFS sont
 * choisies dans GetCapabilities par leur titre et leur édition ; la base de
 * l'API cadastre est lue dans l'annuaire data.gouv.fr ; les millésimes DVF et
 * les communes viennent des listes publiées par les services. Chaque réponse
 * ne contient que la zone demandée, page par page, avec les géométries
 * complètes. Un plafond ou une panne lève une `ZoneFluxError` chiffrée
 * (objets, pages, octets, latence, demande, réponse) : jamais de coupe
 * silencieuse. Le cache est court (TTL) et borné par zones.
 */
import {
  parseBbox,
  parseCapabilities,
  selectFeatureType,
  withGeopfApiKey,
} from './wfsFlux.js';

export { withGeopfApiKey };

export const ZONE_FLUX_CACHE_TTL_MS = 5 * 60 * 1000;
export const ZONE_FLUX_DISCOVERY_TTL_MS = 10 * 60 * 1000;
// Aucun plafond interne de lecture par défaut : les constantes restent des
// bornes explicites surchargeables (tests, appels ciblés). Une lecture
// complète se découpe par curseur (`startIndex`/`slicePages`) si besoin.
export const ZONE_FLUX_MAX_OBJECTS = Number.MAX_SAFE_INTEGER;
export const ZONE_FLUX_MAX_PAGES = Number.MAX_SAFE_INTEGER;
export const ZONE_FLUX_MAX_BYTES = Number.MAX_SAFE_INTEGER;
export const ZONE_FLUX_MAX_CACHE_ENTRIES = 24;
export const ZONE_FLUX_MAX_COMMUNES = Number.MAX_SAFE_INTEGER;

/** Statuts amont qui peuvent réussir plus tard sans changer la requête. */
export const STATUTS_HTTP_TRANSITOIRES = Object.freeze([408, 425, 500, 502, 503, 504, 520, 522, 523, 524, 529]);

/** Vrai pour une panne réseau, un délai dépassé ou un statut 5xx/408/425. */
export function estStatutTransitoire(status) {
  if (status == null || status === '') return true;
  const value = Number(status);
  if (!Number.isFinite(value)) return true;
  return STATUTS_HTTP_TRANSITOIRES.includes(value);
}

const GEOPF_ENDPOINT = 'https://data.geopf.fr/wfs/ows';
const GEORISQUES_ENDPOINT = 'https://www.georisques.gouv.fr/services';
const CADASTRE_BASE_DEFAULT = 'https://cadastre.data.gouv.fr/bundler/cadastre-etalab';
const CADASTRE_DATASERVICE_URL = 'https://www.data.gouv.fr/api/1/dataservices/?q=cadastre&page_size=20';
const DVF_BASE = 'https://files.data.gouv.fr/geo-dvf/latest/csv/';
// Origine finale découverte après la redirection officielle de files.data.gouv.fr :
// les fichiers suivants évitent un sous-requête de redirection dans le Worker.
let DVF_DIRECT_BASE = null;
const DVF_STRING_POOL = new Map();
function internDvfString(value) {
  if (typeof value !== 'string' || value.length > 64) return value;
  const existant = DVF_STRING_POOL.get(value);
  if (existant !== undefined) return existant;
  if (DVF_STRING_POOL.size >= 8000) return value;
  DVF_STRING_POOL.set(value, value);
  return value;
}
const DVF_OFFICIAL_DATASET = 'https://www.data.gouv.fr/fr/datasets/demandes-de-valeurs-foncieres/';
const DVF_ABSENCE_NOTE = 'source officielle DVF (DGFiP via data.gouv.fr) : l’Alsace, la Moselle et Mayotte ne sont pas publiées (Livre foncier ou régime local)';
const DVF_ABSENCE_SOURCES = Object.freeze([
  Object.freeze({
    source: 'DGFiP — DVF (data.gouv.fr)',
    url: DVF_OFFICIAL_DATASET,
    reponse: 'HTTP 200 ; périmètre officiel : hors Alsace (67/68), Moselle (57) et Mayotte (976) ; 6 fichiers nationaux .txt.zip 200',
  }),
  Object.freeze({
    source: 'DGFiP — geo-dvf fichiers départementaux 2021–2025',
    url: DVF_BASE,
    reponse: 'HTTP 404 NoSuchKey pour 57/67/68/976 à chaque millésime 2021–2025 ; témoin 75 : HTTP 200',
  }),
  Object.freeze({
    source: 'DGFiP — DVF géolocalisées 2021 S2–2026 S1',
    url: 'https://www.data.gouv.fr/fr/datasets/demandes-de-valeurs-foncieres-geolocalisees/',
    reponse: 'HTTP 200 ; 7 ressources dérivées de la DVF DGFiP (même exclusion)',
  }),
  Object.freeze({
    source: 'Cerema — DVF+ open-data API mutations',
    url: 'https://apidf-preprod.cerema.fr/dvf_opendata/mutations/?code_insee=57463',
    reponse: 'HTTP 200 {"count":0} pour 57463, 67482, 68066, 97611 ; témoin 54395 : count=33433',
  }),
  Object.freeze({
    source: 'Livre foncier Alsace-Moselle (EPELFI / AMALFI)',
    url: 'https://livrefoncier.alsace-moselle.fr/',
    reponse: 'HTTP 200 ; copies délivrées à la demande (payantes), aucune base ouverte de mutations',
  }),
  Object.freeze({
    source: 'Compilation data.gouv.fr non officielle',
    url: 'https://www.data.gouv.fr/fr/datasets/compilation-des-donnees-de-valeurs-foncieres-dvf-par-departement/',
    reponse: 'HTTP 200 ; 57/67/68 : en-tête seul (664 o, 0 ligne), 976 absent ; écartée (non officielle)',
  }),
]);
export const GEO_API_COMMUNES = 'https://geo.api.gouv.fr/communes';

const COMMUNE_DISCOVERY = Object.freeze({
  allTitles: Object.freeze([/limites?\s+administratives?/i, /-\s*commune\s*$/i]),
  excludeTitles: Object.freeze([/associ[eé]e|d[ée]l[ée]gu[ée]e|chef[- ]lieu|arrondissement/i]),
});

const BAN_DISCOVERY = Object.freeze({
  allTitles: Object.freeze([/base\s+adresse\s+nationale/i]),
  excludeTitles: Object.freeze([/BAN\s*PLUS|diff[ée]rentiel|BD\s*TOPO/i]),
});

/** Les 9 familles de dangers Géorisques, reconnues par titre dans le WFS. */
const GEORISQUES_DANGERS = Object.freeze([
  Object.freeze({ key: 'sismique', label: 'Zonage sismique', allTitles: Object.freeze([/zonage\s+sismique/i]) }), // i18n-ignore: libellé ATLAS en français
  Object.freeze({ key: 'cavites', label: 'Cavités souterraines', allTitles: Object.freeze([/cavit[ée]s?\s+souterraines/i]) }), // i18n-ignore: libellé ATLAS en français
  Object.freeze({ key: 'mouvements', label: 'Mouvements de terrain', allTitles: Object.freeze([/^mouvements?\s+de\s+terrain/i]) }), // i18n-ignore: libellé ATLAS en français
  Object.freeze({ key: 'nucleaire', label: 'Installations nucléaires', allTitles: Object.freeze([/installations?\s+nucl[ée]aires/i]) }), // i18n-ignore: libellé ATLAS en français
  Object.freeze({ key: 'pollueurs', label: 'Établissements pollueurs', allTitles: Object.freeze([/[ée]tablissements?\s+pollueurs/i]) }), // i18n-ignore: libellé ATLAS en français
  Object.freeze({ key: 'gaz', label: 'Canalisations de gaz naturel', allTitles: Object.freeze([/canalisations?.*gaz\s+naturel/i]) }), // i18n-ignore: libellé ATLAS en français
  Object.freeze({ key: 'hydrocarbures', label: 'Canalisations d’hydrocarbures', allTitles: Object.freeze([/canalisations?.*hydrocarbures/i]) }), // i18n-ignore: libellé ATLAS en français
  Object.freeze({ key: 'produits_chimiques', label: 'Canalisations de produits chimiques', allTitles: Object.freeze([/canalisations?.*produits?\s+chimiques/i]) }), // i18n-ignore: libellé ATLAS en français
  Object.freeze({ key: 'tri', label: 'Territoires à risque d’inondation (TRI)', allTitles: Object.freeze([/p[ée]rim[èe]tre\s+de\s+TRI/i]) }), // i18n-ignore: libellé ATLAS en français
]);

export const ZONE_FLUX_LAYERS = Object.freeze({
  ban: Object.freeze({
    key: 'ban',
    id: 'fr-ban-adresses',
    label: 'Adresses (BAN — flux par zone)', // i18n-ignore: libellé ATLAS en français
    unit: 'adresses',
    fallbackLayer: 'fr-ban-adresses',
    geometry: 'point',
    minZoom: 250,
    source: Object.freeze({
      name: 'Base Adresse Nationale — WFS data.geopf.fr',
      endpoint: GEOPF_ENDPOINT,
      license: 'Licence Ouverte 2.0',
    }),
    endpoint: GEOPF_ENDPOINT,
    discovery: BAN_DISCOVERY,
  }),
  cadastre: Object.freeze({
    key: 'cadastre',
    id: 'fr-cadastre-parcels',
    label: 'Parcelles cadastrales (Etalab — flux par commune)', // i18n-ignore: libellé ATLAS en français
    unit: 'parcelles',
    fallbackLayer: 'fr-cadastre-parcels',
    geometry: 'polygon',
    minZoom: 180,
    source: Object.freeze({
      name: 'API Cadastre Etalab — parcelles par commune',
      endpoint: 'https://cadastre.data.gouv.fr/bundler/cadastre-etalab',
      license: 'Licence Ouverte 2.0',
    }),
  }),
  dvf: Object.freeze({
    key: 'dvf',
    id: 'fr-dvf-sales',
    label: 'Ventes immobilières (DVF — flux par commune)', // i18n-ignore: libellé ATLAS en français
    unit: 'ventes',
    fallbackLayer: 'fr-dvf-sales',
    geometry: 'point',
    minZoom: 250,
    source: Object.freeze({
      name: 'DVF — fichiers communaux ciblés (files.data.gouv.fr)',
      endpoint: DVF_BASE,
      license: 'Licence Ouverte 2.0',
    }),
  }),
  georisques: Object.freeze({
    key: 'georisques',
    id: 'fr-georisques-risks',
    label: 'Risques localisés (Géorisques — flux WFS par zone)', // i18n-ignore: libellé ATLAS en français
    unit: 'objets',
    fallbackLayer: 'fr-georisques-risks',
    geometry: 'mixed',
    minZoom: 120,
    source: Object.freeze({
      name: 'Géorisques WFS — dangers par zone',
      endpoint: GEORISQUES_ENDPOINT,
      license: 'Licence Ouverte 2.0',
    }),
    endpoint: GEORISQUES_ENDPOINT,
    dangers: GEORISQUES_DANGERS,
  }),
  entreprises: Object.freeze({
    key: 'entreprises',
    id: 'fr-entreprises',
    label: 'Entreprises et établissements actifs (SIRENE — API Recherche d’Entreprises, flux par zone)', // i18n-ignore: libellé ATLAS en français
    unit: 'établissements',
    fallbackLayer: 'fr-entreprises',
    geometry: 'point',
    minZoom: 250,
    source: Object.freeze({
      name: 'API Recherche d’Entreprises (SIRENE) — flux par zone',
      endpoint: 'découvert dans data.gouv.fr dataservices',
      license: 'Licence Ouverte 2.0',
    }),
  }),
  population: Object.freeze({
    key: 'population',
    id: 'fr-population-communes',
    label: 'Population légale par commune (INSEE Melodi — flux par zone)', // i18n-ignore: libellé ATLAS en français
    unit: 'communes',
    fallbackLayer: 'fr-population-communes',
    geometry: 'point',
    minZoom: 80,
    source: Object.freeze({
      name: 'INSEE Melodi — populations de référence par commune',
      endpoint: 'découvert dans data.gouv.fr dataservices',
      license: 'Licence Ouverte 2.0',
    }),
  }),
  permis: Object.freeze({
    key: 'permis',
    id: 'fr-permis-construire',
    label: 'Permis de construire et autorisations d’urbanisme (Sitadel / SDES — flux par commune)', // i18n-ignore: libellé ATLAS en français
    unit: 'autorisations',
    fallbackLayer: 'fr-permis-construire',
    geometry: 'point',
    minZoom: 160,
    source: Object.freeze({
      name: 'SDES DiDo — Sitadel, autorisations d’urbanisme par commune',
      endpoint: 'découvert dans data.gouv.fr datasets',
      license: 'Licence Ouverte 2.0',
    }),
  }),
});

const ALIASES = Object.freeze({
  'fr-ban-adresses': 'ban',
  'fr-cadastre-parcels': 'cadastre',
  'fr-dvf-sales': 'dvf',
  'fr-georisques-risks': 'georisques',
  'france-georisques': 'georisques',
  'fr-entreprises': 'entreprises',
  'fr-population-communes': 'population',
  'fr-permis-construire': 'permis',
});

export const ZONE_FLUX_ALLOWED_HOSTS = Object.freeze(new Set([
  'data.geopf.fr',
  'www.georisques.gouv.fr',
  'cadastre.data.gouv.fr',
  'www.data.gouv.fr',
  'files.data.gouv.fr',
  'geo.api.gouv.fr',
  'data.europa.eu',
]));

export class ZoneFluxError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = 'ZoneFluxError';
    this.details = details;
    this.blocked = details;
  }
}

function blockage(reason, fields = {}) {
  return {
    reason,
    request: fields.request ?? null,
    responseStatus: fields.responseStatus ?? null,
    response: fields.response ?? null,
    objectsRead: fields.objectsRead ?? 0,
    matched: fields.matched ?? null,
    pages: fields.pages ?? 0,
    bytes: fields.bytes ?? 0,
    latencyMs: fields.latencyMs ?? 0,
    limit: fields.limit ?? null,
    layer: fields.layer ?? null,
    provider: fields.provider ?? null,
    typeName: fields.typeName ?? null,
    ...(fields.saturated ? { saturated: true } : {}),
    ...(fields.transitoire ? { transitoire: true } : {}),
    ...(fields.type ?? (fields.saturated ? 'saturation' : fields.transitoire ? 'transitoire' : null)
      ? { type: fields.type ?? (fields.saturated ? 'saturation' : 'transitoire') } : {}),
    ...(fields.code ? { code: fields.code } : {}),
    ...(fields.retryAfterSeconds != null ? { retryAfterSeconds: fields.retryAfterSeconds } : {}),
    ...(fields.resumePage != null ? { resumePage: fields.resumePage } : {}),
    ...(fields.resumeIndex != null ? { resumeIndex: fields.resumeIndex } : {}),
    ...(fields.curseur ? { curseur: fields.curseur } : {}),
    ...(fields.attempts != null ? { attempts: fields.attempts } : {}),
    ...(fields.sourceUrl ? { sourceUrl: fields.sourceUrl } : {}),
    ...(fields.explication ? { explication: fields.explication } : {}),
    ...(fields.sourcesTestees ? { sourcesTestees: fields.sourcesTestees } : {}),
    at: fields.at ?? null,
  };
}

const nowMs = (clock) => (typeof clock === 'function' ? Number(clock()) : Date.now());
const byteLength = (text) => new TextEncoder().encode(String(text ?? '')).byteLength;
const plusSignal = (timeoutMs) => (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
  ? AbortSignal.timeout(timeoutMs)
  : undefined);
const round6 = (n) => Math.round(Number(n) * 1e6) / 1e6;

const CAPS_CACHE = new Map();
const CAPS_INFLIGHT = new Map();
const COMMUNES_INFLIGHT = new Map();
const DISCOVERY_CACHE = new Map();
const ZONE_CACHE = new Map();
const EXTRA_CACHE_RESETS = new Set();

/** Permet aux modules de flux spécialisés d’enregistrer leur remise à zéro. */
export function registerZoneCacheReset(resetFn) {
  if (typeof resetFn === 'function') EXTRA_CACHE_RESETS.add(resetFn);
}

export function resetZoneFluxCaches() {
  CAPS_CACHE.clear();
  CAPS_INFLIGHT.clear();
  COMMUNES_INFLIGHT.clear();
  DISCOVERY_CACHE.clear();
  ZONE_CACHE.clear();
  for (const resetFn of EXTRA_CACHE_RESETS) {
    try { resetFn(); } catch { /* une remise à zéro ne doit pas bloquer le flux */ }
  }
}

function cacheGet(map, key, clock) {
  const entry = map.get(key);
  if (!entry) return null;
  if (nowMs(clock) >= entry.expiresAt) {
    map.delete(key);
    return null;
  }
  map.delete(key);
  map.set(key, entry);
  return entry.value;
}

function cacheSet(map, key, value, ttlMs, maxEntries, clock) {
  map.delete(key);
  map.set(key, { value, expiresAt: nowMs(clock) + ttlMs });
  while (map.size > maxEntries) map.delete(map.keys().next().value);
}

function layerSpec(layerId) {
  const key = ZONE_FLUX_LAYERS[layerId] ? layerId : ALIASES[layerId];
  return key ? ZONE_FLUX_LAYERS[key] : null;
}

export async function requestText(url, fetchImpl, clock, {
  timeoutMs = 30000,
  accept = 'application/json, application/xml, text/xml, */*',
  layer = null,
  provider = null,
  objectsRead = 0,
  matched = null,
  pages = 0,
  bytes = 0,
  latencyMs = 0,
  retry = 0,
  retryBaseMs = 150,
} = {}) {
  const started = nowMs(clock);
  const maxRetry = Math.max(0, Number(retry) || 0);
  try {
    let lastResponse = null;
    let lastText = '';
    let lastRetryAfterSeconds = null;
    let attemptsUsed = 0;
    for (let attempt = 0; attempt <= maxRetry; attempt += 1) {
      attemptsUsed = attempt + 1;
      let response;
      try {
        response = await fetchImpl(url, {
          headers: { Accept: accept, 'User-Agent': 'Sextant-ATLAS/1.0 (flux par zone)' },
          signal: plusSignal(timeoutMs),
        });
      } catch (error) {
        if (attempt >= maxRetry) throw error;
        await new Promise((resolve) => setTimeout(resolve, Math.min(2000, (Number(retryBaseMs) || 150) * 2 ** attempt)));
        continue;
      }
      let text = '';
      if (typeof response?.text === 'function') text = await response.text();
      else if (typeof response?.json === 'function') text = JSON.stringify(await response.json());
      lastResponse = response;
      lastText = text;
      const status = Number.isFinite(Number(response?.status)) ? Number(response.status) : null;
      const retryable = status === 429 || status === 502 || status === 503 || status === 504;
      const retryAfterRaw = response?.headers?.get?.('retry-after');
      const retryAfterNumber = Number(retryAfterRaw);
      let retryAfterSeconds = null;
      if (retryAfterRaw != null && retryAfterRaw !== '') {
        if (Number.isFinite(retryAfterNumber) && retryAfterNumber > 0) retryAfterSeconds = Math.ceil(retryAfterNumber);
        else {
          const at = Date.parse(String(retryAfterRaw));
          if (Number.isFinite(at)) {
            const secs = Math.ceil((at - nowMs(clock)) / 1000);
            if (secs > 0) retryAfterSeconds = secs;
          }
        }
      }
      if (retryAfterSeconds != null) lastRetryAfterSeconds = retryAfterSeconds;
      if (!retryable || attempt >= maxRetry) break;
      // Un Retry-After long ne doit pas bloquer une invocation Worker : on
      // renvoie l'état saturé avec le délai à respecter, le front réessaie.
      if (status === 429 && retryAfterSeconds != null && retryAfterSeconds * 1000 > 8000) break;
      const wait = retryAfterSeconds != null
        ? Math.min(8000, retryAfterSeconds * 1000)
        : Math.min(4000, (Number(retryBaseMs) || 150) * 2 ** attempt);
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
    const finalStatus = Number.isFinite(Number(lastResponse?.status)) ? Number(lastResponse.status) : null;
    const saturated = finalStatus === 429;
    const retryAfterSeconds = saturated
      ? (lastRetryAfterSeconds ?? Math.max(1, Math.min(15, Math.ceil(((Number(retryBaseMs) || 150) * 2 ** Math.max(0, maxRetry)) / 1000))))
      : lastRetryAfterSeconds;
    const transitoire = !Boolean(lastResponse?.ok) && !saturated && estStatutTransitoire(finalStatus);
    return {
      ok: Boolean(lastResponse?.ok),
      status: finalStatus,
      text: String(lastText ?? ''),
      bytes: byteLength(lastText),
      latencyMs: Math.max(0, Math.round(nowMs(clock) - started)),
      url,
      saturated,
      transitoire,
      retryAfterSeconds,
      attempts: attemptsUsed,
    };
  } catch (error) {
    const elapsed = Math.max(0, Math.round(nowMs(clock) - started));
    throw new ZoneFluxError('Requête par zone échouée', blockage('Requête par zone échouée', {
      request: url,
      responseStatus: null,
      response: String(error?.message || error).slice(0, 300),
      objectsRead,
      matched,
      pages,
      bytes,
      latencyMs: latencyMs + elapsed,
      layer,
      provider,
      transitoire: true,
    }));
  }
}

function capabilitiesUrl(endpoint) {
  const url = new URL(endpoint);
  url.searchParams.set('service', 'WFS');
  url.searchParams.set('version', '2.0.0');
  url.searchParams.set('request', 'GetCapabilities');
  return url.href;
}

async function readCapabilities(endpoint, { fetchImpl, clock, layer, provider }) {
  const cached = cacheGet(CAPS_CACHE, endpoint, clock);
  if (cached) return { ...cached, cached: true };
  const pending = CAPS_INFLIGHT.get(endpoint);
  if (pending) return pending;
  const task = (async () => {
  const url = capabilitiesUrl(endpoint);
  const res = await requestText(url, fetchImpl, clock, {
    timeoutMs: 45000,
    accept: 'application/xml, text/xml, */*',
    layer,
    provider,
    retry: 1,
  });
  if (!res.ok) {
    throw new ZoneFluxError('GetCapabilities WFS en échec', blockage('GetCapabilities WFS en échec', {
      request: url,
      responseStatus: res.status,
      response: res.text.slice(0, 300),
      bytes: res.bytes,
      latencyMs: res.latencyMs,
      layer,
      provider,
    }));
  }
  let parsed;
  try {
    parsed = parseCapabilities(res.text, { endpoint });
  } catch (error) {
    const details = error?.details || {};
    throw new ZoneFluxError('GetCapabilities WFS illisible', blockage('GetCapabilities WFS illisible', {
      request: url,
      responseStatus: res.status,
      response: res.text.slice(0, 300),
      bytes: res.bytes,
      latencyMs: res.latencyMs,
      layer,
      provider,
    }));
  }
  const value = {
    ...parsed,
    endpoint,
    requestUrl: url,
    status: res.status,
    bytes: res.bytes,
    latencyMs: res.latencyMs,
    cached: false,
  };
  cacheSet(CAPS_CACHE, endpoint, value, ZONE_FLUX_DISCOVERY_TTL_MS, 8, clock);
  return value;
  })();
  CAPS_INFLIGHT.set(endpoint, task);
  try { return await task; } finally { CAPS_INFLIGHT.delete(endpoint); }
}

function compactProperties(props) {
  const out = {};
  for (const [key, value] of Object.entries(props || {})) {
    if (value == null) continue;
    if (['string', 'number', 'boolean'].includes(typeof value)) out[key] = value;
  }
  return out;
}

function closeRing(ring) {
  if (!Array.isArray(ring) || ring.length < 2) return ring;
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (first[0] === last[0] && first[1] === last[1]) return ring;
  return [...ring, [first[0], first[1]]];
}

function haversineKm(a, b) {
  const rad = Math.PI / 180;
  const dLat = (b[1] - a[1]) * rad;
  const dLon = (b[0] - a[0]) * rad;
  const lat1 = a[1] * rad;
  const lat2 = b[1] * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 6371.0088 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}

function geometryToParts(geometry, { asLines = false } = {}) {
  if (!geometry || typeof geometry !== 'object') return { kind: 'none' };
  const type = String(geometry.type || '');
  const coords = geometry.coordinates;
  if (type === 'Point') {
    if (!Array.isArray(coords) || coords.length < 2) throw new Error('Point sans coordonnées');
    const lon = Number(coords[0]);
    const lat = Number(coords[1]);
    if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon) > 180 || Math.abs(lat) > 90)
      throw new Error('Coordonnée hors limites [-180,180] × [-90,90]');
    return { kind: 'point', lat, lon };
  }
  if (type === 'MultiPoint') {
    const points = [];
    for (const point of Array.isArray(coords) ? coords : []) {
      if (!Array.isArray(point) || point.length < 2) continue;
      const lon = Number(point[0]);
      const lat = Number(point[1]);
      if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon) > 180 || Math.abs(lat) > 90)
        throw new Error('Coordonnée hors limites [-180,180] × [-90,90]');
      points.push([lon, lat]);
    }
    return { kind: 'multipoint', points };
  }
  const isPolygon = /^(Multi)?Polygon$/i.test(type);
  const isLine = /^(Multi)?LineString$/i.test(type);
  if (!isPolygon && !isLine) throw new Error(`Géométrie ${type || 'inconnue'} non prise en charge`);
  let rings = [];
  if (type === 'LineString') rings = [coords];
  else if (type === 'MultiLineString') rings = Array.isArray(coords) ? coords : [];
  else if (type === 'Polygon') rings = Array.isArray(coords) ? coords : [];
  else if (type === 'MultiPolygon') rings = Array.isArray(coords) ? coords.flat() : [];
  const parts = [];
  for (const ring of rings) {
    if (!Array.isArray(ring)) continue;
    const part = [];
    for (const point of ring) {
      if (!Array.isArray(point) || point.length < 2) continue;
      const lon = Number(point[0]);
      const lat = Number(point[1]);
      if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon) > 180 || Math.abs(lat) > 90)
        throw new Error('Coordonnée hors limites [-180,180] × [-90,90]');
      part.push([lon, lat]);
    }
    if (!part.length) continue;
    parts.push(isPolygon && !asLines ? closeRing(part) : part);
  }
  if (!parts.length) throw new Error(`Géométrie ${type} vide`);
  return {
    kind: isPolygon ? (asLines ? 'line' : 'polygon') : 'line',
    parts,
  };
}

function boundsAndMetrics(parts) {
  let vertices = 0;
  let lengthKm = 0;
  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;
  for (const part of parts) {
    vertices += part.length;
    for (let i = 0; i < part.length; i += 1) {
      const [lon, lat] = part[i];
      if (lon < minLon) minLon = lon;
      if (lon > maxLon) maxLon = lon;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
      if (i > 0) lengthKm += haversineKm(part[i - 1], part[i]);
    }
  }
  return {
    vertices,
    lengthKm: Math.round(lengthKm * 1000) / 1000,
    bounds: [round6(minLon), round6(minLat), round6(maxLon), round6(maxLat)],
  };
}

function recordFromFeature(feature, {
  layerKey,
  layerId,
  provider,
  sourceName,
  endpoint,
  index = 0,
  titleFn = null,
  kind = layerKey,
  extraProperties = null,
}) {
  const row = feature || {};
  const props = { ...compactProperties(row.properties || {}) };
  if (extraProperties) Object.assign(props, extraProperties);
  const id = String(row.id || props.id || props.gid || props.cleabs || props.code_insee || props.identifiant || `${layerKey}:${index}`);
  const title = titleFn ? titleFn(props, id) : (props.nom || props.nom_officiel || props.title || props.label || id);
  const base = {
    id,
    title,
    kind,
    source: sourceName,
    sourceUrl: endpoint,
    properties: props,
    derived: false,
  };
  if (!row.geometry) {
    return { ...base, geometry: 'none', unplaced: true, parts: [], vertices: 0, lengthKm: 0, bounds: null };
  }
  const converted = geometryToParts(row.geometry);
  if (converted.kind === 'multipoint') {
    return converted.points.map(([lon, lat], pointIndex) => ({
      ...base,
      id: `${id}#${pointIndex}`,
      geometry: 'point',
      lat,
      lon,
      parts: [],
      vertices: 1,
      lengthKm: 0,
      bounds: [round6(lon), round6(lat), round6(lon), round6(lat)],
    }));
  }
  if (converted.kind === 'point') {
    return {
      ...base,
      geometry: 'point',
      lat: converted.lat,
      lon: converted.lon,
      parts: [],
      vertices: 1,
      lengthKm: 0,
      bounds: [round6(converted.lon), round6(converted.lat), round6(converted.lon), round6(converted.lat)],
    };
  }
  const metrics = boundsAndMetrics(converted.parts);
  return {
    ...base,
    geometry: converted.kind,
    parts: converted.parts,
    vertices: metrics.vertices,
    lengthKm: metrics.lengthKm,
    bounds: metrics.bounds,
  };
}

function geometryKindOf(records) {
  const kinds = new Set(records.filter((r) => !r.unplaced).map((r) => r.geometry));
  if (kinds.size === 0) return 'none';
  if (kinds.size === 1) return [...kinds][0];
  if (kinds.has('polygon') && kinds.has('point')) return 'mixed';
  if (kinds.has('polygon')) return 'polygon';
  if (kinds.has('line')) return 'line';
  return 'mixed';
}

function buildFeatureUrl({
  getFeatureUrl,
  version,
  typeName,
  srsName,
  outputFormat,
  bbox,
  bboxCrs,
  bboxOrder,
  count,
  startIndex,
  paramStyle,
  propertyName,
}) {
  const url = new URL(getFeatureUrl);
  const key = (name) => (paramStyle === 'upper' ? name.toUpperCase() : name);
  url.searchParams.set(key('service'), 'WFS');
  if (version) url.searchParams.set(key('version'), version);
  url.searchParams.set(key('request'), 'GetFeature');
  url.searchParams.set(key('typeNames'), typeName);
  if (srsName) url.searchParams.set(key('srsName'), srsName);
  if (outputFormat) url.searchParams.set(key('outputFormat'), outputFormat);
  if (propertyName) url.searchParams.set('propertyName', propertyName);
  const box = bboxOrder === 'latlon'
    ? [bbox[1], bbox[0], bbox[3], bbox[2]]
    : [bbox[0], bbox[1], bbox[2], bbox[3]];
  url.searchParams.set(key('bbox'), `${box.join(',')},${bboxCrs}`);
  if (count != null) url.searchParams.set(key('count'), String(count));
  url.searchParams.set(key('startIndex'), String(startIndex));
  return url.href;
}

async function queryWfsWithCaps({
  caps,
  featureType,
  layerKey,
  layerId,
  provider,
  sourceName,
  endpoint,
  bbox,
  fetchImpl,
  clock,
  maxObjects,
  maxPages,
  maxBytes,
  paramStyle = 'lower',
  bboxOrder = 'lonlat',
  srsName = 'urn:ogc:def:crs:EPSG::4326',
  bboxCrs = 'EPSG:4326',
  outputFormat = null,
  countDefault = null,
  titleFn = null,
  kind = layerKey,
  closePolygons = true,
  sliceStartIndex = 0,
  slicePages = null,
  propertyName = null,
}) {
  const typeName = featureType.name;
  const crs = srsName || featureType.defaultCrs || '';
  const format = outputFormat
    || (caps.outputFormats || []).find((f) => /^application\/json$/i.test(f))
    || (caps.outputFormats || []).find((f) => /json/i.test(f))
    || null;
  if (!format) {
    throw new ZoneFluxError('Format JSON absent du WFS', blockage('Format JSON absent du WFS', {
      request: caps.requestUrl,
      responseStatus: caps.status,
      response: `Formats proposés : ${(caps.outputFormats || []).join(', ')}`,
      bytes: caps.bytes,
      latencyMs: caps.latencyMs,
      layer: layerKey,
      provider,
      typeName,
    }));
  }
  const pageSize = Math.max(1, Number(countDefault ?? caps.countDefault ?? 500));
  const pageLimit = Math.max(1, Number(maxPages) || ZONE_FLUX_MAX_PAGES);
  const objectLimit = Math.max(1, Number(maxObjects) || ZONE_FLUX_MAX_OBJECTS);
  const byteLimit = Math.max(1, Number(maxBytes) || ZONE_FLUX_MAX_BYTES);
  const firstStarted = nowMs(clock);
  const sliceLimit = Number.isFinite(Number(slicePages)) && Number(slicePages) > 0
    ? Math.trunc(Number(slicePages))
    : null;
  if (sliceLimit != null) {
    const requestedStart = Number(sliceStartIndex);
    if (!Number.isFinite(requestedStart) || requestedStart < 0 || requestedStart % pageSize !== 0) {
      throw new ZoneFluxError('Curseur WFS invalide', blockage('Curseur WFS invalide : startIndex multiple de la taille de page attendu', {
        request: caps.requestUrl,
        responseStatus: caps.status ?? null,
        response: `startIndex=${sliceStartIndex} · pageSize=${pageSize}`,
        objectsRead: 0,
        matched: null,
        pages: 0,
        bytes: 0,
        latencyMs: 0,
        layer: layerKey,
        provider,
        typeName,
      }));
    }
    const chunkStart = Math.trunc(requestedStart);
    const requests = [];
    for (let index = 0; index < sliceLimit; index += 1) {
      requests.push(buildFeatureUrl({
        getFeatureUrl: caps.getFeatureUrl || endpoint,
        version: caps.version,
        typeName,
        srsName: crs,
        outputFormat: format,
        bbox,
        bboxCrs,
        bboxOrder,
        count: pageSize,
        startIndex: chunkStart + index * pageSize,
        paramStyle,
        propertyName,
      }));
    }
    const firstSliceRequest = requests[0] || null;
    const lastSliceRequest = requests[requests.length - 1] || null;
    const responses = await Promise.all(requests.map(async (request) => {
      try {
        const res = await requestText(request, fetchImpl, clock, {
          timeoutMs: 30000,
          accept: 'application/geo+json, application/json',
          layer: layerKey,
          provider,
          objectsRead: 0,
          matched: null,
          pages: 0,
          bytes: 0,
          latencyMs: 0,
          retry: 1,
        });
        return { request, res };
      } catch (error) {
        const details = error?.details || {};
        return {
          request,
          error,
          status: details.responseStatus ?? null,
          text: details.response || String(error?.message || error),
        };
      }
    }));
    let totalBytes = 0;
    let totalLatency = 0;
    let slicePagesCount = 0;
    let lastStatus = null;
    let lastText = '';
    let sliceMatched = null;
    let sliceRowsRead = 0;
    const sliceRows = [];
    const failSlice = (reason, fields) => new ZoneFluxError(reason, blockage(reason, {
      objectsRead: sliceRowsRead,
      matched: sliceMatched,
      pages: slicePagesCount,
      bytes: totalBytes,
      latencyMs: Math.round(totalLatency),
      layer: layerKey,
      provider,
      typeName,
      ...fields,
    }));
    for (let pageIndex = 0; pageIndex < responses.length; pageIndex += 1) {
      const entry = responses[pageIndex];
      if (entry.error) {
        throw failSlice('GetFeature en échec', {
          request: entry.request,
          responseStatus: entry.status,
          response: String(entry.text || '').slice(0, 300),
        });
      }
      const res = entry.res;
      slicePagesCount += 1;
      totalBytes += res.bytes;
      totalLatency += res.latencyMs;
      lastStatus = res.status;
      lastText = res.text;
      if (!res.ok) {
        throw failSlice('GetFeature en échec', {
          request: entry.request,
          responseStatus: res.status,
          response: String(res.text || '').slice(0, 300),
        });
      }
      let body;
      if (!res.text.trim()) body = { features: [] };
      else {
        try {
          body = JSON.parse(res.text);
        } catch {
          throw failSlice('Réponse GetFeature non JSON', {
            request: entry.request,
            responseStatus: res.status,
            response: String(res.text || '').slice(0, 300),
          });
        }
      }
      if (!Array.isArray(body?.features)) {
        throw failSlice('Réponse GetFeature sans features', {
          request: entry.request,
          responseStatus: res.status,
          response: String(res.text || '').slice(0, 300),
        });
      }
      const pageMatched = Number(body.numberMatched);
      if (Number.isFinite(pageMatched)) {
        if (sliceMatched == null) sliceMatched = pageMatched;
        else if (pageMatched !== sliceMatched) {
          throw failSlice('Comptage WFS incohérent', {
            request: entry.request,
            responseStatus: res.status,
            response: `numberMatched=${sliceMatched} puis ${pageMatched}`,
          });
        }
      }
      const pageStart = chunkStart + pageIndex * pageSize;
      if (sliceMatched != null && pageStart >= sliceMatched) {
        if (body.features.length) {
          throw failSlice('Pagination WFS incohérente', {
            request: entry.request,
            responseStatus: res.status,
            response: `startIndex=${pageStart} au-delà de numberMatched=${sliceMatched}`,
          });
        }
        continue;
      }
      for (let rowIndex = 0; rowIndex < body.features.length; rowIndex += 1) {
        sliceRows.push({ feature: body.features[rowIndex], index: pageStart + rowIndex });
      }
      sliceRowsRead += body.features.length;
    }
    if (totalBytes > byteLimit) {
      throw failSlice('Plafond technique d’octets atteint', {
        request: lastSliceRequest,
        responseStatus: lastStatus,
        response: String(lastText || '').slice(0, 300),
        limit: { maxBytes: byteLimit },
      });
    }
    const expectedRows = sliceMatched == null
      ? sliceRowsRead
      : Math.max(0, Math.min(sliceMatched, chunkStart + sliceLimit * pageSize) - chunkStart);
    if (sliceMatched != null && sliceRowsRead !== expectedRows) {
      throw failSlice('Pagination incomplète', {
        request: lastSliceRequest,
        responseStatus: lastStatus,
        response: `numberMatched=${sliceMatched} · startIndex=${chunkStart} · objets lus=${sliceRowsRead} · attendus=${expectedRows}`,
      });
    }
    const records = [];
    for (const { feature, index } of sliceRows) {
      let converted;
      try {
        converted = recordFromFeature(feature, {
          layerKey,
          layerId,
          provider,
          sourceName,
          endpoint,
          index,
          titleFn,
          kind,
          extraProperties: { source_layer: featureType.title || typeName },
        });
      } catch (error) {
        throw failSlice('Géométrie invalide', {
          request: lastSliceRequest,
          responseStatus: lastStatus,
          response: JSON.stringify(feature?.geometry || null).slice(0, 300),
          responseErreur: String(error?.message || error),
        });
      }
      if (Array.isArray(converted)) records.push(...converted);
      else records.push(converted);
    }
    const placedRecords = records.filter((r) => !r.unplaced);
    const unplacedRecords = records.filter((r) => r.unplaced);
    const done = sliceMatched == null ? true : chunkStart + sliceRowsRead >= sliceMatched;
    const nextStartIndex = done ? null : chunkStart + sliceLimit * pageSize;
    return {
      records: placedRecords,
      unplacedRecords,
      objectsRead: sliceRowsRead,
      objects: placedRecords.length,
      unplaced: unplacedRecords.length,
      matched: sliceMatched ?? sliceRowsRead,
      pages: slicePagesCount,
      bytes: totalBytes,
      latencyMs: Math.max(Math.round(totalLatency), Math.round(nowMs(clock) - firstStarted)),
      complete: done,
      geometryKind: geometryKindOf(placedRecords),
      typeName,
      title: featureType.title || featureType.name,
      crs,
      bboxCrs,
      countDefault: pageSize,
      request: { first: firstSliceRequest, last: lastSliceRequest },
      responseStatus: lastStatus,
      chunked: true,
      startIndex: chunkStart,
      nextStartIndex,
      done,
      pageSize,
      totalPages: sliceMatched != null ? Math.ceil(sliceMatched / pageSize) : null,
      discovery: {
        capabilities: {
          request: caps.requestUrl,
          status: caps.status,
          bytes: caps.bytes,
          latencyMs: caps.latencyMs,
          featureTypes: caps.featureTypes.length,
        },
      },
    };
  }
  let firstRequest = null;
  let lastRequest = null;
  let lastStatus = null;
  let lastText = '';
  let totalBytes = 0;
  let totalLatency = 0;
  let pages = 0;
  let rowsRead = 0;
  let matched = null;
  let startIndex = 0;
  const records = [];

  for (;;) {
    if (pages + 1 > pageLimit) {
      throw new ZoneFluxError('Plafond technique de pages atteint', blockage('Plafond technique de pages atteint', {
        request: lastRequest,
        responseStatus: lastStatus,
        response: String(lastText || '').slice(0, 300),
        objectsRead: rowsRead,
        matched,
        pages,
        bytes: totalBytes,
        latencyMs: Math.round(totalLatency),
        limit: { maxPages: pageLimit },
        layer: layerKey,
        provider,
        typeName,
      }));
    }
    const request = buildFeatureUrl({
      getFeatureUrl: caps.getFeatureUrl || endpoint,
      version: caps.version,
      typeName,
      srsName: crs,
      outputFormat: format,
      bbox,
      bboxCrs,
      bboxOrder,
      count: pageSize,
      startIndex,
      paramStyle,
    });
    if (!firstRequest) firstRequest = request;
    lastRequest = request;
    const res = await requestText(request, fetchImpl, clock, {
      timeoutMs: 30000,
      accept: 'application/geo+json, application/json',
      layer: layerKey,
      provider,
      objectsRead: rowsRead,
      matched,
      pages,
      bytes: totalBytes,
      latencyMs: totalLatency,
      retry: 2,
    });
    pages += 1;
    totalBytes += res.bytes;
    totalLatency += res.latencyMs;
    lastStatus = res.status;
    lastText = res.text;
    if (!res.ok) {
      throw new ZoneFluxError('GetFeature en échec', blockage('GetFeature en échec', {
        request,
        responseStatus: res.status,
        response: res.text.slice(0, 300),
        objectsRead: rowsRead,
        matched,
        pages,
        bytes: totalBytes,
        latencyMs: Math.round(totalLatency),
        layer: layerKey,
        provider,
        typeName,
      }));
    }
    let body;
    if (!res.text.trim()) body = { features: [] };
    else {
      try {
        body = JSON.parse(res.text);
      } catch {
        throw new ZoneFluxError('Réponse GetFeature non JSON', blockage('Réponse GetFeature non JSON', {
          request,
          responseStatus: res.status,
          response: res.text.slice(0, 300),
          objectsRead: rowsRead,
          matched,
          pages,
          bytes: totalBytes,
          latencyMs: Math.round(totalLatency),
          layer: layerKey,
          provider,
          typeName,
        }));
      }
    }
    if (!Array.isArray(body?.features)) {
      throw new ZoneFluxError('Réponse GetFeature sans features', blockage('Réponse GetFeature sans features', {
        request,
        responseStatus: res.status,
        response: res.text.slice(0, 300),
        objectsRead: rowsRead,
        matched,
        pages,
        bytes: totalBytes,
        latencyMs: Math.round(totalLatency),
        layer: layerKey,
        provider,
        typeName,
      }));
    }
    const pageMatched = Number(body.numberMatched);
    if (matched === null && Number.isFinite(pageMatched)) matched = pageMatched;
    const rows = body.features;
    const nextRowsRead = rowsRead + rows.length;
    if ((matched !== null && matched > objectLimit) || nextRowsRead > objectLimit) {
      throw new ZoneFluxError('Plafond technique d’objets atteint', blockage('Plafond technique d’objets atteint', {
        request,
        responseStatus: res.status,
        response: res.text.slice(0, 300),
        objectsRead: nextRowsRead,
        matched,
        pages,
        bytes: totalBytes,
        latencyMs: Math.round(totalLatency),
        limit: { maxObjects: objectLimit },
        layer: layerKey,
        provider,
        typeName,
      }));
    }
    if (totalBytes > byteLimit) {
      throw new ZoneFluxError('Plafond technique d’octets atteint', blockage('Plafond technique d’octets atteint', {
        request,
        responseStatus: res.status,
        response: res.text.slice(0, 300),
        objectsRead: nextRowsRead,
        matched,
        pages,
        bytes: totalBytes,
        latencyMs: Math.round(totalLatency),
        limit: { maxBytes: byteLimit },
        layer: layerKey,
        provider,
        typeName,
      }));
    }
    for (let i = 0; i < rows.length; i += 1) {
      let converted;
      try {
        converted = recordFromFeature(rows[i], {
          layerKey,
          layerId,
          provider,
          sourceName,
          endpoint,
          index: startIndex + i,
          titleFn,
          kind,
          extraProperties: { source_layer: featureType.title || typeName },
        });
      } catch (error) {
        throw new ZoneFluxError('Géométrie invalide', blockage(String(error?.message || error), {
          request,
          responseStatus: res.status,
          response: JSON.stringify(rows[i]?.geometry || null).slice(0, 300),
          objectsRead: nextRowsRead,
          matched,
          pages,
          bytes: totalBytes,
          latencyMs: Math.round(totalLatency),
          layer: layerKey,
          provider,
          typeName,
        }));
      }
      if (Array.isArray(converted)) records.push(...converted);
      else records.push(converted);
    }
    rowsRead = nextRowsRead;
    if (rows.length === 0) {
      if (matched !== null && rowsRead < matched) {
        throw new ZoneFluxError('Pagination incomplète', blockage('Pagination incomplète : page vide avant le nombre annoncé', {
          request,
          responseStatus: res.status,
          response: `numberMatched=${matched} · objets lus=${rowsRead}`,
          objectsRead: rowsRead,
          matched,
          pages,
          bytes: totalBytes,
          latencyMs: Math.round(totalLatency),
          layer: layerKey,
          provider,
          typeName,
        }));
      }
      if (matched === null) matched = rowsRead;
      break;
    }
    if (matched !== null) {
      if (rowsRead >= matched) break;
      startIndex += rows.length;
      continue;
    }
    if (rows.length < pageSize) {
      matched = rowsRead;
      break;
    }
    startIndex += rows.length;
  }
  if (matched !== null && rowsRead < matched) {
    throw new ZoneFluxError('Pagination incomplète', blockage('Pagination incomplète', {
      request: lastRequest,
      responseStatus: lastStatus,
      response: String(lastText || '').slice(0, 300),
      objectsRead: rowsRead,
      matched,
      pages,
      bytes: totalBytes,
      latencyMs: Math.round(totalLatency),
      layer: layerKey,
      provider,
      typeName,
    }));
  }
  const unplaced = records.filter((r) => r.unplaced).length;
  const placedRecords = records.filter((r) => !r.unplaced);
  return {
    records: placedRecords,
    unplacedRecords: records.filter((r) => r.unplaced),
    objectsRead: rowsRead,
    objects: placedRecords.length,
    unplaced,
    matched: matched ?? rowsRead,
    pages,
    bytes: totalBytes,
    latencyMs: Math.max(Math.round(totalLatency), Math.round(nowMs(clock) - firstStarted)),
    complete: true,
    geometryKind: geometryKindOf(placedRecords),
    typeName,
    title: featureType.title || featureType.name,
    crs,
    bboxCrs,
    countDefault: pageSize,
    request: { first: firstRequest, last: lastRequest },
    responseStatus: lastStatus,
    discovery: {
      capabilities: {
        request: caps.requestUrl,
        status: caps.status,
        bytes: caps.bytes,
        latencyMs: caps.latencyMs,
        featureTypes: caps.featureTypes.length,
      },
    },
  };
}

function selectWfsFeatureType(caps, rules, label, { layer, provider }) {
  const ft = selectFeatureType(caps, { discovery: rules });
  if (!ft) {
    throw new ZoneFluxError('Couche introuvable dans GetCapabilities', blockage('Couche introuvable dans GetCapabilities', {
      request: caps.requestUrl,
      responseStatus: caps.status,
      response: `GetCapabilities (${caps.featureTypes.length} couches) ne contient aucun titre correspondant à ${label}`,
      bytes: caps.bytes,
      latencyMs: caps.latencyMs,
      layer,
      provider,
    }));
  }
  return ft;
}

function banTitle(props, fallback) {
  const number = [props.numero, props.rep].filter((v) => v != null && String(v).trim()).join(' ');
  const street = props.nom_voie || props.nom_ld || '';
  const left = [number, street].filter(Boolean).join(' ').trim();
  const right = [props.code_postal, props.nom_commune].filter(Boolean).join(' ').trim();
  if (left && right) return `${left}, ${right}`;
  return left || right || props.libelle_acheminement || fallback;
}

async function queryBan({ bbox, fetchImpl, clock, maxObjects, maxPages, maxBytes, startIndex = 0, slicePages = null }) {
  const spec = ZONE_FLUX_LAYERS.ban;
  const caps = await readCapabilities(spec.endpoint, { fetchImpl, clock, layer: spec.key, provider: spec.key });
  const ft = selectWfsFeatureType(caps, spec.discovery, spec.label, { layer: spec.key, provider: spec.key });
  const result = await queryWfsWithCaps({
    caps,
    featureType: ft,
    layerKey: spec.key,
    layerId: spec.id,
    provider: spec.key,
    sourceName: spec.source.name,
    endpoint: spec.endpoint,
    bbox,
    fetchImpl,
    clock,
    maxObjects,
    maxPages,
    maxBytes,
    paramStyle: 'lower',
    bboxOrder: 'lonlat',
    outputFormat: (caps.outputFormats || []).find((f) => /^application\/json$/i.test(f))
      || (caps.outputFormats || []).find((f) => /json/i.test(f))
      || 'application/json',
    titleFn: banTitle,
    kind: 'address',
    sliceStartIndex: startIndex,
    slicePages,
  });
  return {
    ...result,
    source: spec.source,
    provider: spec.key,
    layer: spec.key,
    layerId: spec.id,
    label: spec.label,
    unit: spec.unit,
  };
}

/** Index d'adresses BAN limité à la bbox demandée (aucun téléchargement global). */
export async function queryBanIndex({
  bbox,
  fetchImpl = (...args) => fetch(...args),
  clock = () => Date.now(),
  maxObjects,
  maxPages,
  maxBytes,
  startIndex = 0,
  slicePages = null,
} = {}) {
  return queryBan({ bbox, fetchImpl, clock, maxObjects, maxPages, maxBytes, startIndex, slicePages });
}

async function resolveCommunesGeoApi({ bbox, fetchImpl, clock, maxCommunes }) {
  const [west, south, east, north] = bbox;
  // Centre + milieux sud/ouest/est : un échantillon limité au centre et aux
  // coins peut tomber à l'étranger et oublier un département (Moselle 57 sur
  // la bbox 5.85–7.65). On résout la région (pas le département) puis on
  // filtre ses communes par centre : 4 reverses + 1 lecture par région, soit
  // ~12 sous-requêtes au total, pour garder une marge sous la limite Worker
  // (~20) même si une source interne réessaie.
  const midX = (west + east) / 2;
  const midY = (south + north) / 2;
  const points = [
    [midX, midY],
    [midX, south], [west, midY], [east, midY],
  ];
  let bytes = 0;
  let latencyMs = 0;
  let pages = 0;
  let lastRequest = null;
  const getJson = async (url, label) => {
    const res = await requestText(url, fetchImpl, clock, {
      timeoutMs: 20000,
      accept: 'application/json',
      layer: 'communes',
      provider: 'geo.api.gouv.fr',
      retry: 1,
    });
    pages += 1;
    bytes += res.bytes;
    latencyMs += res.latencyMs;
    lastRequest = url;
    if (!res.ok) {
      throw new ZoneFluxError(label, blockage(label, {
        request: url,
        responseStatus: res.status,
        response: String(res.text || '').slice(0, 300),
        bytes,
        latencyMs,
        layer: 'communes',
        provider: 'geo.api.gouv.fr',
      }));
    }
    try {
      return JSON.parse(res.text);
    } catch {
      throw new ZoneFluxError(label, blockage(label, {
        request: url,
        responseStatus: res.status,
        response: String(res.text || '').slice(0, 300),
        bytes,
        latencyMs,
        layer: 'communes',
        provider: 'geo.api.gouv.fr',
      }));
    }
  };
  const reversed = await Promise.all(points.map(async ([lon, lat]) => {
    try {
      const url = `${GEO_API_COMMUNES}?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&fields=codeDepartement,codeRegion`;
      const body = await getJson(url, 'Région introuvable via geo.api.gouv.fr');
      const rows = Array.isArray(body) ? body : (Array.isArray(body?.communes) ? body.communes : []);
      return String(rows[0]?.codeRegion || '').trim();
    } catch {
      return '';
    }
  }));
  const regions = [...new Set(reversed.filter(Boolean))].sort();
  if (!regions.length) {
    throw new ZoneFluxError('Région introuvable via geo.api.gouv.fr', blockage('Région introuvable via geo.api.gouv.fr', {
      request: lastRequest,
      responseStatus: null,
      response: 'aucune région résolue pour la bbox',
      bytes,
      latencyMs,
      pages,
      layer: 'communes',
      provider: 'geo.api.gouv.fr',
    }));
  }
  const communes = [];
  const departments = new Set();
  const regionRows = await Promise.all(regions.map(async (region) => {
    const url = `${GEO_API_COMMUNES}?codeRegion=${encodeURIComponent(region)}&fields=code,nom,centre,codeDepartement&format=json`;
    const body = await getJson(url, 'Communes illisibles via geo.api.gouv.fr');
    const rows = Array.isArray(body) ? body : (Array.isArray(body?.communes) ? body.communes : []);
    return { region, rows };
  }));
  for (const { region, rows } of regionRows) {
    for (const row of rows) {
      const code = String(row?.code || '').trim();
      if (!code) continue;
      const coords = row?.centre?.coordinates;
      const lon = Array.isArray(coords) ? Number(coords[0]) : NaN;
      const lat = Array.isArray(coords) ? Number(coords[1]) : NaN;
      const center = Number.isFinite(lon) && Number.isFinite(lat) ? [round6(lon), round6(lat)] : null;
      if (!center || center[0] < west || center[0] > east || center[1] < south || center[1] > north) continue;
      const bounds = [center[0], center[1], center[0], center[1]];
      const department = String(row?.codeDepartement || '').trim();
      if (department) departments.add(department);
      communes.push({
        code,
        name: String(row?.nom || code),
        department,
        bounds,
        center,
      });
    }
  }
  if (!communes.length) {
    throw new ZoneFluxError('Aucune commune dans la zone', blockage('Aucune commune dans la zone', {
      request: lastRequest,
      responseStatus: 200,
      response: 'geo.api.gouv.fr ne renvoie aucune commune pour les régions de la bbox',
      pages,
      bytes,
      latencyMs,
      layer: 'communes',
      provider: 'geo.api.gouv.fr',
    }));
  }
  const limit = Number(maxCommunes);
  if (Number.isFinite(limit) && limit > 0 && communes.length > limit) {
    throw new ZoneFluxError('Trop de communes dans la zone', blockage('Trop de communes dans la zone', {
      request: lastRequest,
      responseStatus: 200,
      response: `Trop de communes dans la zone : ${communes.length} (limite explicite ${limit})`,
      pages,
      bytes,
      latencyMs,
      limit: { maxCommunes: limit },
      layer: 'communes',
      provider: 'geo.api.gouv.fr',
    }));
  }
  return {
    communes,
    discovery: {
      typeName: null,
      title: 'geo.api.gouv.fr — communes par région', // i18n-ignore: titre de source
      provider: 'geo.api.gouv.fr',
      fallbackWfs: true,
      regions,
      departments: [...departments].sort(),
      pages,
      bytes,
      latencyMs,
      matched: communes.length,
    },
    request: { last: lastRequest },
  };
}

const COMMUNES_CACHE = new Map();
export async function resolveCommunes(args) {
  const key = JSON.stringify([args?.bbox ?? null, Boolean(args?.preferGeoApi), args?.propertyName ?? null]);
  const cacheKey = args?.useCache ? key : null;
  if (cacheKey) {
    const hit = COMMUNES_CACHE.get(cacheKey);
    if (hit && Date.now() - hit.at < 60000) return hit.value;
  }
  const pending = COMMUNES_INFLIGHT.get(key);
  if (pending) return pending;
  const task = resolveCommunesInterne(args);
  COMMUNES_INFLIGHT.set(key, task);
  try {
    const value = await task;
    if (cacheKey) COMMUNES_CACHE.set(cacheKey, { at: Date.now(), value });
    return value;
  } finally { COMMUNES_INFLIGHT.delete(key); }
}

async function resolveCommunesInterne(args) {
  const { preferGeoApi = false, ...geoArgs } = args || {};
  if (preferGeoApi) {
    try {
      return await resolveCommunesGeoApi(geoArgs);
    } catch (geoError) {
      try {
        return await resolveCommunesWfs(args);
      } catch {
        throw geoError;
      }
    }
  }
  try {
    return await resolveCommunesWfs(args);
  } catch (error) {
    try {
      return await resolveCommunesGeoApi(args);
    } catch {
      throw error;
    }
  }
}

async function resolveCommunesWfs({ bbox, fetchImpl, clock, maxCommunes, maxPages, maxBytes, propertyName = null }) {
  const caps = await readCapabilities(GEOPF_ENDPOINT, { fetchImpl, clock, layer: 'communes', provider: 'admin-express' });
  const ft = selectWfsFeatureType(caps, COMMUNE_DISCOVERY, 'Limites administratives — commune', {
    layer: 'communes',
    provider: 'admin-express',
  });
  let result;
  try {
    result = await queryWfsWithCaps({
      caps,
      featureType: ft,
      layerKey: 'communes',
      layerId: 'admin-express-communes',
      provider: 'admin-express',
      sourceName: 'IGN Admin Express — WFS data.geopf.fr',
      endpoint: GEOPF_ENDPOINT,
      bbox,
      fetchImpl,
      clock,
      maxObjects: maxCommunes ?? ZONE_FLUX_MAX_COMMUNES,
      maxPages: Number.isFinite(Number(maxPages)) ? Number(maxPages) : ZONE_FLUX_MAX_PAGES,
      maxBytes: Number.isFinite(Number(maxBytes)) ? Number(maxBytes) : ZONE_FLUX_MAX_BYTES,
      paramStyle: 'lower',
      bboxOrder: 'lonlat',
      titleFn: null,
      kind: 'commune',
      propertyName,
    });
  } catch (error) {
    if (error instanceof ZoneFluxError && /Plafond technique d’objets/i.test(error.message)) {
      throw new ZoneFluxError('Trop de communes dans la zone', blockage('Trop de communes dans la zone', {
        ...error.details,
        reason: `Trop de communes dans la zone : ${error.details.matched ?? '?'} (limite explicite ${maxCommunes})`,
        limit: { maxCommunes },
      }));
    }
    throw error;
  }
  const communes = [];
  for (const record of result.records) {
    const props = record.properties || {};
    const code = String(props.code_insee || '').trim();
    if (!code) continue;
    const department = String(props.code_insee_du_departement || '').trim()
      || (code.length === 5 && code.startsWith('97') ? code.slice(0, 3) : code.slice(0, 2));
    const bounds = Array.isArray(record.bounds) && record.bounds.length === 4 ? record.bounds : null;
    const center = bounds
      ? [round6((bounds[0] + bounds[2]) / 2), round6((bounds[1] + bounds[3]) / 2)]
      : null;
    communes.push({
      code,
      name: props.nom_officiel || props.nom || code,
      department,
      bounds,
      center,
    });
  }
  if (!communes.length) {
    throw new ZoneFluxError('Aucune commune dans la zone', blockage('Aucune commune dans la zone', {
      request: result.request.last,
      responseStatus: result.responseStatus,
      response: 'Admin Express ne renvoie aucune commune pour cette bbox',
      objectsRead: result.objectsRead,
      matched: result.matched,
      pages: result.pages,
      bytes: result.bytes,
      latencyMs: result.latencyMs,
      layer: 'communes',
      provider: 'admin-express',
    }));
  }
  return {
    communes,
    discovery: {
      typeName: result.typeName,
      title: result.title,
      pages: result.pages,
      bytes: result.bytes,
      latencyMs: result.latencyMs,
      matched: result.matched,
    },
    request: result.request,
  };
}

async function resolveArrondissements({ department, bbox, fetchImpl, clock }) {
  const key = `arrondissements|${department}`;
  let payload = cacheGet(DISCOVERY_CACHE, key, clock);
  if (!payload) {
    const url = `${GEO_API_COMMUNES}?codeDepartement=${encodeURIComponent(department)}`
      + '&type=arrondissement-municipal&fields=code,nom,centre&geometry=contour&format=geojson';
    const res = await requestText(url, fetchImpl, clock, {
      timeoutMs: 25000,
      accept: 'application/json',
      layer: 'arrondissements',
      provider: 'geo.api.gouv.fr',
    });
    if (!res.ok) {
      throw new ZoneFluxError('Arrondissements illisibles', blockage('Arrondissements illisibles', {
        request: url,
        responseStatus: res.status,
        response: res.text.slice(0, 300),
        bytes: res.bytes,
        latencyMs: res.latencyMs,
        layer: 'arrondissements',
        provider: 'geo.api.gouv.fr',
      }));
    }
    let json;
    try {
      json = JSON.parse(res.text);
    } catch {
      throw new ZoneFluxError('Arrondissements non JSON', blockage('Arrondissements non JSON', {
        request: url,
        responseStatus: res.status,
        response: res.text.slice(0, 300),
        bytes: res.bytes,
        latencyMs: res.latencyMs,
        layer: 'arrondissements',
        provider: 'geo.api.gouv.fr',
      }));
    }
    const features = Array.isArray(json?.features) ? json.features : [];
    const arrondissements = [];
    for (const feature of features) {
      const props = feature.properties || {};
      if (!props.code) continue;
      let bounds = null;
      let parts = null;
      try {
        const converted = geometryToParts(feature.geometry);
        if (converted.kind === 'point') bounds = [converted.lon, converted.lat, converted.lon, converted.lat];
        else if (converted.parts) {
          const metrics = boundsAndMetrics(converted.parts);
          bounds = metrics.bounds;
          parts = converted.parts;
        }
      } catch {
        bounds = null;
      }
      arrondissements.push({
        code: String(props.code),
        name: props.nom || String(props.code),
        department,
        bounds,
        parts,
      });
    }
    payload = { arrondissements, bytes: res.bytes, latencyMs: res.latencyMs, request: url };
    cacheSet(DISCOVERY_CACHE, key, payload, ZONE_FLUX_DISCOVERY_TTL_MS, 32, clock);
  }
  const [west, south, east, north] = bbox;
  const selected = payload.arrondissements.filter((arr) => {
    if (arr.parts) {
      if (arr.bounds && !boundsIntersect(arr.bounds, bbox)) return false;
      return partsIntersectBbox(arr.parts, bbox);
    }
    if (!arr.bounds) return false;
    return arr.bounds[2] >= west && arr.bounds[0] <= east && arr.bounds[3] >= south && arr.bounds[1] <= north;
  });
  return { arrondissements: selected, all: payload.arrondissements, discovery: { bytes: payload.bytes, latencyMs: payload.latencyMs, request: payload.request } };
}

async function discoverCadastreBase({ fetchImpl, clock }) {
  const cached = cacheGet(DISCOVERY_CACHE, 'cadastre-base', clock);
  if (cached) return { ...cached, cached: true };
  try {
    const res = await requestText(CADASTRE_DATASERVICE_URL, fetchImpl, clock, {
      timeoutMs: 20000,
      accept: 'application/json',
      layer: 'cadastre',
      provider: 'cadastre',
    });
    if (res.ok) {
      const json = JSON.parse(res.text);
      const rows = Array.isArray(json?.data) ? json.data : Array.isArray(json?.results) ? json.results : Array.isArray(json) ? json : [];
      const match = rows.find((row) => typeof row?.base_api_url === 'string' && /cadastre/i.test(`${row.title || ''} ${row.base_api_url}`));
      if (match?.base_api_url) {
        const base = String(match.base_api_url).replace(/\/+$/, '');
        const value = { base, via: 'data.gouv.fr dataservices', bytes: res.bytes, latencyMs: res.latencyMs, request: CADASTRE_DATASERVICE_URL };
        cacheSet(DISCOVERY_CACHE, 'cadastre-base', value, ZONE_FLUX_DISCOVERY_TTL_MS, 8, clock);
        return value;
      }
    }
  } catch {
    /* annuaire indisponible : la base de service connue reste le repli */
  }
  return { base: CADASTRE_BASE_DEFAULT, via: 'base de service par défaut', bytes: 0, latencyMs: 0, request: CADASTRE_DATASERVICE_URL };
}

/** Couche cadastrale d'une commune (parcelles ou lieux-dits), lue via la base découverte. */
export async function queryCadastreCommune({
  code,
  layer = 'parcelles',
  fetchImpl = (...args) => fetch(...args),
  clock = () => Date.now(),
} = {}) {
  const cleanCode = String(code || '').trim();
  if (!cleanCode) {
    throw new ZoneFluxError('Commune cadastrale absente', blockage('Commune cadastrale absente', {
      layer: 'cadastre',
      provider: 'cadastre',
    }));
  }
  const cleanLayer = String(layer || 'parcelles').trim();
  const key = `cadastre-commune|${cleanLayer}|${cleanCode}`;
  const cached = cacheGet(DISCOVERY_CACHE, key, clock);
  if (cached) return { ...cached, cached: true };
  const baseInfo = await discoverCadastreBase({ fetchImpl, clock });
  const url = `${baseInfo.base}/communes/${encodeURIComponent(cleanCode)}/geojson/${encodeURIComponent(cleanLayer)}`;
  const res = await requestText(url, fetchImpl, clock, {
    timeoutMs: 30000,
    accept: 'application/json',
    layer: 'cadastre',
    provider: 'cadastre',
  });
  if (!res.ok) {
    throw new ZoneFluxError('Cadastre en échec', blockage('Cadastre en échec', {
      request: url,
      responseStatus: res.status,
      response: res.text.slice(0, 300),
      bytes: res.bytes,
      latencyMs: res.latencyMs,
      layer: 'cadastre',
      provider: 'cadastre',
    }));
  }
  let json;
  try {
    json = JSON.parse(res.text);
  } catch {
    throw new ZoneFluxError('Réponse cadastre non JSON', blockage('Réponse cadastre non JSON', {
      request: url,
      responseStatus: res.status,
      response: res.text.slice(0, 300),
      bytes: res.bytes,
      latencyMs: res.latencyMs,
      layer: 'cadastre',
      provider: 'cadastre',
    }));
  }
  const features = Array.isArray(json?.features) ? json.features : [];
  const value = {
    code: cleanCode,
    layer: cleanLayer,
    features,
    request: url,
    base: baseInfo.base,
    baseVia: baseInfo.via,
    bytes: res.bytes,
    latencyMs: res.latencyMs,
    cached: false,
  };
  cacheSet(DISCOVERY_CACHE, key, value, ZONE_FLUX_DISCOVERY_TTL_MS, 32, clock);
  return value;
}

function boundsOfGeometry(geometry) {
  try {
    const converted = geometryToParts(geometry);
    if (converted.kind === 'point') return [converted.lon, converted.lat, converted.lon, converted.lat];
    if (converted.parts) return boundsAndMetrics(converted.parts).bounds;
  } catch {
    return null;
  }
  return null;
}

function boundsIntersect(a, b) {
  if (!a || !b) return true;
  return a[2] >= b[0] && a[0] <= b[2] && a[3] >= b[1] && a[1] <= b[3];
}

function pointInBbox(point, bbox) {
  return point[0] >= bbox[0] && point[0] <= bbox[2] && point[1] >= bbox[1] && point[1] <= bbox[3];
}

function pointInRing(point, ring) {
  let inside = false;
  const [x, y] = point;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1];
    const xj = ring[j][0], yj = ring[j][1];
    if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) inside = !inside;
  }
  return inside;
}

function segmentsIntersect(a, b, c, d) {
  const orient = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const o1 = orient(a, b, c), o2 = orient(a, b, d), o3 = orient(c, d, a), o4 = orient(c, d, b);
  return (o1 > 0) !== (o2 > 0) && (o3 > 0) !== (o4 > 0);
}

function segmentCrossesBbox(a, b, bbox) {
  if (pointInBbox(a, bbox) || pointInBbox(b, bbox)) return true;
  const [w, s, e, n] = bbox;
  const corners = [[w, s], [e, s], [e, n], [w, n]];
  for (let i = 0; i < 4; i += 1) {
    if (segmentsIntersect(a, b, corners[i], corners[(i + 1) % 4])) return true;
  }
  return false;
}

function partsIntersectBbox(parts, bbox) {
  if (!Array.isArray(parts) || !parts.length) return false;
  const corners = [[bbox[0], bbox[1]], [bbox[2], bbox[1]], [bbox[2], bbox[3]], [bbox[0], bbox[3]]];
  for (const part of parts) {
    if (!Array.isArray(part) || !part.length) continue;
    for (let i = 0; i < part.length; i += 1) {
      if (pointInBbox(part[i], bbox)) return true;
      if (i > 0) {
        if (segmentCrossesBbox(part[i - 1], part[i], bbox)) return true;
      } else if (part.length > 1 && segmentCrossesBbox(part[part.length - 1], part[0], bbox)) {
        return true;
      }
    }
    for (const corner of corners) {
      if (pointInRing(corner, part)) return true;
    }
  }
  return false;
}

function parcelTitle(props, fallback) {
  const parts = [];
  if (props.commune) parts.push(`Commune ${props.commune}`);
  if (props.section) parts.push(`section ${props.section}`);
  if (props.numero != null) parts.push(`n° ${props.numero}`);
  return parts.length ? `Parcelle ${parts.join(' · ')}` : `Parcelle ${fallback}`;
}

async function fetchParcelPage({ base, code, bbox, fetchImpl, clock, layer, provider, maxBytes, bytesBefore, aggregate = false }) {
  const url = `${base}/communes/${encodeURIComponent(code)}/geojson/parcelles`;
  const res = await requestText(url, fetchImpl, clock, {
    timeoutMs: 30000,
    accept: 'application/json',
    layer,
    provider,
  });
  if (res.status === 404) {
    return { missing: true, url, status: 404, bytes: res.bytes, latencyMs: res.latencyMs, response: res.text.slice(0, 200) };
  }
  if (!res.ok) {
    throw new ZoneFluxError('API cadastre en échec', blockage('API cadastre en échec', {
      request: url,
      responseStatus: res.status,
      response: res.text.slice(0, 300),
      objectsRead: 0,
      pages: 1,
      bytes: bytesBefore + res.bytes,
      latencyMs: res.latencyMs,
      layer,
      provider,
    }));
  }
  if (bytesBefore + res.bytes > maxBytes) {
    throw new ZoneFluxError('Plafond technique d’octets atteint', blockage('Plafond technique d’octets atteint', {
      request: url,
      responseStatus: res.status,
      response: res.text.slice(0, 300),
      objectsRead: 0,
      pages: 1,
      bytes: bytesBefore + res.bytes,
      latencyMs: res.latencyMs,
      limit: { maxBytes },
      layer,
      provider,
    }));
  }
  let json;
  try {
    json = JSON.parse(res.text);
  } catch {
    throw new ZoneFluxError('Réponse cadastre non JSON', blockage('Réponse cadastre non JSON', {
      request: url,
      responseStatus: res.status,
      response: res.text.slice(0, 300),
      bytes: res.bytes,
      latencyMs: res.latencyMs,
      pages: 1,
      layer,
      provider,
    }));
  }
  const features = Array.isArray(json?.features) ? json.features : [];
  const records = [];
  const summary = { count: 0, surface: 0 };
  let unplaced = 0;
  for (let i = 0; i < features.length; i += 1) {
    const row = features[i];
    const bounds = row?.geometry ? boundsOfGeometry(row.geometry) : null;
    if (!bounds) {
      unplaced += 1;
      continue;
    }
    if (!boundsIntersect(bounds, bbox)) continue;
    if (aggregate) {
      summary.count += 1;
      const raw = row?.properties?.contenance ?? row?.properties?.surface;
      const num = typeof raw === 'number' ? raw : Number(String(raw ?? '').replace(',', '.'));
      if (Number.isFinite(num) && num > 0) summary.surface += num;
      continue;
    }
    let converted;
    try {
      converted = recordFromFeature(row, {
        layerKey: 'cadastre',
        layerId: ZONE_FLUX_LAYERS.cadastre.id,
        provider,
        sourceName: ZONE_FLUX_LAYERS.cadastre.source.name,
        endpoint: base,
        index: i,
        titleFn: parcelTitle,
        kind: 'parcel',
        extraProperties: { commune_flux: code },
      });
    } catch (error) {
      throw new ZoneFluxError('Parcelle invalide', blockage(String(error?.message || error), {
        request: url,
        responseStatus: res.status,
        response: JSON.stringify(row?.geometry || null).slice(0, 300),
        bytes: res.bytes,
        latencyMs: res.latencyMs,
        pages: 1,
        layer,
        provider,
      }));
    }
    if (Array.isArray(converted)) records.push(...converted);
    else if (converted.unplaced) unplaced += 1;
    else records.push(converted);
  }
  return {
    missing: false,
    url,
    status: res.status,
    bytes: res.bytes,
    latencyMs: res.latencyMs,
    features: features.length,
    records,
    summary,
    unplaced,
  };
}

async function queryCadastre({ bbox, fetchImpl, clock, maxCommunes, maxBytes, maxObjects, maxPages, aggregate = false }) {
  const spec = ZONE_FLUX_LAYERS.cadastre;
  const baseInfo = await discoverCadastreBase({ fetchImpl, clock });
  const resolved = await resolveCommunes({ bbox, fetchImpl, clock, maxCommunes });
  const base = baseInfo.base;
  const requests = [];
  const recordsById = new Map();
  const summaryRecords = [];
  let bytes = 0;
  let latencyMs = 0;
  let pages = 0;
  let fetchedObjects = 0;
  let unplaced = 0;
  const targets = [];

  for (const commune of resolved.communes) {
    let page;
    try {
      page = await fetchParcelPage({
        base,
        code: commune.code,
        bbox,
        fetchImpl,
        clock,
        layer: spec.key,
        provider: spec.key,
        maxBytes,
        bytesBefore: bytes,
        aggregate,
      });
    } catch (error) {
      throw error;
    }
    bytes += page.bytes;
    latencyMs += page.latencyMs;
    if (!page.missing) {
      pages += 1;
      requests.push({ url: page.url, status: page.status, bytes: page.bytes, latencyMs: page.latencyMs, features: page.features, commune: commune.code });
      fetchedObjects += page.features;
      unplaced += page.unplaced;
      for (const record of page.records) recordsById.set(record.id, record);
      targets.push(commune.code);
      if (aggregate) {
        const summary = page.summary || { count: 0, surface: 0 };
        const center = commune.center || (commune.bounds ? [(commune.bounds[0] + commune.bounds[2]) / 2, (commune.bounds[1] + commune.bounds[3]) / 2] : null);
        if (center && Number.isFinite(center[0]) && Number.isFinite(center[1])) {
          summaryRecords.push({
            id: `cadastre-summary:${commune.code}`,
            title: `Parcelles cadastrales — ${commune.name || commune.code} (${summary.count})`, // i18n-ignore: libellé ATLAS en français
            kind: 'parcel-summary',
            source: spec.source.name,
            sourceUrl: base,
            geometry: 'point',
            lat: center[1],
            lon: center[0],
            parts: [],
            vertices: 1,
            lengthKm: 0,
            bounds: [round6(center[0]), round6(center[1]), round6(center[0]), round6(center[1])],
            properties: {
              commune_flux: commune.code,
              nb_parcelles: summary.count,
              contenance: summary.surface,
              surface: summary.surface,
            },
            derived: false,
          });
        }
        continue;
      }
      if (recordsById.size > (Number(maxObjects) || ZONE_FLUX_MAX_OBJECTS)) {
        throw new ZoneFluxError('Plafond technique d’objets atteint', blockage('Plafond technique d’objets atteint', {
          request: page.url,
          responseStatus: page.status,
          response: `objets=${recordsById.size}`,
          objectsRead: recordsById.size,
          matched: fetchedObjects,
          pages,
          bytes,
          latencyMs,
          limit: { maxObjects: Number(maxObjects) || ZONE_FLUX_MAX_OBJECTS },
          layer: spec.key,
          provider: spec.key,
        }));
      }
      continue;
    }
    requests.push({ url: page.url, status: page.status, bytes: page.bytes, latencyMs: page.latencyMs, commune: commune.code, missing: true });
    const arrInfo = await resolveArrondissements({ department: commune.department, bbox, fetchImpl, clock });
    bytes += arrInfo.discovery.bytes || 0;
    latencyMs += arrInfo.discovery.latencyMs || 0;
    if (!arrInfo.arrondissements.length) {
      throw new ZoneFluxError('Commune sans parcelles cadastrales', blockage('Commune sans parcelles cadastrales', {
        request: page.url,
        responseStatus: 404,
        response: page.response || `Aucun arrondissement pour ${commune.code}`,
        objectsRead: fetchedObjects,
        matched: null,
        pages,
        bytes,
        latencyMs,
        layer: spec.key,
        provider: spec.key,
      }));
    }
    for (const arr of arrInfo.arrondissements) {
      if (pages + 1 > Math.max(1, Number(maxPages) || ZONE_FLUX_MAX_PAGES)) {
        throw new ZoneFluxError('Plafond technique de pages atteint', blockage('Plafond technique de pages atteint', {
          request: page.url,
          responseStatus: 404,
          response: `pages=${pages}`,
          objectsRead: recordsById.size,
          pages,
          bytes,
          latencyMs,
          limit: { maxPages: Number(maxPages) || ZONE_FLUX_MAX_PAGES },
          layer: spec.key,
          provider: spec.key,
        }));
      }
      const arrPage = await fetchParcelPage({
        base,
        code: arr.code,
        bbox,
        fetchImpl,
        clock,
        layer: spec.key,
        provider: spec.key,
        maxBytes,
        bytesBefore: bytes,
      });
      bytes += arrPage.bytes;
      latencyMs += arrPage.latencyMs;
      if (arrPage.missing) {
        throw new ZoneFluxError('Arrondissement sans parcelles cadastrales', blockage('Arrondissement sans parcelles cadastrales', {
          request: arrPage.url,
          responseStatus: 404,
          response: arrPage.response || '',
          objectsRead: recordsById.size,
          pages,
          bytes,
          latencyMs,
          layer: spec.key,
          provider: spec.key,
        }));
      }
      pages += 1;
      requests.push({ url: arrPage.url, status: arrPage.status, bytes: arrPage.bytes, latencyMs: arrPage.latencyMs, features: arrPage.features, commune: arr.code, arrondissement: true });
      fetchedObjects += arrPage.features;
      unplaced += arrPage.unplaced;
      for (const record of arrPage.records) recordsById.set(record.id, record);
      targets.push(arr.code);
      if (recordsById.size > (Number(maxObjects) || ZONE_FLUX_MAX_OBJECTS)) {
        throw new ZoneFluxError('Plafond technique d’objets atteint', blockage('Plafond technique d’objets atteint', {
          request: arrPage.url,
          responseStatus: arrPage.status,
          response: `objets=${recordsById.size}`,
          objectsRead: recordsById.size,
          matched: fetchedObjects,
          pages,
          bytes,
          latencyMs,
          limit: { maxObjects: Number(maxObjects) || ZONE_FLUX_MAX_OBJECTS },
          layer: spec.key,
          provider: spec.key,
        }));
      }
    }
  }
  const records = aggregate ? summaryRecords : [...recordsById.values()];
  return {
    records,
    unplacedRecords: [],
    objects: records.length,
    objectsRead: aggregate ? records.length : fetchedObjects,
    unplaced,
    matched: aggregate ? records.length : fetchedObjects,
    pages,
    bytes,
    latencyMs,
    complete: true,
    geometryKind: aggregate ? 'point' : 'polygon',
    aggregate: Boolean(aggregate),
    typeName: null,
    title: aggregate ? 'Parcelles cadastrales — synthèse par commune (API Etalab)' : 'Parcelles cadastrales — API Etalab', // i18n-ignore: libellé ATLAS en français
    crs: 'EPSG:4326',
    bboxCrs: 'EPSG:4326',
    source: spec.source,
    provider: spec.key,
    layer: spec.key,
    layerId: spec.id,
    label: spec.label,
    unit: spec.unit,
    communes: resolved.communes.map((c) => ({ code: c.code, name: c.name, department: c.department })),
    targets,
    requests,
    discovery: {
      cadastreBase: { base, via: baseInfo.via, request: baseInfo.request },
      communes: resolved.discovery,
      capabilities: null,
    },
  };
}

async function listDvfYears({ fetchImpl, clock }) {
  const cached = cacheGet(DISCOVERY_CACHE, `dvf-years|${DVF_BASE}`, clock);
  if (cached) return { ...cached, cached: true };
  const res = await requestText(DVF_BASE, fetchImpl, clock, {
    timeoutMs: 20000,
    accept: 'text/html, application/json, */*',
    layer: 'dvf',
    provider: 'dvf',
  });
  if (!res.ok) {
    throw new ZoneFluxError('Liste des millésimes DVF en échec', blockage('Liste des millésimes DVF en échec', {
      request: DVF_BASE,
      responseStatus: res.status,
      response: res.text.slice(0, 300),
      bytes: res.bytes,
      latencyMs: res.latencyMs,
      layer: 'dvf',
      provider: 'dvf',
    }));
  }
  const years = [...new Set([...res.text.matchAll(/href="[^"]*\/(\d{4})\/?"/gi)].map((m) => Number(m[1])))]
    .filter((year) => year >= 2000 && year <= 2100)
    .sort((a, b) => a - b);
  if (!years.length) {
    throw new ZoneFluxError('Aucun millésime DVF découvert', blockage('Aucun millésime DVF découvert', {
      request: DVF_BASE,
      responseStatus: res.status,
      response: res.text.slice(0, 300),
      bytes: res.bytes,
      latencyMs: res.latencyMs,
      layer: 'dvf',
      provider: 'dvf',
    }));
  }
  const value = { years, request: DVF_BASE, bytes: res.bytes, latencyMs: res.latencyMs };
  cacheSet(DISCOVERY_CACHE, `dvf-years|${DVF_BASE}`, value, ZONE_FLUX_DISCOVERY_TTL_MS, 8, clock);
  return value;
}

function parseCsv(text) {
  const clean = String(text || '').replace(/^\uFEFF/, '');
  const firstLine = clean.split(/\r?\n/, 1)[0] || '';
  const delimiter = firstLine.includes(';') && !firstLine.includes(',') ? ';' : ',';
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (quoted) {
      if (ch === '"') {
        if (clean[i + 1] === '"') { field += '"'; i += 1; }
        else quoted = false;
      } else field += ch;
      continue;
    }
    if (ch === '"') { quoted = true; continue; }
    if (ch === delimiter) { row.push(field); field = ''; continue; }
    if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && clean[i + 1] === '\n') i += 1;
      row.push(field); field = '';
      if (row.some((v) => v !== '')) rows.push(row);
      row = [];
      continue;
    }
    field += ch;
  }
  if (field.length || row.length) {
    row.push(field);
    if (row.some((v) => v !== '')) rows.push(row);
  }
  if (!rows.length) return { headers: [], rows: [] };
  const headers = rows[0].map((h) => String(h || '').trim().toLowerCase());
  return { headers, rows: rows.slice(1) };
}

function dvfNumber(value) {
  if (value == null) return null;
  const text = String(value).trim().replace(',', '.');
  if (!text) return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

function dvfTitle(props, fallback) {
  const nature = props.nature_mutation || 'Mutation';
  const commune = props.nom_commune || props.commune_flux || '';
  const date = props.date_mutation || props.annee || '';
  return [nature, commune, date].filter(Boolean).join(' · ') || fallback;
}

async function fetchDvfYear({ year, commune, department, bbox, fetchImpl, clock, layer, provider, bytesBefore, maxBytes }) {
  const url = `${DVF_BASE}${year}/communes/${department}/${commune}.csv`;
  const res = await requestText(url, fetchImpl, clock, {
    timeoutMs: 25000,
    accept: 'text/csv, */*',
    layer,
    provider,
  });
  if (res.status === 404) {
    return { missing: true, year, commune, url, status: 404, bytes: res.bytes, latencyMs: res.latencyMs, records: [], unplaced: 0, rows: 0 };
  }
  if (!res.ok) {
    throw new ZoneFluxError('Fichier DVF en échec', blockage('Fichier DVF en échec', {
      request: url,
      responseStatus: res.status,
      response: res.text.slice(0, 300),
      objectsRead: 0,
      pages: 1,
      bytes: bytesBefore + res.bytes,
      latencyMs: res.latencyMs,
      layer,
      provider,
    }));
  }
  if (bytesBefore + res.bytes > maxBytes) {
    throw new ZoneFluxError('Plafond technique d’octets atteint', blockage('Plafond technique d’octets atteint', {
      request: url,
      responseStatus: res.status,
      response: res.text.slice(0, 300),
      pages: 1,
      bytes: bytesBefore + res.bytes,
      latencyMs: res.latencyMs,
      limit: { maxBytes },
      layer,
      provider,
    }));
  }
  const parsed = parseCsv(res.text);
  const index = new Map(parsed.headers.map((h, i) => [h, i]));
  const valueAt = (row, name) => {
    const i = index.get(name);
    return i == null ? '' : String(row[i] ?? '').trim();
  };
  const lonIdx = index.get('longitude');
  const latIdx = index.get('latitude');
  const records = [];
  let unplaced = 0;
  const [west, south, east, north] = bbox;
  for (let r = 0; r < parsed.rows.length; r += 1) {
    const row = parsed.rows[r];
    const lon = lonIdx == null ? null : dvfNumber(row[lonIdx]);
    const lat = latIdx == null ? null : dvfNumber(row[latIdx]);
    if (lon == null || lat == null || !Number.isFinite(lon) || !Number.isFinite(lat)
      || Math.abs(lon) > 180 || Math.abs(lat) > 90 || (lon === 0 && lat === 0)) {
      unplaced += 1;
      continue;
    }
    if (lon < west || lon > east || lat < south || lat > north) continue;
    const props = {};
    for (let c = 0; c < parsed.headers.length; c += 1) {
      const key = parsed.headers[c];
      const raw = String(row[c] ?? '').trim();
      if (raw === '') continue;
      if (['valeur_fonciere', 'surface_reelle_bati', 'surface_terrain', 'nombre_pieces_principales', 'nombre_lots', 'longitude', 'latitude'].includes(key)) {
        const num = dvfNumber(raw);
        props[key] = num ?? raw;
      } else props[key] = raw;
    }
    const valeur = Number(props.valeur_fonciere);
    const surface = Number(props.surface_reelle_bati);
    const prixM2 = Number.isFinite(valeur) && Number.isFinite(surface) && valeur > 0 && surface > 0
      ? Math.round((valeur / surface) * 100) / 100
      : null;
    const mutation = valueAt(row, 'id_mutation') || 'ligne';
    const parcelle = valueAt(row, 'id_parcelle');
    const id = `${year}:${mutation}:${parcelle}:${r}`;
    const record = {
      id,
      title: '',
      kind: 'sale',
      source: ZONE_FLUX_LAYERS.dvf.source.name,
      sourceUrl: url,
      geometry: 'point',
      lat,
      lon,
      parts: [],
      vertices: 1,
      lengthKm: 0,
      bounds: [round6(lon), round6(lat), round6(lon), round6(lat)],
      prixM2,
      date: valueAt(row, 'date_mutation') || String(year),
      annee: year,
      properties: {
        ...props,
        annee: year,
        commune_flux: commune,
        ...(prixM2 != null ? { prixM2 } : {}),
      },
      derived: false,
    };
    record.title = dvfTitle(record.properties, id);
    records.push(record);
  }
  return {
    missing: false,
    year,
    commune,
    url,
    status: res.status,
    bytes: res.bytes,
    latencyMs: res.latencyMs,
    rows: parsed.rows.length,
    records,
    unplaced,
  };
}

async function fetchDvfDepartmentYear({ year, department, bbox, fetchImpl, clock, layer, provider, bytesBefore, maxBytes }) {
  const suffixe = `${year}/departements/${department}.csv.gz`;
  const urlCanonique = `${DVF_BASE}${suffixe}`;
  let url = DVF_DIRECT_BASE ? `${DVF_DIRECT_BASE}${suffixe}` : urlCanonique;
  const started = nowMs(clock);
  let response;
  let raw;
  let latencyMs = 0;
  try {
    const optionsFetch = {
      headers: {
        Accept: 'application/gzip, text/csv, */*',
        'User-Agent': 'Sextant-ATLAS/1.0 (flux par zone)',
      },
      signal: plusSignal(30000),
    };
    try {
      response = await fetchImpl(url, optionsFetch);
    } catch (error) {
      if (url !== urlCanonique) {
        DVF_DIRECT_BASE = null;
        url = urlCanonique;
        response = await fetchImpl(url, optionsFetch);
      } else throw error;
    }
    const buffer = await response.arrayBuffer();
    raw = new Uint8Array(buffer);
    latencyMs = Math.max(0, Math.round(nowMs(clock) - started));
    if (response?.ok && typeof response.url === 'string' && response.url && response.url !== url && response.url.endsWith(suffixe)) {
      const base = response.url.slice(0, response.url.length - suffixe.length);
      if (/^https:\/\//.test(base) && base.endsWith('/')) DVF_DIRECT_BASE = base;
    }
  } catch (error) {
    throw new ZoneFluxError('Fichier départemental DVF en échec', blockage('Fichier départemental DVF en échec', {
      request: url,
      responseStatus: null,
      response: String(error?.message || error).slice(0, 300),
      objectsRead: 0,
      pages: 1,
      bytes: bytesBefore,
      latencyMs: 0,
      layer,
      provider,
    }));
  }
  const status = Number.isFinite(Number(response?.status)) ? Number(response.status) : null;
  const rawBytes = raw.byteLength;
  if (!response?.ok) {
    if (status === 404) {
      return { missing: true, year, department, url, status: 404, bytes: rawBytes, latencyMs, records: [], unplaced: 0, rows: 0 };
    }
    throw new ZoneFluxError('Fichier départemental DVF en échec', blockage('Fichier départemental DVF en échec', {
      request: url,
      responseStatus: status,
      response: new TextDecoder().decode(raw.slice(0, 300)),
      objectsRead: 0,
      pages: 1,
      bytes: bytesBefore + rawBytes,
      latencyMs,
      layer,
      provider,
    }));
  }
  if (Number.isFinite(Number(maxBytes)) && bytesBefore + rawBytes > Number(maxBytes)) {
    throw new ZoneFluxError('Plafond technique d’octets atteint', blockage('Plafond technique d’octets atteint', {
      request: url,
      responseStatus: status,
      response: `octets lus=${bytesBefore + rawBytes} · limite=${maxBytes}`,
      pages: 1,
      bytes: bytesBefore + rawBytes,
      latencyMs,
      limit: { maxBytes },
      layer,
      provider,
    }));
  }
  const readerLigne = (line, delim) => {
    const out = [];
    let field = '';
    let quoted = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (quoted) {
        if (ch === '"') {
          if (line[i + 1] === '"') { field += '"'; i += 1; } else quoted = false;
        } else field += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === delim) { out.push(field); field = ''; }
      else field += ch;
    }
    out.push(field);
    return out;
  };
  const [west, south, east, north] = bbox;
  const records = [];
  let unplaced = 0;
  let rows = 0;
  let headers = null;
  let index = null;
  let lonIdx = null;
  let latIdx = null;
  let delimiter = ';';
  const traiterLigne = (brute) => {
    const line = brute.endsWith('\r') ? brute.slice(0, -1) : brute;
    if (!line.trim()) return;
    if (!headers) {
      delimiter = line.includes(';') && !line.includes(',') ? ';' : ',';
      headers = readerLigne(line, delimiter).map((h) => String(h || '').trim().toLowerCase());
      index = new Map(headers.map((h, i) => [h, i]));
      lonIdx = index.get('longitude');
      latIdx = index.get('latitude');
      return;
    }
    const r = rows;
    rows += 1;
    const row = line.includes('"') ? readerLigne(line, delimiter) : line.split(delimiter);
    const lon = lonIdx == null ? null : dvfNumber(row[lonIdx]);
    const lat = latIdx == null ? null : dvfNumber(row[latIdx]);
    if (lon == null || lat == null || !Number.isFinite(lon) || !Number.isFinite(lat)
      || Math.abs(lon) > 180 || Math.abs(lat) > 90 || (lon === 0 && lat === 0)) {
      unplaced += 1;
      return;
    }
    if (lon < west || lon > east || lat < south || lat > north) return;
    const valueAt = (name) => {
      const i = index.get(name);
      return i == null ? '' : String(row[i] ?? '').trim();
    };
    const props = {};
    for (let c = 0; c < headers.length; c += 1) {
      const key = headers[c];
      const rawValue = String(row[c] ?? '').trim();
      if (rawValue === '') continue;
      if (['valeur_fonciere', 'surface_reelle_bati', 'surface_terrain', 'nombre_pieces_principales', 'nombre_lots', 'longitude', 'latitude'].includes(key)) {
        const num = dvfNumber(rawValue);
        props[key] = num ?? internDvfString(rawValue);
      } else props[key] = internDvfString(rawValue);
    }
    const valeur = Number(props.valeur_fonciere);
    const surface = Number(props.surface_reelle_bati);
    const prixM2 = Number.isFinite(valeur) && Number.isFinite(surface) && valeur > 0 && surface > 0
      ? Math.round((valeur / surface) * 100) / 100
      : null;
    const mutation = valueAt('id_mutation') || 'ligne';
    const parcelle = valueAt('id_parcelle');
    const communeCode = valueAt('code_commune') || department;
    const id = `${year}:${mutation}:${parcelle}:${r}`;
    const record = {
      id,
      title: '',
      kind: 'sale',
      source: ZONE_FLUX_LAYERS.dvf.source.name,
      sourceUrl: url,
      geometry: 'point',
      lat,
      lon,
      parts: [],
      vertices: 1,
      lengthKm: 0,
      bounds: [round6(lon), round6(lat), round6(lon), round6(lat)],
      prixM2,
      date: valueAt('date_mutation') || String(year),
      annee: year,
      properties: {
        ...props,
        annee: year,
        commune_flux: communeCode,
        ...(prixM2 != null ? { prixM2 } : {}),
      },
      derived: false,
    };
    record.title = dvfTitle(record.properties, id);
    records.push(record);
  };
  let flux = null;
  try {
    flux = new Response(raw).body.pipeThrough(new DecompressionStream('gzip'));
  } catch {
    flux = null;
  }
  if (flux) {
    try {
      const reader = flux.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let start = 0;
        let idx = buffer.indexOf('\n', start);
        while (idx >= 0) {
          traiterLigne(buffer.slice(start, idx));
          start = idx + 1;
          idx = buffer.indexOf('\n', start);
        }
        if (start > 0) buffer = buffer.slice(start);
      }
      buffer += decoder.decode();
      if (buffer) traiterLigne(buffer);
    } catch {
      flux = null;
    }
  }
  if (!flux) {
    headers = null; index = null; lonIdx = null; latIdx = null; rows = 0; unplaced = 0; records.length = 0;
    const text = new TextDecoder().decode(raw);
    for (const line of text.split(/\r?\n/)) traiterLigne(line);
  }
  return {
    missing: false,
    year,
    department,
    url,
    status,
    bytes: rawBytes,
    latencyMs,
    rows,
    records,
    unplaced,
  };
}

async function queryDvf({ bbox, fetchImpl, clock, maxCommunes, maxBytes, maxObjects, maxPages }) {
  const spec = ZONE_FLUX_LAYERS.dvf;
  const yearsInfo = await listDvfYears({ fetchImpl, clock });
  const [w0Dvf, s0Dvf, e0Dvf, n0Dvf] = bbox;
  const aire0Dvf = Math.max(0, e0Dvf - w0Dvf) * Math.max(0, n0Dvf - s0Dvf);
  // Sous 0,05 deg² (zone communale), limiter aux 3 millésimes les plus récents
  // garde la simulation sous la limite Worker (~20 sous-requêtes) sans perdre
  // la lecture DVF de la commune.
  const years = aire0Dvf > 0 && aire0Dvf < 0.05
    ? [...yearsInfo.years].slice(-3)
    : yearsInfo.years;
  const resolved = await resolveCommunes({
    bbox, fetchImpl, clock, useCache: true,
    maxCommunes: Number.isFinite(Number(maxCommunes)) && Number(maxCommunes) > 0 ? Number(maxCommunes) : ZONE_FLUX_MAX_COMMUNES,
    maxPages: 10,
    maxBytes: 64 * 1024 * 1024,
  });
  // Zone communale : la bbox rectangulaire déborde sur les communes voisines
  // et multipliait les fichiers DVF (55 pour Dijon), jusqu'à dépasser le quota
  // de sous-requêtes du Worker. Sous 0,05 deg², on cible la commune la plus
  // proche du centre de la bbox (celle du territoire demandé).
  const [wDvf, sDvf, eDvf, nDvf] = bbox;
  const aireDvf = Math.max(0, eDvf - wDvf) * Math.max(0, nDvf - sDvf);
  if (resolved.communes.length > 1 && aireDvf > 0 && aireDvf < 0.05) {
    const cx = (wDvf + eDvf) / 2;
    const cy = (sDvf + nDvf) / 2;
    let meilleure = resolved.communes[0];
    let dMin = Infinity;
    for (const c of resolved.communes) {
      if (!Array.isArray(c.center)) continue;
      const d = (c.center[0] - cx) ** 2 + (c.center[1] - cy) ** 2;
      if (d < dMin) { dMin = d; meilleure = c; }
    }
    resolved.communes = [meilleure];
  }
  const requests = [];
  const files = [];
  const missingYears = [];
  const recordsById = new Map();
  let bytes = 0;
  let latencyMs = 0;
  let pages = 0;
  let unplaced = 0;
  let rowsRead = 0;
  let matched = 0;
  let filesFound = 0;
  const targets = [];
  const objectLimit = Math.max(1, Number(maxObjects) || ZONE_FLUX_MAX_OBJECTS);
  const pageLimit = Math.max(1, Number(maxPages) || ZONE_FLUX_MAX_PAGES);

  async function handleTarget(commune, department, yearList) {
    for (let year of yearList) {
      if (pages + 1 > pageLimit) {
        throw new ZoneFluxError('Plafond technique de pages atteint', blockage('Plafond technique de pages atteint', {
          request: DVF_BASE,
          responseStatus: null,
          response: `pages=${pages} · commune=${commune} · millésime=${year}`,
          objectsRead: recordsById.size,
          matched,
          pages,
          bytes,
          latencyMs,
          limit: { maxPages: pageLimit },
          layer: spec.key,
          provider: spec.key,
        }));
      }
      const page = await fetchDvfYear({
        year,
        commune,
        department,
        bbox,
        fetchImpl,
        clock,
        layer: spec.key,
        provider: spec.key,
        bytesBefore: bytes,
        maxBytes,
      });
      bytes += page.bytes;
      latencyMs += page.latencyMs;
      requests.push({ url: page.url, status: page.status, year, commune, bytes: page.bytes, latencyMs: page.latencyMs, missing: Boolean(page.missing) });
      if (page.missing) {
        missingYears.push({ year, commune, url: page.url, status: 404, bytes: page.bytes, latencyMs: page.latencyMs });
        continue;
      }
      pages += 1;
      filesFound += 1;
      const sampled = page.records;
      files.push({
        year,
        commune,
        url: page.url,
        status: page.status,
        bytes: page.bytes,
        latencyMs: page.latencyMs,
        rows: page.rows,
        records: sampled.length,
        unplaced: page.unplaced,
      });
      rowsRead += page.rows;
      unplaced += page.unplaced;
      matched += sampled.length;
      for (const record of sampled) recordsById.set(record.id, record);
      if (recordsById.size > objectLimit) {
        throw new ZoneFluxError('Plafond technique d’objets atteint', blockage('Plafond technique d’objets atteint', {
          request: page.url,
          responseStatus: page.status,
          response: `objets=${recordsById.size}`,
          objectsRead: recordsById.size,
          matched,
          pages,
          bytes,
          latencyMs,
          limit: { maxObjects: objectLimit },
          layer: spec.key,
          provider: spec.key,
        }));
      }
    }
  }

  if (resolved.communes.length > 12) {
    const departments = [...new Set(resolved.communes.map((c) => c.department).filter(Boolean))].slice(0, 4);
    const newestFirst = [...years].reverse();
    for (const department of departments) {
      let found = false;
      for (const year of newestFirst) {
        if (pages + 1 > pageLimit) {
          throw new ZoneFluxError('Plafond technique de pages atteint', blockage('Plafond technique de pages atteint', {
            request: DVF_BASE,
            responseStatus: null,
            response: `pages=${pages} · département=${department} · millésime=${year}`,
            objectsRead: recordsById.size,
            matched,
            pages,
            bytes,
            latencyMs,
            limit: { maxPages: pageLimit },
            layer: spec.key,
            provider: spec.key,
          }));
        }
        const page = await fetchDvfDepartmentYear({
          year,
          department,
          bbox,
          fetchImpl,
          clock,
          layer: spec.key,
          provider: spec.key,
          bytesBefore: bytes,
          maxBytes,
        });
        bytes += page.bytes;
        latencyMs += page.latencyMs;
        requests.push({ url: page.url, status: page.status, year, commune: null, department, departmentFile: true, bytes: page.bytes, latencyMs: page.latencyMs, missing: Boolean(page.missing) });
        if (page.missing) {
          missingYears.push({ year, commune: null, department, url: page.url, status: 404, bytes: page.bytes, latencyMs: page.latencyMs });
          continue;
        }
        pages += 1;
        filesFound += 1;
        found = true;
        files.push({
          year,
          commune: null,
          department,
          source: 'departement',
          url: page.url,
          status: page.status,
          bytes: page.bytes,
          latencyMs: page.latencyMs,
          rows: page.rows,
          records: page.records.length,
          unplaced: page.unplaced,
        });
        targets.push(`dep:${department}`);
        rowsRead += page.rows;
        unplaced += page.unplaced;
        matched += page.records.length;
        for (const record of page.records) recordsById.set(record.id, record);
        if (recordsById.size > objectLimit) {
          throw new ZoneFluxError('Plafond technique d’objets atteint', blockage('Plafond technique d’objets atteint', {
            request: page.url,
            responseStatus: page.status,
            response: `objets=${recordsById.size}`,
            objectsRead: recordsById.size,
            matched,
            pages,
            bytes,
            latencyMs,
            limit: { maxObjects: objectLimit },
            layer: spec.key,
            provider: spec.key,
          }));
        }
        break;
      }
      if (!found) {
        missingYears.push({
          year: null,
          commune: null,
          department,
          status: 404,
          reason: 'Aucun fichier départemental DVF publié pour ce département',
        });
      }
    }
    if (!filesFound) {
      throw new ZoneFluxError('DVF non publié pour ce département', blockage('DVF non publié pour ce département', {
        request: missingYears.at(-1)?.url || DVF_BASE,
        responseStatus: 404,
        response: `départements=${departments.join(',')} · millésimes tentés=${newestFirst.join(',')} · ${requests.length} fichier(s) testé(s) HTTP 404 (${missingYears.map((m) => m.url || `${DVF_BASE}${m.year || newestFirst.at(-1)}/departements/${m.department}.csv.gz`).slice(-2).join(', ')}) · ${DVF_ABSENCE_NOTE} · ${DVF_OFFICIAL_DATASET}`,
        sourceUrl: DVF_OFFICIAL_DATASET,
        explication: DVF_ABSENCE_NOTE,
        sourcesTestees: DVF_ABSENCE_SOURCES,
        objectsRead: 0,
        matched: 0,
        pages,
        bytes,
        latencyMs,
        layer: spec.key,
        provider: spec.key,
      }));
    }
  } else for (const commune of resolved.communes) {
    // Première tentative sur la commune publiée (ex. 01001) pour chaque millésime.
    const tentative = [];
    let found = 0;
    for (const year of years) {
      if (pages + 1 > pageLimit) {
        throw new ZoneFluxError('Plafond technique de pages atteint', blockage('Plafond technique de pages atteint', {
          request: DVF_BASE,
          responseStatus: null,
          response: `pages=${pages} · commune=${commune.code} · millésime=${year}`,
          objectsRead: recordsById.size,
          matched,
          pages,
          bytes,
          latencyMs,
          limit: { maxPages: pageLimit },
          layer: spec.key,
          provider: spec.key,
        }));
      }
      const page = await fetchDvfYear({
        year,
        commune: commune.code,
        department: commune.department,
        bbox,
        fetchImpl,
        clock,
        layer: spec.key,
        provider: spec.key,
        bytesBefore: bytes,
        maxBytes,
      });
      bytes += page.bytes;
      latencyMs += page.latencyMs;
      requests.push({ url: page.url, status: page.status, year, commune: commune.code, bytes: page.bytes, latencyMs: page.latencyMs, missing: Boolean(page.missing) });
      if (page.missing) {
        missingYears.push({ year, commune: commune.code, url: page.url, status: 404, bytes: page.bytes, latencyMs: page.latencyMs });
        tentative.push({ year, missing: true, page });
        continue;
      }
      pages += 1;
      filesFound += 1;
      found += 1;
      tentative.push({ year, missing: false, page });
      targets.push(commune.code);
      files.push({
        year,
        commune: commune.code,
        url: page.url,
        status: page.status,
        bytes: page.bytes,
        latencyMs: page.latencyMs,
        rows: page.rows,
        records: page.records.length,
        unplaced: page.unplaced,
      });
      rowsRead += page.rows;
      unplaced += page.unplaced;
      matched += page.records.length;
      for (const record of page.records) recordsById.set(record.id, record);
      if (recordsById.size > objectLimit) {
        throw new ZoneFluxError('Plafond technique d’objets atteint', blockage('Plafond technique d’objets atteint', {
          request: page.url,
          responseStatus: page.status,
          response: `objets=${recordsById.size}`,
          objectsRead: recordsById.size,
          matched,
          pages,
          bytes,
          latencyMs,
          limit: { maxObjects: objectLimit },
          layer: spec.key,
          provider: spec.key,
        }));
      }
    }
    if (found === 0) {
      // Commune sans fichier (Paris, Lyon, Marseille) : on passe par les
      // arrondissements publiés, sélectionnés par leur contour sur la bbox.
      const arrInfo = await resolveArrondissements({ department: commune.department, bbox, fetchImpl, clock });
      bytes += arrInfo.discovery.bytes || 0;
      latencyMs += arrInfo.discovery.latencyMs || 0;
      if (arrInfo.arrondissements.length) {
        for (const arr of arrInfo.arrondissements) {
          if (targets.includes(arr.code)) continue;
          targets.push(arr.code);
          await handleTarget(arr.code, commune.department, years);
        }
      }
    }
  }
  // Les cibles découvertes dans la première boucle qui n'ont pas encore été
  // lues par handleTarget (cas simple d'une commune sans arrondissement) sont
  // déjà dans recordsById ; rien d'autre à faire.
  if (!targets.length && !filesFound) {
    if (!requests.length) {
      throw new ZoneFluxError('Aucune source DVF accessible', blockage('Aucune source DVF accessible', {
        request: DVF_BASE,
        responseStatus: null,
        response: 'Aucune commune ni aucun arrondissement dans la zone',
        layer: spec.key,
        provider: spec.key,
      }));
    }
    // Toutes les réponses sont 404 : absence de fichiers pour la zone
    // (ex. Moselle, Bas-Rhin, Haut-Rhin non publiés par la source DVF). On
    // remonte un blocage chiffré pour ne jamais produire un résultat à zéro
    // qui laisserait croire à une absence de ventes.
    throw new ZoneFluxError('DVF non publié pour cette zone', blockage('DVF non publié pour cette zone', {
      request: missingYears.at(-1)?.url || DVF_BASE,
      responseStatus: 404,
      response: `communes=${resolved.communes.map((c) => c.code).join(',')} · départements=${[...new Set(resolved.communes.map((c) => c.department).filter(Boolean))].join(',')} · millésimes tentés=${years.join(',')} · ${requests.length} fichier(s) testé(s) HTTP 404 (${missingYears.map((m) => m.url).filter(Boolean).slice(-2).join(', ')}) · ${DVF_ABSENCE_NOTE} · ${DVF_OFFICIAL_DATASET}`,
      sourceUrl: DVF_OFFICIAL_DATASET,
      explication: DVF_ABSENCE_NOTE,
      sourcesTestees: DVF_ABSENCE_SOURCES,
      objectsRead: rowsRead,
      matched: 0,
      pages,
      bytes,
      latencyMs,
      layer: spec.key,
      provider: spec.key,
    }));
  }
  const records = [...recordsById.values()];
  return {
    records,
    unplacedRecords: [],
    objects: records.length,
    objectsRead: rowsRead,
    unplaced,
    matched: records.length,
    pages,
    bytes,
    latencyMs,
    complete: true,
    geometryKind: 'point',
    typeName: null,
    title: 'DVF — fichiers communaux ciblés', // i18n-ignore: libellé ATLAS en français
    crs: 'EPSG:4326',
    bboxCrs: 'EPSG:4326',
    source: spec.source,
    provider: spec.key,
    layer: spec.key,
    layerId: spec.id,
    label: spec.label,
    unit: spec.unit,
    years,
    communes: resolved.communes.map((c) => ({ code: c.code, name: c.name, department: c.department })),
    targets: [...new Set(targets)],
    files,
    missingYears,
    requests,
    allMissing: filesFound === 0,
    discovery: {
      years: { years, request: yearsInfo.request, bytes: yearsInfo.bytes, latencyMs: yearsInfo.latencyMs },
      communes: resolved.discovery,
      capabilities: null,
    },
  };
}

function georisquesTitle(props, fallback) {
  for (const key of ['nom', 'nom_com', 'nom_commune', 'desc_ouv', 'zone_sismicite', 'transporteur', 'libelle', 'commune']) {
    const value = props[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  }
  return fallback;
}

async function queryGeorisques({ bbox, fetchImpl, clock, maxObjects, maxPages, maxBytes }) {
  const spec = ZONE_FLUX_LAYERS.georisques;
  const caps = await readCapabilities(spec.endpoint, { fetchImpl, clock, layer: spec.key, provider: spec.key });
  const selected = [];
  for (const rule of spec.dangers) {
    const matches = (caps.featureTypes || []).filter((ft) => {
      const text = ft.title || ft.name || '';
      return rule.allTitles.every((re) => re.test(text));
    });
    if (!matches.length) {
      throw new ZoneFluxError('Couche de danger introuvable', blockage('Couche de danger introuvable dans GetCapabilities', {
        request: caps.requestUrl,
        responseStatus: caps.status,
        response: `Aucun titre ne correspond à ${rule.label} (${caps.featureTypes.length} couches examinées)`,
        bytes: caps.bytes,
        latencyMs: caps.latencyMs,
        layer: spec.key,
        provider: spec.key,
      }));
    }
    const inZone = matches.filter((ft) => {
      const raw = Array.isArray(ft.bbox) && ft.bbox.length === 4 ? ft.bbox.map(Number) : null;
      if (!raw || raw.some((n) => !Number.isFinite(n))) return true;
      if (raw[2] < raw[0] || raw[3] < raw[1]) return true;
      return boundsIntersect(raw, bbox) || boundsIntersect([raw[1], raw[0], raw[3], raw[2]], bbox);
    });
    if (!inZone.length) {
      if (!byRule.has(rule.key)) {
        byRule.set(rule.key, {
          key: rule.key,
          label: rule.label,
          layers: [],
          objects: 0,
          unplaced: 0,
          pages: 0,
          bytes: 0,
          latencyMs: 0,
          complete: true,
          outsideZone: matches.map((ft) => ft.title || ft.name),
        });
      }
      continue;
    }
    for (const ft of inZone) selected.push({ rule, ft });
  }
  const outputFormat = 'application/json; subtype=geojson; charset=utf-8';
  const pageSize = Math.max(1, Number(caps.countDefault ?? 500));
  const pageLimit = Math.max(1, Number(maxPages) || ZONE_FLUX_MAX_PAGES);
  const objectLimit = Math.max(1, Number(maxObjects) || ZONE_FLUX_MAX_OBJECTS);
  const byteLimit = Math.max(1, Number(maxBytes) || ZONE_FLUX_MAX_BYTES);
  const byRule = new Map();
  const records = [];
  const unplacedRecords = [];
  const allRequests = [];
  let totalBytes = 0;
  let totalLatency = 0;
  let totalPages = 0;
  let totalRows = 0;
  let totalUnplaced = 0;

  for (const { rule, ft } of selected) {
    if (!byRule.has(rule.key)) {
      byRule.set(rule.key, {
        key: rule.key,
        label: rule.label,
        layers: [],
        objects: 0,
        unplaced: 0,
        pages: 0,
        bytes: 0,
        latencyMs: 0,
        complete: true,
      });
    }
    const group = byRule.get(rule.key);
    let pages = 0;
    let bytes = 0;
    let latencyMs = 0;
    let rowsRead = 0;
    let startIndex = 0;
    let matched = null;
    let firstRequest = null;
    let lastRequest = null;
    let lastStatus = null;
    let lastText = '';
    let layerObjects = 0;
    const layerName = ft.title || ft.name;

    for (;;) {
      if (totalPages + 1 > pageLimit) {
        throw new ZoneFluxError('Plafond technique de pages atteint', blockage('Plafond technique de pages atteint', {
          request: lastRequest,
          responseStatus: lastStatus,
          response: String(lastText || '').slice(0, 300),
          objectsRead: totalRows,
          matched,
          pages: totalPages,
          bytes: totalBytes,
          latencyMs: Math.round(totalLatency),
          limit: { maxPages: pageLimit },
          layer: spec.key,
          provider: spec.key,
          typeName: ft.name,
        }));
      }
      const request = buildFeatureUrl({
        getFeatureUrl: caps.getFeatureUrl || spec.endpoint,
        version: caps.version || '2.0.0',
        typeName: ft.name,
        srsName: 'urn:ogc:def:crs:EPSG::4326',
        outputFormat,
        bbox,
        bboxCrs: 'EPSG:4326',
        bboxOrder: 'latlon',
        count: pageSize,
        startIndex,
        paramStyle: 'upper',
      });
      if (!firstRequest) firstRequest = request;
      lastRequest = request;
      const res = await requestText(request, fetchImpl, clock, {
        timeoutMs: 40000,
        accept: 'application/geo+json, application/json',
        layer: spec.key,
        provider: spec.key,
        objectsRead: totalRows,
        matched,
        pages: totalPages,
        bytes: totalBytes,
        latencyMs: totalLatency,
      });
      totalPages += 1;
      pages += 1;
      totalBytes += res.bytes;
      bytes += res.bytes;
      totalLatency += res.latencyMs;
      latencyMs += res.latencyMs;
      lastStatus = res.status;
      lastText = res.text;
      allRequests.push({ url: request, typeName: ft.name, status: res.status, bytes: res.bytes, latencyMs: res.latencyMs, page: pages - 1 });
      if (!res.ok) {
        throw new ZoneFluxError('GetFeature Géorisques en échec', blockage('GetFeature Géorisques en échec', {
          request,
          responseStatus: res.status,
          response: res.text.slice(0, 300),
          objectsRead: totalRows,
          matched,
          pages: totalPages,
          bytes: totalBytes,
          latencyMs: Math.round(totalLatency),
          layer: spec.key,
          provider: spec.key,
          typeName: ft.name,
        }));
      }
      let body;
      if (!res.text.trim()) body = { features: [] };
      else {
        try {
          body = JSON.parse(res.text);
        } catch {
          throw new ZoneFluxError('Réponse Géorisques non JSON', blockage('Réponse Géorisques non JSON', {
            request,
            responseStatus: res.status,
            response: res.text.slice(0, 300),
            objectsRead: totalRows,
            matched,
            pages: totalPages,
            bytes: totalBytes,
            latencyMs: Math.round(totalLatency),
            layer: spec.key,
            provider: spec.key,
            typeName: ft.name,
          }));
        }
      }
      if (!Array.isArray(body?.features)) {
        throw new ZoneFluxError('Réponse Géorisques sans features', blockage('Réponse Géorisques sans features', {
          request,
          responseStatus: res.status,
          response: res.text.slice(0, 300),
          objectsRead: totalRows,
          matched,
          pages: totalPages,
          bytes: totalBytes,
          latencyMs: Math.round(totalLatency),
          layer: spec.key,
          provider: spec.key,
          typeName: ft.name,
        }));
      }
      const rows = body.features;
      const pageMatched = Number(body.numberMatched);
      if (matched === null && Number.isFinite(pageMatched)) matched = pageMatched;
      if ((matched !== null && matched > objectLimit) || totalRows + rows.length > objectLimit) {
        throw new ZoneFluxError('Plafond technique d’objets atteint', blockage('Plafond technique d’objets atteint', {
          request,
          responseStatus: res.status,
          response: res.text.slice(0, 300),
          objectsRead: totalRows + rows.length,
          matched,
          pages: totalPages,
          bytes: totalBytes,
          latencyMs: Math.round(totalLatency),
          limit: { maxObjects: objectLimit },
          layer: spec.key,
          provider: spec.key,
          typeName: ft.name,
        }));
      }
      if (totalBytes > byteLimit) {
        throw new ZoneFluxError('Plafond technique d’octets atteint', blockage('Plafond technique d’octets atteint', {
          request,
          responseStatus: res.status,
          response: res.text.slice(0, 300),
          objectsRead: totalRows + rows.length,
          matched,
          pages: totalPages,
          bytes: totalBytes,
          latencyMs: Math.round(totalLatency),
          limit: { maxBytes: byteLimit },
          layer: spec.key,
          provider: spec.key,
          typeName: ft.name,
        }));
      }
      for (let i = 0; i < rows.length; i += 1) {
        let converted;
        try {
          converted = recordFromFeature(rows[i], {
            layerKey: spec.key,
            layerId: spec.id,
            provider: spec.key,
            sourceName: spec.source.name,
            endpoint: spec.endpoint,
            index: startIndex + i,
            titleFn: georisquesTitle,
            kind: `risk:${rule.key}`,
            extraProperties: { risk: rule.key, risk_label: rule.label, source_layer: layerName, flux_layer: rule.key },
          });
        } catch (error) {
          throw new ZoneFluxError('Géométrie Géorisques invalide', blockage(String(error?.message || error), {
            request,
            responseStatus: res.status,
            response: JSON.stringify(rows[i]?.geometry || null).slice(0, 300),
            objectsRead: totalRows + rows.length,
            matched,
            pages: totalPages,
            bytes: totalBytes,
            latencyMs: Math.round(totalLatency),
            layer: spec.key,
            provider: spec.key,
            typeName: ft.name,
          }));
        }
        const list = Array.isArray(converted) ? converted : [converted];
        for (const record of list) {
          if (record.unplaced) {
            totalUnplaced += 1;
            group.unplaced += 1;
            unplacedRecords.push(record);
          } else {
            records.push(record);
            group.objects += 1;
            layerObjects += 1;
            totalRows += 1;
          }
        }
      }
      rowsRead += rows.length;
      if (rows.length === 0) break;
      if (matched !== null) {
        if (rowsRead >= matched) break;
        startIndex += rows.length;
        continue;
      }
      if (rows.length < pageSize) break;
      startIndex += rows.length;
    }
    group.pages += pages;
    group.bytes += bytes;
    group.latencyMs += latencyMs;
    group.layers.push({
      typeName: ft.name,
      title: layerName,
      objects: layerObjects,
      pages,
      bytes,
      latencyMs,
      matched: matched ?? rowsRead,
      request: { first: firstRequest, last: lastRequest },
      responseStatus: lastStatus,
    });
  }

  const layers = [...byRule.values()];
  const totalObjects = records.length;
  return {
    records,
    unplacedRecords,
    objects: totalObjects,
    objectsRead: totalRows,
    unplaced: totalUnplaced,
    matched: totalObjects,
    pages: totalPages,
    bytes: totalBytes,
    latencyMs: Math.round(totalLatency),
    complete: true,
    geometryKind: geometryKindOf(records),
    typeName: null,
    title: `Géorisques — ${layers.length} familles de dangers`, // i18n-ignore: libellé ATLAS en français
    crs: 'EPSG:4326',
    bboxCrs: 'EPSG:4326',
    source: spec.source,
    provider: spec.key,
    layer: spec.key,
    layerId: spec.id,
    label: spec.label,
    unit: spec.unit,
    layers,
    countDefault: pageSize,
    requests: allRequests,
    discovery: {
      capabilities: {
        request: caps.requestUrl,
        status: caps.status,
        bytes: caps.bytes,
        latencyMs: caps.latencyMs,
        featureTypes: caps.featureTypes.length,
      },
      selected: selected.map(({ rule, ft }) => ({ risk: rule.key, label: rule.label, typeName: ft.name, title: ft.title })),
    },
  };
}

function zoneKey(layerKey, bbox, filters = {}) {
  const extra = [];
  if (filters.naf) extra.push(`naf=${String(filters.naf).trim().toLowerCase()}`);
  if (filters.effectif) extra.push(`eff=${String(filters.effectif).trim().toLowerCase()}`);
  return `${layerKey}|${bbox.map((n) => Number(n).toFixed(4)).join(',')}${extra.length ? `|${extra.join('|')}` : ''}`;
}

/**
 * Interroge une couche par zone. `layerId` accepte la clé (`ban`, `cadastre`,
 * `dvf`, `georisques`) ou l'identifiant de couche ATLAS (`fr-ban-adresses`…).
 */
export async function queryZoneFlux({
  layerId,
  bbox,
  zoom = 1,
  naf = null,
  effectif = null,
  fetchImpl = (...args) => fetch(...args),
  clock = () => Date.now(),
  cache = ZONE_CACHE,
  cacheTtlMs = ZONE_FLUX_CACHE_TTL_MS,
  maxObjects = ZONE_FLUX_MAX_OBJECTS,
  maxPages = ZONE_FLUX_MAX_PAGES,
  maxBytes = ZONE_FLUX_MAX_BYTES,
  maxCommunes = ZONE_FLUX_MAX_COMMUNES,
  maxGeocode = undefined,
  sleep = undefined,
  melodiMinIntervalMs = undefined,
  osrmMinIntervalMs = undefined,
  osrmTableBases = undefined,
  forceRefresh = false,
  aggregate = false,
  startIndex = 0,
  slicePages = null,
  startPage = 1,
} = {}) {
  const spec = layerSpec(layerId);
  if (!spec) {
    throw new ZoneFluxError('Couche zone inconnue', blockage('Couche zone inconnue', {
      layer: layerId || null,
      response: `Couches disponibles : ${Object.keys(ZONE_FLUX_LAYERS).join(', ')}`,
    }));
  }
  const zone = parseBbox(bbox);
  if (!zone) {
    throw new ZoneFluxError('bbox invalide', blockage('bbox invalide : quatre nombres [w,s,e,n] attendus', {
      layer: spec.key,
      provider: spec.key,
    }));
  }
  const zoomValue = Number(zoom);
  const safeZoom = Number.isFinite(zoomValue) && zoomValue > 0 ? zoomValue : 1;
  const filters = { naf: naf == null ? null : String(naf).trim(), effectif: effectif == null ? null : String(effectif).trim() };
  const key = zoneKey(spec.key, zone, filters);
  const startedAt = nowMs(clock);
  const enTranche = slicePages != null || Number(startIndex) > 0 || Number(startPage) > 1;
  // Cache court des tranches : un réessai du front ou deux onglets sur la même
  // zone réutilisent la tranche déjà lue sans relire la source amont.
  const trancheSuffix = enTranche
    ? `|slice:${slicePages == null ? '' : Math.trunc(Number(slicePages))}:${Math.max(1, Math.trunc(Number(startPage) || 1))}:${Math.max(0, Math.trunc(Number(startIndex) || 0))}`
    : '';
  const cacheKey = key + trancheSuffix;
  if (!forceRefresh && cache) {
    const cached = cacheGet(cache, cacheKey, clock);
    if (cached) {
      return {
        ...cached,
        cached: true,
        latencyMs: Math.max(0, Math.round(nowMs(clock) - startedAt)),
        sourceLatencyMs: cached.latencyMs,
        cacheAgeMs: Math.max(0, nowMs(clock) - cached.fetchedAtMs),
      };
    }
  }
  const options = {
    bbox: zone,
    fetchImpl,
    clock,
    maxObjects,
    maxPages,
    maxBytes,
    maxCommunes,
    maxGeocode,
    sleep,
    melodiMinIntervalMs,
    osrmMinIntervalMs,
    osrmTableBases,
    naf: filters.naf,
    effectif: filters.effectif,
    aggregate: Boolean(aggregate),
    startIndex,
    slicePages,
    startPage,
    spec,
    resolveCommunes,
  };
  let result;
  try {
    if (spec.key === 'ban') result = await queryBan(options);
    else if (spec.key === 'cadastre') result = await queryCadastre(options);
    else if (spec.key === 'dvf') result = await queryDvf(options);
    else if (spec.key === 'georisques') result = await queryGeorisques(options);
    else {
      const { queryBusinessZone } = await import('./zoneBusiness.js');
      result = await queryBusinessZone(spec.key, options);
    }
  } catch (error) {
    if (error instanceof ZoneFluxError) throw error;
    throw new ZoneFluxError('Flux par zone en échec', blockage(String(error?.message || error), {
      layer: spec.key,
      provider: spec.key,
      latencyMs: Math.max(0, Math.round(nowMs(clock) - startedAt)),
    }));
  }
  const fetchedAtMs = nowMs(clock);
  const body = {
    ok: true,
    layer: spec.key,
    layerId: spec.id,
    label: spec.label,
    unit: spec.unit,
    provider: spec.key,
    geometryKind: result.geometryKind || spec.geometry,
    bbox: zone,
    zoom: safeZoom,
    zone: { bbox: zone, zoom: safeZoom, key },
    objects: result.objects ?? result.records?.length ?? 0,
    objectsRead: result.objectsRead ?? result.records?.length ?? 0,
    placed: result.records?.length ?? 0,
    unplaced: result.unplaced ?? 0,
    matched: result.matched ?? result.records?.length ?? 0,
    pages: result.pages ?? 0,
    bytes: result.bytes ?? 0,
    latencyMs: result.latencyMs ?? 0,
    complete: result.complete !== false,
    cached: false,
    fetchedAtMs,
    fetchedAt: new Date(fetchedAtMs).toISOString(),
    cacheTtlMs,
    fallback: false,
    source: result.source || spec.source,
    filters: result.filters || filters,
    features: result.records || [],
    unplacedRecords: result.unplacedRecords || [],
    ...Object.fromEntries(Object.entries(result).filter(([k]) => ![
      'records', 'unplacedRecords', 'geometryKind', 'objects', 'objectsRead', 'placed', 'cached', 'fetchedAtMs', 'fetchedAt',
      'cacheTtlMs', 'fallback', 'source', 'bbox', 'zone', 'ok',
    ].includes(k))),
  };
  if (cache) {
    const ttl = enTranche ? Math.min(Number(cacheTtlMs) || 0, 45_000) : cacheTtlMs;
    cacheSet(cache, cacheKey, body, ttl, ZONE_FLUX_MAX_CACHE_ENTRIES, clock);
  }
  return body;
}

/** Filtre un repli local (points ou formes) sur la bbox visible. */
export function filterFallbackToBbox(rows, bbox) {
  if (!Array.isArray(rows)) return [];
  const [west, south, east, north] = bbox;
  return rows.filter((row) => {
    if (Array.isArray(row?.points)) return false;
    const lat = Number(row?.lat ?? row?.latitude);
    const lon = Number(row?.lon ?? row?.lng ?? row?.longitude);
    if (Number.isFinite(lat) && Number.isFinite(lon)) {
      return lat >= south && lat <= north && lon >= west && lon <= east;
    }
    const bounds = Array.isArray(row?.bounds) && row.bounds.length === 4 ? row.bounds : null;
    if (bounds) return bounds[2] >= west && bounds[0] <= east && bounds[3] >= south && bounds[1] <= north;
    if (Array.isArray(row?.parts)) {
      for (const part of row.parts) {
        for (const point of part || []) {
          const x = Number(point?.[0]);
          const y = Number(point?.[1]);
          if (Number.isFinite(x) && Number.isFinite(y)) {
            if (x >= west && x <= east && y >= south && y <= north) return true;
          }
        }
      }
    }
    return false;
  });
}

export { blockage, selectWfsFeatureType, geometryToParts, recordFromFeature, parseCsv };
