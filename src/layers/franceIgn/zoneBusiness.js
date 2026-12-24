/**
 * Flux par zone des sources B2B françaises (étape 11) :
 *  - entreprises : API Recherche d’Entreprises (SIRENE), découverte dans
 *    data.gouv.fr dataservices + OpenAPI (endpoint, paramètres, plafonds) ;
 *  - population : INSEE Melodi, jeu découvert dans le catalogue, dimensions
 *    et code de population municipale lus dans les réponses et le catalogue ;
 *  - permis : SDES DiDo / Sitadel, ressources CSV découvertes dans data.gouv.fr,
 *    lignes filtrées par commune et paginées, adresses géocodées ;
 *  - géocodage / itinéraire / matrice : API Géoplateforme découverte dans
 *    data.gouv.fr dataservices, opérations lues dans getcapabilities.
 *
 * Aucun code NAF, aucun nom de champ, aucune URL de couche ni aucun pays ne
 * sont écrits en dur. Chaque limite ou panne remonte dans `ZoneFluxError`
 * avec ses chiffres ; le cache est court et remis à zéro avec celui du flux.
 */
import {
  ZONE_FLUX_LAYERS,
  ZoneFluxError,
  blockage,
  estStatutTransitoire,
  parseCsv,
  requestText,
  resolveCommunes,
  queryBanIndex,
  queryCadastreCommune,
  registerZoneCacheReset,
  ZONE_FLUX_DISCOVERY_TTL_MS,
  GEO_API_COMMUNES,
} from './zoneFlux.js';

const DATAGOUV_DATASERVICES = 'https://www.data.gouv.fr/api/1/dataservices/?';
const DATAGOUV_DATASETS = 'https://www.data.gouv.fr/api/1/datasets/?';
const TRAVEL_CACHE_TTL_MS = 5 * 60 * 1000;
// Les adresses géocodées bougent rarement : cache long (24 h). L'itinéraire
// et la matrice gardent le cache court de 5 min.
const GEOCODE_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const PERMIS_PAGE_SIZE = 100;
const DEFAULT_MAX_GEOCODE = Number.MAX_SAFE_INTEGER;
const GEOCODE_BATCH_SIZE = 8;
let GEOCODE_ACTIVE = 0;
let GEOCODE_LAST = 0;
const GEOCODE_WAITERS = [];
async function withGeocodeSlot(fn) {
  while (GEOCODE_ACTIVE >= 2) await new Promise((resolve) => GEOCODE_WAITERS.push(resolve));
  GEOCODE_ACTIVE += 1;
  try {
    const now = Date.now();
    const wait = Math.max(0, 20 - (now - GEOCODE_LAST));
    GEOCODE_LAST = now + wait;
    if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
    return await fn();
  } finally {
    GEOCODE_ACTIVE -= 1;
    const next = GEOCODE_WAITERS.shift();
    if (next) next();
  }
}
let DIDO_SLOT = Promise.resolve();
function withDidoSlot(fn) {
  const run = DIDO_SLOT.then(fn, fn);
  DIDO_SLOT = run.then(() => undefined, () => undefined);
  return run;
}

const DEFAULT_MAX_MATRIX_POINTS = 50;
// NAF rév. 2 : 732 classes officielles. Un référentiel plus court est incomplet.
const NAF_MIN_CATEGORIES = 732;
const NAF_SEARCH_QUERIES = Object.freeze([
  Object.freeze({ query: 'codes NAF INSEE', pageSize: 12 }),
  Object.freeze({ query: 'naf', pageSize: 50 }),
]);
// Limite fournisseur Melodi documentée : 30 interrogations/minute en anonyme,
// soit une toutes les 2 s (INSEE, https://www.insee.fr/fr/information/1302169).
// Ce n'est pas un plafond interne : `melodiMinIntervalMs` la surcharge (0 pour
// ne pas espacer).
const MELODI_MAX_REQUESTS_PER_MINUTE = 30;
const MELODI_MIN_INTERVAL_MS = Math.ceil(60000 / MELODI_MAX_REQUESTS_PER_MINUTE);
// OSRM public : une requête par seconde maximum (politique FOSSGIS/OSRM).
const OSRM_MIN_INTERVAL_MS = 1000;
// Bases OSRM publiques connues (documentées dans le dépôt : dataCredits et
// proxy itinéraire). L'opération `table` est testée à l'appel ; en cas
// d'échec, la matrice reprend l'opération itinéraire découverte.
const OSRM_TABLE_BASES = Object.freeze([
  'https://router.project-osrm.org',
  'https://routing.openstreetmap.de/routed-car',
]);

const CACHE = new Map();
let staleEntreprisesService = null;

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));

function makePacer({ clock, sleep = defaultSleep, intervalMs }) {
  let lastAt = null;
  return async () => {
    if (lastAt != null && intervalMs > 0) {
      const wait = intervalMs - (nowMs(clock) - lastAt);
      if (wait > 0) await sleep(wait);
    }
    lastAt = nowMs(clock);
  };
}

export function resetZoneBusinessCaches() {
  CACHE.clear();
  staleEntreprisesService = null;
  osrmLastAt.clear();
}
registerZoneCacheReset(resetZoneBusinessCaches);

const nowMs = (clock) => (typeof clock === 'function' ? Number(clock()) : Date.now());
const byteLength = (text) => new TextEncoder().encode(String(text ?? '')).byteLength;
const round6 = (n) => Math.round(Number(n) * 1e6) / 1e6;
const plusSignal = (ms) => (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
  ? AbortSignal.timeout(ms)
  : undefined);

function cacheGet(key, clock) {
  const entry = CACHE.get(key);
  if (!entry) return null;
  if (nowMs(clock) >= entry.expiresAt) {
    CACHE.delete(key);
    return null;
  }
  return entry.value;
}

function cacheSet(key, value, ttlMs, clock, maxEntries = 64) {
  CACHE.delete(key);
  CACHE.set(key, { value, expiresAt: nowMs(clock) + ttlMs });
  while (CACHE.size > maxEntries) CACHE.delete(CACHE.keys().next().value);
}

