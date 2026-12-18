/**
 * Flux WFS par zone pour les couches France (IGN et tout autre WFS).
 *
 * Le module ne connaît aucun typeName par cœur : il lit GetCapabilities,
 * choisit la couche par son titre/édition, lit DescribeFeatureType pour la
 * géométrie et les champs utiles, puis interroge GetFeature avec la bbox et
 * la pagination annoncées par le service. Aucune ligne n'est pré-téléchargée :
 * chaque réponse ne porte que les objets de la zone demandée, et le cache
 * mémoire est borné à quelques zones pendant quelques minutes.
 *
 * Une limite technique n'est jamais un publié tronqué : elle lève une erreur
 * `WfsFluxError` dont `details` porte les chiffres du blocage (objets lus,
 * nombre annoncé, demande, réponse, octets, latence, pages).
 */

export const DEFAULT_WFS_ENDPOINT = 'https://data.geopf.fr/wfs/ows';

/** Envoie le secret optionnel GEOPF_API_KEY en en-tête X-Key vers data.geopf.fr. */
export function withGeopfApiKey(fetchImpl, apiKey) {
  if (!apiKey || typeof fetchImpl !== 'function') return fetchImpl;
  const key = String(apiKey).trim();
  if (!key) return fetchImpl;
  return (url, init = {}) => {
    let host = '';
    try { host = new URL(String(url)).hostname; } catch { host = ''; }
    if (host !== 'data.geopf.fr') return fetchImpl(url, init);
    let headers;
    if (typeof Headers !== 'undefined') {
      headers = new Headers(init?.headers || {});
      if (!headers.has('X-Key')) headers.set('X-Key', key);
    } else {
      headers = { ...(init?.headers || {}) };
      if (!Object.keys(headers).some((name) => name.toLowerCase() === 'x-key')) headers['X-Key'] = key;
    }
    return fetchImpl(url, { ...init, headers });
  };
}

export const FLUX_CACHE_TTL_MS = 5 * 60 * 1000;
export const DISCOVERY_TTL_MS = 10 * 60 * 1000;
// Aucun plafond interne de lecture par défaut : ces bornes sont surchargeables
// explicitement ; une lecture complète se découpe par curseur si nécessaire.
export const FLUX_MAX_OBJECTS = Number.MAX_SAFE_INTEGER;
export const FLUX_MAX_PAGES = Number.MAX_SAFE_INTEGER;
export const FLUX_MAX_BYTES = Number.MAX_SAFE_INTEGER;
export const FLUX_MAX_CACHE_ENTRIES = 24;

/**
 * Couches fournies par défaut. Seuls des mots de titre (et jamais un typeName
 * complet) sont écrits ici : le nom réel vient toujours de GetCapabilities.
 * Pour un autre pays ou un autre service WFS, `layerId` accompagne `title`.
 */
export const FLUX_LAYERS = Object.freeze({
  waterways: Object.freeze({
    key: 'waterways',
    id: 'lignes-france-waterways',
    label: "Cours d'eau (France, IGN — flux WFS)", // i18n-ignore: libellé ATLAS en français
    family: 'river',
    unit: 'tracés',
    fallbackLayer: 'rivers',
    asLines: false,
    discovery: Object.freeze({
      allTitles: Object.freeze([/cours\s+d['’]eau/i, /BD TOPO/i]),
      excludeTitles: Object.freeze([/19e\s*siècle|état[- ]major|différentiel|\bdiff\b/i]),
    }),
  }),
  lakes: Object.freeze({
    key: 'lakes',
    id: 'lignes-france-lakes',
    label: 'Lacs (France, IGN — flux WFS)', // i18n-ignore: libellé ATLAS en français
    family: 'lake',
    unit: 'tracés',
    fallbackLayer: 'lakes',
    asLines: false,
    discovery: Object.freeze({
      allTitles: Object.freeze([/surfaces?\s+hydrographiques?/i, /BD TOPO/i]),
      excludeTitles: Object.freeze([/19e\s*siècle|état[- ]major|différentiel|\bdiff\b/i]),
    }),
  }),
  roads: Object.freeze({
    key: 'roads',
    id: 'lignes-france-roads',
    label: 'Routes (France, IGN — flux WFS)', // i18n-ignore: libellé ATLAS en français
    family: 'road',
    unit: 'tracés',
    fallbackLayer: null,
    asLines: false,
    discovery: Object.freeze({
      allTitles: Object.freeze([/tronçons?\s+de\s+route/i, /BD TOPO/i]),
      excludeTitles: Object.freeze([/19e\s*siècle|état[- ]major|différentiel|\bdiff\b/i]),
    }),
  }),
  limites: Object.freeze({
    key: 'limites',
    id: 'lignes-france-limites',
    label: 'Limites administratives — départements (France, IGN — flux WFS)', // i18n-ignore: libellé ATLAS en français
    family: 'boundary',
    unit: 'tracés',
    fallbackLayer: null,
    asLines: true,
    discovery: Object.freeze({
      allTitles: Object.freeze([
        /limites?\s+administratives?/i,
        /-\s*d[ée]partement\s*$/i,
      ]),
      excludeTitles: Object.freeze([/19e\s*siècle|état[- ]major|chef[- ]lieu/i]),
    }),
  }),
  limitesRegions: Object.freeze({
    key: 'limitesRegions',
    id: 'lignes-france-limites-regions',
    label: 'Limites administratives — régions (France, IGN — flux WFS)', // i18n-ignore: libellé ATLAS en français
    family: 'boundary',
    unit: 'tracés',
    fallbackLayer: null,
    asLines: true,
    discovery: Object.freeze({
      allTitles: Object.freeze([
        /limites?\s+administratives?/i,
        /-\s*r[ée]gion\s*$/i,
      ]),
      excludeTitles: Object.freeze([/19e\s*siècle|état[- ]major|chef[- ]lieu/i]),
    }),
  }),
  limitesEpci: Object.freeze({
    key: 'limitesEpci',
    id: 'lignes-france-limites-epci',
    label: 'Limites administratives — EPCI (France, IGN — flux WFS)', // i18n-ignore: libellé ATLAS en français
    family: 'boundary',
    unit: 'tracés',
    fallbackLayer: null,
    asLines: true,
    discovery: Object.freeze({
      allTitles: Object.freeze([
        /limites?\s+administratives?/i,
        /-\s*epci\s*$/i,
      ]),
      excludeTitles: Object.freeze([/19e\s*siècle|état[- ]major|chef[- ]lieu/i]),
    }),
  }),
  limitesCommunes: Object.freeze({
    key: 'limitesCommunes',
    id: 'lignes-france-limites-communes',
    label: 'Limites administratives — communes (France, IGN — flux WFS)', // i18n-ignore: libellé ATLAS en français
    family: 'boundary',
    unit: 'tracés',
    fallbackLayer: null,
    asLines: true,
    discovery: Object.freeze({
      allTitles: Object.freeze([
        /limites?\s+administratives?/i,
        /-\s*commune\s*$/i,
      ]),
      excludeTitles: Object.freeze([/19e\s*siècle|état[- ]major|chef[- ]lieu/i]),
    }),
  }),
});

export const WFS_LAYER_ALIASES = Object.freeze({
  limitesDepartements: 'limites',
  'limites-departements': 'limites',
  'limites-regions': 'limitesRegions',
  'limites-epci': 'limitesEpci',
  'limites-communes': 'limitesCommunes',
});

export function resolveWfsFluxLayer(layerId) {
  const key = WFS_LAYER_ALIASES[layerId] || layerId;
  return FLUX_LAYERS[key] || null;
}

/** Hôtes WFS publics déjà relayés par le Worker du site, plus l'IGN. */
export const WFS_ALLOWED_HOSTS = Object.freeze(new Set([
  'data.geopf.fr',
  'ogc.geo-ide.developpement-durable.gouv.fr',
  'datacarto.open-datara.fr',
  'atom.geo-ide.developpement-durable.gouv.fr',
  'data.grandlyon.com',
  'ministere-culture.s3.sbg.io.cloud.ovh.net',
  'api.oura3.cityway.fr',
  'www.pigma.org',
  'tsi.grandest2.cityway.fr',
  'mobi-iti-pdl.okina.fr',
  'www.korrigo.bzh',
  'fr.ftp.opendatasoft.com',
  'static.data.gouv.fr',
  'eu.ftp.opendatasoft.com',
  'www.vigicrues.gouv.fr',
  'france-chaleur-urbaine.beta.gouv.fr',
]));

/** Une erreur de flux WFS, toujours accompagnée de son blocage chiffré. */
export class WfsFluxError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = 'WfsFluxError';
    this.details = details;
    this.blocked = details;
  }
}

const encodeXml = (text) => String(text ?? '');

function decodeXml(value) {
  return decodeXmlText(encodeXml(value));
}

function decodeXmlText(text) {
  return String(text ?? '').replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (match, entity) => {
    const low = entity.toLowerCase();
    if (low === 'amp') return '&';
    if (low === 'lt') return '<';
    if (low === 'gt') return '>';
    if (low === 'quot') return '"';
    if (low === 'apos') return "'";
    if (low.startsWith('#x')) return String.fromCodePoint(parseInt(low.slice(2), 16));
    if (low.startsWith('#')) return String.fromCodePoint(Number(low.slice(1)));
    return match;
  });
}

function tagText(block, names) {
  for (const name of names) {
    const re = new RegExp(
      `<(?:[A-Za-z0-9_-]+:)?${name}\\b[^>]*>([\\s\\S]*?)<\\/(?:[A-Za-z0-9_-]+:)?${name}>`,
      'i',
    );
    const match = re.exec(block);
    if (match) return decodeXml(match[1].replace(/<[^>]+>/g, '').trim());
  }
  return null;
}

function allTagText(block, name) {
  const re = new RegExp(
    `<(?:[A-Za-z0-9_-]+:)?${name}\\b[^>]*>([\\s\\S]*?)<\\/(?:[A-Za-z0-9_-]+:)?${name}>`,
    'gi',
  );
  const out = [];
  for (const match of block.matchAll(re)) {
    const value = decodeXml(match[1].replace(/<[^>]+>/g, '').trim());
    if (value) out.push(value);
  }
  return out;
}

function attrsOf(tag) {
  const out = {};
  for (const match of String(tag || '').matchAll(/([A-Za-z_:][-A-Za-z0-9_:.]*)\s*=\s*"([^"]*)"/g)) {
    out[match[1].toLowerCase()] = decodeXml(match[2]);
  }
  return out;
}

function extractEditionDate(text) {
  const match = /(\d{4})-(\d{2})-(\d{2})/.exec(String(text || ''));
  if (!match) return 0;
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

/** Lit le XML GetCapabilities sans dépendre d'un parseur DOM. */
export function parseCapabilities(xml, { endpoint = DEFAULT_WFS_ENDPOINT } = {}) {
  if (typeof xml !== 'string' || !/<(?:[A-Za-z0-9_-]+:)?WFS_Capabilities\b/i.test(xml)) {
    throw new WfsFluxError('Réponse GetCapabilities WFS illisible', blockage('Réponse GetCapabilities WFS illisible', {
      request: capabilitiesUrl(endpoint),
      response: String(xml || '').slice(0, 300),
      bytes: new TextEncoder().encode(String(xml || '')).byteLength,
    }));
  }
  const root = /<(?:[A-Za-z0-9_-]+:)?WFS_Capabilities\b[^>]*>/i.exec(xml)?.[0] || '';
  const version = /\bversion="([^"]+)"/i.exec(root)?.[1] || null;

  const featureTypes = [];
  const featureRe = /<(?:[A-Za-z0-9_-]+:)?FeatureType\b[^>]*>[\s\S]*?<\/(?:[A-Za-z0-9_-]+:)?FeatureType>/gi;
  for (const match of xml.matchAll(featureRe)) {
    const block = match[0];
    const name = tagText(block, ['Name']);
    if (!name) continue;
    const title = tagText(block, ['Title']) || '';
    const abstract = tagText(block, ['Abstract']) || '';
    const keywords = allTagText(block, 'Keyword');
    const defaultCrs = tagText(block, ['DefaultCRS', 'DefaultSRS']) || '';
    const crs = [...new Set([
      defaultCrs,
      ...allTagText(block, ['OtherCRS', 'OtherSRS']),
    ].filter(Boolean))];
    const lower = tagText(block, ['LowerCorner']);
    const upper = tagText(block, ['UpperCorner']);
    const bbox = lower && upper
      ? [lower, upper].map((pair) => pair.split(/\s+/).map(Number)).flat()
      : null;
    featureTypes.push({ name, title, abstract, keywords, defaultCrs, crs, bbox });
  }

  const opRe = /<(?:[A-Za-z0-9_-]+:)?Operation\b[^>]*\bname="GetFeature"[^>]*>[\s\S]*?<\/(?:[A-Za-z0-9_-]+:)?Operation>/i;
  const opBlock = opRe.exec(xml)?.[0] || '';
  const getBlock = /<(?:[A-Za-z0-9_-]+:)?Get\b[^>]*>/i.exec(opBlock)?.[0] || '';
  const getHref = /\bxlink:href="([^"]+)"/i.exec(getBlock)?.[1]
    || /\bhref="([^"]+)"/i.exec(getBlock)?.[1]
    || null;
  const outputParam = /<(?:[A-Za-z0-9_-]+:)?Parameter\b[^>]*\bname="outputFormat"[^>]*>[\s\S]*?<\/(?:[A-Za-z0-9_-]+:)?Parameter>/i.exec(opBlock)?.[0] || '';
  const outputFormats = allTagText(outputParam, 'Value');
  const countConstraint = /<(?:[A-Za-z0-9_-]+:)?Constraint\b[^>]*\bname="CountDefault"[^>]*>[\s\S]*?<\/(?:[A-Za-z0-9_-]+:)?Constraint>/i.exec(opBlock)?.[0]
    || /<(?:[A-Za-z0-9_-]+:)?Constraint\b[^>]*\bname="CountDefault"[^>]*\/>/i.exec(opBlock)?.[0]
    || '';
  const countText = tagText(countConstraint, ['DefaultValue']);
  const countDefault = countText != null && Number.isFinite(Number(countText)) ? Number(countText) : null;

  let getFeatureUrl = endpoint;
  if (getHref) {
    try {
      getFeatureUrl = new URL(getHref, endpoint).href;
    } catch {
      getFeatureUrl = endpoint;
    }
  }
  return {
    version,
    getFeatureUrl,
    outputFormats,
    countDefault,
    featureTypes,
    capabilitiesUrl: capabilitiesUrl(endpoint),
  };
}

/** Lit DescribeFeatureType : propriété géométrique, type et champs. */
export function parseDescribeFeatureType(xml) {
  if (typeof xml !== 'string' || !/<(?:[A-Za-z0-9_-]+:)?schema\b|<\w+:schema\b/i.test(xml)) {
    throw new WfsFluxError('DescribeFeatureType illisible', blockage('DescribeFeatureType illisible', {
      response: String(xml || '').slice(0, 300),
      bytes: new TextEncoder().encode(String(xml || '')).byteLength,
    }));
  }
  const propertyNames = [];
  let geometryProperty = null;
  let geometryType = null;
  for (const match of xml.matchAll(/<(?:[A-Za-z0-9_-]+:)?element\b[^>]*>/gi)) {
    const attrs = attrsOf(match[0]);
    const name = attrs.name;
    const type = attrs.type || '';
    if (!name) continue;
    if (attrs.substitutiongroup) continue;
    if (type.startsWith('gml:') || /PropertyType$/.test(type)) {
      if (!geometryProperty) {
        geometryProperty = name;
        geometryType = type;
      }
      continue;
    }
    if (!type) continue;
    if (name !== 'geometrie' && propertyNames.includes(name)) continue;
    propertyNames.push(name);
  }
  if (!geometryProperty) {
    for (const match of xml.matchAll(/<(?:[A-Za-z0-9_-]+:)?element\b[^>]*>/gi)) {
      const attrs = attrsOf(match[0]);
      if (/^(geometrie|geometry|geom|the_geom)$/i.test(attrs.name || '') && attrs.type) {
        geometryProperty = attrs.name;
        geometryType = attrs.type;
        break;
      }
    }
  }
  let geometryKind = 'unknown';
  if (/point/i.test(geometryType || '')) geometryKind = 'point';
  else if (/curve|linestring|multiline/i.test(geometryType || '')) geometryKind = 'line';
  else if (/surface|polygon|multisurface/i.test(geometryType || '')) geometryKind = 'surface';
  return { geometryProperty, geometryType, geometryKind, properties: propertyNames };
}

function capabilitiesUrl(endpoint) {
  const url = new URL(endpoint);
  url.searchParams.set('service', 'WFS');
  url.searchParams.set('request', 'GetCapabilities');
  return url.href;
}

function describeUrl(endpoint, typeName, version) {
  const url = new URL(endpoint);
  url.searchParams.set('service', 'WFS');
  if (version) url.searchParams.set('version', version);
  url.searchParams.set('request', 'DescribeFeatureType');
  url.searchParams.set('typeNames', typeName);
  return url.href;
}

function hitsUrl(service) {
  const url = new URL(service.getFeatureUrl);
  url.searchParams.set('service', 'WFS');
  if (service.version) url.searchParams.set('version', service.version);
  url.searchParams.set('request', 'GetFeature');
  url.searchParams.set('typeNames', service.typeName);
  url.searchParams.set('resultType', 'hits');
  return url.href;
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
    typeName: fields.typeName ?? null,
    ...(fields.saturated ? { saturated: true } : {}),
    ...(fields.transitoire ? { transitoire: true } : {}),
    ...(fields.type ? { type: fields.type } : {}),
    ...(fields.code ? { code: fields.code } : {}),
    ...(fields.retryAfterSeconds != null ? { retryAfterSeconds: fields.retryAfterSeconds } : {}),
    ...(fields.resumeIndex != null ? { resumeIndex: fields.resumeIndex } : {}),
    ...(fields.curseur ? { curseur: fields.curseur } : {}),
    at: fields.at ?? null,
  };
}

export function estStatutWfsTransitoire(status) {
  if (status == null || status === '') return true;
  const value = Number(status);
  if (!Number.isFinite(value)) return true;
  return [408, 425, 500, 502, 503, 504, 520, 522, 523, 524, 529].includes(value);
}

const nowMs = (clock) => {
  if (typeof clock === 'function') return Number(clock());
  return Date.now();
};

const plusSignal = (timeoutMs) => {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function')
    return AbortSignal.timeout(timeoutMs);
  return undefined;
};

function byteLength(text) {
  return new TextEncoder().encode(String(text ?? '')).byteLength;
}

async function readTextResponse(url, fetchImpl, clock, timeoutMs = 30000) {
  const started = nowMs(clock);
  try {
    const response = await fetchImpl(url, {
      headers: {
        Accept: 'application/json, application/xml, text/xml, */*',
        'User-Agent': 'Sextant-ATLAS/1.0 (WFS par zone)',
      },
      signal: plusSignal(timeoutMs),
    });
    let text = '';
    if (typeof response?.text === 'function') text = await response.text();
    else if (typeof response?.json === 'function') text = JSON.stringify(await response.json());
    const latencyMs = Math.max(0, Math.round(nowMs(clock) - started));
    return {
      response,
      ok: Boolean(response?.ok),
      status: Number.isFinite(Number(response?.status)) ? Number(response.status) : null,
      text: String(text ?? ''),
      bytes: byteLength(text),
      latencyMs,
    };
  } catch (error) {
    const latencyMs = Math.max(0, Math.round(nowMs(clock) - started));
    throw new WfsFluxError('Requête WFS échouée', blockage('Requête WFS échouée', {
      request: url,
      responseStatus: null,
      response: String(error?.message || error),
      bytes: 0,
      latencyMs,
      transitoire: true,
      type: 'transitoire',
      code: 'SOURCE_TRANSITOIRE',
    }));
  }
}

/** Cache court des capabilities et des schémas, par endpoint. */
const CAPABILITIES_CACHE = new Map();
const DISCOVERY_CACHE = new Map();
const ZONE_CACHE = new Map();

export function resetWfsFluxCaches() {
  CAPABILITIES_CACHE.clear();
  DISCOVERY_CACHE.clear();
  ZONE_CACHE.clear();
}

function cacheGet(map, key, clock) {
  const entry = map.get(key);
  if (!entry) return null;
  if (nowMs(clock) >= entry.expiresAt) {
    map.delete(key);
    return null;
  }
  // LRU simple : une lecture remet l'entrée en tête.
  map.delete(key);
  map.set(key, entry);
  return entry.value;
}

function cacheSet(map, key, value, ttlMs, maxEntries, clock) {
  map.delete(key);
  map.set(key, { value, expiresAt: nowMs(clock) + ttlMs });
  while (map.size > maxEntries) map.delete(map.keys().next().value);
}

async function readCapabilities(endpoint, { fetchImpl, clock }) {
  const key = String(endpoint);
  const cached = cacheGet(CAPABILITIES_CACHE, key, clock);
  if (cached) return cached;
  const url = capabilitiesUrl(endpoint);
  const res = await readTextResponse(url, fetchImpl, clock, 30000);
  if (!res.ok) {
    throw new WfsFluxError('GetCapabilities WFS en échec', blockage('GetCapabilities WFS en échec', {
      request: url,
      responseStatus: res.status,
      response: res.text.slice(0, 300),
      bytes: res.bytes,
      latencyMs: res.latencyMs,
    }));
  }
  let parsed;
  try {
    parsed = parseCapabilities(res.text, { endpoint });
  } catch (error) {
    if (error instanceof WfsFluxError) {
      error.details = {
        ...error.details,
        request: url,
        responseStatus: res.status,
        bytes: res.bytes,
        latencyMs: res.latencyMs,
      };
    }
    throw error;
  }
  const value = {
    ...parsed,
    endpoint,
    requestUrl: url,
    status: res.status,
    bytes: res.bytes,
    latencyMs: res.latencyMs,
    fetchedAtMs: nowMs(clock),
  };
  cacheSet(CAPABILITIES_CACHE, key, value, DISCOVERY_TTL_MS, 8, clock);
  return value;
}