function localizedText(value) {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(localizedText).filter(Boolean).join(' ');
  if (value && typeof value === 'object') {
    return localizedText(value.fr ?? value.en ?? value.content ?? value.label ?? Object.values(value));
  }
  return '';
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

function compactScalar(value) {
  return ['string', 'number', 'boolean'].includes(typeof value) || value == null ? value : JSON.stringify(value);
}

function compactObject(obj) {
  const out = {};
  for (const [key, value] of Object.entries(obj || {})) {
    if (value == null) continue;
    if (['string', 'number', 'boolean'].includes(typeof value)) {
      out[key] = value;
    } else if (!Array.isArray(value) && typeof value === 'object') {
      const entries = Object.entries(value);
      if (entries.length > 0 && entries.length <= 30 && entries.every(([, item]) => ['string', 'number', 'boolean'].includes(typeof item))) {
        out[key] = Object.fromEntries(entries);
      }
    }
  }
  return out;
}

function pickKey(obj, patterns, preferred = []) {
  if (!obj || typeof obj !== 'object') return null;
  const keys = Object.keys(obj);
  for (const pattern of preferred) {
    const found = keys.find((key) => pattern.test(key));
    if (found) return found;
  }
  return keys.find((key) => patterns.some((pattern) => pattern.test(key))) || null;
}

function valueOf(obj, key) {
  return key && obj && typeof obj === 'object' ? obj[key] : undefined;
}

function scalarOf(obj, patterns, preferred = []) {
  const key = pickKey(obj, patterns, preferred);
  const value = valueOf(obj, key);
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? value : null;
}

function effectifCodeOf(obj) {
  if (!obj || typeof obj !== 'object') return '';
  const keys = Object.keys(obj);
  const key = keys.find((k) => /^tranche_effectif(_salarie)?$/i.test(k))
    || keys.find((k) => /tranche/i.test(k) && /effectif/i.test(k) && !/annee|year|date/i.test(k));
  const value = key ? obj[key] : null;
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim().toUpperCase() : '';
}

function parsePair(text) {
  if (Array.isArray(text) && text.length >= 2) {
    const lon = Number(text[0]);
    const lat = Number(text[1]);
    if (Number.isFinite(lon) && Number.isFinite(lat) && Math.abs(lon) <= 180 && Math.abs(lat) <= 90) return { lon, lat };
    return null;
  }
  const match = String(text || '').trim().match(/^(-?\d+(?:[.,]\d+)?)\s*[,; ]\s*(-?\d+(?:[.,]\d+)?)$/);
  if (!match) return null;
  const a = Number(String(match[1]).replace(',', '.'));
  const b = Number(String(match[2]).replace(',', '.'));
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  if (Math.abs(a) <= 180 && Math.abs(b) <= 90) return { lon: a, lat: b };
  return null;
}

function joinServiceUrl(base, path) {
  const raw = String(path || '').trim();
  if (!raw) return String(base || '').replace(/\/+$/, '');
  if (/^https?:\/\//i.test(raw)) return raw;
  const baseUrl = new URL(String(base).replace(/\/+$/, ''));
  if (raw.startsWith('/')) {
    const basePath = baseUrl.pathname.replace(/\/+$/, '');
    if (basePath && basePath !== '/' && (raw === basePath || raw.startsWith(`${basePath}/`) || raw.startsWith(`${basePath}?`))) {
      return `${baseUrl.origin}${raw}`;
    }
    if (basePath && basePath !== '/') return `${baseUrl.origin}${basePath}${raw}`;
    return `${baseUrl.origin}${raw}`;
  }
  return `${baseUrl.href.replace(/\/+$/, '')}/${raw}`;
}

async function fetchChecked(url, fetchImpl, clock, {
  timeoutMs = 25000,
  accept = 'application/json, */*',
  layer,
  provider,
  objectsRead = 0,
  matched = null,
  pages = 0,
  bytes = 0,
  latencyMs = 0,
  retry = 0,
  retryBaseMs = 150,
} = {}) {
  try {
    return await requestText(url, fetchImpl, clock, {
      timeoutMs,
      accept,
      layer,
      provider,
      objectsRead,
      matched,
      pages,
      bytes,
      latencyMs,
      retry,
      retryBaseMs,
    });
  } catch (error) {
    if (error instanceof ZoneFluxError) {
      const status = error.details?.responseStatus ?? null;
      const saturated = Number(status) === 429 || error.details?.saturated === true;
      const transitoire = !saturated && (error.details?.transitoire === true || estStatutTransitoire(status));
      return {
        ok: false,
        status,
        text: '',
        bytes: error.details?.bytes ?? 0,
        latencyMs: error.details?.latencyMs ?? 0,
        url,
        error: String(error.details?.response || error.message || error),
        saturated,
        transitoire,
        retryAfterSeconds: error.details?.retryAfterSeconds ?? null,
      };
    }
    throw error;
  }
}

function parseJsonResult(res, { url, layer, provider, fields = {} }) {
  if (!res.ok) {
    const objectsRead = fields.objectsRead ?? 0;
    const matched = fields.matched ?? null;
    const status = Number.isFinite(Number(res.status)) ? Number(res.status) : null;
    const saturated = status === 429 || res.saturated === true;
    const transitoire = !saturated && (res.transitoire === true || estStatutTransitoire(status));
    const retryAfterRaw = Number(res.retryAfterSeconds);
    const retryAfterSeconds = saturated
      ? Math.max(1, Math.ceil(retryAfterRaw || 5))
      : (transitoire && Number.isFinite(retryAfterRaw) && retryAfterRaw > 0 ? Math.ceil(retryAfterRaw) : null);
    const reason = saturated
      ? `Source saturée, réessai dans ${retryAfterSeconds} s`
      : 'Source par zone en échec';
    const responseText = saturated
      ? `HTTP 429 · Retry-After ${retryAfterSeconds} s · objets déjà lus ${objectsRead}${matched != null ? `/${matched}` : ''}`
      : (res.error || String(res.text || '').slice(0, 300) || `HTTP ${status ?? 'réseau'}`);
    throw new ZoneFluxError(reason, blockage(reason, {
      request: url,
      responseStatus: res.status,
      response: responseText,
      objectsRead,
      matched,
      pages: fields.pages ?? 1,
      bytes: (fields.bytes ?? 0) + (res.bytes ?? 0),
      latencyMs: (fields.latencyMs ?? 0) + (res.latencyMs ?? 0),
      layer,
      provider,
      saturated,
      transitoire,
      ...(transitoire ? { type: 'transitoire', code: 'SOURCE_TRANSITOIRE' } : {}),
      retryAfterSeconds,
      attempts: res.attempts ?? null,
    }));
  }
  try {
    return JSON.parse(res.text);
  } catch {
    throw new ZoneFluxError('Réponse non JSON', blockage('Réponse non JSON', {
      request: url,
      responseStatus: res.status,
      response: String(res.text || '').slice(0, 300),
      objectsRead: fields.objectsRead ?? 0,
      matched: fields.matched ?? null,
      pages: fields.pages ?? 1,
      bytes: (fields.bytes ?? 0) + (res.bytes ?? 0),
      latencyMs: (fields.latencyMs ?? 0) + (res.latencyMs ?? 0),
      layer,
      provider,
    }));
  }
}

async function searchDatasets(query, { fetchImpl, clock, layer, provider, pageSize = 12 }) {
  const url = `${DATAGOUV_DATASETS}q=${encodeURIComponent(query)}&page_size=${pageSize}`;
  const res = await fetchChecked(url, fetchImpl, clock, { timeoutMs: 20000, layer, provider });
  if (!res.ok) {
    throw new ZoneFluxError('Annuaire data.gouv.fr en échec', blockage('Annuaire data.gouv.fr en échec', {
      request: url,
      responseStatus: res.status,
      response: res.error || String(res.text || '').slice(0, 300),
      bytes: res.bytes,
      latencyMs: res.latencyMs,
      layer,
      provider,
    }));
  }
  const json = parseJsonResult(res, { url, layer, provider });
  const rows = Array.isArray(json?.data) ? json.data : Array.isArray(json?.results) ? json.results : [];
  return { rows, url, bytes: res.bytes, latencyMs: res.latencyMs };
}

async function discoverDataservice({
  query,
  match,
  label,
  fetchImpl,
  clock,
  layer,
  provider,
  forceRefresh = false,
}) {
  const key = `dataservice|${query}`;
  if (!forceRefresh) {
    const cached = cacheGet(key, clock);
    if (cached) return { ...cached, cached: true };
  }
  const url = `${DATAGOUV_DATASERVICES}q=${encodeURIComponent(query)}&page_size=12`;
  const res = await fetchChecked(url, fetchImpl, clock, { timeoutMs: 20000, layer, provider });
  if (!res.ok) {
    throw new ZoneFluxError('Annuaire des services en échec', blockage('Annuaire des services en échec', {
      request: url,
      responseStatus: res.status,
      response: res.error || String(res.text || '').slice(0, 300),
      bytes: res.bytes,
      latencyMs: res.latencyMs,
      layer,
      provider,
    }));
  }
  const json = parseJsonResult(res, { url, layer, provider });
  const rows = Array.isArray(json?.data) ? json.data : Array.isArray(json?.results) ? json.results : [];
  const found = rows.find((row) => {
    const base = String(row?.base_api_url || '').trim();
    if (!/^https:\/\//i.test(base)) return false;
    const title = localizedText(row?.title ?? row?.name);
    return typeof match === 'function' ? match(row, title, base) : match.test(title);
  });
  if (!found) {
    throw new ZoneFluxError(`${label} introuvable dans l’annuaire`, blockage(`${label} introuvable dans l’annuaire`, {
      request: url,
      responseStatus: res.status,
      response: `${rows.length} services examinés`,
      bytes: res.bytes,
      latencyMs: res.latencyMs,
      layer,
      provider,
    }));
  }
  const value = {
    base: String(found.base_api_url).replace(/\/+$/, ''),
    title: localizedText(found.title ?? found.name),
    documentationUrl: found.business_documentation_url || found.technical_documentation_url || null,
    row: found,
    request: url,
    bytes: res.bytes,
    latencyMs: res.latencyMs,
    cached: false,
  };
  cacheSet(key, value, ZONE_FLUX_DISCOVERY_TTL_MS, clock, 32);
  return value;
}

function normalizeHeaderToKey(headers) {
  return new Map(headers.map((header, index) => [String(header || '').trim().toLowerCase(), index]));
}

function parseReferencePayload(res, url, layer, provider) {
  const text = String(res.text || '').replace(/^\uFEFF/, '');
  const trimmed = text.trim();
  if (!trimmed) return [];
  let entries = null;
  let headers = [];
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    let json;
    try { json = JSON.parse(trimmed); } catch { json = null; }
    if (json) {
      const list = Array.isArray(json) ? json
        : [json.values, json.results, json.data, json.records, json.items].find((candidate) => Array.isArray(candidate)) || [];
      if (Array.isArray(list) && list.length && typeof list[0] === 'object' && !Array.isArray(list[0])) {
        entries = list;
        headers = Object.keys(list[0]);
      } else if (Array.isArray(list) && list.length && Array.isArray(list[0])) {
        headers = list[0].map((h) => String(h));
        entries = list.slice(1).map((row) => Object.fromEntries(headers.map((h, i) => [h, row[i]])));
      }
    }
  }
  if (!entries) {
    const parsed = parseCsv(trimmed);
    headers = parsed.headers;
    entries = parsed.rows.map((row) => Object.fromEntries(headers.map((h, i) => [h, row[i]])));
  }
  if (!Array.isArray(entries) || !entries.length) {
    throw new ZoneFluxError('Référentiel illisible', blockage('Référentiel illisible', {
      request: url,
      responseStatus: res.status,
      response: text.slice(0, 300),
      bytes: res.bytes,
      latencyMs: res.latencyMs,
      layer,
      provider,
    }));
  }
  const codeHeader = headers.find((h) => /^code$|^code_?naf|^code_?ape|^code_/i.test(h))
    || headers.find((h) => /code/i.test(h));
  const labelHeader = headers.find((h) => /libell|label|intitul|d[ée]signation/i.test(h))
    || headers.find((h) => h !== codeHeader && typeof entries[0]?.[h] === 'string');
  if (!codeHeader || !labelHeader) {
    throw new ZoneFluxError('Colonnes du référentiel absentes', blockage('Colonnes du référentiel absentes', {
      request: url,
      responseStatus: res.status,
      response: `colonnes=${headers.join(',')}`,
      bytes: res.bytes,
      latencyMs: res.latencyMs,
      layer,
      provider,
    }));
  }
  const map = new Map();
  for (const entry of entries) {
    const code = String(entry?.[codeHeader] ?? '').trim().toUpperCase();
    const label = String(entry?.[labelHeader] ?? '').trim();
    if (!code || !label) continue;
    if (!map.has(code)) map.set(code, label);
  }
  return [...map.entries()].map(([code, label]) => ({ code, label }));
}

export async function loadNafReferential({ fetchImpl = (...args) => fetch(...args), clock = () => Date.now(), forceRefresh = false } = {}) {
  const key = 'referential|naf';
  if (!forceRefresh) {
    const cached = cacheGet(key, clock);
    if (cached) return { ...cached, cached: true };
  }
  const searches = [];
  const blockages = [];
  const candidates = [];
  const seenDatasets = new Set();
  const seenResources = new Set();
  let totalBytes = 0;
  let totalLatency = 0;
  for (const { query, pageSize } of NAF_SEARCH_QUERIES) {
    try {
      const search = await searchDatasets(query, { fetchImpl, clock, layer: 'entreprises', provider: 'entreprises', pageSize });
      searches.push(search.url);
      totalBytes += search.bytes;
      totalLatency += search.latencyMs;
      for (const dataset of search.rows) {
        const title = localizedText(dataset?.title);
        const slug = localizedText(dataset?.slug);
        if (!/naf|nomenclature|ape/i.test(`${title} ${slug}`)) continue;
        const datasetKey = `${slug}|${title}`;
        if (seenDatasets.has(datasetKey)) continue;
        seenDatasets.add(datasetKey);
        for (const resource of dataset?.resources || []) {
          const format = String(resource?.format || '').toLowerCase();
          if (!/csv|json/.test(format)) continue;
          if (/xls|parquet|pdf|html/i.test(format)) continue;
          const url = String(resource?.url || '').trim();
          if (!/^https:\/\//i.test(url)) continue;
          if (seenResources.has(url)) continue;
          seenResources.add(url);
          const resourceTitle = localizedText(resource?.title) || localizedText(resource?.name) || '';
          const haystack = `${title} ${slug} ${resourceTitle} ${url}`;
          let score = 0;
          if (/par\s+code\s+naf|codes?\s+naf|nomenclature.*naf|naf.*nomenclature/i.test(haystack)) score += 100;
          if (/par[- ]code[- ]naf|codes?[- ]naf/i.test(resourceTitle)) score += 30;
          if (/sirene/i.test(haystack)) score += 20;
          if (/par[- ]departement/i.test(resourceTitle)) score -= 20;
          if (/niveau\s*2|nouveaux\s+codes|2027|consommation|courbes|survie|part\s+des|ouvertures|créations|sociétés|dératisation|restauration\s+mobile|bascule/i.test(haystack)) score -= 60;
          candidates.push({ title, resourceTitle, url, score });
        }
      }
    } catch (error) {
      const details = error?.details || {};
      blockages.push({
        source: 'data.gouv.fr datasets',
        query,
        status: details.responseStatus ?? null,
        bytes: Number(details.bytes) || 0,
        latencyMs: Number(details.latencyMs) || 0,
        reason: String(error?.message || error),
      });
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  for (const candidate of candidates) {
    const { title, resourceTitle, url } = candidate;
    let res;
    try {
      res = await fetchChecked(url, fetchImpl, clock, {
        timeoutMs: 25000,
        accept: 'application/json, text/csv, */*',
        layer: 'entreprises',
        provider: 'entreprises',
      });
    } catch (error) {
      const details = error?.details || {};
      totalBytes += Number(details.bytes) || 0;
      totalLatency += Number(details.latencyMs) || 0;
      blockages.push({
        source: url,
        status: details.responseStatus ?? null,
        bytes: Number(details.bytes) || 0,
        latencyMs: Number(details.latencyMs) || 0,
        reason: String(error?.message || error),
        response: String(details.response || '').slice(0, 200),
      });
      continue;
    }
    totalBytes += res.bytes;
    totalLatency += res.latencyMs;
    if (!res.ok) {
      blockages.push({ source: url, status: res.status, bytes: res.bytes, latencyMs: res.latencyMs, reason: res.error || 'Réponse non valide' });
      continue;
    }
    try {
      const categories = parseReferencePayload(res, url, 'entreprises', 'entreprises');
      if (categories.length < NAF_MIN_CATEGORIES) {
        blockages.push({
          source: url,
          status: res.status,
          reason: `Référentiel incomplet : ${categories.length} catégories (minimum ${NAF_MIN_CATEGORIES})`,
          bytes: res.bytes,
          latencyMs: res.latencyMs,
        });
        continue;
      }
      const value = {
        count: categories.length,
        categories,
        byCode: new Map(categories.map((c) => [c.code, c.label])),
        source: {
          name: `${title} — ${resourceTitle || 'référentiel NAF'}`,
          endpoint: url,
          dataset: title,
          license: 'Licence Ouverte 2.0',
        },
        request: url,
        searchRequest: searches[0] || null,
        searchRequests: searches,
        bytes: totalBytes,
        latencyMs: totalLatency,
        blockages,
        cached: false,
      };
      cacheSet(key, value, ZONE_FLUX_DISCOVERY_TTL_MS, clock, 8);
      return value;
    } catch (error) {
      blockages.push({
        source: url,
        status: res.status,
        bytes: res.bytes,
        latencyMs: res.latencyMs,
        reason: String(error?.message || error),
        response: String(res.text || '').slice(0, 200),
      });
    }
  }
  const blocked = blockage('Référentiel NAF introuvable', {
    request: searches[0] || null,
    responseStatus: null,
    response: blockages.length
      ? `${blockages.length} source(s) en échec : ${JSON.stringify(blockages).slice(0, 500)}`
      : 'Aucune ressource CSV/JSON lisible',
    bytes: totalBytes,
    latencyMs: totalLatency,
    layer: 'entreprises',
    provider: 'entreprises',
  });
  blocked.blockages = blockages;
  throw new ZoneFluxError('Référentiel NAF introuvable', blocked);
}

export async function loadEffectifReferential({ fetchImpl = (...args) => fetch(...args), clock = () => Date.now(), forceRefresh = false } = {}) {
  const key = 'referential|effectif';
  if (!forceRefresh) {
    const cached = cacheGet(key, clock);
    if (cached) return { ...cached, cached: true };
  }
  const service = await discoverEntreprisesService({ fetchImpl, clock, forceRefresh });
  const declaredUrl = service.effectifReferenceUrl;
  if (!declaredUrl) {
    throw new ZoneFluxError('Référentiel des effectifs introuvable', blockage('Référentiel des effectifs introuvable', {
      request: service.openapiUrl,
      responseStatus: null,
      response: 'URL du référentiel absente de la description OpenAPI de l’API Recherche d’Entreprises',
      layer: 'entreprises',
      provider: 'entreprises',
    }));
  }
  // Le lien OpenAPI peut pointer une page GitHub « blob » : même ressource en
  // version brute, dérivée de l’URL déclarée (aucune URL écrite en dur).
  const blobMatch = String(declaredUrl).match(/^https:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/(.+)$/);
  const url = blobMatch ? `https://raw.githubusercontent.com/${blobMatch[1]}/${blobMatch[2]}/${blobMatch[3]}` : declaredUrl;
  const res = await fetchChecked(url, fetchImpl, clock, {
    timeoutMs: 25000,
    accept: 'application/json, */*',
    layer: 'entreprises',
    provider: 'entreprises',
  });
  if (!res.ok) {
    throw new ZoneFluxError('Référentiel des effectifs en échec', blockage('Référentiel des effectifs en échec', {
      request: url,
      responseStatus: res.status,
      response: res.error || String(res.text || '').slice(0, 300),
      bytes: res.bytes,
      latencyMs: res.latencyMs,
      layer: 'entreprises',
      provider: 'entreprises',
    }));
  }
  const json = parseJsonResult(res, { url, layer: 'entreprises', provider: 'entreprises' });
  let categories;
  if (Array.isArray(json)) {
    categories = json.map((item) => ({
      code: String(item?.code ?? item?.id ?? '').trim().toUpperCase(),
      label: String(item?.label ?? item?.libelle ?? item?.intitule ?? '').trim(),
    }));
  } else {
    categories = Object.entries(json && typeof json === 'object' ? json : {}).map(([code, label]) => ({
      code: String(code).trim().toUpperCase(),
      label: String(label ?? '').trim(),
    }));
  }
  categories = categories.filter((item) => item.code && item.label);
  if (categories.length < 2) {
    throw new ZoneFluxError('Référentiel des effectifs illisible', blockage('Référentiel des effectifs illisible', {
      request: url,
      responseStatus: res.status,
      response: `${categories.length} catégorie(s) lue(s) · ${Object.keys(json || {}).slice(0, 10).join(',')}`,
      bytes: res.bytes,
      latencyMs: res.latencyMs,
      layer: 'entreprises',
      provider: 'entreprises',
    }));
  }
  const value = {
    count: categories.length,
    categories,
    byCode: new Map(categories.map((item) => [item.code, item.label])),
    source: {
      name: 'API Recherche d’Entreprises — tranches d’effectif salarié',
      endpoint: url,
      license: 'Licence Ouverte 2.0',
    },
    request: url,
    bytes: res.bytes,
    latencyMs: res.latencyMs,
    cached: false,
  };
  cacheSet(key, value, ZONE_FLUX_DISCOVERY_TTL_MS, clock, 8);
  return value;
}

function normalizeFilterValues(value) {
  if (value == null) return null;
  const raw = Array.isArray(value) ? value : String(value).split(',');
  const list = raw.map((item) => String(item || '').trim()).filter(Boolean);
  return list.length ? [...new Set(list)] : null;
}

function resolveNafFilter(value, reference, serviceRequest) {
  const values = normalizeFilterValues(value);
  if (!values) return null;
  const codes = values.map((v) => v.toUpperCase());
  const unknown = codes.filter((code) => !reference.byCode.has(code));
  if (unknown.length) {
    throw new ZoneFluxError('Code NAF absent du référentiel', blockage('Code NAF absent du référentiel', {
      request: reference.request,
      responseStatus: 200,
      response: `code(s) inconnu(s) : ${unknown.join(', ')} · référentiel${serviceRequest ? ` ${serviceRequest}` : ''}`,
      objectsRead: reference.count,
      matched: reference.count,
      bytes: reference.bytes,
      latencyMs: reference.latencyMs,
      limit: { maxReferenceCategories: reference.count },
      layer: 'entreprises',
      provider: 'entreprises',
    }));
  }
  return {
    codes,
    labels: Object.fromEntries(codes.map((code) => [code, reference.byCode.get(code)])),
    raw: codes.join(','),
  };
}

async function discoverEntreprisesService({ fetchImpl, clock, forceRefresh = false }) {
  const key = 'service|entreprises';
  if (!forceRefresh) {
    const cached = cacheGet(key, clock);
    if (cached) return { ...cached, cached: true };
  }
  const ds = await discoverDataservice({
    query: 'recherche entreprises',
    match: (row, title, base) => /recherche.*entreprises?|annuaire.*entreprises?/i.test(title) && /^https:\/\//i.test(base),
    label: 'API Recherche d’Entreprises', // i18n-ignore: libellé ATLAS en français
    fetchImpl,
    clock,
    layer: 'entreprises',
    provider: 'entreprises',
    forceRefresh,
  });
  const openapiUrl = `${ds.base}/openapi.json`;
  const res = await fetchChecked(openapiUrl, fetchImpl, clock, {
    timeoutMs: 25000,
    layer: 'entreprises',
    provider: 'entreprises',
    retry: 2,
  });
  if (!res.ok) {
    if (staleEntreprisesService && [429, 500, 502, 503, 504].includes(Number(res.status))) {
      return { ...staleEntreprisesService, cached: true, stale: true };
    }
    const status = Number.isFinite(Number(res.status)) ? Number(res.status) : null;
    const saturated = status === 429 || res.saturated === true;
    const transitoire = !saturated && (res.transitoire === true || estStatutTransitoire(status));
    const retryAfterRaw = Number(res.retryAfterSeconds);
    const retryAfterSeconds = saturated
      ? Math.max(1, Math.ceil(retryAfterRaw || 5))
      : (transitoire && Number.isFinite(retryAfterRaw) && retryAfterRaw > 0 ? Math.ceil(retryAfterRaw) : null);
    const reason = saturated
      ? `Source saturée, réessai dans ${retryAfterSeconds} s`
      : 'OpenAPI entreprises en échec';
    throw new ZoneFluxError(reason, blockage(reason, {
      request: openapiUrl,
      responseStatus: res.status,
      response: saturated
        ? `HTTP 429 sur openapi · Retry-After ${retryAfterSeconds} s · objets déjà lus 0`
        : (res.error || String(res.text || '').slice(0, 300) || `HTTP ${status ?? 'réseau'} sur openapi`),
      objectsRead: 0,
      matched: null,
      bytes: res.bytes,
      latencyMs: res.latencyMs,
      layer: 'entreprises',
      provider: 'entreprises',
      saturated,
      transitoire,
      ...(transitoire ? { type: 'transitoire', code: 'SOURCE_TRANSITOIRE' } : {}),
      retryAfterSeconds,
      attempts: res.attempts ?? null,
    }));
  }
  const openapi = parseJsonResult(res, { url: openapiUrl, layer: 'entreprises', provider: 'entreprises' });
  let geo = null;
  let textSearch = null;
  for (const [path, operations] of Object.entries(openapi?.paths || {})) {
    const op = operations?.get;
    if (!op) continue;
    const params = Array.isArray(op.parameters) ? op.parameters : [];
    const names = params.map((p) => String(p?.name || ''));
    const lat = names.find((n) => /^(lat|latitude)$/i.test(n)) || params.find((p) => /latitude/i.test(`${p?.description || ''}`))?.name;
    const lon = names.find((n) => /^(lon|lng|long|longitude)$/i.test(n)) || params.find((p) => /longitude/i.test(`${p?.description || ''}`))?.name;
    const radius = names.find((n) => /radius|rayon/i.test(n)) || params.find((p) => /radius|rayon/i.test(`${p?.description || ''}`))?.name;
    const activity = names.find((n) => /activit|naf|ape/i.test(n))
      || params.find((p) => /naf|ape|activit[ée]/i.test(`${p?.description || ''}`))?.name;
    const effectif = names.find((n) => /tranche.*effectif|effectif/i.test(n))
      || params.find((p) => /tranche.*effectif|effectif/i.test(`${p?.description || ''}`))?.name;
    const page = names.find((n) => /^page$/i.test(n)) || 'page';
    const perPage = names.find((n) => /^(per_?page|page_?size|limit)$/i.test(n)) || 'per_page';
    const matchingLimit = names.find((n) => /limite.*matching|matching.*etab/i.test(n));
                const commune = names.find((n) => /^code.*commune$|^commune$/i.test(n))
      || params.find((p) => /commune.*insee|code.*commune/i.test(`${p?.name || ''} ${p?.description || ''}`))?.name;
    const postcode = names.find((n) => /^code.*postal$|^postal$/i.test(n));
    const departement = names.find((n) => /^departement$/i.test(n))
      || params.find((p) => /^departement$/i.test(String(p?.name || '')))?.name;
    const region = names.find((n) => /^region$/i.test(n))
      || params.find((p) => /^region$/i.test(String(p?.name || '')))?.name;
    if (lat && lon && radius && !geo) {
      const radiusParam = params.find((p) => p.name === radius);
      const radiusText = `${radiusParam?.description || ''} ${radiusParam?.schema?.description || ''}`;
      const radiusNumbers = [...radiusText.matchAll(/(\d+(?:[.,]\d+)?)/g)].map((m) => Number(m[1].replace(',', '.')));
      const maxRadiusKm = Math.max(...radiusNumbers.filter((n) => n > 0 && n <= 1000), 50);
      const perPageParam = params.find((p) => p.name === perPage);
      const perPageText = `${perPageParam?.description || ''} ${perPageParam?.schema?.description || ''}`;
      const perPageNumbers = [...perPageText.matchAll(/(\d+)/g)].map((m) => Number(m[1]));
      const maxPerPage = Math.min(
        Number(perPageParam?.schema?.maximum) || 0 || Math.max(...perPageNumbers.filter((n) => n > 1 && n <= 1000), 25),
        1000,
      );
      const matchParam = matchingLimit ? params.find((p) => p.name === matchingLimit) : null;
      const matchText = `${matchParam?.description || ''}`;
      const matchNumbers = [...matchText.matchAll(/(\d+)/g)].map((m) => Number(m[1]));
      const maxMatching = Math.max(...matchNumbers.filter((n) => n > 0 && n <= 1000), 100);
      geo = {
        path,
        url: new URL(path, openapi?.servers?.[0]?.url || ds.base).href,
        params: { lat, lon, radius, activity, effectif, page, perPage, matchingLimit, departement, region },
        maxRadiusKm,
        maxPerPage,
        maxMatching,
      };
    } else if ((activity || commune || postcode) && !textSearch) {
      textSearch = { path, url: new URL(path, openapi?.servers?.[0]?.url || ds.base).href, params: { page, perPage, activity, effectif, commune, postcode, departement, region } };
    }
  }
  let effectifReferenceUrl = null;
  for (const operations of Object.values(openapi?.paths || {})) {
    for (const op of Object.values(operations || {})) {
      for (const param of op?.parameters || []) {
        if (!/tranche.*effectif|effectif/i.test(String(param?.name || ''))) continue;
        const found = String(param?.description || '').match(/https:\/\/[^\s"'<>)]+/);
        if (found) effectifReferenceUrl = found[0].replace(/[.,;]+$/, '');
      }
    }
  }
  if (!geo) {
    throw new ZoneFluxError('Endpoint géographique entreprises introuvable', blockage('Endpoint géographique entreprises introuvable', {
      request: openapiUrl,
      responseStatus: res.status,
      response: `chemins=${Object.keys(openapi?.paths || {}).join(',')}`,
      bytes: res.bytes,
      latencyMs: res.latencyMs,
      layer: 'entreprises',
      provider: 'entreprises',
    }));
  }
  const value = {
    base: ds.base,
    openapiUrl,
    endpointUrl: geo.url,
    path: geo.path,
    params: geo.params,
    maxRadiusKm: geo.maxRadiusKm,
    maxPerPage: geo.maxPerPage,
    maxMatching: geo.maxMatching,
    textSearch,
    effectifReferenceUrl,
    discovery: {
      service: { request: ds.request, title: ds.title, bytes: ds.bytes, latencyMs: ds.latencyMs },
      openapi: { request: openapiUrl, bytes: res.bytes, latencyMs: res.latencyMs, paths: Object.keys(openapi?.paths || {}) },
    },
    cached: false,
  };
  staleEntreprisesService = value;
  cacheSet(key, value, ZONE_FLUX_DISCOVERY_TTL_MS, clock, 16);
  return value;
}

async function reverseDepartmentAt(lon, lat, { fetchImpl, clock }) {
  const key = `geo-dept|${Math.round(lat * 1000)}|${Math.round(lon * 1000)}`;
  const cached = cacheGet(key, clock);
  if (cached) return { ...cached, cached: true };
  const url = `${GEO_API_COMMUNES}?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&fields=code,codeDepartement`;
  const res = await requestText(url, fetchImpl, clock, {
    timeoutMs: 20000,
    layer: 'entreprises',
    provider: 'entreprises',
    retry: 2,
  });
  if (!res.ok) {
    throw new ZoneFluxError('Département introuvable pour la zone entreprises', blockage('Département introuvable pour la zone entreprises', {
      request: url,
      responseStatus: res.status,
      response: String(res.text || '').slice(0, 300),
      bytes: res.bytes,
      latencyMs: res.latencyMs,
      layer: 'entreprises',
      provider: 'entreprises',
    }));
  }
  let rows = [];
  try {
    const body = JSON.parse(res.text);
    rows = Array.isArray(body) ? body : (Array.isArray(body?.communes) ? body.communes : []);
  } catch {
    rows = [];
  }
  const department = String(rows[0]?.codeDepartement || '').trim();
  if (!department) {
    throw new ZoneFluxError('Département introuvable pour la zone entreprises', blockage('Département introuvable pour la zone entreprises', {
      request: url,
      responseStatus: res.status,
      response: 'codeDepartement absent de la réponse géographique',
      bytes: res.bytes,
      latencyMs: res.latencyMs,
      layer: 'entreprises',
      provider: 'entreprises',
    }));
  }
  const value = { department, request: url, bytes: res.bytes, latencyMs: res.latencyMs };
  cacheSet(key, value, ZONE_FLUX_DISCOVERY_TTL_MS, clock, 32);
  return value;
}

function findArrayKey(obj, preferred) {
  if (!obj || typeof obj !== 'object') return null;
  for (const key of preferred) {
    if (Array.isArray(obj[key])) return key;
  }
  return Object.keys(obj).find((key) => Array.isArray(obj[key]) && obj[key].length && typeof obj[key][0] === 'object') || null;
}

function findTotalValue(obj) {
  if (!obj || typeof obj !== 'object') return null;
  const key = Object.keys(obj).find((k) => /^(total_results|totalResults|total|count)$/i.test(k) && Number.isFinite(Number(obj[k])));
  return key ? { key, value: Number(obj[key]) } : null;
}

function findTotalPages(obj) {
  if (!obj || typeof obj !== 'object') return null;
  const key = Object.keys(obj).find((k) => /^(total_pages|totalPages|pages)$/i.test(k) && Number.isFinite(Number(obj[k])));
  return key ? Number(obj[key]) : null;
}

function coordOf(obj, patterns) {
  const key = pickKey(obj, patterns);
  if (!key) return null;
  const n = Number(obj[key]);
  return Number.isFinite(n) ? n : null;
}

function coordinatesOf(obj) {
  let lat = coordOf(obj, [/^latitude$|^lat$/i]);
  let lon = coordOf(obj, [/^longitude$|^lon$|^lng$/i]);
  if ((lat == null || lon == null) && (obj?.coordonnees || obj?.coordonneesexistants)) {
    const pair = parsePair(obj.coordonnees ?? obj.coordonneesexistants);
    if (pair) { lon = pair.lon; lat = pair.lat; }
  }
  if (lat == null || lon == null || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat, lon };
}

function makePointRecord({
  id,
  title,
  kind,
  lat,
  lon,
  properties,
  sourceName,
  sourceUrl,
  derived = false,
  derivedMethod = null,
  positionBasis = null,
}) {
  return {
    id: String(id),
    title: String(title || id),
    kind,
    source: sourceName,
    sourceUrl,
    geometry: 'point',
    lat,
    lon,
    parts: [],
    vertices: 1,
    lengthKm: 0,
    bounds: [round6(lon), round6(lat), round6(lon), round6(lat)],
    properties: compactObject(properties),
    derived: Boolean(derived),
    ...(derived ? { derivedMethod, positionBasis } : {}),
  };
}

function makeUnplacedRecord({ id, title, kind, properties, sourceName, sourceUrl }) {
  return {
    id: String(id),
    title: String(title || id),
    kind,
    source: sourceName,
    sourceUrl,
    geometry: 'none',
    unplaced: true,
    parts: [],
    vertices: 0,
    lengthKm: 0,
    bounds: null,
    properties: compactObject(properties),
    derived: false,
  };
}

function exclusionBlockage(reason, base, count, extra = {}) {
  return blockage(reason, {
    request: base.request ?? null,
    responseStatus: base.responseStatus ?? null,
    response: `${reason} : ${count}${extra.detail ? ` · ${extra.detail}` : ''}`,
    objectsRead: base.objectsRead ?? 0,
    matched: base.matched ?? count,
    pages: base.pages ?? 0,
    bytes: base.bytes ?? 0,
    latencyMs: base.latencyMs ?? 0,
    limit: extra.limit ?? null,
    layer: base.layer ?? null,
    provider: base.provider ?? null,
  });
}

async function queryEntreprises({ bbox, fetchImpl, clock, maxObjects, maxPages, maxBytes, maxCommunes, resolveCommunes, naf, effectif, forceRefresh = false, startPage = 1, slicePages = null }) {
  const spec = ZONE_FLUX_LAYERS.entreprises;
  const objectLimit = Math.max(1, Number(maxObjects) || Number.MAX_SAFE_INTEGER);
  const pageLimit = Math.max(1, Number(maxPages) || Number.MAX_SAFE_INTEGER);
  const byteLimit = Math.max(1, Number(maxBytes) || Number.MAX_SAFE_INTEGER);
  const [reference, service] = await Promise.all([
    loadNafReferential({ fetchImpl, clock, forceRefresh }),
    discoverEntreprisesService({ fetchImpl, clock, forceRefresh }),
  ]);
  const nafFilter = resolveNafFilter(naf, reference, service.endpointUrl);
  const effectifValues = normalizeFilterValues(effectif);
  const effectifFilter = effectifValues
    ? { codes: effectifValues.map((v) => v.toUpperCase()), raw: effectifValues.join(',') }
    : null;
  const [west, south, east, north] = bbox;
  const center = { lon: (west + east) / 2, lat: (south + north) / 2 };
  const corners = [[west, south], [east, south], [east, north], [west, north]];
  const requiredRadius = Math.max(...corners.map((corner) => haversineKm([center.lon, center.lat], corner)));
  let geoMode = 'radius';
  let departmentFilter = null;
  const searchService = service.textSearch && service.textSearch.params?.departement ? service.textSearch : null;
  const canFilterDepartment = Boolean(service.params?.departement || searchService);
  if (requiredRadius > service.maxRadiusKm) {
    if (!canFilterDepartment) {
      throw new ZoneFluxError('Zone trop grande pour le service entreprises', blockage('Zone trop grande pour le service entreprises', {
        request: service.endpointUrl,
        responseStatus: null,
        response: `rayon requis ${Math.round(requiredRadius * 100) / 100} km · rayon maximal ${service.maxRadiusKm} km`,
        objectsRead: 0,
        matched: 0,
        pages: 0,
        bytes: 0,
        latencyMs: 0,
        limit: { maxRadiusKm: service.maxRadiusKm, requiredRadiusKm: Math.round(requiredRadius * 100) / 100 },
        layer: spec.key,
        provider: spec.key,
      }));
    }
    try {
      const reversed = await reverseDepartmentAt(center.lon, center.lat, { fetchImpl, clock });
      departmentFilter = reversed.department;
      geoMode = 'department';
    } catch (error) {
      if (typeof resolveCommunes !== 'function') throw error;
      const resolved = await resolveCommunes({
        bbox,
        fetchImpl,
        clock,
        maxCommunes: Number.isFinite(Number(maxCommunes)) && Number(maxCommunes) > 0 ? Number(maxCommunes) : Number.MAX_SAFE_INTEGER,
        maxPages: Number.MAX_SAFE_INTEGER,
        maxBytes: Number.MAX_SAFE_INTEGER,
      });
      const counts = new Map();
      for (const commune of resolved?.communes || []) {
        const deptCode = String(commune?.department || '').trim();
        if (deptCode) counts.set(deptCode, (counts.get(deptCode) || 0) + 1);
      }
      const best = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'fr'))[0];
      if (!best) throw error;
      departmentFilter = best[0];
      geoMode = 'department';
    }
  }
  const radiusKm = Math.max(0.001, Math.ceil(requiredRadius * 1000) / 1000);
  const pageSize = Math.max(1, Math.min(service.maxPerPage, 25));
  const slicePageLimit = Number.isFinite(Number(slicePages)) && Number(slicePages) > 0
    ? Math.trunc(Number(slicePages))
    : null;
  const firstPage = Math.max(1, Math.trunc(Number(startPage) || 1));
  let pages = 0;
  let bytes = 0;
  let latencyMs = 0;
  let rowsRead = 0;
  let totalResults = null;
  let lastRequest = service.endpointUrl;
  let lastStatus = null;
  let lastText = '';
  const fallback = [];

  async function fetchTarget({ urlBase, params, extraParams = {}, retry = 3, pageBudget = pageLimit, start = 1 }) {
    const collected = [];
    const requests = [];
    let page = Math.max(1, Math.trunc(Number(start) || 1));
    let partial = false;
    let nextPage = null;
    let localRead = 0;
    let localTotal = null;
    let localPages = 0;
    let localBytes = 0;
    let localLatency = 0;
    let localLastRequest = urlBase;
    let localLastStatus = null;
    let localLastText = '';
    for (;;) {
      const neededPages = localTotal != null && pageSize > 0 ? Math.ceil(localTotal / pageSize) + 1 : null;
      const effectivePageBudget = neededPages != null ? Math.max(pageBudget, neededPages) : pageBudget;
      if (pages + localPages >= effectivePageBudget) {
        throw new ZoneFluxError('Plafond technique de pages atteint', blockage('Plafond technique de pages atteint', {
          request: localLastRequest,
          responseStatus: localLastStatus,
          response: String(localLastText || '').slice(0, 300),
          objectsRead: rowsRead + localRead,
          matched: localTotal ?? totalResults,
          pages: pages + localPages,
          bytes: bytes + localBytes,
          latencyMs: latencyMs + localLatency,
          limit: { maxPages: pageLimit },
          layer: spec.key,
          provider: spec.key,
        }));
      }
      const url = new URL(urlBase);
      if (geoMode === 'department' && params.departement && departmentFilter) {
        url.searchParams.set(params.departement, departmentFilter);
      } else if (params.lat && params.lon && params.radius) {
        url.searchParams.set(params.lat, String(center.lat));
        url.searchParams.set(params.lon, String(center.lon));
        url.searchParams.set(params.radius, String(radiusKm));
      }
      if (params.page) url.searchParams.set(params.page, String(page));
      if (params.perPage) url.searchParams.set(params.perPage, String(pageSize));
      if (params.matchingLimit) url.searchParams.set(params.matchingLimit, String(service.maxMatching));
      if (nafFilter && params.activity) url.searchParams.set(params.activity, nafFilter.raw);
      for (const [key, value] of Object.entries(extraParams)) {
        if (key && value != null && value !== '') url.searchParams.set(key, String(value));
      }
      localLastRequest = url.href;
      const res = await fetchChecked(url.href, fetchImpl, clock, {
        timeoutMs: 30000,
        layer: spec.key,
        provider: spec.key,
        objectsRead: rowsRead + localRead,
        matched: localTotal ?? totalResults,
        pages: pages + localPages,
        bytes: bytes + localBytes,
        latencyMs: latencyMs + localLatency,
        retry,
      });
      localPages += 1;
      localBytes += res.bytes;
      localLatency += res.latencyMs;
      localLastStatus = res.status;
      localLastText = res.text;
      if (bytes + localBytes > byteLimit) {
        throw new ZoneFluxError('Plafond technique d’octets atteint', blockage('Plafond technique d’octets atteint', {
          request: localLastRequest,
          responseStatus: localLastStatus,
          response: String(localLastText || '').slice(0, 300),
          objectsRead: rowsRead + localRead,
          matched: localTotal ?? totalResults,
          pages: pages + localPages,
          bytes: bytes + localBytes,
          latencyMs: latencyMs + localLatency,
          limit: { maxBytes: byteLimit },
          layer: spec.key,
          provider: spec.key,
        }));
      }
      const body = parseJsonResult(res, {
        url: localLastRequest,
        layer: spec.key,
        provider: spec.key,
        fields: {
          objectsRead: rowsRead + localRead,
          matched: localTotal ?? totalResults,
          pages: pages + localPages - 1,
          bytes: bytes + localBytes - res.bytes,
          latencyMs: latencyMs + localLatency - res.latencyMs,
        },
      });
      const totalInfo = findTotalValue(body);
      if (localTotal == null && totalInfo) localTotal = totalInfo.value;
      if (localTotal != null && localTotal > objectLimit) {
        throw new ZoneFluxError('Plafond technique d’objets atteint', blockage('Plafond technique d’objets atteint', {
          request: localLastRequest,
          responseStatus: localLastStatus,
          response: String(localLastText || '').slice(0, 300),
          objectsRead: rowsRead + localRead,
          matched: localTotal,
          pages: pages + localPages,
          bytes: bytes + localBytes,
          latencyMs: latencyMs + localLatency,
          limit: { maxObjects: objectLimit },
          layer: spec.key,
          provider: spec.key,
        }));
      }
      const resultsKey = findArrayKey(body, ['results', 'items', 'data']);
      const data = resultsKey ? body[resultsKey] : [];
      if (!Array.isArray(data)) {
        throw new ZoneFluxError('Réponse entreprises sans résultats', blockage('Réponse entreprises sans résultats', {
          request: localLastRequest,
          responseStatus: localLastStatus,
          response: String(localLastText || '').slice(0, 300),
          objectsRead: rowsRead + localRead,
          matched: localTotal ?? totalResults,
          pages: pages + localPages,
          bytes: bytes + localBytes,
          latencyMs: latencyMs + localLatency,
          layer: spec.key,
          provider: spec.key,
        }));
      }
      localRead += data.length;
      if (rowsRead + localRead > objectLimit) {
        throw new ZoneFluxError('Plafond technique d’objets atteint', blockage('Plafond technique d’objets atteint', {
          request: localLastRequest,
          responseStatus: localLastStatus,
          response: String(localLastText || '').slice(0, 300),
          objectsRead: rowsRead + localRead,
          matched: localTotal ?? totalResults,
          pages: pages + localPages,
          bytes: bytes + localBytes,
          latencyMs: latencyMs + localLatency,
          limit: { maxObjects: objectLimit },
          layer: spec.key,
          provider: spec.key,
        }));
      }
      requests.push({ url: localLastRequest, status: localLastStatus, page, rows: data.length, bytes: res.bytes, latencyMs: res.latencyMs });
      for (const row of data) collected.push(row);
      const totalPages = findTotalPages(body);
      const more = !(
        !data.length
        || (localTotal != null && localRead >= localTotal)
        || (totalPages != null && page >= totalPages)
        || (localTotal == null && totalPages == null && data.length < pageSize)
        || (data.length < pageSize && localTotal == null)
      );
      if (!more) break;
      if (slicePageLimit != null && localPages >= slicePageLimit) {
        partial = true;
        nextPage = page + 1;
        break;
      }
      page += 1;
    }
    pages += localPages;
    bytes += localBytes;
    latencyMs += localLatency;
    rowsRead += localRead;
    if (localTotal != null) totalResults = (totalResults ?? 0) + localTotal;
    lastRequest = localLastRequest;
    lastStatus = localLastStatus;
    lastText = localLastText;
    return { rows: collected, requests, pages: localPages, bytes: localBytes, latencyMs: localLatency, rowsRead: localRead, total: localTotal, request: localLastRequest, status: localLastStatus, partial, nextPage };
  }

  let yielded = null;
  const deptSearch = geoMode === 'department' && !service.params?.departement ? searchService : null;
  try {
    yielded = await fetchTarget({
      urlBase: deptSearch ? deptSearch.url : service.endpointUrl,
      params: deptSearch ? { ...service.params, ...deptSearch.params } : service.params,
      retry: 3,
      start: firstPage,
      pageBudget: geoMode === 'department'
        ? Math.max(pageLimit, 200)
        : Math.max(pageLimit, 120),
    });
  } catch (error) {
    const status = error?.details?.responseStatus ?? null;
    const retryable = status == null || [429, 500, 502, 503, 504].includes(status);
    const search = service.textSearch;
    if (!retryable || !search || !search.params?.commune) throw error;
    let communes = [];
    try {
      const resolved = await resolveCommunes({ bbox, fetchImpl, clock, maxCommunes });
      communes = resolved.communes || [];
    } catch (resolveError) {
      fallback.push({
        stage: 'resolve-communes',
        request: /communes/.test(String(resolveError?.message || '')) ? null : null,
        status: resolveError?.details?.responseStatus ?? null,
        reason: String(resolveError?.message || resolveError),
      });
      throw error;
    }
    if (!communes.length) throw error;
    const reason = `HTTP ${status ?? 'réseau'} sur ${service.endpointUrl} · repli /search par commune (${communes.length})`;
    fallback.push({
      stage: 'near_point',
      request: lastRequest,
      status,
      response: String(lastText || '').slice(0, 200),
      reason,
    });
    const allRows = [];
    for (const commune of communes) {
      const result = await fetchTarget({
        urlBase: search.url,
        params: search.params,
        extraParams: { [search.params.commune]: commune.code },
        retry: 2,
        start: 1,
        pageBudget: Math.max(pageLimit + pages, 120),
      });
      for (const row of result.rows) allRows.push(row);
    }
    yielded = { rows: allRows };
  }

  const rows = yielded?.rows || [];
  const records = [];
  const unplacedRecords = [];
  const excluded = { inactive: 0, outsideBbox: 0, naf: 0, effectif: 0 };
  let unplaced = 0;
  for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
    const legal = rows[rowIndex] || {};
    const legalName = scalarOf(legal, [/nom.*complet/i, /nom_raison|raison_sociale|denomination/i, /^nom$/i]) || 'Entreprise';
    const legalNaf = String(scalarOf(legal, [/activit|^naf$|^ape$|^code.*naf/i]) || '').trim().toUpperCase();
    const legalEffectif = effectifCodeOf(legal);
    const legalEtat = String(scalarOf(legal, [/etat|statut/i]) || '').trim().toUpperCase();
    const siren = String(scalarOf(legal, [/^siren$/i]) || '').trim();
    const etabKey = Object.keys(legal).find((k) => /matching.*etab|etablissements/i.test(k) && Array.isArray(legal[k]));
    let etabs = etabKey ? legal[etabKey] : [];
    if (!etabs.length) {
      const siege = legal.siege && typeof legal.siege === 'object' ? legal.siege : null;
      if (siege) etabs = [siege];
      else if (coordinatesOf(legal)) etabs = [legal];
      else etabs = [{}];
    }
    for (let etabIndex = 0; etabIndex < etabs.length; etabIndex += 1) {
      const etab = etabs[etabIndex] || {};
      const etat = String(scalarOf(etab, [/etat|statut/i]) || legalEtat || '').trim().toUpperCase();
      if (etat && etat !== 'A') {
        excluded.inactive += 1;
        continue;
      }
      const etabNaf = String(scalarOf(etab, [/activit|^naf$|^ape$|^code.*naf/i]) || legalNaf || '').trim().toUpperCase();
      if (nafFilter && !nafFilter.codes.includes(etabNaf)) {
        excluded.naf += 1;
        continue;
      }
      const etabEffectif = effectifCodeOf(etab) || legalEffectif;
      if (effectifFilter && !effectifFilter.codes.includes(etabEffectif)) {
        excluded.effectif += 1;
        continue;
      }
      const coords = coordinatesOf(etab) || coordinatesOf(legal);
      const siret = String(scalarOf(etab, [/^siret$/i]) || scalarOf(legal, [/^siret$/i]) || '').trim();
      const id = siret || `${siren || 'entreprise'}:${rowIndex}:${etabIndex}`;
      const address = String(scalarOf(etab, [/adresse/i]) || '').trim();
      const nomCommercial = String(scalarOf(etab, [/commercial|enseigne/i]) || '').trim();
      const properties = {
        ...compactObject(legal),
        ...compactObject(etab),
        siren: siren || null,
        siret: siret || null,
        naf: etabNaf || null,
        naf_label: etabNaf ? reference.byCode.get(etabNaf) || null : null,
        tranche_effectif: etabEffectif || null,
        etat_administratif: etat || null,
        etablissement_actif: true,
        adresse: address || null,
        nom_commercial: nomCommercial || null,
      };
      if (!coords) {
        unplaced += 1;
        unplacedRecords.push(makeUnplacedRecord({
          id,
          title: `${nomCommercial || legalName} — coordonnées absentes`, // i18n-ignore: libellé ATLAS en français
          kind: 'business',
          properties,
          sourceName: spec.source.name,
          sourceUrl: service.endpointUrl,
        }));
        continue;
      }
      if (coords.lon < west || coords.lon > east || coords.lat < south || coords.lat > north) {
        excluded.outsideBbox += 1;
        continue;
      }
      records.push(makePointRecord({
        id,
        title: `${nomCommercial || legalName}${address ? ` — ${address}` : ''}`,
        kind: 'business',
        lat: coords.lat,
        lon: coords.lon,
        properties,
        sourceName: spec.source.name,
        sourceUrl: service.endpointUrl,
      }));
    }
  }
  const recordsById = new Map(records.map((record) => [record.id, record]));
  const placed = [...recordsById.values()];
  const blockages = [];
  if (!placed.length) {
    blockages.push(exclusionBlockage('Zone vide : aucun établissement actif localisé dans la bbox', {
      request: lastRequest,
      responseStatus: lastStatus,
      objectsRead: rowsRead,
      matched: totalResults ?? rowsRead,
      pages,
      bytes,
      latencyMs,
      layer: spec.key,
      provider: spec.key,
    }, excluded.outsideBbox + unplaced + excluded.effectif + excluded.naf + excluded.inactive, {
      detail: `inactifs=${excluded.inactive}, hors_bbox=${excluded.outsideBbox}, effectif=${excluded.effectif}, naf=${excluded.naf}, sans_coordonnées=${unplaced}`,
    }));
  }
  if (unplaced) {
    blockages.push(exclusionBlockage('Établissements sans coordonnées', {
      request: lastRequest,
      responseStatus: lastStatus,
      objectsRead: rowsRead,
      matched: totalResults,
      pages,
      bytes,
      latencyMs,
      layer: spec.key,
      provider: spec.key,
    }, unplaced));
  }
  const partiel = Boolean(yielded?.partial);
  const trancheDemandee = slicePageLimit != null || firstPage > 1;
  return {
    records: placed,
    unplacedRecords,
    objects: placed.length,
    objectsRead: rowsRead,
    unplaced,
    matched: totalResults ?? rowsRead,
    pages,
    bytes,
    latencyMs: Math.round(latencyMs),
    complete: !partiel,
    ...(trancheDemandee ? {
      chunked: true,
      startPage: firstPage,
      nextPage: partiel ? (yielded?.nextPage ?? null) : null,
      done: !partiel,
    } : {}),
    geometryKind: 'point',
    typeName: null,
    title: 'API Recherche d’Entreprises — établissements actifs par zone', // i18n-ignore: libellé ATLAS en français
    crs: 'EPSG:4326',
    bboxCrs: 'EPSG:4326',
    source: {
      name: spec.source.name,
      endpoint: service.endpointUrl,
      license: spec.source.license,
    },
    provider: spec.key,
    layer: spec.key,
    layerId: spec.id,
    label: spec.label,
    unit: spec.unit,
    filters: {
      naf: nafFilter ? { codes: nafFilter.codes, labels: nafFilter.labels } : null,
      effectif: effectifFilter ? { codes: effectifFilter.codes } : null,
    },
    excluded,
    blockages,
    empty: placed.length === 0,
    api: {
      endpoint: service.endpointUrl,
      radiusKm,
      center,
      geoMode,
      departmentFilter,
      pageSize,
      pages,
      totalResults,
      params: service.params,
      maxRadiusKm: service.maxRadiusKm,
      fallback,
    },
    discovery: {
      naf: {
        count: reference.count,
        source: reference.source,
        request: reference.request,
        bytes: reference.bytes,
        latencyMs: reference.latencyMs,
        cached: Boolean(reference.cached),
      },
      service: service.discovery,
    },
  };
}

async function discoverMelodi({ fetchImpl, clock, forceRefresh = false }) {
  const key = 'service|melodi';
  if (!forceRefresh) {
    const cached = cacheGet(key, clock);
    if (cached) return { ...cached, cached: true };
  }
  const ds = await discoverDataservice({
    query: 'melodi',
    match: (row, title) => /melodi/i.test(title),
    label: 'API Melodi', // i18n-ignore: libellé ATLAS en français
    fetchImpl,
    clock,
    layer: 'population',
    provider: 'population',
    forceRefresh,
  });
  const base = `${ds.base}/`;
  const catalogUrl = `${base}catalog/all`;
  const catalogRes = await fetchChecked(catalogUrl, fetchImpl, clock, {
    timeoutMs: 30000,
    layer: 'population',
    provider: 'population',
  });
  if (!catalogRes.ok) {
    throw new ZoneFluxError('Catalogue Melodi en échec', blockage('Catalogue Melodi en échec', {
      request: catalogUrl,
      responseStatus: catalogRes.status,
      response: catalogRes.error || String(catalogRes.text || '').slice(0, 300),
      bytes: catalogRes.bytes,
      latencyMs: catalogRes.latencyMs,
      layer: 'population',
      provider: 'population',
    }));
  }
  const catalog = parseJsonResult(catalogRes, { url: catalogUrl, layer: 'population', provider: 'population' });
  const entries = Array.isArray(catalog) ? catalog
    : Array.isArray(catalog?.datasets) ? catalog.datasets
      : Array.isArray(catalog?.data) ? catalog.data : [];
  const scored = entries.map((item) => {
    const title = localizedText(item?.title);
    const abstract = localizedText(item?.abstract);
    const keywords = localizedText(item?.keyword);
    const id = String(item?.identifier || '');
    const text = `${title} ${abstract} ${keywords} ${id}`;
    if (!/population/i.test(text)) return { item, score: -99 };
    let score = 0;
    if (/r[ée]f[ée]rence|l[ée]gales?/i.test(`${title} ${keywords}`)) score += 4;
    if (/r[ée]f[ée]rence/i.test(id)) score += 2;
    if (/population municipale|population compt[ée]e [àa] part|population totale/i.test(abstract)) score += 2;
    if (/commune|communal/i.test(`${abstract} ${keywords}`)) score += 1;
    if (/historique|estimation|s[ée]ries? longues?/i.test(title)) score -= 3;
    return { item, score };
  }).filter((candidate) => candidate.score > 0)
    .sort((a, b) => b.score - a.score);
  const entry = scored[0]?.item || entries.find((item) => /population/i.test(`${localizedText(item?.title)} ${localizedText(item?.abstract)} ${localizedText(item?.identifier)}`));
  if (!entry?.identifier) {
    throw new ZoneFluxError('Jeu de populations introuvable dans Melodi', blockage('Jeu de populations introuvable dans Melodi', {
      request: catalogUrl,
      responseStatus: catalogRes.status,
      response: `catalogue=${entries.length} jeux`,
      bytes: catalogRes.bytes,
      latencyMs: catalogRes.latencyMs,
      layer: 'population',
      provider: 'population',
    }));
  }
  const datasetId = String(entry.identifier);
  const productIds = Array.isArray(entry.product) ? entry.product.map((p) => String(p?.id || p || '')) : [];
  let millesime = null;
  for (const productId of productIds) {
    const m = productId.match(/(?:^|_)(20\d{2})(?:_|$)/);
    if (m) millesime = Math.max(Number(millesime || 0), Number(m[1]));
  }
  const dataBase = `${base}data/${encodeURIComponent(datasetId)}`;
  const sampleUrl = `${dataBase}?maxResult=60`;
  const sampleRes = await fetchChecked(sampleUrl, fetchImpl, clock, {
    timeoutMs: 30000,
    layer: 'population',
    provider: 'population',
  });
  if (!sampleRes.ok) {
    throw new ZoneFluxError('Échantillon Melodi en échec', blockage('Échantillon Melodi en échec', {
      request: sampleUrl,
      responseStatus: sampleRes.status,
      response: sampleRes.error || String(sampleRes.text || '').slice(0, 300),
      bytes: sampleRes.bytes,
      latencyMs: sampleRes.latencyMs,
      layer: 'population',
      provider: 'population',
    }));
  }
  const sample = parseJsonResult(sampleRes, { url: sampleUrl, layer: 'population', provider: 'population' });
  const observations = Array.isArray(sample?.observations) ? sample.observations : [];
  if (!observations.length) {
    throw new ZoneFluxError('Dimensions Melodi absentes', blockage('Dimensions Melodi absentes', {
      request: sampleUrl,
      responseStatus: sampleRes.status,
      response: String(sampleRes.text || '').slice(0, 300),
      bytes: sampleRes.bytes,
      latencyMs: sampleRes.latencyMs,
      layer: 'population',
      provider: 'population',
    }));
  }
  const dims = observations[0]?.dimensions || {};
  const dimKeys = Object.keys(dims);
  const geoKey = dimKeys.find((k) => /^geo$/i.test(k))
    || dimKeys.find((k) => /-\d{4}-|-[A-Z]+-/.test(String(dims[k] || '')))
    || dimKeys.find((k) => /geo|territ|commune/i.test(k));
  const timeKey = dimKeys.find((k) => /time|period|annee|year/i.test(k))
    || dimKeys.find((k) => /^\d{4}$/.test(String(dims[k] || '')));
  const measureKey = dimKeys.find((k) => k !== geoKey && k !== timeKey && !/^freq$/i.test(k))
    || dimKeys.find((k) => /measure|mesure/i.test(k));
  if (!geoKey || !measureKey) {
    throw new ZoneFluxError('Dimensions Melodi non identifiées', blockage('Dimensions Melodi non identifiées', {
      request: sampleUrl,
      responseStatus: sampleRes.status,
      response: `dimensions=${dimKeys.join(',')}`,
      bytes: sampleRes.bytes,
      latencyMs: sampleRes.latencyMs,
      layer: 'population',
      provider: 'population',
    }));
  }
  const prefixCounts = new Map();
  let hasPlainGeo = false;
  for (const obs of observations) {
    const value = String(obs?.dimensions?.[geoKey] || '');
    const prefixMatch = value.match(/(?:^|\d{4}-)([A-Z]{2,})-\d/);
    if (prefixMatch) prefixCounts.set(prefixMatch[1], (prefixCounts.get(prefixMatch[1]) || 0) + 1);
    else if (/^\d/.test(value)) hasPlainGeo = true;
  }
  const geoPrefixes = [...prefixCounts.entries()].sort((a, b) => b[1] - a[1]).map(([prefix]) => prefix);
  if (hasPlainGeo) geoPrefixes.push(null);
  const geoPrefix = geoPrefixes[0] ?? null;
  const measureCodes = [...new Set(observations.map((obs) => String(obs?.dimensions?.[measureKey] || '')).filter(Boolean))];
  const populationCode = measureCodes.find((code) => /MUN/i.test(code)) || measureCodes[0] || null;
  if (!populationCode) {
    throw new ZoneFluxError('Mesure de population absente', blockage('Mesure de population absente', {
      request: sampleUrl,
      responseStatus: sampleRes.status,
      response: `dimensions=${dimKeys.join(',')}`,
      bytes: sampleRes.bytes,
      latencyMs: sampleRes.latencyMs,
      layer: 'population',
      provider: 'population',
    }));
  }
  if (!millesime && timeKey) {
    const years = observations.map((obs) => Number(obs?.dimensions?.[timeKey])).filter(Number.isFinite);
    if (years.length) millesime = Math.max(...years);
  }
  const value = {
    base,
    datasetId,
    title: localizedText(entry.title),
    productIds,
    millesime,
    geoKey,
    timeKey,
    measureKey,
    populationCode,
    measureCodes,
    geoPrefixes,
    sampleObservation: observations[0],
    discovery: {
      service: { request: ds.request, title: ds.title, bytes: ds.bytes, latencyMs: ds.latencyMs },
      catalog: { request: catalogUrl, bytes: catalogRes.bytes, latencyMs: catalogRes.latencyMs, datasets: entries.length },
      sample: { request: sampleUrl, bytes: sampleRes.bytes, latencyMs: sampleRes.latencyMs, observations: observations.length },
    },
    cached: false,
  };
  cacheSet(key, value, ZONE_FLUX_DISCOVERY_TTL_MS, clock, 16);
  return value;
}

function extractMeasureValue(observation) {
  const measures = observation?.measures || {};
  for (const value of Object.values(measures)) {
    if (typeof value === 'number') return value;
    if (value && typeof value === 'object') {
      if (typeof value.value === 'number') return value.value;
      for (const nested of Object.values(value)) {
        if (typeof nested === 'number') return nested;
        if (nested && typeof nested === 'object' && typeof nested.value === 'number') return nested.value;
      }
    }
  }
  return null;
}

async function fetchGeoDepartmentCommunes(department, { fetchImpl, clock }) {
  const key = `geo-communes|${department}`;
  const cached = cacheGet(key, clock);
  if (cached) return { ...cached, cached: true };
  const url = `${GEO_API_COMMUNES}?codeDepartement=${encodeURIComponent(department)}&fields=nom,code,population,centre,codeDepartement`;
  const res = await requestText(url, fetchImpl, clock, {
    timeoutMs: 25000,
    layer: 'population',
    provider: 'population',
  });
  if (!res.ok) {
    throw new ZoneFluxError('API géographique en échec', blockage('API géographique en échec', {
      request: url,
      responseStatus: res.status,
      response: String(res.text || '').slice(0, 300),
      bytes: res.bytes,
      latencyMs: res.latencyMs,
      layer: 'population',
      provider: 'population',
    }));
  }
  let rows = [];
  try {
    const body = JSON.parse(res.text);
    rows = Array.isArray(body) ? body : (Array.isArray(body?.communes) ? body.communes : []);
  } catch {
    rows = [];
  }
  if (!rows.length) {
    throw new ZoneFluxError('API géographique sans communes', blockage('API géographique sans communes', {
      request: url,
      responseStatus: res.status,
      response: 'tableau de communes vide',
      bytes: res.bytes,
      latencyMs: res.latencyMs,
      layer: 'population',
      provider: 'population',
    }));
  }
  const value = { rows, request: url, status: res.status, bytes: res.bytes, latencyMs: res.latencyMs, cached: false };
  cacheSet(key, value, ZONE_FLUX_DISCOVERY_TTL_MS, clock, 32);
  return value;
}

async function queryPopulationGeo({ bbox, resolved, spec, fetchImpl, clock }) {
  const [west, south, east, north] = bbox;
  try {
    let communes = resolved?.communes || [];
    let discoveryCommunes = resolved?.discovery || null;
    if (!communes.length) {
      const reversed = await reverseDepartmentAt((west + east) / 2, (south + north) / 2, { fetchImpl, clock });
      const geo = await fetchGeoDepartmentCommunes(reversed.department, { fetchImpl, clock });
      discoveryCommunes = { geoApi: { request: geo.request, bytes: geo.bytes, latencyMs: geo.latencyMs } };
      communes = geo.rows.map((row) => {
        const coords = Array.isArray(row?.centre?.coordinates) ? row.centre.coordinates : null;
        const lon = coords ? Number(coords[0]) : null;
        const lat = coords ? Number(coords[1]) : null;
        return {
          code: String(row.code || ''),
          name: String(row.nom || row.code || ''),
          department: String(row.codeDepartement || reversed.department),
          center: lon != null && lat != null ? [lon, lat] : null,
          bounds: lon != null && lat != null ? [lon, lat, lon, lat] : null,
        };
      }).filter((commune) => commune.code && commune.center
        && commune.center[0] >= west && commune.center[0] <= east
        && commune.center[1] >= south && commune.center[1] <= north);
    }
    if (!communes.length) return null;
    const departments = [...new Set(communes.map((c) => c.department).filter(Boolean))].slice(0, 12);
    const populationByCode = new Map();
    const requests = [];
    let bytes = 0;
    let latencyMs = 0;
    // Les lectures départementales sont indépendantes : on les lance en parallèle.
    const geos = await Promise.all(departments.map(async (department) => {
      try {
        return { department, geo: await fetchGeoDepartmentCommunes(department, { fetchImpl, clock }) };
      } catch (error) {
        return { department, error };
      }
    }));
    const geoError = geos.find((entry) => entry.error)?.error || null;
    if (geoError && geos.every((entry) => entry.error)) throw geoError;
    for (const { department, geo } of geos) {
      if (!geo) continue;
      bytes += geo.bytes;
      latencyMs += geo.latencyMs;
      requests.push({ url: geo.request, status: geo.status, bytes: geo.bytes, latencyMs: geo.latencyMs, department });
      for (const row of geo.rows) {
        if (row?.code) populationByCode.set(String(row.code), row);
      }
    }
    const records = [];
    const missingCommunes = [];
    for (const commune of communes) {
      const row = populationByCode.get(commune.code);
      const value = Number(row?.population);
      if (!row || !Number.isFinite(value) || value < 0) {
        missingCommunes.push({ code: commune.code, name: commune.name, reason: 'Population absente de l’API géographique' });
        continue;
      }
      const coords = Array.isArray(row?.centre?.coordinates) ? row.centre.coordinates : null;
      const center = commune.center || (coords ? [Number(coords[0]), Number(coords[1])] : null);
      if (!center || !Number.isFinite(center[0]) || !Number.isFinite(center[1])) continue;
      records.push(makePointRecord({
        id: `population:${commune.code}`,
        title: `${commune.name} — ${value} habitants`, // i18n-ignore: libellé ATLAS en français
        kind: 'commune-population',
        lat: center[1],
        lon: center[0],
        properties: {
          code_insee: commune.code,
          nom: commune.name || row.nom || commune.code,
          population: value,
          population_municipale: value,
          mesures: { POP_MUN: value },
          departement: commune.department,
          source_dataset: 'geo.api.gouv.fr/communes',
        },
        sourceName: 'INSEE — API géographique (geo.api.gouv.fr)',
        sourceUrl: GEO_API_COMMUNES,
      }));
    }
    const blockages = [];
    if (!records.length) {
      blockages.push(exclusionBlockage('Zone vide : aucune commune peuplée localisée dans la bbox', {
        request: requests.at(-1)?.url || GEO_API_COMMUNES,
        responseStatus: 200,
        objectsRead: requests.length,
        matched: communes.length,
        pages: requests.length,
        bytes,
        latencyMs,
        layer: spec.key,
        provider: spec.key,
      }, communes.length));
    }
    return {
      records,
      unplacedRecords: [],
      objects: records.length,
      objectsRead: requests.length,
      unplaced: 0,
      matched: communes.length,
      pages: requests.length,
      bytes,
      latencyMs: Math.round(latencyMs),
      complete: true,
      geometryKind: 'point',
      typeName: null,
      title: 'INSEE — API géographique (geo.api.gouv.fr)', // i18n-ignore: libellé ATLAS en français
      crs: 'EPSG:4326',
      bboxCrs: 'EPSG:4326',
      source: {
        name: 'INSEE — API géographique (geo.api.gouv.fr)',
        endpoint: GEO_API_COMMUNES,
        license: spec.source.license,
      },
      provider: spec.key,
      layer: spec.key,
      layerId: spec.id,
      label: spec.label,
      unit: spec.unit,
      millesime: null,
      dataset: 'geo.api.gouv.fr/communes',
      populationMeasure: 'POP_MUN',
      geoMode: 'COM',
      communes: communes.map((c) => ({ code: c.code, name: c.name, department: c.department })),
      missingCommunes,
      requests,
      blockages,
      empty: records.length === 0,
      discovery: {
        geoApi: { endpoint: GEO_API_COMMUNES, departments },
        communes: discoveryCommunes,
      },
    };
  } catch {
    return null;
  }
}

async function queryPopulation({ bbox, fetchImpl, clock, maxCommunes, maxBytes, sleep, melodiMinIntervalMs, forceRefresh = false }) {
  const spec = ZONE_FLUX_LAYERS.population;
  const byteLimit = Math.max(1, Number(maxBytes) || Number.MAX_SAFE_INTEGER);
  const melodiIntervalMs = Number.isFinite(Number(melodiMinIntervalMs))
    ? Math.max(0, Number(melodiMinIntervalMs))
    : MELODI_MIN_INTERVAL_MS;
  const paceMelodi = makePacer({ clock, sleep, intervalMs: melodiIntervalMs });
  // Zone départementale large : au-delà de 12 communes la population bascule
  // de toute façon sur geo.api ; on y va directement sans le WFS des communes
  // (~8 s pour un département) qui ne servirait qu'à être écarté ensuite.
  const [w0, s0, e0, n0] = bbox;
  const aireDeg2 = Math.max(0, Number(e0) - Number(w0)) * Math.max(0, Number(n0) - Number(s0));
  if (aireDeg2 > 0.2) {
    const geoDirect = await queryPopulationGeo({ bbox, resolved: null, spec, fetchImpl, clock });
    if (geoDirect) return geoDirect;
  }
  let resolved;
  try {
    resolved = await resolveCommunes({
      bbox, fetchImpl, clock, useCache: true,
      maxCommunes: Number.isFinite(Number(maxCommunes)) && Number(maxCommunes) > 0 ? Number(maxCommunes) : Number.MAX_SAFE_INTEGER,
      maxPages: Number.MAX_SAFE_INTEGER,
      maxBytes: Number.MAX_SAFE_INTEGER,
    });
  } catch (error) {
    if (error instanceof ZoneFluxError && /Trop de communes dans la zone/i.test(error.message)) {
      const geo = await queryPopulationGeo({ bbox, resolved: null, spec, fetchImpl, clock });
      if (geo) return geo;
    }
    throw error;
  }
  // L'API géographique INSEE (geo.api.gouv.fr) est la source officielle des
  // populations communales : une à deux requêtes, contre une découverte
  // Melodi + une requête par commune qui dépassait le quota du Worker.
  {
    const geo = await queryPopulationGeo({ bbox, resolved, spec, fetchImpl, clock });
    if (geo) return geo;
  }
  let erreurMelodi = null;
  try {
  const service = await discoverMelodi({ fetchImpl, clock, forceRefresh });
  const [west, south, east, north] = bbox;
  let pages = 0;
  let bytes = 0;
  let latencyMs = 0;
  let lastRequest = service.base;
  let lastStatus = null;
  const records = [];
  const missingCommunes = [];
  const blockages = [];
  const requests = [];

  async function queryCommune(commune, prefix) {
    const url = new URL(`${service.base}data/${encodeURIComponent(service.datasetId)}`);
    const geoValue = prefix ? `${prefix}-${commune.code}` : commune.code;
    url.searchParams.set(service.geoKey, geoValue);
    if (service.timeKey && service.millesime != null) url.searchParams.set(service.timeKey, String(service.millesime));
    url.searchParams.set(service.measureKey, service.populationCode);
    url.searchParams.set('maxResult', '10');
    await paceMelodi();
    const res = await fetchChecked(url.href, fetchImpl, clock, {
      timeoutMs: 30000,
      layer: spec.key,
      provider: spec.key,
      objectsRead: records.length,
      matched: resolved.communes.length,
      pages,
      bytes,
      latencyMs,
    });
    pages += 1;
    bytes += res.bytes;
    latencyMs += res.latencyMs;
    lastRequest = url.href;
    lastStatus = res.status;
    if (!res.ok) {
      if ([400, 404, 422].includes(Number(res.status))) {
        return { empty: true, why: 'refus', attempt: { url: url.href, status: res.status, bytes: res.bytes, latencyMs: res.latencyMs, text: String(res.text || '').slice(0, 200) } };
      }
      throw new ZoneFluxError('Melodi en échec', blockage('Melodi en échec', {
        request: url.href,
        responseStatus: res.status,
        response: res.error || String(res.text || '').slice(0, 300),
        objectsRead: records.length,
        matched: resolved.communes.length,
        pages,
        bytes,
        latencyMs,
        layer: spec.key,
        provider: spec.key,
      }));
    }
    if (bytes > byteLimit) {
      throw new ZoneFluxError('Plafond technique d’octets atteint', blockage('Plafond technique d’octets atteint', {
        request: lastRequest,
        responseStatus: res.status,
        response: String(res.text || '').slice(0, 300),
        objectsRead: records.length,
        matched: resolved.communes.length,
        pages,
        bytes,
        latencyMs,
        limit: { maxBytes: byteLimit },
        layer: spec.key,
        provider: spec.key,
      }));
    }
    const body = parseJsonResult(res, {
      url: lastRequest,
      layer: spec.key,
      provider: spec.key,
      fields: { objectsRead: records.length, matched: resolved.communes.length, pages: pages - 1, bytes: bytes - res.bytes, latencyMs: latencyMs - res.latencyMs },
    });
    const observations = Array.isArray(body?.observations) ? body.observations : [];
    const attempt = { url: url.href, status: res.status, bytes: res.bytes, latencyMs: res.latencyMs, text: '' };
    if (!observations.length) return { empty: true, why: 'observations absentes', attempt };
    const inYear = service.timeKey && service.millesime != null
      ? observations.filter((obs) => String(obs?.dimensions?.[service.timeKey] ?? service.millesime) === String(service.millesime))
      : observations;
    const chosen = inYear.length ? inYear : observations;
    const measures = {};
    let value = null;
    let year = service.millesime;
    for (const obs of chosen) {
      const code = String(obs?.dimensions?.[service.measureKey] || '');
      const v = extractMeasureValue(obs);
      if (code && v != null) measures[code] = v;
      if (code === service.populationCode && v != null) value = v;
      const obsYear = service.timeKey ? Number(obs?.dimensions?.[service.timeKey]) : null;
      if (Number.isFinite(obsYear)) year = year == null ? obsYear : Math.max(Number(year), obsYear);
    }
    if (value == null) return { empty: true, why: 'mesure de population absente', attempt, measures };
    return { value, measures, year, ...attempt, attempt };
  }

  const resultsFor = [];
  let geoMode = null;
  let candidates = service.geoPrefixes && service.geoPrefixes.length ? [...service.geoPrefixes] : [null];
  for (let i = 0; i < resolved.communes.length; i += 1) {
    const commune = resolved.communes[i];
    let outcome = null;
    const attempts = [];
    const tryCandidates = geoMode != null ? [geoMode] : (i === 0 ? candidates : [geoMode]);
    for (const prefix of tryCandidates) {
      outcome = await queryCommune(commune, prefix);
      if (outcome.attempt) attempts.push(outcome.attempt);
      if (!outcome.empty) {
        geoMode = prefix;
        break;
      }
      if (outcome.why === 'mesure de population absente') break;
    }
    if (!outcome) outcome = { empty: true, why: 'aucun essai', attempts };
    if (!outcome.attempts) outcome.attempts = attempts;
    if (outcome.empty && geoMode == null) outcome.lastAttempt = attempts.at(-1) || null;
    resultsFor.push(outcome);
  }
  let unplaced = 0;
  let matched = 0;
  for (let i = 0; i < resolved.communes.length; i += 1) {
    const commune = resolved.communes[i];
    const outcome = resultsFor[i];
    matched += 1;
    for (const attempt of outcome?.attempts || []) {
      requests.push({ url: attempt.url || null, status: attempt.status ?? null, bytes: attempt.bytes ?? 0, latencyMs: attempt.latencyMs ?? 0, commune: commune.code, empty: Boolean(outcome.empty) });
    }
    if (!outcome || outcome.empty || outcome.value == null) {
      const reason = 'Population absente pour la commune dans Melodi';
      const lastAttempt = (outcome?.attempts || []).at(-1) || outcome?.lastAttempt || null;
      missingCommunes.push({
        code: commune.code,
        name: commune.name,
        reason,
        detail: outcome?.why || null,
        request: lastAttempt?.url || lastRequest,
        attempts: (outcome?.attempts || []).length,
      });
      blockages.push(blockage(reason, {
        request: lastAttempt?.url || lastRequest,
        responseStatus: lastAttempt?.status ?? null,
        response: `commune=${commune.code} · ${outcome?.why || 'absente'}${lastAttempt?.text ? ` · ${lastAttempt.text}` : ''} · millésime=${outcome?.year ?? service.millesime ?? '?'}`,
        objectsRead: records.length,
        matched,
        pages,
        bytes,
        latencyMs,
        layer: spec.key,
        provider: spec.key,
      }));
      continue;
    }
    const bounds = Array.isArray(commune.bounds) && commune.bounds.length === 4 ? commune.bounds : null;
    const center = commune.center || (bounds ? [
      round6((bounds[0] + bounds[2]) / 2),
      round6((bounds[1] + bounds[3]) / 2),
    ] : null);
    if (!center) {
      unplaced += 1;
      continue;
    }
    const [lon, lat] = center;
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      unplaced += 1;
      continue;
    }
    // La commune est retenue si son territoire intersecte la bbox ; son point
    // est le centre de son emprise (aucune coordonnée inventée). Une commune
    // dont le centre sort de la bbox reste donc visible pour une zone urbaine.
    const intersects = bounds
      ? bounds[2] >= west && bounds[0] <= east && bounds[3] >= south && bounds[1] <= north
      : (lon >= west && lon <= east && lat >= south && lat <= north);
    if (!intersects) {
      unplaced += 1;
      continue;
    }
    records.push(makePointRecord({
      id: `insee:${commune.code}`,
      title: `${commune.name} — ${outcome.value} habitants`, // i18n-ignore: libellé ATLAS en français
      kind: 'commune-population',
      lat,
      lon,
      properties: {
        code_insee: commune.code,
        nom: commune.name,
        population: outcome.value,
        population_municipale: outcome.value,
        mesures: outcome.measures,
        millesime: outcome.year ?? service.millesime,
        departement: commune.department,
        source_dataset: service.datasetId,
      },
      sourceName: spec.source.name,
      sourceUrl: service.base,
    }));
  }
  if (!records.length) {
    blockages.push(exclusionBlockage('Zone vide : aucune commune peuplée localisée dans la bbox', {
      request: lastRequest,
      responseStatus: lastStatus,
      objectsRead: requests.length,
      matched,
      pages,
      bytes,
      latencyMs,
      layer: spec.key,
      provider: spec.key,
    }, resolved.communes.length));
  }
  return {
    records,
    unplacedRecords: [],
    objects: records.length,
    objectsRead: requests.length,
    unplaced,
    matched,
    pages,
    bytes,
    latencyMs: Math.round(latencyMs),
    complete: true,
    geometryKind: 'point',
    typeName: null,
    title: 'INSEE Melodi — population légale par commune', // i18n-ignore: libellé ATLAS en français
    crs: 'EPSG:4326',
    bboxCrs: 'EPSG:4326',
    source: {
      name: spec.source.name,
      endpoint: service.base,
      license: spec.source.license,
    },
    provider: spec.key,
    layer: spec.key,
    layerId: spec.id,
    label: spec.label,
    unit: spec.unit,
    millesime: service.millesime,
    dataset: service.datasetId,
    populationMeasure: service.populationCode,
    geoMode,
    melodi: {
      minIntervalMs: melodiIntervalMs,
      maxRequestsPerMinute: melodiIntervalMs > 0 ? Math.floor(60000 / melodiIntervalMs) : null,
      providerLimit: { maxRequestsPerMinute: MELODI_MAX_REQUESTS_PER_MINUTE, source: 'https://www.insee.fr/fr/information/1302169' },
      requests: requests.length,
    },
    communes: resolved.communes.map((c) => ({ code: c.code, name: c.name, department: c.department })),
    missingCommunes,
    requests,
    blockages,
    empty: records.length === 0,
    discovery: {
      melodi: service.discovery,
      dimensions: {
        dataset: service.datasetId,
        geo: service.geoKey,
        time: service.timeKey,
        measure: service.measureKey,
        population: service.populationCode,
        measures: service.measureCodes,
      },
    communes: resolved.discovery,
    },
  };
  } catch (error) {
    erreurMelodi = error;
  }
  // Melodi indisponible en production : repli sur l'API géographique INSEE
  // (geo.api.gouv.fr), même source officielle que le mode > 12 communes.
  const geoRepli = await queryPopulationGeo({ bbox, resolved, spec, fetchImpl, clock });
  if (geoRepli) return geoRepli;
  throw erreurMelodi;
}

function stripTagsAndEntities(text) {
  return String(text || '').replace(/<[^>]+>/g, ' ').replace(/&[a-z]+;/gi, ' ').replace(/\s+/g, ' ').trim();
}

function normalizeColumns(meta) {
  const raw = Array.isArray(meta?.columns) ? meta.columns : [];
  return raw.map((column) => (typeof column === 'string' ? column : column?.name || column?.column || column?.id || ''))
    .map((name) => String(name).trim())
    .filter(Boolean);
}

function selectPermitColumns(columns, communeColumn) {
  // Colonnes utiles conservées pour la découverte des champs (les lignes DiDo
  // sont lues sans liste `columns` : le serveur renvoie la ligne complète).
  const patterns = [/commune|insee|^comm/i, /type.*dau/i, /num.*dau/i, /etat.*dau/i, /date.*autor/i, /denom|demand|siret/i, /^adr_/i, /nb.*lgt|surface|surf/i, /destinationprincipale|destination/i];
  const selected = columns.filter((column) => column === communeColumn || patterns.some((pattern) => pattern.test(column)));
  return selected.slice(0, 24);
}

function deriveDidUrls(resourceUrl) {
  const clean = String(resourceUrl || '').trim();
  const match = clean.match(/^(https:\/\/[^?#]+\/datafiles\/[^/?#]+)\/(csv|json|rows)(\/?)(\?.*)?$/i);
  if (!match) return null;
  const base = match[1];
  return {
    metadataUrl: base,
    rowsUrl: `${base}/rows`,
    csvUrl: `${base}/csv`,
  };
}

async function discoverPermisResources({ fetchImpl, clock, forceRefresh = false }) {
  const key = 'permis|resources';
  if (!forceRefresh) {
    const cached = cacheGet(key, clock);
    if (cached) return { ...cached, cached: true };
  }
  const search = await searchDatasets('liste des permis de construire et autres autorisations d urbanisme', {
    fetchImpl,
    clock,
    layer: 'permis',
    provider: 'permis',
  });
  const dataset = search.rows.find((row) => {
    const org = localizedText(row?.organization?.name);
    const title = localizedText(row?.title);
    return /permis.*construire|autorisations.*urbanisme/i.test(title)
      && (/SDES|statistiques|donn[ée]es et [ée]tudes/i.test(org) || !search.rows.some((r) => /SDES/i.test(localizedText(r?.organization?.name))));
  }) || search.rows.find((row) => /permis.*construire/i.test(localizedText(row?.title)));
  if (!dataset) {
    throw new ZoneFluxError('Jeu de permis de construire introuvable', blockage('Jeu de permis de construire introuvable', {
      request: search.url,
      responseStatus: null,
      response: `${search.rows.length} jeux examinés`,
      bytes: search.bytes,
      latencyMs: search.latencyMs,
      layer: 'permis',
      provider: 'permis',
    }));
  }
  const csvResources = (dataset.resources || []).filter((r) => /csv/i.test(String(r?.format || '')) && /^https:\/\//i.test(String(r?.url || '')));
  const preferred = csvResources.filter((r) => /logements|locaux non r[ée]sidentiels|permis de construire/i.test(localizedText(r?.title)));
  const chosen = (preferred.length ? preferred : csvResources).slice(0, 4);
  if (!chosen.length) {
    throw new ZoneFluxError('Aucune ressource CSV de permis', blockage('Aucune ressource CSV de permis', {
      request: search.url,
      responseStatus: null,
      response: localizedText(dataset.title),
      bytes: search.bytes,
      latencyMs: search.latencyMs,
      layer: 'permis',
      provider: 'permis',
    }));
  }
  const resources = [];
  const blockages = [];
  let totalBytes = search.bytes;
  let totalLatency = search.latencyMs;
  const preparedMeta = await Promise.all(chosen.map(async (resource) => {
    const urls = deriveDidUrls(resource.url);
    if (!urls) return { resource, urls: null, metaRes: null };
    const metaRes = await fetchChecked(urls.metadataUrl, fetchImpl, clock, {
      timeoutMs: 25000,
      layer: 'permis',
      provider: 'permis',
    });
    return { resource, urls, metaRes };
  }));
  for (const entry of preparedMeta) {
    const { resource, urls, metaRes } = entry;
    if (!urls) {
      blockages.push({ reason: 'URL de ressource DiDo non reconnue', url: resource.url, bytes: 0, latencyMs: 0 });
      continue;
    }
    totalBytes += metaRes.bytes;
    totalLatency += metaRes.latencyMs;
    if (!metaRes.ok) {
      blockages.push({ reason: metaRes.error || 'Métadonnées DiDo en échec', request: urls.metadataUrl, status: metaRes.status, bytes: metaRes.bytes, latencyMs: metaRes.latencyMs });
      continue;
    }
    let meta;
    try {
      meta = parseJsonResult(metaRes, { url: urls.metadataUrl, layer: 'permis', provider: 'permis' });
    } catch (error) {
      blockages.push({ reason: String(error?.message || error), request: urls.metadataUrl, status: metaRes.status, bytes: metaRes.bytes, latencyMs: metaRes.latencyMs });
      continue;
    }
    const columns = normalizeColumns(meta);
    const communeColumn = columns.find((name) => /^COMM$|commune.*insee|code.*comm|^insee$/i.test(name))
      || columns.find((name) => /commune/i.test(name));
    if (!communeColumn) {
      blockages.push({ reason: 'Champ commune absent des colonnes DiDo', request: urls.metadataUrl, response: `colonnes=${columns.slice(0, 20).join(',')}`, bytes: metaRes.bytes, latencyMs: metaRes.latencyMs });
      continue;
    }
    const millesime = meta.millesime
      || (Array.isArray(meta.millesimes) ? meta.millesimes[0]?.id || meta.millesimes[0]?.value : null)
      || (typeof meta.temporal_coverage?.end === 'string' ? meta.temporal_coverage.end.slice(0, 7) : null)
      || (typeof meta.last_modified === 'string' ? meta.last_modified.slice(0, 7) : null);
    if (!millesime) {
      blockages.push({ reason: 'Millésime absent des métadonnées DiDo', request: urls.metadataUrl, bytes: metaRes.bytes, latencyMs: metaRes.latencyMs });
      continue;
    }
    resources.push({
      rid: meta.rid || urls.metadataUrl.split('/').pop(),
      title: localizedText(meta.title) || localizedText(resource.title) || 'Permis', // i18n-ignore: libellé ATLAS en français
      millesime,
      rows: Number(meta.rows) || null,
      columns,
      selectedColumns: selectPermitColumns(columns, communeColumn),
      communeColumn,
      urls,
      metadataRequest: urls.metadataUrl,
      metadataBytes: metaRes.bytes,
      metadataLatencyMs: metaRes.latencyMs,
    });
  }
  const housingResources = resources.filter((resource) => (resource.columns || []).some((name) => /nb.*lgt/i.test(String(name))));
  const selectedResources = housingResources.length ? housingResources : resources;
  if (!resources.length) {
    throw new ZoneFluxError('Aucune ressource DiDo exploitable', blockage('Aucune ressource DiDo exploitable', {
      request: search.url,
      responseStatus: null,
      response: blockages.length ? JSON.stringify(blockages).slice(0, 300) : 'Aucune métadonnée lisible',
      bytes: totalBytes,
      latencyMs: totalLatency,
      layer: 'permis',
      provider: 'permis',
    }));
  }
  const value = {
    datasetTitle: localizedText(dataset.title),
    organization: localizedText(dataset?.organization?.name),
    request: search.url,
    resources: selectedResources,
    allResources: resources,
    blockages,
    discovery: {
      dataset: { request: search.url, bytes: search.bytes, latencyMs: search.latencyMs, resources: chosen.length },
      metadata: resources.map((r) => ({ rid: r.rid, title: r.title, millesime: r.millesime, bytes: r.metadataBytes, latencyMs: r.metadataLatencyMs })),
    },
    cached: false,
  };
  cacheSet(key, value, ZONE_FLUX_DISCOVERY_TTL_MS, clock, 8);
  return value;
}

async function discoverGeocoding({ fetchImpl, clock, forceRefresh = false }) {
  const key = 'service|geocodage';
  if (!forceRefresh) {
    const cached = cacheGet(key, clock);
    if (cached) return { ...cached, cached: true };
  }
  const ds = await discoverDataservice({
    query: 'geocodage',
    match: (row, title) => /g[ée]ocodage/i.test(title),
    label: 'API Géocodage', // i18n-ignore: libellé ATLAS en français
    fetchImpl,
    clock,
    layer: 'geocodage',
    provider: 'geocodage',
    forceRefresh,
  });
  const capsUrl = `${ds.base}/getcapabilities`;
  const capsRes = await fetchChecked(capsUrl, fetchImpl, clock, {
    timeoutMs: 20000,
    layer: 'geocodage',
    provider: 'geocodage',
  });
  let endpointUrl = `${ds.base}/search`;
  let qParam = 'q';
  let limitParam = 'limit';
  let operations = [];
  let capsBytes = capsRes.bytes;
  let capsLatency = capsRes.latencyMs;
  if (capsRes.ok) {
    try {
      const caps = JSON.parse(capsRes.text);
      operations = Array.isArray(caps?.operations) ? caps.operations : [];
      const op = operations.find((o) => /search|recherche/i.test(`${o?.id || ''} ${o?.description || ''}`)) || operations[0];
      if (op?.url) endpointUrl = joinServiceUrl(ds.base, op.url);
      const params = Array.isArray(op?.parameters) ? op.parameters : [];
      const q = params.find((p) => /^q$/i.test(p?.name || ''))
        || params.find((p) => /cha[îi]ne|adresse|recherch/i.test(p?.description || ''));
      const limit = params.find((p) => /^limit$|max/i.test(p?.name || ''));
      if (q?.name) qParam = q.name;
      if (limit?.name) limitParam = limit.name;
    } catch {
      /* getcapabilities illisible : endpoint de service /search conservé */
    }
  }
  const value = {
    base: ds.base,
    endpointUrl,
    qParam,
    limitParam,
    operations,
    discovery: {
      service: { request: ds.request, title: ds.title, bytes: ds.bytes, latencyMs: ds.latencyMs },
      capabilities: { request: capsUrl, status: capsRes.status, bytes: capsBytes, latencyMs: capsLatency, operations: operations.map((o) => o.id) },
    },
    cached: false,
  };
  cacheSet(key, value, ZONE_FLUX_DISCOVERY_TTL_MS, clock, 16);
  return value;
}

async function geocodeInternal(query, { fetchImpl, clock, forceRefresh = false, service = null, allowCache = true }) {
  const clean = String(query || '').trim();
  if (!clean) {
    throw new ZoneFluxError('Adresse vide', blockage('Adresse vide', { layer: 'geocodage', provider: 'geocodage' }));
  }
  const key = `geocode|${clean.toLowerCase()}`;
  if (allowCache && !forceRefresh) {
    const cached = cacheGet(key, clock);
    if (cached) return { ...cached, cached: true, latencyMs: 0, bytes: 0 };
  }
  const svc = service || await discoverGeocoding({ fetchImpl, clock, forceRefresh });
  const url = new URL(svc.endpointUrl);
  url.searchParams.set(svc.qParam, clean);
  if (svc.limitParam) url.searchParams.set(svc.limitParam, '1');
  const res = await withGeocodeSlot(() => fetchChecked(url.href, fetchImpl, clock, {
    timeoutMs: 25000,
    accept: 'application/json',
    layer: 'geocodage',
    provider: 'geocodage',
    retry: 4,
    retryBaseMs: 250,
  }));
  if (!res.ok) {
    throw new ZoneFluxError('Géocodage en échec', blockage('Géocodage en échec', {
      request: url.href,
      responseStatus: res.status,
      response: res.error || String(res.text || '').slice(0, 300),
      pages: 1,
      bytes: res.bytes,
      latencyMs: res.latencyMs,
      layer: 'geocodage',
      provider: 'geocodage',
    }));
  }
  const body = parseJsonResult(res, {
    url: url.href,
    layer: 'geocodage',
    provider: 'geocodage',
    fields: { pages: 1, bytes: 0, latencyMs: 0 },
  });
  const features = Array.isArray(body?.features) ? body.features : [];
  if (!features.length) {
    throw new ZoneFluxError('Adresse introuvable', blockage('Adresse introuvable', {
      request: url.href,
      responseStatus: res.status,
      response: clean,
      pages: 1,
      bytes: res.bytes,
      latencyMs: res.latencyMs,
      layer: 'geocodage',
      provider: 'geocodage',
    }));
  }
  const feature = features[0];
  const coords = feature?.geometry?.coordinates;
  const lon = Number(coords?.[0]);
  const lat = Number(coords?.[1]);
  if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon) > 180 || Math.abs(lat) > 90) {
    throw new ZoneFluxError('Coordonnées de géocodage invalides', blockage('Coordonnées de géocodage invalides', {
      request: url.href,
      responseStatus: res.status,
      response: JSON.stringify(coords ?? null).slice(0, 200),
      pages: 1,
      bytes: res.bytes,
      latencyMs: res.latencyMs,
      layer: 'geocodage',
      provider: 'geocodage',
    }));
  }
  const props = feature?.properties || {};
  const value = {
    ok: true,
    query: clean,
    label: props.label || props.name || clean,
    lon: round6(lon),
    lat: round6(lat),
    score: Number.isFinite(Number(props.score)) ? Number(props.score) : null,
    type: props.type || null,
    citycode: props.citycode || null,
    postcode: props.postcode || null,
    city: props.city || null,
    source: {
      name: 'API Géoplateforme — Géocodage',
      endpoint: svc.endpointUrl,
      license: 'Licence Ouverte 2.0',
    },
    pages: 1,
    bytes: res.bytes,
    latencyMs: res.latencyMs,
    cached: false,
  };
  if (allowCache) cacheSet(key, value, GEOCODE_CACHE_TTL_MS, clock, 512);
  return value;
}

export async function geocodeQuery(query, { fetchImpl = (...args) => fetch(...args), clock = () => Date.now(), forceRefresh = false } = {}) {
  return geocodeInternal(query, { fetchImpl, clock, forceRefresh });
}

async function discoverNavigation({ fetchImpl, clock, forceRefresh = false }) {
  const key = 'service|navigation';
  if (!forceRefresh) {
    const cached = cacheGet(key, clock);
    if (cached) return { ...cached, cached: true };
  }
  const ds = await discoverDataservice({
    query: 'itineraire',
    match: (row, title) => /itin[ée]raire/i.test(title)
      && (/^api\b/i.test(title) || /calcul/i.test(title) || /navigation/i.test(String(row?.base_api_url || '')))
      && !/cyclable|randonn|balade|piste/i.test(title),
    label: 'API Calcul d’itinéraire', // i18n-ignore: libellé ATLAS en français
    fetchImpl,
    clock,
    layer: 'itineraire',
    provider: 'itineraire',
    forceRefresh,
  });
  const capsUrl = `${ds.base}/getcapabilities`;
  const capsRes = await fetchChecked(capsUrl, fetchImpl, clock, {
    timeoutMs: 20000,
    layer: 'itineraire',
    provider: 'itineraire',
  });
  let operations = [];
  let resourceId = null;
  let profileDefault = 'car';
  if (capsRes.ok) {
    try {
      const caps = JSON.parse(capsRes.text);
      operations = Array.isArray(caps?.operations) ? caps.operations : [];
      const resources = Array.isArray(caps?.resources) ? caps.resources : [];
      const routeResource = resources.find((r) => Array.isArray(r?.availableOperations)
        && r.availableOperations.some((o) => /route/i.test(String(o?.id || '')))) || resources[0];
      resourceId = routeResource?.id || null;
      const routeOp = caps?.resources?.flatMap((r) => r.availableOperations || [])
        .find((o) => /route/i.test(String(o?.id || '')));
      const profileParam = (routeOp?.availableParameters || []).find((p) => /profile/i.test(String(p?.id || '')));
      if (profileParam?.defaultValue) profileDefault = String(profileParam.defaultValue);
    } catch {
      /* getcapabilities illisible : paramètres de service par défaut */
    }
  }
  if (!resourceId) {
    resourceId = operations.find((o) => /route/i.test(String(o?.id || '')))?.parameters?.find((p) => /resource/i.test(String(p?.name || '')))?.example || null;
  }
  if (!resourceId && capsRes.ok) {
    try {
      const caps = JSON.parse(capsRes.text);
      const routeOp = (Array.isArray(caps?.resources) ? caps.resources : [])
        .flatMap((r) => (Array.isArray(r?.availableOperations) ? r.availableOperations : []))
        .find((o) => /route/i.test(String(o?.id || '')));
      const resourceParam = (routeOp?.availableParameters || []).find((p) => /resource/i.test(String(p?.id || p?.name || '')));
      if (Array.isArray(resourceParam?.values) && resourceParam.values.length) resourceId = String(resourceParam.values[0]);
    } catch {
      /* ressource facultative : le service sera interrogé sans elle */
    }
  }
  const candidates = [];
  if (ds.documentationUrl) {
    const docRes = await fetchChecked(ds.documentationUrl, fetchImpl, clock, {
      timeoutMs: 15000,
      accept: 'text/html, */*',
      layer: 'itineraire',
      provider: 'itineraire',
    });
    if (docRes.ok) {
      const found = [...String(docRes.text || '').matchAll(/\/[a-z0-9_-]*itin[ée]raire[a-z0-9/_-]*/gi)]
        .map((m) => m[0])
        .filter((path) => !/openapi|getcapabilities/i.test(path));
      for (const path of found) {
        const href = joinServiceUrl(ds.base, path);
        if (!candidates.includes(href)) candidates.push(href);
      }
    }
  }
  for (const op of operations) {
    if (!/route|itin/i.test(`${op?.id || ''} ${op?.description || ''}`) || !op?.url) continue;
    const href = joinServiceUrl(ds.base, op.url);
    if (!candidates.includes(href)) candidates.push(href);
    const originHref = new URL(op.url, `${ds.base}/`).href;
    if (!candidates.includes(originHref)) candidates.push(originHref);
  }
  const fallback = joinServiceUrl(ds.base, 'itineraire');
  if (!candidates.includes(fallback)) candidates.push(fallback);
  const value = {
    base: ds.base,
    resourceId,
    profileDefault,
    candidates,
    parameters: {
      resource: 'resource',
      start: 'start',
      end: 'end',
      profile: 'profile',
      optimization: 'optimization',
    },
    title: ds.title,
    discovery: {
      service: { request: ds.request, title: ds.title, bytes: ds.bytes, latencyMs: ds.latencyMs },
      capabilities: {
        request: capsUrl,
        status: capsRes.status,
        bytes: capsRes.bytes,
        latencyMs: capsRes.latencyMs,
        operations: operations.map((o) => o.id),
        resources: resourceId ? [resourceId] : [],
      },
      documentation: ds.documentationUrl,
    },
    cached: false,
  };
  cacheSet(key, value, ZONE_FLUX_DISCOVERY_TTL_MS, clock, 16);
  return value;
}

async function routeOnce(service, start, end, { profile, optimization, fetchImpl, clock }) {
  const blocked = [];
  let totalBytes = 0;
  let totalLatency = 0;
  let lastRequest = null;
  let lastStatus = null;
  let lastText = '';
  const candidates = service.candidates.length ? service.candidates : [service.base];
  for (let i = 0; i < candidates.length; i += 1) {
    const url = new URL(candidates[i]);
    if (service.resourceId) url.searchParams.set(service.parameters.resource, service.resourceId);
    url.searchParams.set(service.parameters.start, `${start.lon},${start.lat}`);
    url.searchParams.set(service.parameters.end, `${end.lon},${end.lat}`);
    if (service.parameters.profile) url.searchParams.set(service.parameters.profile, profile || service.profileDefault);
    if (service.parameters.optimization) url.searchParams.set(service.parameters.optimization, optimization || 'fastest');
    lastRequest = url.href;
    const res = await fetchChecked(url.href, fetchImpl, clock, {
      timeoutMs: 30000,
      layer: 'itineraire',
      provider: 'itineraire',
    });
    totalBytes += res.bytes;
    totalLatency += res.latencyMs;
    lastStatus = res.status;
    lastText = res.text;
    if (res.ok) {
      const body = parseJsonResult(res, {
        url,
        layer: 'itineraire',
        provider: 'itineraire',
        fields: { pages: 1, bytes: totalBytes - res.bytes, latencyMs: totalLatency - res.latencyMs },
      });
      const bodyCode = body?.code;
      const distance = Number(body?.distance);
      const duration = Number(body?.duration);
      if ((bodyCode && !/^ok$/i.test(String(bodyCode))) || !Number.isFinite(distance) || !Number.isFinite(duration)) {
        throw new ZoneFluxError('Réponse d’itinéraire invalide', blockage('Réponse d’itinéraire invalide', {
          request: url.href,
          responseStatus: res.status,
          response: res.text.slice(0, 300),
          pages: 1,
          bytes: totalBytes,
          latencyMs: totalLatency,
          layer: 'itineraire',
          provider: 'itineraire',
        }));
      }
      const geometry = body?.geometry;
      const coords = geometry?.type === 'LineString' && Array.isArray(geometry.coordinates)
        ? geometry.coordinates
        : Array.isArray(geometry?.coordinates) ? geometry.coordinates : [];
      return {
        ok: true,
        endpoint: url.href,
        distance,
        distanceUnit: body?.distanceUnit || 'meter',
        duration,
        timeUnit: body?.timeUnit || 'second',
        geometry: { type: 'LineString', coordinates: coords },
        resource: body?.resource || service.resourceId,
        resourceVersion: body?.resourceVersion || null,
        profile: body?.profile || profile || service.profileDefault,
        optimization: body?.optimization || optimization || 'fastest',
        crs: body?.crs || 'EPSG:4326',
        bytes: totalBytes,
        latencyMs: totalLatency,
        status: res.status,
      };
    }
    if (![404, 405].includes(Number(res.status)) || i === candidates.length - 1) {
      throw new ZoneFluxError('Itinéraire en échec', blockage('Itinéraire en échec', {
        request: url.href,
        responseStatus: res.status,
        response: res.error || res.text.slice(0, 300),
        pages: 1,
        bytes: totalBytes,
        latencyMs: totalLatency,
        layer: 'itineraire',
        provider: 'itineraire',
      }));
    }
    blocked.push({ request: url.href, status: res.status, bytes: res.bytes, latencyMs: res.latencyMs });
  }
  throw new ZoneFluxError('Itinéraire en échec', blockage('Itinéraire en échec', {
    request: lastRequest,
    responseStatus: lastStatus,
    response: String(lastText || '').slice(0, 300),
    pages: 1,
    bytes: totalBytes,
    latencyMs: totalLatency,
    layer: 'itineraire',
    provider: 'itineraire',
  }));
}

function parseTravelInputs(input) {
  const from = input.from;
  const to = input.to;
  if (from && to) {
    const a = parsePair(from);
    const b = parsePair(to);
    if (!a || !b) {
      throw new ZoneFluxError('Coordonnées invalides', blockage('Coordonnées invalides : lon,lat attendus pour from et to', {
        layer: 'itineraire',
        provider: 'itineraire',
      }));
    }
    return { mode: 'route', origin: { ...a, label: null }, destination: { ...b, label: null } };
  }
  const pointsRaw = input.points;
  const list = Array.isArray(pointsRaw) ? pointsRaw
    : typeof pointsRaw === 'string' ? pointsRaw.split(';').map((s) => s.trim()).filter(Boolean) : [];
  if (list.length >= 2) {
    const points = list.map(parsePair);
    if (points.some((p) => !p)) {
      throw new ZoneFluxError('Coordonnées invalides', blockage('Coordonnées invalides : points=lon,lat;lon,lat attendus', {
        layer: 'itineraire',
        provider: 'itineraire',
      }));
    }
    return { mode: 'matrix', points };
  }
  throw new ZoneFluxError('Paramètres d’itinéraire manquants', blockage('Paramètres d’itinéraire manquants : from/to ou points', {
    layer: 'itineraire',
    provider: 'itineraire',
  }));
}

function osrmProfileFor(profile, fallback = 'car') {
  const raw = String(profile || fallback || 'car').toLowerCase();
  if (/bike|bicy|v[ée]lo/.test(raw)) return 'bike';
  if (/foot|ped|walk|pi[ée]ton/.test(raw)) return 'foot';
  return 'driving';
}

const osrmLastAt = new Map();

async function paceOsrmBase(base, { clock, sleep = defaultSleep, minIntervalMs }) {
  const lastAt = osrmLastAt.get(base);
  if (lastAt != null && minIntervalMs > 0) {
    const wait = minIntervalMs - (nowMs(clock) - lastAt);
    if (wait > 0) await sleep(wait);
  }
  osrmLastAt.set(base, nowMs(clock));
}

async function tryOsrmTable({ bases, points, profile, fallbackProfile, fetchImpl, clock, sleep, minIntervalMs }) {
  const n = points.length;
  const coords = points.map((p) => `${p.lon},${p.lat}`).join(';');
  const osrmProfile = osrmProfileFor(profile, fallbackProfile);
  const attempts = [];
  let probeBytes = 0;
  let probeLatency = 0;
  for (const rawBase of bases || []) {
    const base = String(rawBase || '').replace(/\/$/, '');
    if (!base) continue;
    const url = `${base}/table/v1/${osrmProfile}/${coords}?annotations=distance,duration`;
    await paceOsrmBase(base, { clock, sleep, minIntervalMs });
    const res = await fetchChecked(url, fetchImpl, clock, {
      timeoutMs: 20000,
      layer: 'itineraire',
      provider: 'itineraire',
    });
    probeBytes += res.bytes;
    probeLatency += res.latencyMs;
    const attempt = { base, request: url, status: res.status, bytes: res.bytes, latencyMs: res.latencyMs, ok: false, reason: null };
    if (!res.ok) {
      attempt.reason = res.error || `HTTP ${res.status}`;
      attempts.push(attempt);
      continue;
    }
    let body = null;
    try {
      body = JSON.parse(res.text);
    } catch {
      attempt.reason = 'réponse non JSON';
      attempts.push(attempt);
      continue;
    }
    const distances = body?.distances;
    const durations = body?.durations;
    const valid = body?.code === 'Ok' && Array.isArray(distances) && Array.isArray(durations)
      && distances.length === n && durations.length === n
      && distances.every((row) => Array.isArray(row) && row.length === n && row.every((v) => Number.isFinite(Number(v))))
      && durations.every((row) => Array.isArray(row) && row.length === n && row.every((v) => Number.isFinite(Number(v))));
    if (!valid) {
      attempt.reason = `réponse table invalide (code=${body?.code ?? '?'})`;
      attempts.push(attempt);
      continue;
    }
    attempt.ok = true;
    attempts.push(attempt);
    return {
      ok: true,
      distances: distances.map((row) => row.map((v) => Number(v))),
      durations: durations.map((row) => row.map((v) => Number(v))),
      endpoint: url,
      base,
      attempts,
      bytes: res.bytes,
      latencyMs: res.latencyMs,
      probeBytes,
      probeLatency,
    };
  }
  return { ok: false, attempts, probeBytes, probeLatency };
}

export async function queryZoneTravel({
  from = null,
  to = null,
  points = null,
  fromAddress = null,
  toAddress = null,
  profile = null,
  optimization = null,
  fetchImpl = (...args) => fetch(...args),
  clock = () => Date.now(),
  cache = null,
  cacheTtlMs = TRAVEL_CACHE_TTL_MS,
  maxPoints = DEFAULT_MAX_MATRIX_POINTS,
  sleep = defaultSleep,
  osrmMinIntervalMs = OSRM_MIN_INTERVAL_MS,
  osrmTableBases = OSRM_TABLE_BASES,
  forceRefresh = false,
  skipDiscovery = false,
  maxPairCalls = Infinity,
} = {}) {
  const geocodeCache = new Map();
  const geocodeMeta = { requests: 0, bytes: 0, latencyMs: 0 };
  async function resolvePoint(value, explicitAddress) {
    const raw = explicitAddress || value;
    if (!raw) return null;
    const pair = parsePair(raw);
    if (pair) return { ...pair, label: null, geocoded: false };
    if (geocodeCache.has(raw)) return geocodeCache.get(raw);
    const res = await geocodeInternal(raw, { fetchImpl, clock, service: null, allowCache: false });
    geocodeMeta.requests += 1;
    geocodeMeta.bytes += res.bytes;
    geocodeMeta.latencyMs += res.latencyMs;
    const point = { lon: res.lon, lat: res.lat, label: res.label, geocoded: true, geocode: res };
    geocodeCache.set(raw, point);
    return point;
  }
  let parsed;
  if (fromAddress || toAddress || (from && to && (!parsePair(from) || !parsePair(to)))) {
    const origin = await resolvePoint(from, fromAddress);
    const destination = await resolvePoint(to, toAddress);
    if (!origin || !destination) {
      throw new ZoneFluxError('Adresses d’itinéraire manquantes', blockage('Adresses d’itinéraire manquantes', {
        layer: 'itineraire',
        provider: 'itineraire',
      }));
    }
    parsed = { mode: 'route', origin, destination };
  } else {
    parsed = parseTravelInputs({ from, to, points });
  }
  const effectiveMaxPoints = Math.max(2, Number(maxPoints) || DEFAULT_MAX_MATRIX_POINTS);
  if (parsed.mode === 'matrix' && parsed.points.length > effectiveMaxPoints) {
    throw new ZoneFluxError('Plafond technique de matrice atteint', blockage('Plafond technique de matrice atteint', {
      request: null,
      responseStatus: null,
      response: `points=${parsed.points.length} · maximum=${effectiveMaxPoints}`,
      limit: { maxPoints: effectiveMaxPoints },
      layer: 'itineraire',
      provider: 'itineraire',
    }));
  }
  const svc = skipDiscovery
    ? { base: osrmTableBases[0], profileDefault: 'car', resourceId: null, candidates: osrmTableBases, discovery: { skipped: true } }
    : await discoverNavigation({ fetchImpl, clock, forceRefresh });
  const cacheKey = `travel|${parsed.mode}|${JSON.stringify(parsed)}|${profile || ''}|${optimization || ''}`;
  if (!forceRefresh) {
    const cached = cacheGet(cacheKey, clock);
    if (cached) return { ...cached, cached: true, latencyMs: 0 };
  }
  if (parsed.mode === 'route') {
    const route = await routeOnce(svc, parsed.origin, parsed.destination, { profile, optimization, fetchImpl, clock });
    const value = {
      ok: true,
      mode: 'route',
      origin: { lon: parsed.origin.lon, lat: parsed.origin.lat, label: parsed.origin.label || null },
      destination: { lon: parsed.destination.lon, lat: parsed.destination.lat, label: parsed.destination.label || null },
      distance: route.distance,
      distanceUnit: route.distanceUnit,
      duration: route.duration,
      timeUnit: route.timeUnit,
      geometry: route.geometry,
      resource: route.resource,
      resourceVersion: route.resourceVersion,
      profile: route.profile,
      optimization: route.optimization,
      crs: route.crs,
      pages: 1 + geocodeMeta.requests,
      bytes: route.bytes + geocodeMeta.bytes,
      latencyMs: route.latencyMs + geocodeMeta.latencyMs,
      geocoding: geocodeMeta,
      source: {
        name: 'API Géoplateforme — Calcul d’itinéraire',
        endpoint: route.endpoint,
        license: 'Licence Ouverte 2.0',
      },
      discovery: svc.discovery,
      cached: false,
    };
    cacheSet(cacheKey, value, cacheTtlMs, clock, 128);
    return value;
  }
  const n = parsed.points.length;
  const table = await tryOsrmTable({
    bases: osrmTableBases,
    points: parsed.points,
    profile,
    fallbackProfile: svc.profileDefault,
    fetchImpl,
    clock,
    sleep,
    minIntervalMs: Number.isFinite(Number(osrmMinIntervalMs)) ? Math.max(0, Number(osrmMinIntervalMs)) : OSRM_MIN_INTERVAL_MS,
  });
  if (table.ok) {
    const value = {
      ok: true,
      mode: 'matrix',
      matrixMethod: 'osrm-table',
      points: parsed.points.map((p) => ({ lon: p.lon, lat: p.lat })),
      matrix: { distances: table.distances, durations: table.durations },
      distanceUnit: 'meter',
      timeUnit: 'second',
      profile: profile || svc.profileDefault,
      optimization: optimization || 'fastest',
      pairs: n * (n - 1),
      limit: { maxPoints: effectiveMaxPoints },
      pages: 1 + geocodeMeta.requests,
      routeCalls: 0,
      tableAttempts: table.attempts,
      bytes: table.bytes + geocodeMeta.bytes,
      latencyMs: table.latencyMs + geocodeMeta.latencyMs,
      geocoding: geocodeMeta,
      source: {
        name: 'OSRM public — matrice `table` (régulée, découverte à l’appel)',
        endpoint: table.endpoint,
        license: 'OpenStreetMap / OSRM (ODbL)',
      },
      discovery: svc.discovery,
      cached: false,
    };
    cacheSet(cacheKey, value, cacheTtlMs, clock, 128);
    return value;
  }
  const pairsNeeded = n * (n - 1);
  const maxPairs = Number.isFinite(Number(maxPairCalls)) ? Math.max(0, Number(maxPairCalls)) : pairsNeeded;
  if (maxPairs < pairsNeeded) {
    return {
      ok: false,
      mode: 'matrix',
      error: `matrice OSRM table indisponible : repli par paires désactivé (${pairsNeeded} appels nécessaires, plafond ${maxPairs}) pour tenir sous la limite de sous-requêtes Worker`,
      errorCode: 'WORKER_BUDGET_MATRIX',
      pairsNeeded,
      maxRouteCalls: maxPairs,
      tableAttempts: table.attempts,
      cache: cacheKey,
      cached: false,
    };
  }
  const distances = Array.from({ length: n }, () => Array(n).fill(0));
  const durations = Array.from({ length: n }, () => Array(n).fill(0));
  let pages = 0;
  let bytes = 0;
  let latencyMs = 0;
  let endpoint = null;
  let resourceVersion = null;
  for (let i = 0; i < n; i += 1) {
    for (let j = 0; j < n; j += 1) {
      if (i === j) continue;
      const leg = await routeOnce(svc, parsed.points[i], parsed.points[j], { profile, optimization, fetchImpl, clock });
      pages += 1;
      bytes += leg.bytes;
      latencyMs += leg.latencyMs;
      endpoint = endpoint || leg.endpoint;
      resourceVersion = leg.resourceVersion;
      distances[i][j] = leg.distance;
      durations[i][j] = leg.duration;
    }
  }
  const value = {
    ok: true,
    mode: 'matrix',
    matrixMethod: 'geopf-pairs',
    points: parsed.points.map((p) => ({ lon: p.lon, lat: p.lat })),
    matrix: { distances, durations },
    distanceUnit: 'meter',
    timeUnit: 'second',
    profile: profile || svc.profileDefault,
    optimization: optimization || 'fastest',
    resource: svc.resourceId,
    resourceVersion,
    pairs: n * (n - 1),
    limit: { maxPoints: effectiveMaxPoints },
    pages: pages + geocodeMeta.requests,
    routeCalls: pages,
    tableAttempts: table.attempts,
    tableProbe: { bytes: table.probeBytes, latencyMs: table.probeLatency },
    bytes: bytes + geocodeMeta.bytes,
    latencyMs: latencyMs + geocodeMeta.latencyMs,
    geocoding: geocodeMeta,
    source: {
      name: 'API Géoplateforme — Calcul d’itinéraire (matrice par paires, repli OSRM table)',
      endpoint: endpoint || svc.candidates[0] || svc.base,
      license: 'Licence Ouverte 2.0',
    },
    discovery: svc.discovery,
    cached: false,
  };
  cacheSet(cacheKey, value, cacheTtlMs, clock, 128);
  return value;
}

function normalizeAddressText(value) {
  return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function addressKeysFor({ number, street, lieuDit, locality, postcode, insee }) {
  const n = normalizeAddressText(number);
  const ways = [normalizeAddressText(street), normalizeAddressText(lieuDit)].filter(Boolean);
  const places = [normalizeAddressText(postcode), normalizeAddressText(locality), normalizeAddressText(insee)].filter(Boolean);
  const keys = [];
  for (const way of [...new Set(ways)]) {
    for (const place of [...new Set(places)]) {
      keys.push(`${n}|${way}|${place}`);
    }
  }
  return [...new Set(keys)];
}

function banAddressParts(props) {
  const number = valueOf(props, pickKey(props, [/^numero$/i, /num.*voie/i]));
  const street = valueOf(props, pickKey(props, [/^nom_voie$/i, /voie|street/i]));
  const lieuDit = valueOf(props, pickKey(props, [/^nom_ld$/i, /lieu.*dit/i]));
  const locality = valueOf(props, pickKey(props, [/^nom_commune$/i, /commune|city/i]));
  const postcode = valueOf(props, pickKey(props, [/^code_postal$/i, /postal|^cp$/i]));
  const insee = valueOf(props, pickKey(props, [/^code_insee$/i]));
  return { number, street, lieuDit, locality, postcode, insee };
}

async function loadBanIndexForZone(bbox, { fetchImpl, clock, forceRefresh, startIndex = 0, slicePages = null, maxObjects, maxPages, maxBytes }) {
  try {
    const result = await queryBanIndex({
      bbox,
      fetchImpl,
      clock,
      maxObjects,
      maxPages,
      maxBytes,
      startIndex,
      slicePages,
    });
    const index = new Map();
    let records = 0;
    for (const record of result.records || []) {
      const lat = Number(record.lat);
      const lon = Number(record.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      const keys = addressKeysFor(banAddressParts(record.properties || {}));
      if (!keys.length) continue;
      records += 1;
      for (const key of keys) {
        if (!index.has(key)) {
          index.set(key, {
            lat,
            lon,
            label: record.title || record.properties?.label || null,
            id: record.id || null,
          });
        }
      }
    }
    return {
      available: true,
      records,
      keys: index.size,
      index,
      pages: result.pages,
      bytes: result.bytes,
      latencyMs: result.latencyMs,
      matched: result.matched ?? records,
      source: result.source?.name || null,
      error: null,
      limit: null,
      chunked: Boolean(result.chunked),
      startIndex: result.startIndex ?? 0,
      nextStartIndex: result.nextStartIndex ?? null,
      done: result.done ?? true,
    };
  } catch (error) {
    const details = error?.details || {};
    return {
      available: false,
      records: 0,
      keys: 0,
      index: new Map(),
      pages: 0,
      bytes: 0,
      latencyMs: 0,
      matched: details.matched ?? null,
      source: null,
      error: String(error?.message || error),
      limit: details.limit || null,
    };
  }
}

function normalizeCadastreSection(value) {
  return String(value ?? '').trim().toUpperCase();
}

function normalizeCadastreNumber(value) {
  const raw = String(value ?? '').trim().toUpperCase();
  if (!raw) return '';
  return raw.replace(/^0+(?=\d)/, '');
}

function cadastreRefsOf(row) {
  const refs = [];
  for (const suffix of ['1', '2']) {
    const secKey = pickKey(row, [new RegExp(`^SEC_CADASTRE${suffix}$`, 'i'), new RegExp(`SEC.*CADASTRE.*${suffix}`, 'i')]);
    const numKey = pickKey(row, [new RegExp(`^NUM_CADASTRE${suffix}$`, 'i'), new RegExp(`NUM.*CADASTRE.*${suffix}`, 'i')]);
    const section = normalizeCadastreSection(valueOf(row, secKey));
    const number = normalizeCadastreNumber(valueOf(row, numKey));
    if (section && number) refs.push({ section, number });
  }
  return refs;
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

function pointInPolygonRings(point, rings) {
  if (!Array.isArray(rings) || !rings.length) return false;
  if (!pointInRing(point, rings[0])) return false;
  for (let i = 1; i < rings.length; i += 1) {
    if (pointInRing(point, rings[i])) return false;
  }
  return true;
}

function ringCentroid(ring) {
  let crossSum = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < ring.length - 1; i += 1) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[i + 1];
    const cross = x1 * y2 - x2 * y1;
    crossSum += cross;
    cx += (x1 + x2) * cross;
    cy += (y1 + y2) * cross;
  }
  if (Math.abs(crossSum) < 1e-12) return null;
  return { x: cx / (3 * crossSum), y: cy / (3 * crossSum) };
}

function pointOnSurfaceFromGeometry(geometry) {
  if (!geometry || typeof geometry !== 'object') return null;
  const polygons = geometry.type === 'Polygon'
    ? [geometry.coordinates]
    : geometry.type === 'MultiPolygon'
      ? geometry.coordinates
      : [];
  for (const rings of polygons) {
    if (!Array.isArray(rings) || !rings.length) continue;
    const outer = rings[0];
    if (!Array.isArray(outer) || outer.length < 4) continue;
    const centroid = ringCentroid(outer);
    const candidates = [];
    if (centroid) candidates.push([centroid.x, centroid.y]);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const [x, y] of outer) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    candidates.push([(minX + maxX) / 2, (minY + maxY) / 2]);
    const scanY = centroid ? centroid.y : (minY + maxY) / 2;
    const xs = [];
    for (const ring of rings) {
      for (let i = 0; i < ring.length - 1; i += 1) {
        const [x1, y1] = ring[i];
        const [x2, y2] = ring[i + 1];
        if ((y1 > scanY) !== (y2 > scanY)) {
          xs.push(x1 + (scanY - y1) * (x2 - x1) / (y2 - y1));
        }
      }
    }
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      candidates.push([(xs[i] + xs[i + 1]) / 2, scanY]);
    }
    for (const point of candidates) {
      if (pointInPolygonRings(point, rings)) {
        return { lon: round6(point[0]), lat: round6(point[1]) };
      }
    }
  }
  return null;
}

function lieuDitKeys(value) {
  const base = normalizeAddressText(value);
  if (!base) return [];
  const keys = new Set([base]);
  const stripped = base.replace(/^(ld|lieu dit|lieudit|lotissement|lot|hameau)\s+/, '').trim();
  if (stripped) keys.add(stripped);
  return [...keys];
}

const BAN_CSV_GEOCODE_URL = 'https://api-adresse.data.gouv.fr/search/csv/';

const PERMIS_DEPT_COLUMNS = new Set([
  'COMM', 'DEP_CODE', 'DEP', 'TYPE_DAU', 'NUM_DAU', 'ETAT_DAU', 'DENOM_DEM',
  'DATE_REELLE_AUTORISATION', 'NB_LGT_TOT_CREES', 'NB_LGT_IND_CREES', 'NB_LGT_COL_CREES',
  'DESTINATION_PRINCIPALE', 'ADR_NUM_TER', 'ADR_LIBVOIE_TER', 'ADR_LIEUDIT_TER',
  'ADR_LOCALITE_TER', 'ADR_CODPOST_TER', 'SEC_CADASTRE1', 'NUM_CADASTRE1', 'SEC_CADASTRE2', 'NUM_CADASTRE2',
]);

function shouldKeepPermisColumn(name, resource, depColumn, strict = false) {
  const column = String(name || '');
  if (depColumn && column.toLowerCase() === String(depColumn).toLowerCase()) return true;
  if (strict) {
    if (resource?.communeColumn && column.toLowerCase() === String(resource.communeColumn).toLowerCase()) return true;
    return PERMIS_DEPT_COLUMNS.has(column.toUpperCase());
  }
  if ((resource?.selectedColumns || []).some((entry) => String(entry).toLowerCase() === column.toLowerCase())) return true;
  return /^comm$|commune|insee|dep.*code|^dep$/i.test(column)
    || /^adr_|adr_.*ter|num.*ter|num.*voie|libvoie|lieu.*dit|localite.*ter|codpost/i.test(column)
    || /type.*dau|num.*dau|etat.*dau|denom|date.*autor|siret|destinationprincipale|destination/i.test(column)
    || /cadastre[12]$|nb.*lgt|surface|surf/i.test(column);
}

/**
 * Analyseur CSV permis ligne par ligne : chaque ligne est consommée puis
 * oubliée. Le texte complet du fichier n’est jamais conservé en mémoire.
 */
function createPermisCsvLineParser(resource, depColumn, strict = false, keepRow = null, maxRows = Infinity, keepColumn = null, keepValueSet = null) {
  let headers = null;
  let wanted = null;
  let keepIndex = -1;
  let delimiter = ';';
  let disabled = false;
  let headerCount = 0;
  const rows = [];
  let matched = 0;
  const rowCap = Number.isFinite(Number(maxRows)) && Number(maxRows) > 0 ? Math.trunc(Number(maxRows)) : Infinity;
  // Pas de pool de chaînes : il retenait toutes les valeurs uniques des CSV
  // départements (plusieurs Mo) alors que seules 2000 lignes sont gardées.
  const intern = (value) => value;
  return {
    pushLine(rawLine) {
      if (disabled) return;
      let line = String(rawLine ?? '');
      if (line.endsWith('\r')) line = line.slice(0, -1);
      if (!headers) {
        if (!line.trim()) return;
        if (line.charCodeAt(0) === 0xFEFF) line = line.slice(1);
        if (/^\s*[<{]/.test(line)) { disabled = true; return; }
        delimiter = line.includes(';') ? ';' : ',';
        headers = line.split(delimiter).map((h) => h.trim().replace(/^\"|\"$/g, ''));
        headerCount = headers.length;
        if (keepColumn) keepIndex = headers.findIndex((h) => h === keepColumn);
        wanted = new Map();
        headers.forEach((header, index) => {
          if (shouldKeepPermisColumn(header, resource, depColumn, strict)) wanted.set(index, header);
        });
        if (!wanted.size) disabled = true;
        return;
      }
      if (!line) return;
      // Au-delà de la tranche gardée, on ne construit plus d'objets : seul le
      // comptage des lignes appariées reste nécessaire.
      if (rows.length >= rowCap && keepColumn && keepValueSet && keepIndex >= 0) {
        const fastCells = line.split(delimiter);
        if (fastCells.length === headers.length) {
          const code = String(fastCells[keepIndex] ?? '').trim().replace(/^\"|\"$/g, '');
          if (keepValueSet.has(code)) matched += 1;
          return;
        }
      } else if (rows.length >= rowCap && !keepRow) {
        matched += 1;
        return;
      }
      let cells = line.split(delimiter);
      if (cells.length !== headers.length) {
        const parsed = [];
        let value = '';
        let inQuotes = false;
        for (let ci = 0; ci < line.length; ci += 1) {
          const ch = line[ci];
          if (inQuotes) {
            if (ch === '"') {
              if (line[ci + 1] === '"') { value += '"'; ci += 1; } else inQuotes = false;
            } else value += ch;
          } else if (ch === '"' && value === '') inQuotes = true;
          else if (ch === delimiter) { parsed.push(value); value = ''; }
          else value += ch;
        }
        parsed.push(value);
        if (parsed.length !== headers.length) return;
        cells = parsed;
      }
      const fastObj = {};
      let fastHas = false;
      for (const [idx, header] of wanted) {
        let value = cells[idx];
        if (value.length >= 2 && value[0] === '"' && value[value.length - 1] === '"') {
          value = value.slice(1, -1).replace(/""/g, '"');
        }
        if (value !== '') { fastObj[header] = intern(value); fastHas = true; }
      }
      if (fastHas && (!keepRow || keepRow(fastObj))) {
        matched += 1;
        if (rows.length < rowCap) rows.push(fastObj);
      }
    },
    finish() {
      return disabled ? null : rows;
    },
    matchedCount() {
      return matched;
    },
    countMatched(n = 1) {
      matched += n;
    },
    rowCount() {
      return rows.length;
    },
    headerInfo() {
      return { ready: Boolean(headers), disabled, delimiter, keepIndex, headerCount, rowCap };
    },
  };
}

/** Lecture CSV ciblée hors flux (mocks sans ReadableStream, tests). */
function parsePermisCsvRows(text, resource, depColumn, strict = false) {
  const raw = String(text || '');
  const parser = createPermisCsvLineParser(resource, depColumn, strict);
  for (const line of raw.split('\n')) parser.pushLine(line);
  return parser.finish();
}

/** Télécharge un CSV permis en flux, ligne par ligne, sans texte complet. */
export async function fetchPermisCsvStreamed(url, {
  fetchImpl, clock, layer, provider, resource, depColumn, strict = false, keepRow = null, maxRows = Infinity,
  keepColumn = null, keepValueSet = null,
  timeoutMs = 30000, retry = 4, retryBaseMs = 300,
}) {
  const started = nowMs(clock);
  let lastError = null;
  for (let attempt = 0; attempt <= retry; attempt += 1) {
    let response;
    try {
      response = await fetchImpl(url, {
        headers: { Accept: 'text/csv, */*', 'User-Agent': 'Sextant-ATLAS/1.0 (flux par zone)' },
        signal: plusSignal(timeoutMs),
      });
    } catch (error) {
      lastError = error;
      if (attempt < retry) {
        await new Promise((resolve) => setTimeout(resolve, Math.min(2000, retryBaseMs * 2 ** attempt)));
        continue;
      }
      throw new ZoneFluxError('Requête par zone échouée', blockage('Requête par zone échouée', {
        request: url,
        responseStatus: null,
        response: String(error?.message || error).slice(0, 300),
        latencyMs: Math.max(0, Math.round(nowMs(clock) - started)),
        layer,
        provider,
        transitoire: true,
      }));
    }
    const status = Number.isFinite(Number(response?.status)) ? Number(response.status) : null;
    const retryable = status === 429 || status === 502 || status === 503 || status === 504;
    if (retryable && attempt < retry) {
      try { await response?.body?.cancel?.(); } catch { /* corps déjà fermé */ }
      await new Promise((resolve) => setTimeout(resolve, Math.min(4000, retryBaseMs * 2 ** attempt)));
      continue;
    }
    if (!response?.ok) {
      let text = '';
      try { text = typeof response?.text === 'function' ? await response.text() : ''; } catch { text = ''; }
      const safe = String(text || '').slice(0, 300);
      return {
        ok: false,
        status,
        text: safe,
        bytes: byteLength(safe),
        latencyMs: Math.max(0, Math.round(nowMs(clock) - started)),
        url,
        error: `HTTP ${status ?? 'réseau'}`,
        saturated: status === 429,
        transitoire: estStatutTransitoire(status),
        retryAfterSeconds: null,
      };
    }
    const parser = createPermisCsvLineParser(resource, depColumn, strict, keepRow, maxRows, keepColumn, keepValueSet);
    let bytes = 0;
    if (response.body && typeof response.body.getReader === 'function') {
      const reader = response.body.getReader();
      const lineDecoder = new TextDecoder('utf-8');
      const decodeBytes = (buf) => lineDecoder.decode(buf);
      let carry = null;
      let fastMode = null;
      let delimiterByte = 59;
      let headerCount = 0;
      let keepIndexByte = -1;
      let rowCapByte = Infinity;
      const processByteLine = (buf, start, end) => {
        if (end > start && buf[end - 1] === 13) end -= 1;
        if (!fastMode) {
          let info = parser.headerInfo();
          let ligneEntete = false;
          if (!info.ready) {
            if (end <= start) return;
            parser.pushLine(decodeBytes(buf.subarray(start, end)));
            ligneEntete = true;
            info = parser.headerInfo();
            if (!info.ready) return;
          }
          if (info.disabled || info.keepIndex < 0 || !keepValueSet) {
            fastMode = false;
            if (!ligneEntete && end > start) parser.pushLine(decodeBytes(buf.subarray(start, end)));
            return;
          }
          fastMode = true;
          delimiterByte = info.delimiter === ';' ? 59 : 44;
          headerCount = info.headerCount;
          keepIndexByte = info.keepIndex;
          rowCapByte = info.rowCap;
          return;
        }
        if (fastMode === false) {
          if (end > start) parser.pushLine(decodeBytes(buf.subarray(start, end)));
          return;
        }
        if (end <= start) return;
        let fieldIndex = 0;
        let fieldStart = start;
        let delimiters = 0;
        let inQuotes = false;
        let fStart = -1;
        let fEnd = -1;
        for (let i = start; i < end; i += 1) {
          const b = buf[i];
          if (b === 34) {
            if (inQuotes && i + 1 < end && buf[i + 1] === 34) i += 1;
            else inQuotes = !inQuotes;
          } else if (!inQuotes && b === delimiterByte) {
            if (fieldIndex === keepIndexByte) { fStart = fieldStart; fEnd = i; }
            delimiters += 1;
            fieldIndex += 1;
            fieldStart = i + 1;
          }
        }
        if (fieldIndex === keepIndexByte) { fStart = fieldStart; fEnd = end; }
        if (delimiters !== headerCount - 1 || fStart < 0) {
          parser.pushLine(decodeBytes(buf.subarray(start, end)));
          return;
        }
        let a = fStart;
        let b = fEnd;
        while (a < b && (buf[a] === 32 || buf[a] === 9)) a += 1;
        while (b > a && (buf[b - 1] === 32 || buf[b - 1] === 9)) b -= 1;
        if (b - a >= 2 && buf[a] === 34 && buf[b - 1] === 34) { a += 1; b -= 1; }
        let code = '';
        for (let i = a; i < b; i += 1) {
          if (buf[i] === 34 && i + 1 < b && buf[i + 1] === 34) { code += '"'; i += 1; }
          else code += String.fromCharCode(buf[i]);
        }
        if (!keepValueSet.has(code)) return;
        if (parser.rowCount() >= rowCapByte) { parser.countMatched(1); return; }
        parser.pushLine(decodeBytes(buf.subarray(start, end)));
      };
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        if (!value) continue;
        bytes += value.byteLength ?? value.length ?? 0;
        const chunk = value instanceof Uint8Array ? value : new Uint8Array(value);
        let buf;
        if (carry && carry.length) {
          buf = new Uint8Array(carry.length + chunk.length);
          buf.set(carry, 0);
          buf.set(chunk, carry.length);
        } else buf = chunk;
        let pos = 0;
        for (;;) {
          const nl = buf.indexOf(10, pos);
          if (nl < 0) break;
          processByteLine(buf, pos, nl);
          pos = nl + 1;
        }
        carry = pos < buf.length ? buf.slice(pos) : null;
      }
      if (carry && carry.length) processByteLine(carry, 0, carry.length);
    } else {
      const raw = typeof response?.text === 'function' ? await response.text() : '';
      bytes = byteLength(raw);
      for (const line of String(raw || '').split('\n')) parser.pushLine(line);
    }
    const rows = parser.finish();
    const rowsMatched = parser.matchedCount();
    return {
      rowsMatched,
      ok: true,
      status,
      text: '',
      bytes,
      latencyMs: Math.max(0, Math.round(nowMs(clock) - started)),
      url,
      rows,
      parsed: rows !== null,
    };
  }
  throw new ZoneFluxError('Requête par zone échouée', blockage('Requête par zone échouée', {
    request: url,
    responseStatus: null,
    response: String(lastError?.message || lastError || '').slice(0, 300),
    latencyMs: Math.max(0, Math.round(nowMs(clock) - started)),
    layer,
    provider,
    transitoire: true,
  }));
}

function permisRowColumn(row, column) {
  if (!row || !column) return '';
  if (column in row) return row[column];
  const lower = String(column).toLowerCase();
  const key = Object.keys(row).find((name) => name.toLowerCase() === lower);
  return key ? row[key] : '';
}

/** Géocodage par lot officiel BAN (CSV) pour les zones départementales. */
async function geocodeBanCsvBatch(addresses, { fetchImpl, clock }) {
  const started = nowMs(clock);
  const csv = ['adresse', ...addresses.map((address) => `"${String(address).replace(/"/g, '""')}"`)].join('\n');
  const form = new FormData();
  form.set('data', new Blob([csv], { type: 'text/csv' }), 'adresses.csv');
  form.set('columns', 'adresse');
  form.set('postcode', '');
  const response = await fetchImpl(BAN_CSV_GEOCODE_URL, {
    method: 'POST',
    body: form,
    signal: typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(30000)
      : undefined,
  });
  const text = await response.text();
  const latencyMs = Math.max(0, Math.round(nowMs(clock) - started));
  const bytes = new TextEncoder().encode(text).byteLength;
  if (!response?.ok) {
    throw new ZoneFluxError('Géocodage en échec', blockage('Géocodage en échec', {
      request: BAN_CSV_GEOCODE_URL,
      responseStatus: response?.status ?? null,
      response: text.slice(0, 300),
      pages: 1,
      bytes,
      latencyMs,
      layer: 'geocodage',
      provider: 'geocodage',
    }));
  }
  const parsed = parseCsv(text);
  const addressIndex = parsed.headers.indexOf('adresse');
  const latIndex = parsed.headers.indexOf('latitude');
  const lonIndex = parsed.headers.indexOf('longitude');
  if (addressIndex < 0 || latIndex < 0 || lonIndex < 0) {
    throw new ZoneFluxError('Réponse de géocodage en lot illisible', blockage('Réponse de géocodage en lot illisible', {
      request: BAN_CSV_GEOCODE_URL,
      responseStatus: response.status,
      response: text.slice(0, 300),
      pages: 1,
      bytes,
      latencyMs,
      layer: 'geocodage',
      provider: 'geocodage',
    }));
  }
  const typeIndex = parsed.headers.indexOf('result_type');
  const labelIndex = parsed.headers.indexOf('result_label');
  const scoreIndex = parsed.headers.indexOf('result_score');
  const map = new Map();
  for (const row of parsed.rows) {
    const key = normalizeAddressText(row[addressIndex]);
    if (!key) continue;
    const lat = Number(row[latIndex]);
    const lon = Number(row[lonIndex]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      map.set(key, { ok: false, notFound: true, bytes: 0, latencyMs: 0 });
      continue;
    }
    const score = scoreIndex >= 0 ? Number(row[scoreIndex]) : NaN;
    map.set(key, {
      ok: true,
      geocode: {
        lat, lon,
        label: labelIndex >= 0 ? String(row[labelIndex] || '') : null,
        type: typeIndex >= 0 ? String(row[typeIndex] || '') : '',
        score: Number.isFinite(score) ? score : null,
        cached: false,
        bytes: 0,
        latencyMs: 0,
      },
    });
  }
  return { map, bytes, latencyMs };
}

async function queryPermis({ bbox, fetchImpl, clock, maxObjects, maxPages, maxBytes, maxCommunes, maxGeocode, forceRefresh = false, startPage = 1, slicePages = null }) {
  const spec = ZONE_FLUX_LAYERS.permis;
  const objectLimit = Math.max(1, Number(maxObjects) || Number.MAX_SAFE_INTEGER);
  const pageLimit = Math.max(1, Number(maxPages) || Number.MAX_SAFE_INTEGER);
  const byteLimit = Math.max(1, Number(maxBytes) || Number.MAX_SAFE_INTEGER);
  const geocodeLimit = Math.max(1, Number(maxGeocode) || DEFAULT_MAX_GEOCODE);
  const cacheKeyBrut = `permis|brut|${bbox.join(',')}|${forceRefresh ? '1' : '0'}`;
  if (forceRefresh) {
    // Un rafraîchissement ne doit pas garder l’ancien brut pendant l’analyse
    // du nouveau : deux jeux de 42 000 lignes dépassent la mémoire Worker.
    CACHE.delete(`permis|brut|${bbox.join(',')}|0`);
    CACHE.delete(cacheKeyBrut);
  }
  // Tranche de 2000 lignes par défaut (8 pages source de 250) ; un appel
  // explicite à slicePages permet une tranche plus petite sans changer les
  // compteurs ni la couverture (le curseur nextPage sert la suite).
  const sliceDemandee = Number(slicePages);
  const chunkPageSize = Number.isFinite(sliceDemandee) && sliceDemandee > 0
    ? Math.max(250, Math.min(2000, Math.trunc(sliceDemandee) * 250))
    : 2000;
  const requestedPage = Math.max(1, Math.trunc(Number(startPage) || 1));
  const chunkStart = (requestedPage - 1) * chunkPageSize;
  let brut = !forceRefresh ? cacheGet(cacheKeyBrut, clock) : null;
  if (!brut) {
  // Grande bbox : geo.api.gouv.fr (centre des communes) évite le WFS de
  // plusieurs dizaines de Mo qui fait tomber le Worker. Petite bbox : le WFS
  // intersecte les contours et garde les communes rurales limitrophes.
  const preferGeoApi = (bbox[2] - bbox[0]) * (bbox[3] - bbox[1]) > 0.02;
  const [resourcesInfo, resolved] = await Promise.all([
    discoverPermisResources({ fetchImpl, clock, forceRefresh }),
    resolveCommunes({
      bbox, fetchImpl, clock,
      preferGeoApi,
      maxCommunes: Number.isFinite(Number(maxCommunes)) && Number(maxCommunes) > 0 ? Number(maxCommunes) : Number.MAX_SAFE_INTEGER,
      maxPages: Number.MAX_SAFE_INTEGER,
      maxBytes: Number.MAX_SAFE_INTEGER,
      propertyName: 'code_insee,code_insee_du_departement,nom_officiel',
    }),
  ]);
  let pages = 0;
  let bytes = 0;
  let latencyMs = 0;
  let rowsRead = 0;
  let totalRows = 0;
  let lastRequest = null;
  let lastStatus = null;
  const rows = [];
  const requests = [];
  const blockages = [...(resourcesInfo.blockages || [])];
  let deptModeUsed = false;
  let matchedSoFar = 0;

  for (const resource of resourcesInfo.resources) {
    const communeByCode = new Map(resolved.communes.map((c) => [String(c.code), c]));
    const depColumn = (resource.columns || []).find((name) => /^DEP_CODE$|^dep$/i.test(String(name)));
    const deptMode = resolved.communes.length > 12 && Boolean(depColumn);
    if (deptMode) deptModeUsed = true;
    const departments = deptMode
      ? [...new Set(resolved.communes.map((c) => c.department).filter(Boolean))].sort().map((dept) => ({ __dept: dept, code: null }))
      : [];
    const targets = deptMode ? departments : resolved.communes;
    const targetBuffers = [];
    const processTarget = async (commune, targetIndex) => {
      const bucket = { rows: [], count: 0 };
      targetBuffers[targetIndex] = bucket;
      const keepPageRow = (entry) => {
        // On ne garde que le début de chaque département jusqu'à la fin de la
        // tranche demandée : mémoire bornée, fusion déterministe ensuite.
        if (bucket.rows.length < chunkStart + chunkPageSize) bucket.rows.push(entry);
        bucket.count += 1;
      };
      const isDept = Boolean(commune.__dept);
      const targetByteLimit = isDept ? Math.max(byteLimit, 768 * 1024 * 1024) : byteLimit;
      const targetObjectLimit = isDept ? Math.max(objectLimit, 500000) : objectLimit;
      const filterColumn = isDept ? depColumn : resource.communeColumn;
      const filterValue = isDept ? commune.__dept : commune.code;
      // 1) Fichier CSV filtré par commune ou par département : sans
      // pagination (le fichier national reste sur le serveur). En mode
      // département, les CSV des départements voisins sont lus en parallèle.
      if (resource.urls.csvUrl) {
        const csvUrl = new URL(resource.urls.csvUrl);
        csvUrl.searchParams.set('millesime', String(resource.millesime));
        csvUrl.searchParams.set(filterColumn, `eq:${filterValue}`);
        lastRequest = csvUrl.href;
        const keepRow = isDept
          ? (row) => communeByCode.has(String(permisRowColumn(row, resource.communeColumn)).trim())
          : null;
        const keepValueSet = isDept ? new Set(communeByCode.keys()) : null;
        const doCsvFetch = () => fetchPermisCsvStreamed(csvUrl.href, {
          fetchImpl, clock, layer: spec.key, provider: spec.key,
          resource, depColumn, strict: isDept, keepRow,
          maxRows: chunkStart + chunkPageSize,
          keepColumn: isDept ? resource.communeColumn : null, keepValueSet,
          timeoutMs: 30000, retry: 4, retryBaseMs: 300,
        });
        const csvRes = deptMode ? await doCsvFetch() : await withDidoSlot(doCsvFetch);
        bytes += csvRes.bytes;
        latencyMs += csvRes.latencyMs;
        lastStatus = csvRes.status;
        if (bytes > targetByteLimit) {
          throw new ZoneFluxError('Plafond technique d’octets atteint', blockage('Plafond technique d’octets atteint', {
            request: lastRequest,
            responseStatus: lastStatus,
            response: String(csvRes.error || '').slice(0, 300),
            objectsRead: rowsRead,
            matched: totalRows || null,
            pages,
            bytes,
            latencyMs,
            limit: { maxBytes: targetByteLimit },
            layer: spec.key,
            provider: spec.key,
          }));
        }
        if (csvRes.ok && csvRes.parsed) {
          pages += 1;
          const data = csvRes.rows || [];
          requests.push({ url: csvUrl.href, status: csvRes.status, page: 1, bytes: csvRes.bytes, latencyMs: csvRes.latencyMs, rows: data.length, resource: resource.rid, commune: isDept ? null : commune.code, ...(isDept ? { department: commune.__dept } : {}), mode: 'csv' });
          const matchedRows = Number.isFinite(Number(csvRes.rowsMatched)) ? Number(csvRes.rowsMatched) : data.length;
          bucket.count = matchedRows;
          rowsRead += matchedRows;
          if (rowsRead > targetObjectLimit) {
            throw new ZoneFluxError('Plafond technique d’objets atteint', blockage('Plafond technique d’objets atteint', {
              request: lastRequest,
              responseStatus: lastStatus,
              response: 'nombre maximal de lignes CSV dépassé',
              objectsRead: rowsRead,
              matched: totalRows || rowsRead,
              pages,
              bytes,
              latencyMs,
              limit: { maxObjects: targetObjectLimit },
              layer: spec.key,
              provider: spec.key,
            }));
          }
          for (const row of data) {
            const owner = isDept ? communeByCode.get(String(permisRowColumn(row, resource.communeColumn)).trim()) : commune;
            if (owner && bucket.rows.length < chunkStart + chunkPageSize) bucket.rows.push({ row, resource, commune: owner });
          }
          return;
        }
      }
      // 2) Repli sur les lignes paginées DiDo (mocks ou CSV indisponible).
      let page = 1;
      let handled = 0;
      for (;;) {
        if (pages >= pageLimit) {
          throw new ZoneFluxError('Plafond technique de pages atteint', blockage('Plafond technique de pages atteint', {
            request: lastRequest,
            responseStatus: lastStatus,
            response: `pages=${pages} · ressource=${resource.title} · commune=${commune.code} · millésime=${resource.millesime}`,
            objectsRead: rowsRead,
            matched: totalRows || null,
            pages,
            bytes,
            latencyMs,
            limit: { maxPages: pageLimit },
            layer: spec.key,
            provider: spec.key,
          }));
        }
        const url = new URL(resource.urls.rowsUrl);
        url.searchParams.set('millesime', String(resource.millesime));
        url.searchParams.set('page', String(page));
        url.searchParams.set('pageSize', String(PERMIS_PAGE_SIZE));
        url.searchParams.set(filterColumn, `eq:${filterValue}`);
        lastRequest = url.href;
        const res = await withDidoSlot(() => fetchChecked(url.href, fetchImpl, clock, {
          timeoutMs: 30000,
          layer: spec.key,
          provider: spec.key,
          objectsRead: rowsRead,
          matched: totalRows || null,
          pages,
          bytes,
          latencyMs,
          retry: 3,
        }));
        pages += 1;
        bytes += res.bytes;
        latencyMs += res.latencyMs;
        lastStatus = res.status;
        if (bytes > targetByteLimit) {
          throw new ZoneFluxError('Plafond technique d’octets atteint', blockage('Plafond technique d’octets atteint', {
            request: lastRequest,
            responseStatus: lastStatus,
            response: String(res.text || '').slice(0, 300),
            objectsRead: rowsRead,
            matched: totalRows || null,
            pages,
            bytes,
            latencyMs,
            limit: { maxBytes: targetByteLimit },
            layer: spec.key,
            provider: spec.key,
          }));
        }
        const body = parseJsonResult(res, {
          url: lastRequest,
          layer: spec.key,
          provider: spec.key,
          fields: { objectsRead: rowsRead, matched: totalRows || null, pages: pages - 1, bytes: bytes - res.bytes, latencyMs: latencyMs - res.latencyMs },
        });
        const pageTotal = Number(body?.total);
        if (Number.isFinite(pageTotal)) totalRows += handled === 0 ? pageTotal : 0;
        const data = Array.isArray(body?.data) ? body.data : [];
        const keptData = isDept
          ? data.filter((row) => communeByCode.has(String(permisRowColumn(row, resource.communeColumn)).trim()))
          : data;
        requests.push({ url: url.href, status: res.status, page, bytes: res.bytes, latencyMs: res.latencyMs, rows: keptData.length, resource: resource.rid, commune: isDept ? null : commune.code, ...(isDept ? { department: commune.__dept } : {}) });
        rowsRead += keptData.length;
        if (rowsRead > targetObjectLimit) {
          throw new ZoneFluxError('Plafond technique d’objets atteint', blockage('Plafond technique d’objets atteint', {
            request: lastRequest,
            responseStatus: lastStatus,
            response: String(res.text || '').slice(0, 300),
            objectsRead: rowsRead,
            matched: totalRows || rowsRead,
            pages,
            bytes,
            latencyMs,
            limit: { maxObjects: targetObjectLimit },
            layer: spec.key,
            provider: spec.key,
          }));
        }
        for (const row of keptData) {
          const owner = isDept ? communeByCode.get(String(permisRowColumn(row, resource.communeColumn)).trim()) : commune;
          if (owner) keepPageRow({ row, resource, commune: owner });
        }
        handled += data.length;
        if (!data.length) break;
        if (Number.isFinite(pageTotal) && handled >= pageTotal) break;
        if (!body?.nextPage && data.length < PERMIS_PAGE_SIZE) break;
        page += 1;
      }
    };
    // Lecture parallèle mais fusion déterministe (départements triés) : la
    // tranche garde les mêmes lignes et compteurs à chaque appel, sans garder
    // les 26 000 lignes hors tranche en mémoire.
    if (deptMode) await Promise.all(targets.map((commune, index) => processTarget(commune, index)));
    else for (let index = 0; index < targets.length; index += 1) await processTarget(targets[index], index);
    for (const bucket of targetBuffers) {
      if (!bucket) continue;
      for (let index = 0; index < bucket.rows.length; index += 1) {
        const globalIndex = matchedSoFar + index;
        if (globalIndex >= chunkStart && globalIndex < chunkStart + chunkPageSize) rows.push(bucket.rows[index]);
      }
      matchedSoFar += bucket.count;
    }
  }
  const rowsMatched = matchedSoFar;
  brut = { resourcesInfo, resolved, pages, bytes, latencyMs, rowsRead, totalRows, rowsMatched, lastRequest, lastStatus, rows, requests, blockages, deptModeUsed, rowsArePageOnly: true };
  // Une réponse volumineuse (> 2000 lignes) n'est pas gardée en mémoire
  // Worker : le curseur startPage relit la source pour la tranche suivante.
  if (!forceRefresh && rowsMatched <= chunkPageSize) cacheSet(cacheKeyBrut, brut, 5 * 60 * 1000, clock, 8);
  }
  let { resourcesInfo, resolved, pages, bytes, latencyMs, rowsRead, totalRows, lastRequest, lastStatus, rows, requests, deptModeUsed, rowsMatched, rowsArePageOnly } = brut;
  let blockages = [...(brut.blockages || [])];
  const [west, south, east, north] = bbox;
  const totalRowsCount = Number.isFinite(Number(rowsMatched)) ? Number(rowsMatched) : rows.length;
  const pageRows = rowsArePageOnly === true ? rows : rows.slice(chunkStart, chunkStart + chunkPageSize);
  const chunked = totalRowsCount > chunkPageSize || requestedPage > 1;
  const nextPage = chunkStart + chunkPageSize < totalRowsCount ? requestedPage + 1 : null;
  const pageRowsRead = chunked ? pageRows.length : rowsRead;
  const records = [];
  const unplacedRecords = [];
  let unplaced = 0;
  let missingAddress = 0;
  let missingGeocode = 0;
  let coarseGeocode = 0;
  let outsideBbox = 0;
  let geocodeRequests = 0;
  let cachedGeocode = 0;
  let banCsvBatches = 0;
  const resolvedByMethod = { source: 0, ban: 0, cadastre: 0, geocode: 0, derived: 0 };
  const placedByMethod = { source: 0, ban: 0, cadastre: 0, geocode: 0, derived: 0 };
  const cadastreMeta = { available: false, communes: 0, parcels: 0, lieuxDits: 0, matched: 0, pages: 0, bytes: 0, latencyMs: 0, source: null, error: null };
  const cadastreCommunes = new Set();

  function addressPartsOf(row) {
    const numberKey = pickKey(row, [/NUM.*TER/i, /NUM.*VOIE/i]);
    const streetKey = pickKey(row, [/LIBVOIE/i, /ADR_.*VOIE/i, /^VOIE$/i]);
    const lieuDitKey = pickKey(row, [/LIEU.*DIT/i, /ADR_.*LIEU/i]);
    const localityKey = pickKey(row, [/LOCALITE.*TER/i, /ADR_.*LOCALITE/i, /^LOCALITE$/i]);
    const postcodeKey = pickKey(row, [/CODPOST.*TER/i, /ADR_.*CODPOST/i, /^CODPOST/i]);
    const inseeKey = pickKey(row, [/^COMM$/i, /code.*insee/i]);
    const clean = (value) => String(value ?? '').replace(/["“”]/g, ' ').replace(/\s+/g, ' ').trim();
    const read = (key) => (key && valueOf(row, key) != null ? clean(valueOf(row, key)) : '');
    const number = read(numberKey);
    const street = read(streetKey);
    const lieuDit = read(lieuDitKey);
    const locality = read(localityKey);
    const postcode = read(postcodeKey);
    const insee = read(inseeKey);
    const streetOrLieu = street || lieuDit;
    const address = [number, streetOrLieu, street && lieuDit ? lieuDit : '', locality, postcode]
      .filter(Boolean).join(' ').trim();
    return { number, street, lieuDit, locality, postcode, insee, address };
  }

  const prepared = [];
  for (let index = 0; index < pageRows.length; index += 1) {
    const { row, resource, commune } = pageRows[index];
    const parts = addressPartsOf(row);
    const address = parts.address;
    const typeKey = pickKey(row, [/type.*dau|type.*autor/i]);
    const numKey = pickKey(row, [/num.*dau/i]);
    const denomKey = pickKey(row, [/denom|demand/i]);
    const dateKey = pickKey(row, [/date.*autor/i]);
    const type = valueOf(row, typeKey) != null ? String(valueOf(row, typeKey)) : '';
    const num = valueOf(row, numKey) != null ? String(valueOf(row, numKey)) : '';
    const denom = valueOf(row, denomKey) != null ? String(valueOf(row, denomKey)).trim() : '';
    const date = valueOf(row, dateKey) != null ? String(valueOf(row, dateKey)) : '';
    const id = `${resource.rid}:${num || (chunkStart + index)}`;
    const rowView = {};
    for (const [key, value] of Object.entries(row || {})) {
      if (value === '' || value == null) continue;
      if (/^(COMM|TYPE_DAU|NUM_DAU|ETAT_DAU|DENOM_DEM|DATE_REELLE_AUTORISATION|NB_LGT_TOT_CREES|NB_LGT_IND_CREES|NB_LGT_COL_CREES|DESTINATION_PRINCIPALE|ADR_NUM_TER|ADR_LIBVOIE_TER|ADR_LIEUDIT_TER|ADR_LOCALITE_TER|ADR_CODPOST_TER)$/i.test(key)) {
        rowView[key] = value;
      }
    }
    const properties = {
      ...compactObject(rowView),
      commune_insee: commune.code,
      commune_nom: commune.name,
      departement: commune.department,
      millesime: resource.millesime,
      source_resource: resource.title,
      source_dataset: resourcesInfo.datasetTitle,
      type_autorisation: type || null,
      numero_dossier: num || null,
      demandeur: denom || null,
      date_autorisation: date || null,
      adresse: address || null,
    };
    if (!address) {
      missingAddress += 1;
      unplaced += 1;
      unplacedRecords.push(makeUnplacedRecord({
        id,
        title: `${type || 'Autorisation'}${num ? ` ${num}` : ''} — adresse absente`, // i18n-ignore: libellé ATLAS en français
        kind: 'permit',
        properties,
        sourceName: spec.source.name,
        sourceUrl: resource.urls.csvUrl || resource.urls.rowsUrl,
      }));
      continue;
    }
    const published = coordinatesOf(row);
    const bounds = Array.isArray(commune.bounds) && commune.bounds.length === 4 ? commune.bounds : null;
    const communeCenter = Array.isArray(commune.center) && commune.center.length >= 2
      ? { lon: Number(commune.center[0]), lat: Number(commune.center[1]) }
      : bounds
        ? { lon: round6((bounds[0] + bounds[2]) / 2), lat: round6((bounds[1] + bounds[3]) / 2) }
        : null;
    prepared.push({
      resource,
      address,
      parts,
      id,
      properties,
      method: published ? 'source' : null,
      coords: published ? { lat: published.lat, lon: published.lon, label: null } : null,
      cadastreRefs: cadastreRefsOf(row),
      communeCode: commune.code,
      communeName: commune.name,
      communeCenter: communeCenter && Number.isFinite(communeCenter.lat) && Number.isFinite(communeCenter.lon) ? communeCenter : null,
    });
  }

  // 1) Coordonnées publiées par la source quand elles existent.
  // 2) Index d'adresses BAN limité à la bbox (aucun téléchargement global).
  let banMeta = { available: false, records: 0, keys: 0, pages: 0, bytes: 0, latencyMs: 0, matched: null, source: null, error: null, limit: null };
  if (!deptModeUsed && prepared.some((item) => !item.method)) {
    banMeta = await loadBanIndexForZone(bbox, { fetchImpl, clock, forceRefresh });
    if (banMeta.available) {
      for (const item of prepared) {
        if (item.method) continue;
        const hit = addressKeysFor(item.parts).map((key) => banMeta.index.get(key)).find(Boolean) || null;
        if (hit) {
          item.method = 'ban';
          item.coords = { lat: hit.lat, lon: hit.lon, label: hit.label };
        }
      }
      pages += banMeta.pages || 0;
      bytes += banMeta.bytes || 0;
      latencyMs += banMeta.latencyMs || 0;
    }
  }

  // 2 bis) Cadastre Etalab : parcelle du dossier (section + numéro), puis lieu-dit.
  // Le point est un point intérieur de la parcelle ou du lieu-dit, jamais le centre
  // de la commune.
  const cadastrePending = deptModeUsed ? [] : prepared.filter((item) => !item.method && item.cadastreRefs.length);
  if (cadastrePending.length) {
    const byCommune = new Map();
    for (const item of cadastrePending) {
      const code = item.parts.insee || item.communeCode;
      if (!code) continue;
      if (!byCommune.has(code)) byCommune.set(code, []);
      byCommune.get(code).push(item);
    }
    for (const [code, items] of byCommune) {
      try {
        const page = await queryCadastreCommune({ code, layer: 'parcelles', fetchImpl, clock });
        cadastreMeta.available = true;
        cadastreCommunes.add(code);
        cadastreMeta.communes = cadastreCommunes.size;
        cadastreMeta.pages += 1;
        cadastreMeta.bytes += page.bytes || 0;
        cadastreMeta.latencyMs += page.latencyMs || 0;
        cadastreMeta.source = page.base || cadastreMeta.source;
        pages += 1;
        bytes += page.bytes || 0;
        latencyMs += page.latencyMs || 0;
        const index = new Map();
        for (const feature of page.features || []) {
          const props = feature?.properties || {};
          const section = normalizeCadastreSection(props.section);
          const number = normalizeCadastreNumber(props.numero);
          if (section && number) index.set(`${section}|${number}`, feature);
        }
        cadastreMeta.parcels += index.size;
        for (const item of items) {
          for (const ref of item.cadastreRefs) {
            const feature = index.get(`${ref.section}|${ref.number}`);
            if (!feature) continue;
            const point = pointOnSurfaceFromGeometry(feature.geometry);
            if (!point) continue;
            item.method = 'cadastre';
            item.coords = { lat: point.lat, lon: point.lon, label: `Parcelle ${ref.section} ${ref.number} · ${item.communeName || code}` }; // i18n-ignore: libellé ATLAS en français
            cadastreMeta.matched += 1;
            break;
          }
        }
      } catch (error) {
        cadastreMeta.error = String(error?.message || error);
        const details = error?.details || {};
        pages += Number(details.pages) || 0;
        bytes += Number(details.bytes) || 0;
        latencyMs += Number(details.latencyMs) || 0;
      }
    }
  }
  const lieuPending = deptModeUsed ? [] : prepared.filter((item) => !item.method && (item.parts.lieuDit || item.parts.street));
  if (lieuPending.length) {
    const byCommune = new Map();
    for (const item of lieuPending) {
      const code = item.parts.insee || item.communeCode;
      if (!code) continue;
      if (!byCommune.has(code)) byCommune.set(code, []);
      byCommune.get(code).push(item);
    }
    for (const [code, items] of byCommune) {
      try {
        const page = await queryCadastreCommune({ code, layer: 'lieux_dits', fetchImpl, clock });
        cadastreMeta.available = true;
        cadastreCommunes.add(code);
        cadastreMeta.communes = cadastreCommunes.size;
        cadastreMeta.pages += 1;
        cadastreMeta.bytes += page.bytes || 0;
        cadastreMeta.latencyMs += page.latencyMs || 0;
        cadastreMeta.source = page.base || cadastreMeta.source;
        pages += 1;
        bytes += page.bytes || 0;
        latencyMs += page.latencyMs || 0;
        const index = new Map();
        for (const feature of page.features || []) {
          const props = feature?.properties || {};
          for (const key of lieuDitKeys(props.nom)) {
            if (!index.has(key)) index.set(key, feature);
          }
        }
        cadastreMeta.lieuxDits += (page.features || []).length;
        for (const item of items) {
          let feature = null;
          for (const name of [item.parts.lieuDit, item.parts.street]) {
            for (const key of lieuDitKeys(name)) {
              if (index.has(key)) { feature = index.get(key); break; }
            }
            if (feature) break;
          }
          if (!feature) continue;
          const point = pointOnSurfaceFromGeometry(feature.geometry);
          if (!point) continue;
          item.method = 'cadastre';
          item.coords = { lat: point.lat, lon: point.lon, label: `Lieu-dit ${feature.properties?.nom || ''} · ${item.communeName || code}` }; // i18n-ignore: libellé ATLAS en français
          cadastreMeta.matched += 1;
        }
      } catch (error) {
        cadastreMeta.error = String(error?.message || error);
        const details = error?.details || {};
        pages += Number(details.pages) || 0;
        bytes += Number(details.bytes) || 0;
        latencyMs += Number(details.latencyMs) || 0;
      }
    }
  }

  // 2 ter) Point dérivé explicite : une parcelle cadastrale absente ou un
  // lieu-dit rural sans BAN ni géocodage n'est jamais écarté ; il est posé au
  // centre de sa commune avec derived=true et sa méthode dans la fiche.
  function applyDerived(item, basis) {
    if (item.method || !item.communeCenter) return false;
    const center = item.communeCenter;
    item.method = 'derived';
    item.derivedMethod = 'commune-center';
    item.positionBasis = basis;
    item.coords = {
      lat: center.lat,
      lon: center.lon,
      label: `Centre de commune ${item.communeName || item.communeCode || ''}`.trim(), // i18n-ignore: libellé ATLAS en français
    };
    return true;
  }
  for (const item of prepared) {
    if (item.method || !item.cadastreRefs.length) continue;
    applyDerived(item, `centre de commune : parcelle cadastrale absente (${item.cadastreRefs.map((r) => `${r.section} ${r.number}`).join(', ')})`);
  }

  // 3) Géocodage par lots : une seule requête par adresse unique restante,
  // lots bornés, cache long 24 h. Le plafond porte sur ces adresses uniques.
  const uniqueByKey = new Map();
  for (const item of prepared) {
    if (item.method) continue;
    const key = item.address.toLowerCase();
    if (!uniqueByKey.has(key)) uniqueByKey.set(key, item.address);
  }
  const uniqueAddresses = [...uniqueByKey.values()];
  if (uniqueAddresses.length > geocodeLimit) {
    throw new ZoneFluxError('Plafond technique de géocodage atteint', blockage('Plafond technique de géocodage atteint', {
      request: lastRequest,
      responseStatus: lastStatus,
      response: `adresses_uniques=${uniqueAddresses.length} · autorisations=${pageRows.length} · maximum géocodable=${geocodeLimit}`,
      objectsRead: pageRowsRead,
      matched: totalRows || totalRowsCount,
      pages,
      bytes,
      latencyMs,
      limit: { maxGeocode: geocodeLimit },
      layer: spec.key,
      provider: spec.key,
    }));
  }
  let geocodeSvc = null;
  if (!deptModeUsed && uniqueAddresses.length) geocodeSvc = await discoverGeocoding({ fetchImpl, clock, forceRefresh });
  const geocodeResults = new Map();
  async function geocodeOne(address) {
    if (!geocodeSvc) geocodeSvc = await discoverGeocoding({ fetchImpl, clock, forceRefresh });
    try {
      const geocode = await geocodeInternal(address, { fetchImpl, clock, service: geocodeSvc, allowCache: true });
      return { ok: true, geocode };
    } catch (error) {
      const details = error?.details || {};
      const badQuery = details.responseStatus === 400
        && /q:|query|Failed parsing|must contain/i.test(String(details.response || error?.message || ''));
      if (error instanceof ZoneFluxError && (error.message === 'Adresse introuvable' || badQuery)) {
        return {
          ok: false,
          notFound: true,
          bytes: Number(details.bytes) || 0,
          latencyMs: Number(details.latencyMs) || 0,
        };
      }
      throw error;
    }
  }
  if (deptModeUsed && uniqueAddresses.length) {
    // Zone départementale : géocodage par lots officiel BAN (CSV), sans
    // plafond d'adresses et sans requête par adresse ; repli réel par adresse.
    const pending = [];
    for (const address of uniqueAddresses) {
      const cached = cacheGet(`geocode|${address.toLowerCase()}`, clock);
      if (cached) {
        cachedGeocode += 1;
        geocodeResults.set(address.toLowerCase(), {
          ok: true,
          geocode: { ...cached, cached: true, latencyMs: 0, bytes: 0 },
        });
      } else pending.push(address);
    }
    const CHUNK = 2500;
    const CONCURRENCY = 6;
    const chunks = [];
    for (let start = 0; start < pending.length; start += CHUNK) chunks.push(pending.slice(start, start + CHUNK));
    let nextChunk = 0;
    const worker = async () => {
      for (;;) {
        const index = nextChunk;
        nextChunk += 1;
        if (index >= chunks.length) break;
        const chunk = chunks[index];
        let bulk = null;
        let bulkError = null;
        for (let attempt = 0; attempt < 2 && !bulk; attempt += 1) {
          try {
            bulk = await geocodeBanCsvBatch(chunk, { fetchImpl, clock });
          } catch (error) {
            bulkError = error;
          }
        }
        if (bulk) {
          banCsvBatches += 1;
          bytes += bulk.bytes;
          latencyMs += bulk.latencyMs;
          geocodeRequests += chunk.length;
          for (const address of chunk) {
            const outcome = bulk.map.get(normalizeAddressText(address))
              || { ok: false, notFound: true, bytes: 0, latencyMs: 0 };
            if (outcome.ok) {
              cacheSet(`geocode|${address.toLowerCase()}`, {
                lat: outcome.geocode.lat, lon: outcome.geocode.lon,
                label: outcome.geocode.label, type: outcome.geocode.type,
                score: outcome.geocode.score, citycode: null, postcode: null,
              }, GEOCODE_CACHE_TTL_MS, clock, 5000);
            }
            geocodeResults.set(address.toLowerCase(), outcome);
          }
        } else if (chunk.length <= 40) {
          let fallbackIndex = 0;
          const fallbackWorker = async () => {
            for (;;) {
              const i = fallbackIndex;
              fallbackIndex += 1;
              if (i >= chunk.length) break;
              const address = chunk[i];
              const outcome = await geocodeOne(address);
              if (outcome.ok) {
                if (outcome.geocode.cached) cachedGeocode += 1;
                else geocodeRequests += 1;
                bytes += outcome.geocode.bytes || 0;
                latencyMs += outcome.geocode.latencyMs || 0;
              } else {
                geocodeRequests += 1;
                bytes += outcome.bytes || 0;
                latencyMs += outcome.latencyMs || 0;
              }
              geocodeResults.set(address.toLowerCase(), outcome);
            }
          };
          await Promise.all(Array.from({ length: Math.min(CONCURRENCY, chunk.length) }, fallbackWorker));
        } else {
          const details = bulkError?.details || {};
          throw new ZoneFluxError('Géocodage BAN par lot en échec', blockage('Géocodage BAN par lot en échec', {
            request: BAN_CSV_GEOCODE_URL,
            responseStatus: details.responseStatus ?? null,
            response: String(details.response || bulkError?.message || 'échec après 2 essais').slice(0, 300),
            objectsRead: pageRowsRead,
            matched: totalRows || totalRowsCount,
            pages,
            bytes,
            latencyMs,
            layer: 'geocodage',
            provider: 'geocodage',
          }));
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, chunks.length) }, worker));
  } else {
    for (let start = 0; start < uniqueAddresses.length; start += GEOCODE_BATCH_SIZE) {
      const batch = uniqueAddresses.slice(start, start + GEOCODE_BATCH_SIZE);
      const outcomes = await Promise.all(batch.map((address) => geocodeOne(address)));
      for (let i = 0; i < batch.length; i += 1) {
        const address = batch[i];
        const outcome = outcomes[i];
        if (outcome.ok) {
          if (outcome.geocode.cached) cachedGeocode += 1;
          else geocodeRequests += 1;
          bytes += outcome.geocode.bytes || 0;
          latencyMs += outcome.geocode.latencyMs || 0;
        } else {
          geocodeRequests += 1;
          bytes += outcome.bytes || 0;
          latencyMs += outcome.latencyMs || 0;
        }
        geocodeResults.set(address.toLowerCase(), outcome);
      }
    }
  }

  for (const item of prepared) {
    const { resource, address, id, properties } = item;
    let method = item.method;
    let point = item.coords;
    if (!method) {
      const outcome = geocodeResults.get(address.toLowerCase());
      if (!outcome || !outcome.ok) {
        if ((item.parts.lieuDit || item.cadastreRefs.length) && applyDerived(item, 'centre de commune : lieu-dit rural ou parcelle cadastrale sans BAN ni géocodage')) {
          method = item.method;
          point = item.coords;
        } else {
          missingGeocode += 1;
          unplaced += 1;
          unplacedRecords.push(makeUnplacedRecord({
            id,
            title: `${properties.type_autorisation || 'Autorisation'}${properties.numero_dossier ? ` ${properties.numero_dossier}` : ''} — ${address} (non géocodée)`, // i18n-ignore: libellé ATLAS en français
            kind: 'permit',
            properties,
            sourceName: spec.source.name,
            sourceUrl: resource.urls.csvUrl || resource.urls.rowsUrl,
          }));
          continue;
        }
      } else {
      const coarseType = String(outcome.geocode.type || '').toLowerCase();
      const hasSpecific = Boolean(item.parts.number || item.parts.street || item.parts.lieuDit);
      if (hasSpecific && ['municipality', 'city', 'region', 'department', 'country'].includes(coarseType)) {
        // Une adresse précise qui retombe sur le centre de la commune n'est pas
        // une localisation fiable : elle est comptée non localisée, pas posée.
        if (item.parts.lieuDit && applyDerived(item, `centre de commune : lieu-dit rural sans BAN ni géocodage précis (${coarseType || 'municipality'})`)) {
          method = item.method;
          point = item.coords;
        } else {
          coarseGeocode += 1;
          unplaced += 1;
          unplacedRecords.push(makeUnplacedRecord({
            id,
            title: `${properties.type_autorisation || 'Autorisation'}${properties.numero_dossier ? ` ${properties.numero_dossier}` : ''} — ${address} (retombée centre de commune, non retenue)`, // i18n-ignore: libellé ATLAS en français
            kind: 'permit',
            properties: { ...properties, geocodage_precision: coarseType || 'municipality' },
            sourceName: spec.source.name,
            sourceUrl: resource.urls.csvUrl || resource.urls.rowsUrl,
          }));
          continue;
        }
      } else {
        method = 'geocode';
        point = { lat: outcome.geocode.lat, lon: outcome.geocode.lon, label: outcome.geocode.label };
      }
      }
    }
    resolvedByMethod[method] = (resolvedByMethod[method] || 0) + 1;
    if (point.lon < west || point.lon > east || point.lat < south || point.lat > north) {
      outsideBbox += 1;
      continue;
    }
    properties.methode_localisation = method;
    properties.adresse_geocodee = point.label || properties.adresse_geocodee || address;
    if (item.derivedMethod) {
      properties.derived = true;
      properties.derivedMethod = item.derivedMethod;
      properties.positionBasis = item.positionBasis;
    }
    placedByMethod[method] = (placedByMethod[method] || 0) + 1;
    records.push(makePointRecord({
      id,
      title: `${properties.type_autorisation || 'Autorisation'}${properties.numero_dossier ? ` ${properties.numero_dossier}` : ''} — ${properties.demandeur || address}`,
      kind: 'permit',
      lat: point.lat,
      lon: point.lon,
      properties,
      sourceName: spec.source.name,
      sourceUrl: resource.urls.csvUrl || resource.urls.rowsUrl,
      derived: Boolean(item.derivedMethod),
      derivedMethod: item.derivedMethod || null,
      positionBasis: item.positionBasis || null,
    }));
  }
  if (missingAddress || missingGeocode || coarseGeocode || outsideBbox) {
    const detail = `adresses_absentes=${missingAddress}, non_géocodées=${missingGeocode}, retombées_centre=${coarseGeocode}, hors_bbox=${outsideBbox}, localisés=${records.length}/${pageRows.length} (source=${resolvedByMethod.source}, BAN=${resolvedByMethod.ban}, cadastre=${resolvedByMethod.cadastre}, géocodage=${resolvedByMethod.geocode}, dérivés=${resolvedByMethod.derived})`;
    blockages.push(exclusionBlockage('Permis non localisés dans la bbox', {
      request: lastRequest,
      responseStatus: lastStatus,
      objectsRead: pageRowsRead,
      matched: totalRows || totalRowsCount,
      pages,
      bytes,
      latencyMs,
      layer: spec.key,
      provider: spec.key,
    }, missingAddress + missingGeocode + coarseGeocode + outsideBbox, { detail }));
  }
  if (!records.length) {
    blockages.push(exclusionBlockage('Zone vide : aucune autorisation localisée dans la bbox', {
      request: lastRequest,
      responseStatus: lastStatus,
      objectsRead: pageRowsRead,
      matched: totalRows || totalRowsCount,
      pages,
      bytes,
      latencyMs,
      layer: spec.key,
      provider: spec.key,
    }, pageRows.length));
  }
  return {
    records,
    unplacedRecords,
    objects: records.length,
    objectsRead: pageRowsRead,
    unplaced,
    matched: totalRows || totalRowsCount,
    pages,
    bytes,
    latencyMs: Math.round(latencyMs),
    complete: true,
    chunked,
    startPage: requestedPage,
    nextPage,
    done: nextPage == null,
    geometryKind: 'point',
    typeName: null,
    title: 'SDES DiDo / Sitadel — autorisations d’urbanisme par commune', // i18n-ignore: libellé ATLAS en français
    crs: 'EPSG:4326',
    bboxCrs: 'EPSG:4326',
    source: {
      name: spec.source.name,
      endpoint: resourcesInfo.resources[0]?.urls.csvUrl || resourcesInfo.resources[0]?.urls.rowsUrl || resourcesInfo.request,
      license: spec.source.license,
    },
    provider: spec.key,
    layer: spec.key,
    layerId: spec.id,
    label: spec.label,
    unit: spec.unit,
    dataset: resourcesInfo.datasetTitle,
    millesime: resourcesInfo.resources[0]?.millesime || null,
    communes: resolved.communes.map((c) => ({ code: c.code, name: c.name, department: c.department })),
    resources: resourcesInfo.resources.map((r) => ({ rid: r.rid, title: r.title, millesime: r.millesime, rows: r.rows })),
    requests,
    excluded: { missingAddress, missingGeocode, coarseGeocode, outsideBbox },
    localization: {
      total: chunked ? pageRows.length : rows.length,
      localized: resolvedByMethod.source + resolvedByMethod.ban + resolvedByMethod.cadastre + resolvedByMethod.geocode + resolvedByMethod.derived,
      derived: resolvedByMethod.derived,
      nonLocalized: missingAddress + missingGeocode + coarseGeocode,
      nonLocalizedReasons: { missingAddress, missingGeocode, coarseGeocode },
      placed: records.length,
      outsideBbox,
      rate: pageRows.length ? Math.round(((resolvedByMethod.source + resolvedByMethod.ban + resolvedByMethod.cadastre + resolvedByMethod.geocode + resolvedByMethod.derived) / pageRows.length) * 10000) / 10000 : null,
      placedRate: pageRows.length ? Math.round((records.length / pageRows.length) * 10000) / 10000 : null,
      byMethod: { ...resolvedByMethod },
      placedByMethod: { ...placedByMethod },
      cadastre: {
        available: cadastreMeta.available,
        communes: cadastreMeta.communes,
        parcels: cadastreMeta.parcels,
        lieuxDits: cadastreMeta.lieuxDits,
        matched: cadastreMeta.matched,
        pages: cadastreMeta.pages,
        bytes: cadastreMeta.bytes,
        latencyMs: Math.round(cadastreMeta.latencyMs || 0),
        source: cadastreMeta.source,
        error: cadastreMeta.error,
      },
      banIndex: {
        available: banMeta.available,
        records: banMeta.records,
        keys: banMeta.keys,
        matched: banMeta.matched,
        pages: banMeta.pages,
        bytes: banMeta.bytes,
        latencyMs: Math.round(banMeta.latencyMs || 0),
        source: banMeta.source,
        error: banMeta.error,
        limit: banMeta.limit,
      },
    },
    geocoding: {
      requests: geocodeRequests,
      cached: cachedGeocode,
      uniqueAddresses: uniqueAddresses.length,
      limit: geocodeLimit,
      concurrency: GEOCODE_BATCH_SIZE,
      bulk: deptModeUsed ? { endpoint: BAN_CSV_GEOCODE_URL, batches: banCsvBatches } : null,
      byMethod: { ...resolvedByMethod },
      banIndex: {
        available: banMeta.available,
        records: banMeta.records,
        matched: banMeta.matched,
        error: banMeta.error,
      },
    },
    blockages,
    empty: records.length === 0,
    discovery: {
      range: resourcesInfo.discovery,
      geo: geocodeSvc ? geocodeSvc.discovery : null,
      communes: resolved.discovery,
    },
  };
}

export async function queryBusinessZone(layerKey, options) {
  const opts = { ...options, forceRefresh: false };
  if (layerKey === 'entreprises') return queryEntreprises(opts);
  if (layerKey === 'population') return queryPopulation(opts);
  if (layerKey === 'permis') return queryPermis(opts);
  throw new ZoneFluxError('Flux métier inconnu', blockage('Flux métier inconnu', {
    layer: layerKey || null,
    provider: layerKey || null,
    response: `Couches : ${Object.values(ZONE_FLUX_LAYERS).map((s) => s.key).join(', ')}`,
  }));
}

export default queryBusinessZone;