function escapeRegExp(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function layerSpec(layerId, title) {
  const known = layerId ? resolveWfsFluxLayer(layerId) : null;
  if (known) return known;
  if (title) {
    const key = String(layerId || 'custom').replace(/[^a-z0-9_-]/gi, '_');
    return Object.freeze({
      key,
      id: `lignes-flux-${key}`,
      label: String(title),
      family: 'route',
      unit: 'tracés',
      fallbackLayer: null,
      asLines: false,
      discovery: Object.freeze({
        anyTitles: Object.freeze([new RegExp(escapeRegExp(String(title)), 'i')]),
        excludeTitles: Object.freeze([]),
      }),
    });
  }
  throw new WfsFluxError('Couche WFS inconnue', blockage('Couche WFS inconnue : précisez layer ou title', {
    layer: layerId || null,
  }));
}

/** Choisit un FeatureType par titre et édition, jamais par typeName écrit. */
export function selectFeatureType(capabilities, spec) {
  const rules = spec?.discovery || spec || {};
  const scored = [];
  for (const ft of capabilities?.featureTypes || []) {
    const text = ft.title || ft.name || '';
    if (rules.allTitles && !rules.allTitles.every((re) => re.test(text))) continue;
    if (rules.anyTitles && !rules.anyTitles.some((re) => re.test(text))) continue;
    if (rules.excludeTitles?.some((re) => re.test(`${ft.title} ${ft.abstract} ${ft.name}`))) continue;
    let score = extractEditionDate(ft.abstract) || extractEditionDate(ft.title) || 0;
    if (/\bLATEST\b/i.test(ft.name)) score += 10_000_000_000_000;
    if (/mises?\s+[aà]\s+jour\s+en\s+continu/i.test(ft.title)) score += 1_000_000_000_000;
    scored.push({ ft, score });
  }
  scored.sort((a, b) => b.score - a.score || String(a.ft.name).localeCompare(String(b.ft.name)));
  return scored[0]?.ft || null;
}

function chooseCrs(ft) {
  const list = [ft.defaultCrs, ...(ft.crs || [])].filter(Boolean);
  return list.find((crs) => /EPSG(?::|::)+4326\b|CRS:?84/i.test(crs))
    || ft.defaultCrs
    || list[0]
    || '';
}

function bboxCrsFor(crs) {
  const text = String(crs || '');
  const epsg = /EPSG(?::|::|%3A)+(\d+)/i.exec(text);
  if (epsg) return `EPSG:${epsg[1]}`;
  if (/CRS:?84/i.test(text)) return 'CRS:84';
  return text;
}

function chooseOutputFormat(formats) {
  const list = Array.isArray(formats) ? formats : [];
  return list.find((fmt) => /^application\/json$/i.test(fmt))
    || list.find((fmt) => /json/i.test(fmt))
    || null;
}

function pickPropertyNames(schema) {
  if (!schema?.geometryProperty) return null;
  const preferred = [];
  const seen = new Set();
  const add = (name) => {
    if (!name || seen.has(name) || name === schema.geometryProperty) return;
    seen.add(name);
    preferred.push(name);
  };
  const pattern = /^(cleabs|id|gid|code_insee|code_insee_de_la_region|code_siren|code_hydrographique|code_du_pays|nom|nom_officiel|nom_officiel_en_majuscules|toponyme|nom_collaboratif.*|cpx_toponyme.*|nature|nature_detaillee|importance|type|statut|classe|nom_voie_ban.*|insee_commune.*)$/i;
  for (const name of schema.properties || []) {
    if (pattern.test(name)) add(name);
    if (preferred.length >= 12) break;
  }
  if (!preferred.length) {
    for (const name of schema.properties || []) {
      add(name);
      if (preferred.length >= 3) break;
    }
  }
  if (!seen.has(schema.geometryProperty)) preferred.push(schema.geometryProperty);
  return preferred.join(',');
}

async function discoverLayer({ layerId, endpoint, title, fetchImpl, clock, includeHits = true }) {
  const spec = layerSpec(layerId, title);
  const cacheKey = `${endpoint}|${spec.key}|${spec.discovery.anyTitles?.[0]?.source || ''}|${includeHits ? 'full' : 'flux'}`;
  const cached = cacheGet(DISCOVERY_CACHE, cacheKey, clock);
  if (cached) return cached;

  const capabilities = await readCapabilities(endpoint, { fetchImpl, clock });
  const ft = selectFeatureType(capabilities, spec);
  if (!ft) {
    throw new WfsFluxError('Couche introuvable dans GetCapabilities', blockage('Couche introuvable dans GetCapabilities', {
      request: capabilities.requestUrl,
      responseStatus: capabilities.status,
      response: `GetCapabilities (${capabilities.featureTypes.length} couches) ne contient aucun titre correspondant à ${spec.label}`,
      bytes: capabilities.bytes,
      latencyMs: capabilities.latencyMs,
      layer: spec.key,
    }));
  }
  const crs = chooseCrs(ft);
  if (!crs) {
    throw new WfsFluxError('CRS introuvable dans GetCapabilities', blockage('CRS introuvable dans GetCapabilities', {
      request: capabilities.requestUrl,
      responseStatus: capabilities.status,
      response: `FeatureType ${ft.name} sans CRS`,
      bytes: capabilities.bytes,
      latencyMs: capabilities.latencyMs,
      layer: spec.key,
      typeName: ft.name,
    }));
  }
  const outputFormat = chooseOutputFormat(capabilities.outputFormats);
  if (!outputFormat) {
    throw new WfsFluxError('Format JSON absent de GetCapabilities', blockage('Format JSON absent de GetCapabilities', {
      request: capabilities.requestUrl,
      responseStatus: capabilities.status,
      response: `Formats proposés : ${capabilities.outputFormats.join(', ')}`,
      bytes: capabilities.bytes,
      latencyMs: capabilities.latencyMs,
      layer: spec.key,
      typeName: ft.name,
    }));
  }

  let schema = null;
  let schemaMeasure = null;
  const schemaRequest = describeUrl(endpoint, ft.name, capabilities.version);
  try {
    const schemaRes = await readTextResponse(schemaRequest, fetchImpl, clock, 20000);
    schemaMeasure = {
      request: schemaRequest,
      status: schemaRes.status,
      bytes: schemaRes.bytes,
      latencyMs: schemaRes.latencyMs,
    };
    if (schemaRes.ok) {
      try {
        schema = parseDescribeFeatureType(schemaRes.text);
      } catch {
        schema = null;
      }
    }
  } catch (error) {
    schemaMeasure = {
      request: schemaRequest,
      status: null,
      bytes: 0,
      latencyMs: error?.details?.latencyMs ?? 0,
      error: String(error?.message || error),
    };
  }

  let totalCount = null;
  let hitsMeasure = null;
  // Le flux paginé lit numberMatched dans la première page GetFeature :
  // inutile de consommer une sous-requête `resultType=hits` (budget Worker).
  if (includeHits) {
    const totalRequest = hitsUrl({
      ...ft,
      getFeatureUrl: capabilities.getFeatureUrl,
      version: capabilities.version,
      typeName: ft.name,
    });
    try {
      const hitsRes = await readTextResponse(totalRequest, fetchImpl, clock, 20000);
      hitsMeasure = {
        request: totalRequest,
        status: hitsRes.status,
        bytes: hitsRes.bytes,
        latencyMs: hitsRes.latencyMs,
      };
      if (hitsRes.ok) {
        const match = /numberMatched="(\d+)"/i.exec(hitsRes.text);
        if (match) totalCount = Number(match[1]);
      }
    } catch (error) {
      hitsMeasure = {
        request: totalRequest,
        status: null,
        bytes: 0,
        latencyMs: error?.details?.latencyMs ?? 0,
        error: String(error?.message || error),
      };
    }
  }

  const value = {
    key: spec.key,
    layerId: spec.id,
    label: spec.label,
    family: spec.family,
    unit: spec.unit,
    fallbackLayer: spec.fallbackLayer,
    asLines: Boolean(spec.asLines),
    endpoint,
    getFeatureUrl: capabilities.getFeatureUrl,
    version: capabilities.version,
    typeName: ft.name,
    title: ft.title,
    abstract: ft.abstract,
    crs,
    bboxCrs: bboxCrsFor(crs),
    outputFormat,
    countDefault: capabilities.countDefault,
    geometryProperty: schema?.geometryProperty || null,
    geometryType: schema?.geometryType || null,
    geometryKind: schema?.geometryKind || 'unknown',
    propertyName: pickPropertyNames(schema),
    totalCount,
    capabilities: {
      request: capabilities.requestUrl,
      status: capabilities.status,
      bytes: capabilities.bytes,
      latencyMs: capabilities.latencyMs,
      fetchedAt: new Date(capabilities.fetchedAtMs).toISOString(),
      featureTypes: capabilities.featureTypes.length,
    },
    schema: schemaMeasure,
    hits: hitsMeasure,
  };
  cacheSet(DISCOVERY_CACHE, cacheKey, value, DISCOVERY_TTL_MS, 32, clock);
  return value;
}

export function parseBbox(value) {
  const parts = Array.isArray(value)
    ? value.map(Number)
    : String(value ?? '').split(',').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return null;
  let [west, south, east, north] = parts;
  if (west < -180 || east > 180 || south < -90 || north > 90) return null;
  if (west >= east || south >= north) return null;
  return [west, south, east, north];
}

export function buildFeatureUrl(service, { bbox, startIndex = 0, count } = {}) {
  const url = new URL(service.getFeatureUrl);
  url.searchParams.set('service', 'WFS');
  if (service.version) url.searchParams.set('version', service.version);
  url.searchParams.set('request', 'GetFeature');
  url.searchParams.set('typeNames', service.typeName);
  url.searchParams.set('srsName', service.crs);
  url.searchParams.set('outputFormat', service.outputFormat);
  if (service.propertyName) url.searchParams.set('propertyName', service.propertyName);
  url.searchParams.set('bbox', `${bbox[0]},${bbox[1]},${bbox[2]},${bbox[3]},${service.bboxCrs}`);
  const pageCount = count ?? service.countDefault;
  if (pageCount != null) url.searchParams.set('count', String(pageCount));
  url.searchParams.set('startIndex', String(startIndex));
  return url.href;
}

function roundCoord(n) {
  return Math.round(n * 1e6) / 1e6;
}

function closeRing(ring) {
  if (!Array.isArray(ring) || ring.length < 2) return ring;
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (first[0] === last[0] && first[1] === last[1]) return ring;
  return [...ring, [first[0], first[1]]];
}

function geometryToParts(geometry, service, { reuse = false } = {}) {
  if (!geometry || typeof geometry !== 'object') return { parts: [], geometryKind: 'none' };
  const type = String(geometry.type || '');
  const coords = geometry.coordinates;
  const isPolygon = /^(Multi)?Polygon$/i.test(type);
  const isLine = /^(Multi)?LineString$/i.test(type);
  if (!isPolygon && !isLine && !/^MultiCurve$/i.test(type)) {
    throw new Error(`Géométrie ${type || 'inconnue'} non linéaire ou surfacique`);
  }
  let rings = [];
  if (type === 'LineString') rings = [coords];
  else if (type === 'MultiLineString' || type === 'MultiCurve') rings = Array.isArray(coords) ? coords : [];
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
      part.push(reuse && point.length === 2 && typeof point[0] === 'number' && typeof point[1] === 'number' ? point : [lon, lat]);
    }
    if (!part.length) continue;
    const asPolygon = isPolygon && !service.asLines;
    parts.push(asPolygon ? closeRing(part) : part);
  }
  return {
    parts,
    geometryKind: isPolygon ? (service.asLines ? 'line' : 'surface') : 'line',
  };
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

function titleOf(props, fallback) {
  const ordered = ['nom_officiel', 'toponyme', 'nom_collaboratif_gauche', 'nom_collaboratif_droite', 'nom_voie_ban_gauche', 'nom', 'libelle'];
  for (const key of ordered) {
    const value = props?.[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  for (const [key, value] of Object.entries(props || {})) {
    if (/^(cpx_toponyme|nom_|libelle)/i.test(key) && typeof value === 'string' && value.trim()) return value.trim();
  }
  for (const value of Object.values(props || {})) {
    if (typeof value === 'string' && value.trim()) return value.trim().slice(0, 160);
  }
  return fallback;
}

function compactProperties(props) {
  const out = {};
  for (const [key, value] of Object.entries(props || {})) {
    if (value == null) continue;
    if (['string', 'number', 'boolean'].includes(typeof value)) out[key] = value;
  }
  return out;
}

/** Convertit un Feature GeoJSON en tracé complet, sans retirer un sommet. */
export function featureToRecord(row, service, { index = 0, reuse = false } = {}) {
  const feature = row || {};
  const props = compactProperties(feature.properties || {});
  const id = String(feature.id || props.cleabs || props.code_insee || `${service.typeName}:${index}`);
  const title = titleOf(props, id);
  const record = {
    id,
    title,
    kind: service.family,
    source: service.sourceName || 'IGN — WFS',
    sourceUrl: service.endpoint,
    geometry: service.asLines || service.geometryKind !== 'surface' ? 'line' : 'polygon',
    parts: [],
    vertices: 0,
    lengthKm: 0,
    bounds: null,
    derived: false,
    properties: props,
  };
  if (!feature.geometry) {
    return { ...record, unplaced: true };
  }
  let converted;
  try {
    converted = geometryToParts(feature.geometry, service, { reuse });
  } catch (error) {
    throw new Error(`Géométrie invalide pour ${id} : ${error.message}`);
  }
  if (converted.geometryKind === 'surface' && !service.asLines) record.geometry = 'polygon';
  record.parts = converted.parts;
  let vertices = 0;
  let lengthKm = 0;
  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;
  for (const part of converted.parts) {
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
  record.vertices = vertices;
  record.lengthKm = Math.round(lengthKm * 1000) / 1000;
  record.bounds = vertices
    ? [roundCoord(minLon), roundCoord(minLat), roundCoord(maxLon), roundCoord(maxLat)]
    : null;
  return record;
}

export function zoneCacheKey(layerKey, endpoint, bbox, zoom) {
  const box = bbox.map((n) => Number(n).toFixed(4)).join(',');
  const z = Number(zoom).toFixed(2);
  return `${layerKey}|${endpoint}|${box}|z${z}`;
}

/** Filtre le repli local existant sur la zone visible, sans couper ses lignes. */
export function filterRecordsToBbox(records, bbox) {
  if (!Array.isArray(records)) return [];
  const [west, south, east, north] = bbox;
  const overlaps = (record) => {
    let bounds = record?.bounds;
    if (!Array.isArray(bounds) || bounds.length !== 4) {
      let minLon = Infinity;
      let minLat = Infinity;
      let maxLon = -Infinity;
      let maxLat = -Infinity;
      for (const part of record?.parts || []) {
        for (const point of part || []) {
          if (!Array.isArray(point)) continue;
          const lon = Number(point[0]);
          const lat = Number(point[1]);
          if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
          if (lon < minLon) minLon = lon;
          if (lon > maxLon) maxLon = lon;
          if (lat < minLat) minLat = lat;
          if (lat > maxLat) maxLat = lat;
        }
      }
      if (!Number.isFinite(minLon)) return false;
      bounds = [minLon, minLat, maxLon, maxLat];
    }
    return bounds[2] >= west && bounds[0] <= east && bounds[3] >= south && bounds[1] <= north;
  };
  return records.filter(overlaps);
}

/**
 * Interroge une couche WFS pour une seule zone visible, page par page.
 * Retourne les tracés complets et les mesures ; lève WfsFluxError chiffrée
 * au moindre échec, plafond explicite ou pagination incomplète.
 */
export async function queryZone({
  layerId = 'roads',
  title = null,
  endpoint = DEFAULT_WFS_ENDPOINT,
  bbox,
  zoom = 1,
  fetchImpl = (...args) => fetch(...args),
  clock = () => Date.now(),
  cache = ZONE_CACHE,
  cacheTtlMs = FLUX_CACHE_TTL_MS,
  maxObjects = FLUX_MAX_OBJECTS,
  maxPages = FLUX_MAX_PAGES,
  maxBytes = FLUX_MAX_BYTES,
  forceRefresh = false,
  startIndex = 0,
  slicePages = null,
} = {}) {
  const zone = parseBbox(bbox);
  if (!zone) {
    throw new WfsFluxError('bbox invalide', blockage('bbox invalide : quatre nombres [w,s,e,n] attendus', {
      layer: layerId || null,
    }));
  }
  const zoomValue = Number(zoom);
  const safeZoom = Number.isFinite(zoomValue) && zoomValue > 0 ? zoomValue : 1;
  const startedAt = typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : 0;
  const service = await discoverLayer({ layerId, title, endpoint, fetchImpl, clock });
  service.sourceName = `IGN WFS — ${service.title || service.typeName}`;
  const cacheKey = zoneCacheKey(service.key, endpoint, zone, safeZoom);
  const sliceLimit = Number.isFinite(Number(slicePages)) && Number(slicePages) > 0
    ? Math.trunc(Number(slicePages))
    : null;
  const chunked = sliceLimit != null;
  const chunkStart = chunked ? Math.max(0, Math.trunc(Number(startIndex) || 0)) : 0;
  if (!chunked && !forceRefresh && cache) {
    const cached = cacheGet(cache, cacheKey, clock);
    if (cached) {
      const hitLatency = typeof performance !== 'undefined' && typeof performance.now === 'function'
        ? Math.max(0, Math.round(performance.now() - startedAt))
        : 0;
      return {
        ...cached,
        cached: true,
        latencyMs: hitLatency,
        sourceLatencyMs: cached.latencyMs,
        cacheAgeMs: Math.max(0, nowMs(clock) - cached.fetchedAtMs),
      };
    }
  }

  let firstRequest = null;
  let lastRequest = null;
  let lastStatus = null;
  let lastResponseText = '';
  let totalBytes = 0;
  let totalLatency = 0;
  let pages = 0;
  let rowsRead = 0;
  let matched = null;
  let pageCursor = chunkStart;
  let chunkPages = 0;
  const records = [];
  const pageLimit = Math.max(1, Number(maxPages) || FLUX_MAX_PAGES);
  const objectLimit = Math.max(1, Number(maxObjects) || FLUX_MAX_OBJECTS);
  const byteLimit = Math.max(1, Number(maxBytes) || FLUX_MAX_BYTES);

  for (;;) {
    if (chunked && chunkPages >= sliceLimit) break;
    pages += 1;
    if (chunked) chunkPages += 1;
    if (pages > pageLimit) {
      throw new WfsFluxError('Plafond technique de pages WFS atteint', blockage('Plafond technique de pages WFS atteint', {
        request: lastRequest,
        responseStatus: lastStatus,
        response: lastResponseText.slice(0, 300),
        objectsRead: rowsRead,
        matched,
        pages: pages - 1,
        bytes: totalBytes,
        latencyMs: Math.round(totalLatency),
        limit: { maxPages: pageLimit },
        layer: service.key,
        typeName: service.typeName,
      }));
    }
    const request = buildFeatureUrl(service, { bbox: zone, startIndex: pageCursor });
    if (!firstRequest) firstRequest = request;
    lastRequest = request;
    const started = nowMs(clock);
    let response = null;
    let text = '';
    let pageLatency = 0;
    try {
      response = await fetchImpl(request, {
        headers: {
          Accept: 'application/geo+json, application/json',
          'User-Agent': 'Sextant-ATLAS/1.0 (WFS par zone)',
        },
        signal: plusSignal(30000),
      });
      if (typeof response?.text === 'function') text = await response.text();
      else if (typeof response?.json === 'function') text = JSON.stringify(await response.json());
      pageLatency = Math.max(0, Math.round(nowMs(clock) - started));
    } catch (error) {
      pageLatency = Math.max(0, Math.round(nowMs(clock) - started));
      totalLatency += pageLatency;
      throw new WfsFluxError('Requête GetFeature WFS échouée', blockage('Requête GetFeature WFS échouée', {
        request,
        responseStatus: null,
        response: String(error?.message || error),
        objectsRead: rowsRead,
        matched,
        pages,
        bytes: totalBytes,
        latencyMs: Math.round(totalLatency),
        layer: service.key,
        typeName: service.typeName,
      }));
    }
    totalLatency += pageLatency;
    const pageBytes = byteLength(text);
    totalBytes += pageBytes;
    lastStatus = Number.isFinite(Number(response?.status)) ? Number(response.status) : null;
    lastResponseText = String(text || '');
    if (totalBytes > byteLimit) {
      throw new WfsFluxError('Plafond technique d’octets WFS atteint', blockage('Plafond technique d’octets WFS atteint', {
        request,
        responseStatus: lastStatus,
        response: lastResponseText.slice(0, 300),
        objectsRead: rowsRead,
        matched,
        pages,
        bytes: totalBytes,
        latencyMs: Math.round(totalLatency),
        limit: { maxBytes: byteLimit },
        layer: service.key,
        typeName: service.typeName,
      }));
    }
    if (!response?.ok) {
      throw new WfsFluxError('GetFeature WFS en échec', blockage('GetFeature WFS en échec', {
        request,
        responseStatus: lastStatus,
        response: lastResponseText.slice(0, 300),
        objectsRead: rowsRead,
        matched,
        pages,
        bytes: totalBytes,
        latencyMs: Math.round(totalLatency),
        layer: service.key,
        typeName: service.typeName,
      }));
    }
    let body;
    try {
      body = JSON.parse(lastResponseText);
    } catch {
      throw new WfsFluxError('Réponse GetFeature non JSON', blockage('Réponse GetFeature non JSON', {
        request,
        responseStatus: lastStatus,
        response: lastResponseText.slice(0, 300),
        objectsRead: rowsRead,
        matched,
        pages,
        bytes: totalBytes,
        latencyMs: Math.round(totalLatency),
        layer: service.key,
        typeName: service.typeName,
      }));
    }
    if (!Array.isArray(body?.features)) {
      throw new WfsFluxError('Réponse GetFeature sans features', blockage('Réponse GetFeature sans features', {
        request,
        responseStatus: lastStatus,
        response: lastResponseText.slice(0, 300),
        objectsRead: rowsRead,
        matched,
        pages,
        bytes: totalBytes,
        latencyMs: Math.round(totalLatency),
        layer: service.key,
        typeName: service.typeName,
      }));
    }
    const pageMatched = Number(body.numberMatched);
    if (matched === null && Number.isFinite(pageMatched)) matched = pageMatched;
    const rows = body.features;
    const nextRowsRead = rowsRead + rows.length;
    if ((matched !== null && matched > objectLimit) || nextRowsRead > objectLimit) {
      throw new WfsFluxError('Plafond technique d’objets WFS atteint', blockage('Plafond technique d’objets WFS atteint', {
        request,
        responseStatus: lastStatus,
        response: lastResponseText.slice(0, 300),
        objectsRead: nextRowsRead,
        matched,
        pages,
        bytes: totalBytes,
        latencyMs: Math.round(totalLatency),
        limit: { maxObjects: objectLimit },
        layer: service.key,
        typeName: service.typeName,
      }));
    }
    for (let i = 0; i < rows.length; i += 1) {
      try {
        records.push(featureToRecord(rows[i], service, { index: pageCursor + i }));
      } catch (error) {
        throw new WfsFluxError('Géométrie WFS invalide', blockage(String(error?.message || error), {
          request,
          responseStatus: lastStatus,
          response: JSON.stringify(rows[i]?.geometry || null).slice(0, 300),
          objectsRead: nextRowsRead,
          matched,
          pages,
          bytes: totalBytes,
          latencyMs: Math.round(totalLatency),
          layer: service.key,
          typeName: service.typeName,
        }));
      }
    }
    rowsRead = nextRowsRead;
    if (rows.length === 0) {
      if (matched !== null && chunkStart + rowsRead < matched) {
        throw new WfsFluxError('Pagination WFS incomplète', blockage('Pagination WFS incomplète : page vide avant le nombre annoncé', {
          request,
          responseStatus: lastStatus,
          response: `numberMatched=${matched} · objets lus=${rowsRead}`,
          objectsRead: rowsRead,
          matched,
          pages,
          bytes: totalBytes,
          latencyMs: Math.round(totalLatency),
          layer: service.key,
          typeName: service.typeName,
        }));
      }
      if (matched === null) matched = chunkStart + rowsRead;
      break;
    }
    if (matched !== null) {
      if (chunkStart + rowsRead >= matched) break;
      pageCursor += rows.length;
      if (chunked && chunkPages >= sliceLimit) break;
      continue;
    }
    // Sans nombre annoncé, on s'arrête dès que le serveur rend moins que sa
    // page par défaut ; sinon on continue page par page, sans plafond caché.
    if (service.countDefault != null && rows.length >= service.countDefault) {
      pageCursor += rows.length;
      if (chunked && chunkPages >= sliceLimit) break;
      continue;
    }
    matched = chunkStart + rowsRead;
    break;
  }
  if (!chunked && matched !== null && rowsRead !== matched) {
    throw new WfsFluxError('Pagination WFS incomplète', blockage('Pagination WFS incomplète', {
      request: lastRequest,
      responseStatus: lastStatus,
      response: `numberMatched=${matched} · objets lus=${rowsRead}`,
      objectsRead: rowsRead,
      matched,
      pages,
      bytes: totalBytes,
      latencyMs: Math.round(totalLatency),
      layer: service.key,
      typeName: service.typeName,
    }));
  }

  const fetchedAtMs = nowMs(clock);
  const unplaced = records.filter((record) => record.unplaced).length;
  const result = {
    ok: true,
    layer: service.key,
    layerId: service.layerId,
    label: service.label,
    family: service.family,
    unit: service.unit,
    asLines: service.asLines,
    geometryKind: service.asLines ? 'line' : service.geometryKind,
    geometryProperty: service.geometryProperty,
    typeName: service.typeName,
    title: service.title,
    abstract: service.abstract,
    crs: service.crs,
    bboxCrs: service.bboxCrs,
    countDefault: service.countDefault,
    totalCount: service.totalCount,
    zone: { bbox: zone, zoom: safeZoom, key: cacheKey },
    objects: records.length,
    objectsRead: rowsRead,
    placed: records.length - unplaced,
    unplaced,
    matched: matched ?? (chunkStart + rowsRead),
    pages: chunked ? chunkPages : pages,
    bytes: totalBytes,
    latencyMs: Math.round(totalLatency),
    complete: chunked ? (matched !== null && chunkStart + rowsRead >= matched) : true,
    ...(chunked ? {
      chunked: true,
      startIndex: chunkStart,
      nextStartIndex: matched !== null && chunkStart + rowsRead >= matched ? null : chunkStart + rowsRead,
      done: matched !== null && chunkStart + rowsRead >= matched,
      pageSize: service.countDefault ?? null,
    } : {}),
    cached: false,
    fetchedAtMs,
    fetchedAt: new Date(fetchedAtMs).toISOString(),
    cacheTtlMs,
    request: { first: firstRequest, last: lastRequest },
    responseStatus: lastStatus,
    fallback: false,
    source: {
      name: service.sourceName,
      endpoint,
      license: 'Licence Ouverte 2.0',
    },
    discovery: {
      capabilities: service.capabilities,
      schema: service.schema,
      hits: service.hits,
    },
    features: records,
  };
  if (cache && !chunked) cacheSet(cache, cacheKey, result, cacheTtlMs, FLUX_MAX_CACHE_ENTRIES, clock);
  return result;
}

// Aucun plafond global d’objets, de pages ou d’octets : les pages sont
// adaptées au volume annoncé par le service et lues en flux. Seuls les tests
// ou appels explicites peuvent imposer une limite.
export const WFS_STREAM_MAX_BYTES = Number.POSITIVE_INFINITY;
// Pages de 32 Mio avec moyenne glissante : EPCI France entière en ~4 pages,
// communes France entière en ~14 pages.
export const WFS_STREAM_TARGET_PAGE_BYTES = 512 * 1024 * 1024;
export const WFS_STREAM_MAX_PAGES = Number.MAX_SAFE_INTEGER;
export const WFS_STREAM_MAX_OBJECTS = FLUX_MAX_OBJECTS;

/**
 * Variante mémoire bornée de `queryZone` pour les couches linéaires
 * administratives : première page `count=1` (nombre annoncé et estimation
 * d’octets avant toute réponse, donc plafond explicite en 503), puis pagination
 * adaptative lue en flux, une feature à la fois. Aucun objet n’est coupé ;
 * une erreur en cours de flux produit un JSON valide `ok:false` avec blocage
 * chiffré, jamais une troncature muette.
 */
function scanGeometryCoordinates(coords, type) {
  const pointDepth = type === 'LineString' ? 2 : (type === 'Polygon' || type === 'MultiLineString' || type === 'MultiCurve') ? 3 : 4;
  const ringDepth = pointDepth - 1;
  const n = coords.length;
  let i = 0;
  let depth = 0;
  let vertices = 0;
  let planar = 0;
  let latSum = 0;
  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;
  let prevLon = 0;
  let prevLat = 0;
  let hasPrev = false;
  let pointLon = 0;
  let pointLat = 0;
  let coordCount = 0;
  const ringSlices = [];
  let ringStart = -1;
  while (i < n) {
    const code = coords.charCodeAt(i);
    if (code === 91) {
      depth += 1;
      if (depth === ringDepth) { hasPrev = false; ringStart = i; }
      if (depth === pointDepth) { coordCount = 0; pointLon = 0; pointLat = 0; }
      i += 1;
      continue;
    }
    if (code === 93) {
      if (type === 'MultiPolygon' && depth === ringDepth && ringStart >= 0) {
        ringSlices.push(coords.slice(ringStart, i + 1));
        ringStart = -1;
      }
      if (depth === pointDepth) {
        if (coordCount >= 2) {
          vertices += 1;
          latSum += pointLat;
          if (pointLon < minLon) minLon = pointLon;
          if (pointLon > maxLon) maxLon = pointLon;
          if (pointLat < minLat) minLat = pointLat;
          if (pointLat > maxLat) maxLat = pointLat;
          if (hasPrev) planar += Math.abs(pointLon - prevLon) + Math.abs(pointLat - prevLat);
          prevLon = pointLon;
          prevLat = pointLat;
          hasPrev = true;
        }
      }
      depth -= 1;
      i += 1;
      continue;
    }
    if (code === 44 || code === 32 || code === 9 || code === 10 || code === 13) { i += 1; continue; }
    if (depth !== pointDepth) { i += 1; continue; }
    let j = i;
    let sign = 1;
    if (coords.charCodeAt(j) === 45) { sign = -1; j += 1; }
    let value = 0;
    while (j < n) {
      const d = coords.charCodeAt(j) - 48;
      if (d < 0 || d > 9) break;
      value = value * 10 + d;
      j += 1;
    }
    if (coords.charCodeAt(j) === 46) {
      j += 1;
      let factor = 0.1;
      while (j < n) {
        const d = coords.charCodeAt(j) - 48;
        if (d < 0 || d > 9) break;
        value += d * factor;
        factor *= 0.1;
        j += 1;
      }
    }
    value *= sign;
    if (coordCount === 0) pointLon = value;
    else if (coordCount === 1) pointLat = value;
    coordCount += 1;
    i = j;
  }
  const lengthKm = vertices ? planar * 111.32 * Math.cos((latSum / vertices) * (Math.PI / 180)) : 0;
  let partsPieces;
  if (type === 'MultiPolygon') {
    partsPieces = ['['];
    for (let r = 0; r < ringSlices.length; r += 1) {
      if (r > 0) partsPieces.push(',');
      partsPieces.push(ringSlices[r]);
    }
    partsPieces.push(']');
  } else if (type === 'LineString') {
    partsPieces = ['[', coords, ']'];
  } else {
    partsPieces = [coords];
  }
  return {
    partsPieces,
    vertices,
    lengthKm,
    bounds: vertices ? [roundCoord(minLon), roundCoord(minLat), roundCoord(maxLon), roundCoord(maxLat)] : null,
  };
}

function recordJsonFromRaw(raw, service, index = 0) {
  const coordKey = '"coordinates"';
  const coordAt = raw.indexOf(coordKey);
  if (coordAt < 0) return null;
  let p = coordAt + coordKey.length;
  while (p < raw.length && raw[p] !== ':') p += 1;
  p += 1;
  while (p < raw.length && /\s/.test(raw[p])) p += 1;
  if (raw[p] !== '[') return null;
  const coordsStart = p;
  let coordsEnd = -1;
  const propsAt = raw.indexOf('},"properties"', coordsStart);
  if (propsAt > coordsStart) {
    let k = propsAt - 1;
    while (k > coordsStart && (raw[k] === ' ' || raw[k] === '\n' || raw[k] === '\r' || raw[k] === '\t')) k -= 1;
    if (raw[k] === ']') coordsEnd = k;
  }
  if (coordsEnd < 0) {
    let depth = 0;
    for (let i = coordsStart; i < raw.length; i += 1) {
      const ch = raw[i];
      if (ch === '[') depth += 1;
      else if (ch === ']') {
        depth -= 1;
        if (depth === 0) { coordsEnd = i; break; }
      }
    }
  }
  if (coordsEnd < 0) return null;
  const shell = `${raw.slice(0, coordsStart)}[]${raw.slice(coordsEnd + 1)}`;
  let meta;
  try { meta = JSON.parse(shell); } catch { return null; }
  const geometry = meta.geometry;
  if (!geometry || typeof geometry !== 'object') return null;
  const type = String(geometry.type || '');
  if (!['Polygon', 'MultiPolygon', 'LineString', 'MultiLineString', 'MultiCurve'].includes(type)) return null;
  if (!service.asLines && /Polygon$/i.test(type)) return null;
  const props = compactProperties(meta.properties || {});
  const id = String(meta.id || props.cleabs || props.code_insee || `${service.typeName}:${index}`);
  const title = titleOf(props, id);
  const coordsRaw = raw.slice(coordsStart, coordsEnd + 1);
  const scanned = scanGeometryCoordinates(coordsRaw, type);
  if (scanned.error) throw new Error(`Géométrie invalide pour ${id} : ${scanned.error}`);
  const geometryKind = service.asLines || service.geometryKind !== 'surface' ? 'line' : 'polygon';
  const head = `{"id":${JSON.stringify(id)},"title":${JSON.stringify(title)},"kind":${JSON.stringify(service.family)},"source":${JSON.stringify(service.sourceName || 'IGN — WFS')},"sourceUrl":${JSON.stringify(service.endpoint)},"geometry":${JSON.stringify(geometryKind)},"parts":`;
  const tail = {
    vertices: scanned.vertices,
    lengthKm: Math.round(scanned.lengthKm * 1000) / 1000,
    bounds: scanned.bounds,
    derived: false,
    properties: props,
  };
  return { jsonParts: [head, ...scanned.partsPieces, `,${JSON.stringify(tail).slice(1)}`], unplaced: false };
}

function createFeatureExtractor() {
  let phase = 'seek';
  let seekBuffer = '';
  let capturing = false;
  let spanning = false;
  let featureStart = -1;
  let depth = 0;
  let inString = false;
  let escaped = false;
  let featureParts = [];
  let done = false;
  const tokenPattern = /[{}"\\]/g;
  return {
    get done() { return done; },
    push(text) {
      const out = [];
      if (done || !text) return out;
      let chunk = text;
      let index = 0;
      if (phase === 'seek') {
        seekBuffer += text;
        const key = seekBuffer.indexOf('"features"');
        if (key < 0) {
          if (seekBuffer.length > 64) seekBuffer = seekBuffer.slice(-32);
          return out;
        }
        const bracket = seekBuffer.indexOf('[', key + 10);
        if (bracket < 0) {
          seekBuffer = seekBuffer.slice(key);
          return out;
        }
        chunk = seekBuffer.slice(bracket + 1);
        seekBuffer = '';
        phase = 'array';
        index = 0;
      }
      while (index < chunk.length && !done) {
        if (!capturing) {
          let k = index;
          while (k < chunk.length && chunk[k] !== '{' && chunk[k] !== ']') k += 1;
          if (k >= chunk.length) { index = k; break; }
          if (chunk[k] === ']') {
            done = true;
            phase = 'done';
            break;
          }
          capturing = true;
          spanning = false;
          featureStart = k;
          depth = 1;
          inString = false;
          escaped = false;
          featureParts = [];
          index = k + 1;
        }
        const segmentStart = index;
        let closedHere = false;
        tokenPattern.lastIndex = index;
        while (true) {
          const match = tokenPattern.exec(chunk);
          if (!match) {
            index = chunk.length;
            break;
          }
          const tok = match[0];
          index = tokenPattern.lastIndex;
          if (inString) {
            if (escaped) escaped = false;
            else if (tok === '\\') escaped = true;
            else if (tok === '"') inString = false;
            continue;
          }
          if (tok === '"') {
            inString = true;
            continue;
          }
          if (tok === '{') {
            depth += 1;
            continue;
          }
          if (tok === '}') {
            depth -= 1;
            if (depth === 0) {
              if (spanning) {
                featureParts.push(chunk.slice(0, index));
                out.push(featureParts.join(''));
                featureParts = [];
                spanning = false;
              } else {
                out.push(chunk.slice(featureStart, index));
              }
              capturing = false;
              closedHere = true;
              break;
            }
          }
        }
        if (!closedHere) {
          if (spanning) featureParts.push(chunk.slice(segmentStart));
          else {
            spanning = true;
            featureParts = [chunk.slice(featureStart)];
          }
          break;
        }
      }
      return out;
    },
  };
}

export async function queryZoneStream({
  layerId = 'roads',
  title = null,
  endpoint = DEFAULT_WFS_ENDPOINT,
  bbox,
  zoom = 1,
  fetchImpl = (...args) => fetch(...args),
  clock = () => Date.now(),
  cacheTtlMs = FLUX_CACHE_TTL_MS,
  maxObjects = FLUX_MAX_OBJECTS,
  maxPages = WFS_STREAM_MAX_PAGES,
  maxBytes = WFS_STREAM_MAX_BYTES,
  targetPageBytes = WFS_STREAM_TARGET_PAGE_BYTES,
} = {}) {
  const zone = parseBbox(bbox);
  if (!zone) {
    throw new WfsFluxError('bbox invalide', blockage('bbox invalide : quatre nombres [w,s,e,n] attendus', { layer: layerId || null }));
  }
  const zoomValue = Number(zoom);
  const safeZoom = Number.isFinite(zoomValue) && zoomValue > 0 ? zoomValue : 1;
  const service = await discoverLayer({ layerId, title, endpoint, fetchImpl, clock, includeHits: false });
  service.sourceName = `IGN WFS — ${service.title || service.typeName}`;
  const cacheKey = zoneCacheKey(service.key, endpoint, zone, safeZoom);
  const pageLimit = Math.max(1, Number(maxPages) || WFS_STREAM_MAX_PAGES);
  const objectLimit = Number.isFinite(Number(maxObjects)) ? Math.max(1, Number(maxObjects)) : FLUX_MAX_OBJECTS;
  const byteLimit = Number.isFinite(Number(maxBytes)) ? Math.max(1, Number(maxBytes)) : Number.POSITIVE_INFINITY;
  const pageTarget = Math.max(64 * 1024, Number(targetPageBytes) || WFS_STREAM_TARGET_PAGE_BYTES);
  let pages = 0;
  let rowsRead = 0;
  let matched = null;
  let totalBytes = 0;
  let totalLatency = 0;
  let firstRequest = null;
  let lastRequest = null;
  let lastStatus = null;
  let seenPageBytes = 0;
  let seenPageRows = 0;

  const fail = (reason, fields) => new WfsFluxError(reason, blockage(reason, {
    ...fields,
    layer: service.key,
    typeName: service.typeName,
  }));

  async function fetchPage(startIndex, count) {
    if (pages >= pageLimit) {
      throw fail('Plafond technique de pages WFS atteint', {
        request: lastRequest,
        responseStatus: lastStatus,
        response: `pages=${pages} · limite=${pageLimit}`,
        objectsRead: rowsRead,
        matched,
        pages,
        bytes: totalBytes,
        latencyMs: Math.round(totalLatency),
        limit: { maxPages: pageLimit },
      });
    }
    pages += 1;
    const request = buildFeatureUrl(service, { bbox: zone, startIndex, count });
    if (!firstRequest) firstRequest = request;
    lastRequest = request;
    const started = nowMs(clock);
    let response = null;
    let text = '';
    let pageLatency = 0;
    try {
      response = await fetchImpl(request, {
        headers: {
          Accept: 'application/geo+json, application/json',
          'User-Agent': 'Sextant-ATLAS/1.0 (WFS par zone)',
        },
        signal: plusSignal(30000),
      });
      if (typeof response?.text === 'function') text = await response.text();
      else if (typeof response?.json === 'function') text = JSON.stringify(await response.json());
      pageLatency = Math.max(0, Math.round(nowMs(clock) - started));
    } catch (error) {
      pageLatency = Math.max(0, Math.round(nowMs(clock) - started));
      totalLatency += pageLatency;
      throw fail('Requête GetFeature WFS échouée', {
        request,
        responseStatus: null,
        response: String(error?.message || error),
        objectsRead: rowsRead,
        matched,
        pages,
        bytes: totalBytes,
        latencyMs: Math.round(totalLatency),
      });
    }
    totalLatency += pageLatency;
    const pageBytes = byteLength(text);
    totalBytes += pageBytes;
    lastStatus = Number.isFinite(Number(response?.status)) ? Number(response.status) : null;
    if (!response?.ok) {
      throw fail('GetFeature WFS en échec', {
        request,
        responseStatus: lastStatus,
        response: String(text || '').slice(0, 300),
        objectsRead: rowsRead,
        matched,
        pages,
        bytes: totalBytes,
        latencyMs: Math.round(totalLatency),
      });
    }
    if (totalBytes > byteLimit) {
      throw fail('Plafond technique d’octets WFS atteint', {
        request,
        responseStatus: lastStatus,
        response: `octets lus=${totalBytes} · limite=${byteLimit}`,
        objectsRead: rowsRead,
        matched,
        pages,
        bytes: totalBytes,
        latencyMs: Math.round(totalLatency),
        limit: { maxBytes: byteLimit },
      });
    }
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      throw fail('Réponse GetFeature non JSON', {
        request,
        responseStatus: lastStatus,
        response: String(text || '').slice(0, 300),
        objectsRead: rowsRead,
        matched,
        pages,
        bytes: totalBytes,
        latencyMs: Math.round(totalLatency),
      });
    }
    text = '';
    if (!Array.isArray(body?.features)) {
      throw fail('Réponse GetFeature sans features', {
        request,
        responseStatus: lastStatus,
        response: 'features absent',
        objectsRead: rowsRead,
        matched,
        pages,
        bytes: totalBytes,
        latencyMs: Math.round(totalLatency),
      });
    }
    const pageMatched = Number(body.numberMatched);
    if (matched === null && Number.isFinite(pageMatched)) matched = pageMatched;
    const rows = body.features;
    const nextRowsRead = rowsRead + rows.length;
    if ((matched !== null && matched > objectLimit) || nextRowsRead > objectLimit) {
      throw fail('Plafond technique d’objets WFS atteint', {
        request,
        responseStatus: lastStatus,
        response: `objets lus=${nextRowsRead} · annoncés=${matched ?? nextRowsRead} · limite=${objectLimit}`,
        objectsRead: nextRowsRead,
        matched,
        pages,
        bytes: totalBytes,
        latencyMs: Math.round(totalLatency),
        limit: { maxObjects: objectLimit },
      });
    }
    seenPageBytes += pageBytes;
    seenPageRows += rows.length;
    return { rows, bytes: pageBytes, requestedCount: count };
  }

  // Pages suivantes lues en flux : seule une feature est parsée à la fois,
  // pour rester sous la mémoire du Worker même avec 32 Mio par page.
  async function openStreamPage(startIndex, count) {
    if (pages >= pageLimit) {
      throw fail('Plafond technique de pages WFS atteint', {
        request: lastRequest,
        responseStatus: lastStatus,
        response: `pages=${pages} · limite=${pageLimit}`,
        objectsRead: rowsRead,
        matched,
        pages,
        bytes: totalBytes,
        latencyMs: Math.round(totalLatency),
        limit: { maxPages: pageLimit },
      });
    }
    pages += 1;
    const request = buildFeatureUrl(service, { bbox: zone, startIndex, count });
    if (!firstRequest) firstRequest = request;
    lastRequest = request;
    const started = nowMs(clock);
    const pageStartRows = rowsRead;
    const stats = { bytes: 0, rows: 0, requestedCount: count, latencyMs: 0 };
    let latencyCounted = false;
    const countLatency = () => {
      if (latencyCounted) return;
      latencyCounted = true;
      stats.latencyMs = Math.max(0, Math.round(nowMs(clock) - started));
      totalLatency += stats.latencyMs;
    };
    let response = null;
    try {
      response = await fetchImpl(request, {
        headers: {
          Accept: 'application/geo+json, application/json',
          'User-Agent': 'Sextant-ATLAS/1.0 (WFS par zone)',
        },
        signal: plusSignal(30000),
      });
    } catch (error) {
      countLatency();
      throw fail('Requête GetFeature WFS échouée', {
        request,
        responseStatus: null,
        response: String(error?.message || error),
        objectsRead: rowsRead,
        matched,
        pages,
        bytes: totalBytes,
        latencyMs: Math.round(totalLatency),
      });
    }
    lastStatus = Number.isFinite(Number(response?.status)) ? Number(response.status) : null;
    if (!response?.ok) {
      let text = '';
      try { if (typeof response?.text === 'function') text = await response.text(); } catch { /* corps illisible */ }
      const pageBytes = byteLength(text);
      stats.bytes += pageBytes;
      totalBytes += pageBytes;
      countLatency();
      throw fail('GetFeature WFS en échec', {
        request,
        responseStatus: lastStatus,
        response: String(text || '').slice(0, 300),
        objectsRead: rowsRead,
        matched,
        pages,
        bytes: totalBytes,
        latencyMs: Math.round(totalLatency),
      });
    }
    const checkBudgets = () => {
      if (totalBytes > byteLimit) {
        throw fail('Plafond technique d’octets WFS atteint', {
          request,
          responseStatus: lastStatus,
          response: `octets lus=${totalBytes} · limite=${byteLimit}`,
          objectsRead: rowsRead,
          matched,
          pages,
          bytes: totalBytes,
          latencyMs: Math.round(totalLatency),
          limit: { maxBytes: byteLimit },
        });
      }
      if ((matched !== null && matched > objectLimit) || pageStartRows + stats.rows > objectLimit) {
        throw fail('Plafond technique d’objets WFS atteint', {
          request,
          responseStatus: lastStatus,
          response: `objets lus=${pageStartRows + stats.rows} · annoncés=${matched ?? pageStartRows + stats.rows} · limite=${objectLimit}`,
          objectsRead: pageStartRows + stats.rows,
          matched,
          pages,
          bytes: totalBytes,
          latencyMs: Math.round(totalLatency),
          limit: { maxObjects: objectLimit },
        });
      }
    };
    const finalizePage = () => {
      countLatency();
      seenPageBytes += stats.bytes;
      seenPageRows += stats.rows;
      checkBudgets();
    };
    if (!response.body || typeof response.body.getReader !== 'function') {
      let text = '';
      try {
        text = typeof response?.text === 'function' ? await response.text() : JSON.stringify(await response.json());
      } catch (error) {
        countLatency();
        throw fail('Réponse GetFeature non JSON', {
          request,
          responseStatus: lastStatus,
          response: String(error?.message || error),
          objectsRead: rowsRead,
          matched,
          pages,
          bytes: totalBytes,
          latencyMs: Math.round(totalLatency),
        });
      }
      stats.bytes = byteLength(text);
      totalBytes += stats.bytes;
      countLatency();
      checkBudgets();
      let body;
      try { body = JSON.parse(text); } catch {
        throw fail('Réponse GetFeature non JSON', {
          request,
          responseStatus: lastStatus,
          response: String(text || '').slice(0, 300),
          objectsRead: rowsRead,
          matched,
          pages,
          bytes: totalBytes,
          latencyMs: Math.round(totalLatency),
        });
      }
      if (!Array.isArray(body?.features)) {
        throw fail('Réponse GetFeature sans features', {
          request,
          responseStatus: lastStatus,
          response: 'features absent',
          objectsRead: rowsRead,
          matched,
          pages,
          bytes: totalBytes,
          latencyMs: Math.round(totalLatency),
        });
      }
      const rows = body.features;
      const pageMatched = Number(body.numberMatched);
      if (matched === null && Number.isFinite(pageMatched)) matched = pageMatched;
      stats.rows = rows.length;
      finalizePage();
      let index = 0;
      return {
        stats,
        async next() {
          if (index < rows.length) return { done: false, value: rows[index++] };
          return { done: true };
        },
      };
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const extractor = createFeatureExtractor();
    const queue = [];
    let eof = false;
    let finished = false;
    const invalid = (error) => fail('Réponse GetFeature non JSON', {
      request,
      responseStatus: lastStatus,
      response: String(error?.message || error).slice(0, 300),
      objectsRead: rowsRead,
      matched,
      pages,
      bytes: totalBytes,
      latencyMs: Math.round(totalLatency + Math.max(0, Math.round(nowMs(clock) - started))),
    });
    return {
      stats,
      async next() {
        while (!queue.length) {
          if (eof) {
            if (!finished) {
              finished = true;
              if (!extractor.done) throw invalid(new Error('Flux GeoJSON WFS incomplet'));
              finalizePage();
              try { reader.releaseLock(); } catch { /* lecture déjà libérée */ }
            }
            return { done: true };
          }
          let chunk;
          try {
            chunk = await reader.read();
          } catch (error) {
            countLatency();
            throw fail('Requête GetFeature WFS échouée', {
              request,
              responseStatus: lastStatus,
              response: String(error?.message || error),
              objectsRead: rowsRead,
              matched,
              pages,
              bytes: totalBytes,
              latencyMs: Math.round(totalLatency),
            });
          }
          if (chunk.done) {
            eof = true;
            const tail = decoder.decode();
            if (tail) {
              try {
                const extra = extractor.push(tail);
                for (const raw of extra) {
                  queue.push(raw);
                  stats.rows += 1;
                }
              } catch (error) {
                countLatency();
                throw invalid(error);
              }
            }
            if (!extractor.done) {
              countLatency();
              throw invalid(new Error('Flux GeoJSON WFS incomplet'));
            }
            continue;
          }
          stats.bytes += chunk.value.byteLength;
          totalBytes += chunk.value.byteLength;
          try {
            checkBudgets();
          } catch (error) {
            try { await reader.cancel(); } catch { /* flux déjà fermé */ }
            countLatency();
            throw error;
          }
          const text = decoder.decode(chunk.value, { stream: true });
          if (text) {
            try {
              const extracted = extractor.push(text);
              for (const raw of extracted) {
                queue.push(raw);
                stats.rows += 1;
              }
            } catch (error) {
              try { await reader.cancel(); } catch { /* flux déjà fermé */ }
              countLatency();
              throw invalid(error);
            }
          }
        }
        const raw = queue.shift();
        try {
          const prebuilt = recordJsonFromRaw(raw, service, rowsRead);
          if (prebuilt) return { done: false, value: null, jsonParts: prebuilt.jsonParts, unplaced: prebuilt.unplaced };
          return { done: false, value: JSON.parse(raw) };
        } catch (error) {
          try { await reader.cancel(); } catch { /* flux déjà fermé */ }
          countLatency();
          throw invalid(error);
        }
      },
    };
  }

  // Première page : un objet, pour connaître numberMatched et estimer les
  // octets avant d’engager le flux. Elle sert aussi de première feature.
  const firstPage = await fetchPage(0, 1);
  if (matched !== null && matched > 1 && firstPage.bytes > 0) {
    const estimatedBytes = Math.round(firstPage.bytes * matched);
    if (estimatedBytes > byteLimit) {
      throw fail('Plafond technique d’octets WFS atteint', {
        request: firstRequest,
        responseStatus: lastStatus,
        response: `estimation=${estimatedBytes} o (première page ${firstPage.bytes} o × ${matched} objets) · limite=${byteLimit} o`,
        objectsRead: 1,
        matched,
        pages,
        bytes: totalBytes,
        latencyMs: Math.round(totalLatency),
        limit: { maxBytes: byteLimit, estimatedBytes },
      });
    }
  }
  if (firstPage.rows.length === 0 && matched !== null && matched > 0) {
    throw fail('Pagination WFS incomplète', {
      request: firstRequest,
      responseStatus: lastStatus,
      response: `numberMatched=${matched} · objets lus=0`,
      objectsRead: 0,
      matched,
      pages,
      bytes: totalBytes,
      latencyMs: Math.round(totalLatency),
    });
  }
  if (firstPage.rows.length === 0) matched = matched ?? 0;
  if (matched !== null && matched > objectLimit) {
    throw fail('Plafond technique d’objets WFS atteint', {
      request: firstRequest,
      responseStatus: lastStatus,
      response: `objets annoncés=${matched} · limite=${objectLimit}`,
      objectsRead: firstPage.rows.length,
      matched,
      pages,
      bytes: totalBytes,
      latencyMs: Math.round(totalLatency),
      limit: { maxObjects: objectLimit },
    });
  }

  const encoder = new TextEncoder();
  const streamStarted = nowMs(clock);
  let currentPage = firstPage;
  let rowIndex = 0;
  let activeStream = null;
  let lastPage = { bytes: firstPage.bytes, rows: firstPage.rows.length, requestedCount: 1 };
  let started = false;
  let done = false;
  let emitted = 0;
  let placed = 0;
  let unplaced = 0;

  const headerChunk = () => {
    const head = {
      layer: service.key,
      layerId: service.layerId,
      label: service.label,
      family: service.family,
      unit: service.unit,
      asLines: service.asLines,
      geometryKind: service.asLines ? 'line' : service.geometryKind,
      geometryProperty: service.geometryProperty,
      typeName: service.typeName,
      title: service.title,
      abstract: service.abstract,
      crs: service.crs,
      bboxCrs: service.bboxCrs,
      countDefault: service.countDefault,
      totalCount: service.totalCount,
      zone: { bbox: zone, zoom: safeZoom, key: cacheKey },
      streamed: true,
    };
    return `${JSON.stringify(head).slice(0, -1)},"features":[`;
  };

  const buildFooter = () => {
    const at = nowMs(clock);
    const tail = {
      ok: true,
      objects: emitted,
      objectsRead: rowsRead,
      placed,
      unplaced,
      matched: matched ?? rowsRead,
      pages,
      bytes: totalBytes,
      latencyMs: Math.round(totalLatency + Math.max(0, nowMs(clock) - streamStarted)),
      complete: true,
      cached: false,
      fetchedAtMs: at,
      fetchedAt: new Date(at).toISOString(),
      cacheTtlMs,
      request: { first: firstRequest, last: lastRequest },
      responseStatus: lastStatus,
      fallback: false,
      source: {
        name: service.sourceName,
        endpoint,
        license: 'Licence Ouverte 2.0',
      },
      discovery: {
        capabilities: service.capabilities,
        schema: service.schema,
        hits: service.hits,
      },
    };
    return `],\n${JSON.stringify(tail).slice(1)}`;
  };

  const emitFailure = (controller, error) => {
    if (done) return;
    done = true;
    const reason = String(error?.message || error || 'Erreur de flux WFS');
    const details = error?.blocked && typeof error.blocked === 'object'
      ? error.blocked
      : blockage(reason, {
          layer: service.key,
          typeName: service.typeName,
          request: lastRequest,
          responseStatus: lastStatus,
          response: reason.slice(0, 300),
          objectsRead: rowsRead,
          matched,
          pages,
          bytes: totalBytes,
          latencyMs: Math.round(totalLatency),
        });
    const at = nowMs(clock);
    const failed = {
      ok: false,
      error: reason,
      blocked: details,
      objects: emitted,
      objectsRead: rowsRead,
      placed,
      unplaced,
      matched: matched ?? rowsRead,
      pages,
      bytes: totalBytes,
      latencyMs: Math.round(totalLatency + Math.max(0, nowMs(clock) - streamStarted)),
      complete: false,
      cached: false,
      fetchedAtMs: at,
      fetchedAt: new Date(at).toISOString(),
      source: {
        name: service.sourceName,
        endpoint,
        license: 'Licence Ouverte 2.0',
      },
    };
    try {
      controller.enqueue(encoder.encode(`],\n${JSON.stringify(failed).slice(1)}`));
      controller.close();
    } catch {
      try { controller.error(error); } catch { /* flux déjà fermé */ }
    }
  };

  const stream = new ReadableStream({
    async pull(controller) {
      while (!done && controller.desiredSize !== null && controller.desiredSize <= 0) {
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      if (done) return;
      try {
        if (!started) {
          started = true;
          controller.enqueue(encoder.encode(headerChunk()));
          if (currentPage.rows.length === 0) {
            done = true;
            controller.enqueue(encoder.encode(buildFooter()));
            controller.close();
            return;
          }
        }
        while (true) {
          let row = null;
          let prebuiltParts = null;
          let prebuiltUnplaced = false;
          if (currentPage && rowIndex < currentPage.rows.length) {
            row = currentPage.rows[rowIndex];
            currentPage.rows[rowIndex] = null;
            rowIndex += 1;
          } else {
            currentPage = null;
            if (matched !== null && rowsRead >= matched) {
              done = true;
              controller.enqueue(encoder.encode(buildFooter()));
              controller.close();
              return;
            }
            if (matched === null && lastPage.rows < Math.max(1, lastPage.requestedCount)) {
              matched = rowsRead;
              done = true;
              controller.enqueue(encoder.encode(buildFooter()));
              controller.close();
              return;
            }
            if (!activeStream) {
              const lastAvg = lastPage.rows ? lastPage.bytes / lastPage.rows : lastPage.bytes;
              const runningAvg = seenPageRows > 0 ? seenPageBytes / seenPageRows : lastAvg;
              const unitBytes = Math.max(1, (lastAvg + runningAvg) / 2);
              const remaining = matched !== null ? Math.max(1, matched - rowsRead) : Math.max(1, Number(service.countDefault) || 1000);
              const pagesLeft = Math.max(1, maxPages - pages);
              const budgetCount = Math.ceil(remaining / pagesLeft);
              const targetCount = Math.floor(pageTarget / unitBytes);
              const firstStreamPage = pages <= 1;
              const desiredCount = firstStreamPage
                ? Math.max(budgetCount, Math.min(targetCount, 64))
                : Math.max(budgetCount, targetCount);
              const nextCount = Math.max(1, Math.min(
                remaining,
                Math.max(1, objectLimit - rowsRead),
                desiredCount,
              ));
              activeStream = await openStreamPage(rowsRead, nextCount);
            }
            const next = await activeStream.next();
            if (next.done) {
              lastPage = {
                bytes: activeStream.stats.bytes,
                rows: activeStream.stats.rows,
                requestedCount: activeStream.stats.requestedCount,
              };
              activeStream = null;
              if (lastPage.rows === 0) {
                if (matched !== null && rowsRead < matched) {
                  throw fail('Pagination WFS incomplète', {
                    request: lastRequest,
                    responseStatus: lastStatus,
                    response: `numberMatched=${matched} · objets lus=${rowsRead}`,
                    objectsRead: rowsRead,
                    matched,
                    pages,
                    bytes: totalBytes,
                    latencyMs: Math.round(totalLatency),
                  });
                }
                matched = rowsRead;
                done = true;
                controller.enqueue(encoder.encode(buildFooter()));
                controller.close();
                return;
              }
              continue;
            }
            row = next.value;
            if (next.jsonParts !== undefined) {
              prebuiltParts = next.jsonParts;
              prebuiltUnplaced = Boolean(next.unplaced);
              row = null;
            }
          }
          let record = null;
          if (prebuiltParts === null) {
            record = featureToRecord(row, service, { index: rowsRead, reuse: true });
            row = null;
          }
          rowsRead += 1;
          if (matched !== null && rowsRead > matched) {
            throw fail('Pagination WFS incohérente', {
              request: lastRequest,
              responseStatus: lastStatus,
              response: `numberMatched=${matched} · objets lus=${rowsRead}`,
              objectsRead: rowsRead,
              matched,
              pages,
              bytes: totalBytes,
              latencyMs: Math.round(totalLatency),
            });
          }
          let jsonParts;
          if (prebuiltParts !== null) {
            jsonParts = prebuiltParts;
            prebuiltParts = null;
            if (prebuiltUnplaced) unplaced += 1;
            else placed += 1;
          } else {
            if (record.unplaced) unplaced += 1;
            else placed += 1;
            jsonParts = [JSON.stringify(record)];
          }
          emitted += 1;
          for (let partIndex = 0; partIndex < jsonParts.length; partIndex += 1) {
            const part = jsonParts[partIndex];
            if (!part) continue;
            const prefix = partIndex === 0 ? (emitted > 1 ? ',' : '') : '';
            controller.enqueue(encoder.encode(`${prefix}${part}`));
          }
          if (matched !== null && rowsRead >= matched) {
            done = true;
            controller.enqueue(encoder.encode(buildFooter()));
            controller.close();
          }
          return;
        }
      } catch (error) {
        emitFailure(controller, error);
      }
    },
    cancel() {
      done = true;
      currentPage = null;
    },
  });
  return { stream, cached: false, matched, bytes: totalBytes, pages, service: service.key };
}

/** Relais brut GeoJSON WFS : aucune transformation par feature (CPU Worker borné). */
export async function queryZoneDirect({
  layerId = 'limitesEpci',
  title = null,
  endpoint = DEFAULT_WFS_ENDPOINT,
  bbox,
  fetchImpl = (...args) => fetch(...args),
  clock = () => Date.now(),
} = {}) {
  const zone = parseBbox(bbox);
  if (!zone) throw new WfsFluxError('bbox invalide', blockage('bbox invalide : quatre nombres [w,s,e,n] attendus', { layer: layerId || null }));
  const service = await discoverLayer({ layerId, title, endpoint, fetchImpl, clock, includeHits: false });
  const url = buildFeatureUrl(service, { bbox: zone, startIndex: 0, count: 5000 });
  const upstream = await fetchImpl(url, {
    headers: { Accept: 'application/json' },
    signal: plusSignal(120000),
  });
  if (!upstream?.ok || !upstream.body) {
    throw new WfsFluxError('Relais WFS direct indisponible', blockage('Réponse WFS brute absente', {
      layer: service.key,
      typeName: service.typeName,
      request: url,
      responseStatus: upstream?.status ?? null,
    }));
  }
  return new Response(upstream.body, {
    status: 200,
    headers: {
      'content-type': upstream.headers?.get?.('content-type') || 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-wfs-mode': 'raw-direct',
    },
  });
}

/** Pages WFS lues par réponse en mode curseur (transport, pas un plafond de données). */
export const WFS_RAW_SLICE_PAGES = 6;

export async function queryZoneRaw({
  layerId = 'limitesEpci',
  title = null,
  endpoint = DEFAULT_WFS_ENDPOINT,
  bbox,
  zoom = 1,
  fetchImpl = (...args) => fetch(...args),
  clock = () => Date.now(),
  pageSize = 5000,
  pageConcurrency = 6,
  startIndex = 0,
  slicePages = null,
} = {}) {
  const zone = parseBbox(bbox);
  if (!zone) throw new WfsFluxError('bbox invalide', blockage('bbox invalide : quatre nombres [w,s,e,n] attendus', { layer: layerId || null }));
  const zoomValue = Number(zoom);
  const safeZoom = Number.isFinite(zoomValue) && zoomValue > 0 ? zoomValue : 1;
  const service = await discoverLayer({ layerId, title, endpoint, fetchImpl, clock, includeHits: false });
  service.sourceName = `IGN WFS — ${service.title || service.typeName}`;
  const cacheKey = zoneCacheKey(service.key, endpoint, zone, safeZoom);
  const fail = (reason, fields) => new WfsFluxError(reason, blockage(reason, {
    ...fields,
    layer: service.key,
    typeName: service.typeName,
  }));
  const startedAt = nowMs(clock);
  const hitsUrl = new URL(buildFeatureUrl(service, { bbox: zone, startIndex: 0, count: 1 }));
  hitsUrl.searchParams.set('resultType', 'hits');
  let matched = null;
  let lastRequest = null;
  let firstRequest = null;
  let lastStatus = null;
  let totalBytes = 0;
  let pages = 0;
  try {
    const hitsRes = await fetchImpl(hitsUrl.href, {
      headers: { Accept: 'application/xml, text/xml' },
      signal: plusSignal(30000),
    });
    lastStatus = Number.isFinite(Number(hitsRes?.status)) ? Number(hitsRes.status) : null;
    const hitsText = await hitsRes.text();
    const m = /numberMatched="(\d+)"/i.exec(hitsText);
    if (m) matched = Number(m[1]);
  } catch (error) {
    throw fail('Comptage WFS échoué', {
      request: hitsUrl.href,
      responseStatus: null,
      response: String(error?.message || error).slice(0, 300),
      objectsRead: 0,
      matched: null,
      pages: 0,
      bytes: 0,
      latencyMs: Math.max(0, Math.round(nowMs(clock) - startedAt)),
    });
  }
  if (matched == null) {
    throw fail('Comptage WFS illisible', {
      request: hitsUrl.href,
      responseStatus: lastStatus,
      response: 'numberMatched absent',
      objectsRead: 0,
      matched: null,
      pages: 0,
      bytes: 0,
      latencyMs: Math.max(0, Math.round(nowMs(clock) - startedAt)),
    });
  }
  const size = Math.max(1, Math.min(5000, Number(pageSize) || 5000));
  const pageCount = Math.max(0, Math.ceil(matched / size));
  // Mode curseur : chaque réponse couvre au plus `slicePages` pages source
  // (transport borné pour la limite de sous-requêtes Worker). Le client
  // enchaîne `nextStartIndex` jusqu'à `done` : aucun plafond d'objets, de pages
  // ni d'octets, pour n'importe quelle zone et n'importe quelle couche WFS.
  const sliceLimit = Number.isFinite(Number(slicePages)) && Number(slicePages) > 0
    ? Math.trunc(Number(slicePages))
    : null;
  const chunked = sliceLimit != null;
  const requestedStart = Number(startIndex);
  const chunkStart = chunked && Number.isFinite(requestedStart) && requestedStart > 0
    ? Math.trunc(requestedStart)
    : 0;
  if (chunked && chunkStart % size !== 0) {
    throw fail('Curseur WFS brut désaligné', {
      request: hitsUrl.href,
      responseStatus: lastStatus,
      response: `startIndex=${chunkStart} · pageSize=${size}`,
      objectsRead: 0,
      matched,
      pages: 0,
      bytes: 0,
      latencyMs: Math.max(0, Math.round(nowMs(clock) - startedAt)),
    });
  }
  const firstPage = chunked ? Math.min(pageCount, Math.trunc(chunkStart / size)) : 0;
  const lastPageExclusive = chunked ? Math.min(pageCount, firstPage + sliceLimit) : pageCount;
  const chunkDone = !chunked || lastPageExclusive >= pageCount;
  const chunkEnd = Math.min(matched, lastPageExclusive * size);
  const chunkObjects = chunked ? Math.max(0, chunkEnd - chunkStart) : matched;
  const nextStartIndex = chunkDone ? null : chunkEnd;
  const encoder = new TextEncoder();
  const head = {
    layer: service.key,
    layerId: service.layerId,
    label: service.label,
    family: service.family,
    unit: service.unit,
    asLines: service.asLines,
    geometryKind: service.asLines ? 'line' : service.geometryKind,
    geometryProperty: service.geometryProperty,
    typeName: service.typeName,
    title: service.title,
    abstract: service.abstract,
    crs: service.crs,
    bboxCrs: service.bboxCrs,
    countDefault: service.countDefault,
    totalCount: service.totalCount,
    zone: { bbox: zone, zoom: safeZoom, key: cacheKey },
    streamed: true,
    rawRelay: true,
    ...(chunked ? {
      chunked: true,
      startIndex: chunkStart,
      pageSize: size,
      totalPages: pageCount,
    } : {}),
  };
  const headerChunk = `${JSON.stringify(head).slice(0, -1)},"features":[`;
  const buildFooter = () => {
    const at = nowMs(clock);
    const tail = {
      ok: true,
      objects: chunkObjects,
      objectsRead: chunkObjects,
      placed: chunkObjects,
      unplaced: 0,
      matched,
      pages,
      bytes: totalBytes,
      latencyMs: Math.max(0, Math.round(nowMs(clock) - startedAt)),
      complete: true,
      ...(chunked ? {
        chunked: true,
        startIndex: chunkStart,
        nextStartIndex,
        done: chunkDone,
        pageSize: size,
        totalPages: pageCount,
      } : {}),
      cached: false,
      fetchedAtMs: at,
      fetchedAt: new Date(at).toISOString(),
      request: { first: firstRequest, last: lastRequest },
      responseStatus: lastStatus,
      fallback: false,
      source: { name: service.sourceName, endpoint, license: 'Licence Ouverte 2.0' },
      discovery: { capabilities: service.capabilities, schema: service.schema, hits: service.hits },
    };
    return `],\n${JSON.stringify(tail).slice(1)}`;
  };
  const emitFailure = (controller, error) => {
    try {
      const at = nowMs(clock);
      const details = error?.blocked && typeof error.blocked === 'object'
        ? error.blocked
        : blockage(String(error?.message || error), { layer: service.key, typeName: service.typeName });
      const upstreamStatus = Number.isFinite(Number(details.responseStatus)) ? Number(details.responseStatus) : null;
      const saturated = details.saturated === true || upstreamStatus === 429;
      const transitoire = !saturated && (
        details.transitoire === true || details.type === 'transitoire' || estStatutWfsTransitoire(upstreamStatus)
      );
      const type = saturated ? 'saturation' : transitoire ? 'transitoire' : 'definitif';
      const code = saturated ? 'SOURCE_SATUREE' : transitoire ? 'SOURCE_TRANSITOIRE' : 'SOURCE_EN_ECHEC';
      const retryRaw = Number(details.retryAfterSeconds);
      const retryAfterSeconds = saturated
        ? Math.max(1, Math.ceil(retryRaw || 5))
        : (transitoire && Number.isFinite(retryRaw) && retryRaw > 0 ? Math.ceil(retryRaw) : null);
      const blocked = {
        ...details,
        type,
        code,
        saturated,
        transitoire,
        ...(retryAfterSeconds != null ? { retryAfterSeconds } : {}),
        ...(chunked ? { resumeIndex: chunkStart, curseur: { startIndex: chunkStart } } : {}),
      };
      const failed = {
        ok: false,
        code,
        type,
        saturated,
        transitoire,
        ...(retryAfterSeconds != null ? { retryAfterSeconds } : {}),
        error: transitoire
          ? `Source temporairement indisponible, reprise possible · objets déjà lus ${details.objectsRead ?? pageIndex * size}${matched != null ? `/${matched}` : ''}${chunked ? ` · reprise curseur ${chunkStart}` : ''}`
          : String(error?.message || error || 'Erreur de flux WFS'),
        blocked,
        objectsRead: matched,
        matched,
        pages,
        bytes: totalBytes,
        complete: false,
        ...(chunked ? {
          chunked: true,
          startIndex: chunkStart,
          nextStartIndex: null,
          resumeIndex: chunkStart,
          curseur: { startIndex: chunkStart },
          done: false,
        } : {}),
        fetchedAt: new Date(at).toISOString(),
      };
      flushOut(controller);
      controller.enqueue(encoder.encode(`],\n${JSON.stringify(failed).slice(1)}`));
      controller.close();
    } catch {
      try { controller.error(error); } catch { /* flux fermé */ }
    }
  };
  let started = false;
  let done = false;
  let pageIndex = firstPage;
  let reader = null;
  let prefixDone = false;
  let prefixBuf = new Uint8Array(0);
  let pending = [];
  let pendingLen = 0;
  let pageFirst = true;
  const featuresMarker = encoder.encode('"features":[');
  const suffixMarker = encoder.encode('],"totalFeatures"');
  const suffixMarker2 = encoder.encode('],"numberMatched"');
  const suffixMarker3 = encoder.encode('],"numberReturned"');
  const indexOfBytes = (hay, needle) => {
    outer: for (let i = 0; i + needle.length <= hay.length; i += 1) {
      for (let j = 0; j < needle.length; j += 1) {
        if (hay[i + j] !== needle[j]) continue outer;
      }
      return i;
    }
    return -1;
  };
  const lastIndexOfBytes = (hay, needle) => {
    outer: for (let i = hay.length - needle.length; i >= 0; i -= 1) {
      for (let j = 0; j < needle.length; j += 1) {
        if (hay[i + j] !== needle[j]) continue outer;
      }
      return i;
    }
    return -1;
  };
  const OUT_SIZE = 512 * 1024;
  let outBuf = new Uint8Array(OUT_SIZE);
  let outLen = 0;
  const pushOut = (controller, bytes) => {
    let emitted = false;
    let offset = 0;
    while (offset < bytes.length) {
      const space = OUT_SIZE - outLen;
      const take = Math.min(space, bytes.length - offset);
      outBuf.set(offset === 0 && take === bytes.length ? bytes : bytes.subarray(offset, offset + take), outLen);
      outLen += take;
      offset += take;
      if (outLen === OUT_SIZE) {
        controller.enqueue(outBuf);
        outBuf = new Uint8Array(OUT_SIZE);
        outLen = 0;
        emitted = true;
      }
    }
    return emitted;
  };
  const flushOut = (controller) => {
    if (outLen > 0) {
      controller.enqueue(outBuf.subarray(0, outLen));
      outBuf = new Uint8Array(OUT_SIZE);
      outLen = 0;
      return true;
    }
    return false;
  };
  const emitBytes = (controller, bytes) => {
    if (!bytes || !bytes.length) return false;
    if (pageFirst) {
      pageFirst = false;
      if (pages > 1) {
        const comma = new Uint8Array(1);
        comma[0] = 44;
        pushOut(controller, comma);
      }
    }
    return pushOut(controller, bytes);
  };
  const flushPending = (controller) => {
    let emitted = false;
    while (pending.length > 1 && pendingLen - pending[0].length >= 2048) {
      const out = pending.shift();
      pendingLen -= out.length;
      if (emitBytes(controller, out)) emitted = true;
    }
    return emitted;
  };
  const takePendingTail = () => {
    if (pending.length === 1) {
      const tail = pending[0];
      pending = [];
      pendingLen = 0;
      return tail;
    }
    const tail = new Uint8Array(pendingLen);
    let off = 0;
    for (const part of pending) { tail.set(part, off); off += part.length; }
    pending = [];
    pendingLen = 0;
    return tail;
  };
  const concurrency = Math.max(1, Math.min(8, Math.trunc(Number(pageConcurrency) || 6)));
  const prefetched = new Map();
  let nextPageToFetch = firstPage;
  const schedulePageFetches = () => {
    if (done) return;
    while (nextPageToFetch < lastPageExclusive && prefetched.size < concurrency) {
      const idx = nextPageToFetch++;
      const startIndex = idx * size;
      const count = Math.min(size, matched - startIndex);
      const reqUrl = buildFeatureUrl(service, { bbox: zone, startIndex, count });
      const promise = Promise.resolve()
        .then(() => fetchImpl(reqUrl, {
          headers: { Accept: 'application/geo+json, application/json' },
          signal: plusSignal(180000),
        }))
        .then(async (resp) => {
          if (resp?.ok) {
            // Téléchargement concurrent des pages (6 max, ~24 Mio en mémoire
            // pour les routes) : le débit Geoplateforme est le facteur limitant.
            const buffer = new Uint8Array(await resp.arrayBuffer());
            return { resp, buffer };
          }
          let text = '';
          try { text = typeof resp?.text === 'function' ? await resp.text() : ''; } catch { /* corps fermé */ }
          return { resp, text };
        })
        .catch((error) => ({ error }));
      prefetched.set(idx, { promise, request: reqUrl });
    }
  };
  const stream = new ReadableStream({
    async pull(controller) {
      if (done) return;
      try {
        if (!started) {
          started = true;
          controller.enqueue(encoder.encode(headerChunk));
          if (matched === 0) {
            done = true;
            flushOut(controller);
            controller.enqueue(encoder.encode(buildFooter()));
            controller.close();
          }
          return;
        }
        while (true) {
          if (!reader) {
            if (pageIndex >= lastPageExclusive) {
              done = true;
              flushOut(controller);
              controller.enqueue(encoder.encode(buildFooter()));
              controller.close();
              return;
            }
            schedulePageFetches();
            const entry = prefetched.get(pageIndex);
            prefetched.delete(pageIndex);
            if (!entry) {
              throw fail('Flux WFS brut interrompu', {
                request: lastRequest,
                responseStatus: lastStatus,
                response: `page ${pageIndex + 1} non planifiée`,
                objectsRead: pageIndex * size,
                matched,
                pages,
                bytes: totalBytes,
                latencyMs: Math.max(0, Math.round(nowMs(clock) - startedAt)),
              });
            }
            const reqUrl = entry.request;
            if (!firstRequest) firstRequest = reqUrl;
            lastRequest = reqUrl;
            const settled = await entry.promise;
            if (settled.error) {
              throw fail('Requête GetFeature WFS échouée', {
                request: reqUrl,
                responseStatus: null,
                response: String(settled.error?.message || settled.error).slice(0, 300),
                objectsRead: pageIndex * size,
                matched,
                pages,
                bytes: totalBytes,
                latencyMs: Math.max(0, Math.round(nowMs(clock) - startedAt)),
              });
            }
            const resp = settled.resp;
            lastStatus = Number.isFinite(Number(resp?.status)) ? Number(resp.status) : null;
            if (!resp?.ok) {
              throw fail('GetFeature WFS en échec', {
                request: reqUrl,
                responseStatus: lastStatus,
                response: String(settled.text || '').slice(0, 300),
                objectsRead: pageIndex * size,
                matched,
                pages,
                bytes: totalBytes,
                latencyMs: Math.max(0, Math.round(nowMs(clock) - startedAt)),
              });
            }
            const pageBytes = settled.buffer || new Uint8Array(0);
            let pageRead = false;
            reader = {
              async read() {
                if (pageRead) return { done: true, value: undefined };
                pageRead = true;
                return { done: false, value: pageBytes };
              },
              releaseLock() {},
              async cancel() { pageRead = true; },
            };
            pages += 1;
            prefixDone = false;
            prefixBuf = new Uint8Array(0);
            pending = [];
            pendingLen = 0;
            pageFirst = true;
            pageIndex += 1;
            schedulePageFetches();
            continue;
          }
          const { done: rdone, value } = await reader.read();
          if (rdone) {
            try { reader.releaseLock(); } catch { /* ignore */ }
            reader = null;
            const tail = takePendingTail();
            let marker = lastIndexOfBytes(tail, suffixMarker);
            if (marker < 0) marker = lastIndexOfBytes(tail, suffixMarker2);
            if (marker < 0) marker = lastIndexOfBytes(tail, suffixMarker3);
            // Certaines réponses placent « features » en dernier : le tableau
            // se ferme alors par « ]} » en fin de page.
            if (marker < 0 && tail.length >= 2 && tail[tail.length - 2] === 93 && tail[tail.length - 1] === 125) {
              marker = tail.length - 2;
            }
            if (marker < 0) throw fail('Flux WFS brut incomplet', {
              request: lastRequest,
              responseStatus: lastStatus,
              response: `fermeture features introuvable (${tail.length} o)`,
              objectsRead: (pageIndex - 1) * size,
              matched,
              pages,
              bytes: totalBytes,
              latencyMs: Math.max(0, Math.round(nowMs(clock) - startedAt)),
            });
            const content = tail.subarray(0, marker);
            if (content.length) emitBytes(controller, content.slice());
            continue;
          }
          totalBytes += value.length;
          if (!prefixDone) {
            const merged = new Uint8Array(prefixBuf.length + value.length);
            merged.set(prefixBuf, 0);
            merged.set(value, prefixBuf.length);
            const pos = indexOfBytes(merged, featuresMarker);
            if (pos < 0) {
              if (merged.length > 1024 * 1024) throw fail('Flux WFS brut illisible', {
                request: lastRequest, responseStatus: lastStatus, response: 'marqueur features absent',
                objectsRead: (pageIndex - 1) * size, matched, pages, bytes: totalBytes,
                latencyMs: Math.max(0, Math.round(nowMs(clock) - startedAt)),
              });
              prefixBuf = merged;
              continue;
            }
            prefixDone = true;
            prefixBuf = new Uint8Array(0);
            const rest = merged.subarray(pos + featuresMarker.length);
            if (!rest.length) continue;
            pending.push(rest);
            pendingLen += rest.length;
            if (flushPending(controller)) return;
            continue;
          }
          pending.push(value);
          pendingLen += value.length;
          if (flushPending(controller)) return;
        }
      } catch (error) {
        done = true;
        emitFailure(controller, error);
      }
    },
    cancel() {
      done = true;
      try { reader?.cancel(); } catch { /* ignore */ }
    },
  });
  return { stream, matched, service: service.key, rawRelay: true };
}
