/**
 * Routes HTTP des flux par zone de l'étape 10.
 *
 * `GET /api/atlas/zone-flux?layer=ban&bbox=w,s,e,n&zoom=500`
 *   interroge la source en direct pour la seule zone demandée (BAN WFS,
 *   cadastre Etalab par commune, DVF par commune, Géorisques WFS), pagine
 *   tout, renvoie les géométries complètes et les mesures. En cas d'échec,
 *   la couche locale existante sert de repli ; sinon le blocage est chiffré.
 *
 * `GET /api/atlas/zone-sources?country=fr&bbox=w,s,e,n`
 *   interroge l'annuaire européen par pays et sonde les services (WFS via
 *   GetCapabilities, OGC API via landing + collections) pour dire quelles
 *   sources sont interrogeables sur la zone.
 */
import { parseBbox } from '../src/layers/franceIgn/wfsFlux.js';
import {
  ZONE_FLUX_LAYERS,
  ZoneFluxError,
  estStatutTransitoire,
  filterFallbackToBbox,
  queryZoneFlux,
  withGeopfApiKey,
} from '../src/layers/franceIgn/zoneFlux.js';
import {
  discoverZoneSources,
  resetZoneDiscoveryCaches,
} from '../src/layers/franceIgn/zoneDiscovery.js';
import {
  geocodeQuery,
  loadEffectifReferential,
  loadNafReferential,
  queryZoneTravel,
  resetZoneBusinessCaches,
} from '../src/layers/franceIgn/zoneBusiness.js';

export const ZONE_FLUX_ROUTE = '/api/atlas/zone-flux';
export const ZONE_SOURCES_ROUTE = '/api/atlas/zone-sources';
export const ZONE_TRAVEL_ROUTE = '/api/atlas/zone-travel';
export const ZONE_REFERENTIALS_ROUTE = '/api/atlas/zone-referentials';
export const ZONE_REFERENTIAL_NAMES = Object.freeze(['naf', 'effectif']);
/** Plus de plafond applicatif : la source et la plateforme bornent seules. */
const SANS_PLAFOND = Number.MAX_SAFE_INTEGER;

function json(status, body, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

/** Sérialise un objet JSON en flux : les grands tableaux (features) sont
 *  écrits élément par élément, sans chaîne géante ni copie complète. */
function jsonFlux(status, body, extraHeaders = {}) {
  const encoder = new TextEncoder();
  function* morceaux() {
    let tampon = '';
    const pousser = (texte) => {
      tampon += texte;
      if (tampon.length >= 65536) {
        const sortie = encoder.encode(tampon);
        tampon = '';
        return sortie;
      }
      return null;
    };
    const jeter = (valeur) => JSON.stringify(valeur);
    if (body && typeof body === 'object' && !Array.isArray(body)) {
      const cles = Object.keys(body);
      let premier = true;
      let texte = '{';
      for (const cle of cles) {
        texte += `${premier ? '' : ','}${jeter(cle)}:`;
        premier = false;
        const valeur = body[cle];
        const estGrandTableau = Array.isArray(valeur) && valeur.length > 64;
        if (!estGrandTableau) {
          texte += jeter(valeur);
          continue;
        }
        texte += '[';
        for (let i = 0; i < valeur.length; i += 1) {
          texte += `${i ? ',' : ''}${jeter(valeur[i])}`;
          if (texte.length >= 32768) {
            const morceau = pousser(texte);
            texte = '';
            if (morceau) yield morceau;
          }
        }
        texte += ']';
      }
      texte += '}';
      const morceau = pousser(texte);
      if (morceau) yield morceau;
    } else {
      const morceau = pousser(jeter(body));
      if (morceau) yield morceau;
    }
    if (tampon.length) yield encoder.encode(tampon);
  }
  const iterateur = morceaux();
  const flux = new ReadableStream({
    pull(controller) {
      const pas = iterateur.next();
      if (pas.done) controller.close();
      else controller.enqueue(pas.value);
    },
  });
  return new Response(flux, {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

function normalizePoint(row, fallbackId, index) {
  const lat = Number(row?.lat ?? row?.latitude);
  const lon = Number(row?.lon ?? row?.lng ?? row?.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const properties = {};
  for (const [key, value] of Object.entries(row || {})) {
    if (['string', 'number', 'boolean'].includes(typeof value) && key !== 'lat' && key !== 'lon') properties[key] = value;
  }
  return {
    id: String(row?.id || `fallback:${fallbackId}:${index}`),
    title: row?.title || row?.name || row?.label || `${fallbackId} (${index + 1})`,
    geometry: 'point',
    lat,
    lon,
    parts: [],
    vertices: 1,
    lengthKm: 0,
    bounds: [lon, lat, lon, lat],
    properties,
    source: `Repli local existant (${fallbackId})`,
    sourceUrl: `/data/layers/${fallbackId}.json`,
    derived: false,
  };
}

async function readAssetJson(env, requestUrl, path, fetcher) {
  if (typeof fetcher !== 'function') return null;
  const response = await fetcher(new Request(new URL(path, requestUrl), { method: 'GET' }));
  if (!response?.ok) return null;
  const text = typeof response.text === 'function' ? await response.text() : JSON.stringify(await response.json());
  return { payload: JSON.parse(text), bytes: new TextEncoder().encode(text).byteLength };
}

/**
 * Repli local (fichiers statiques /data/layers) d'une couche zone-flux quand
 * l'amont échoue. Partagé par la route zone-flux et la simulation.
 */
export async function repliLocalZoneFlux(env, requestUrl, spec, bbox, { clock = () => Date.now(), fetcher, zoom = 1, details = null } = {}) {
  const fetcherFn = fetcher || env?.ASSETS?.fetch?.bind(env.ASSETS);
  const fallback = await readLocalFallback(env, requestUrl, spec, bbox, { clock, fetcher: fetcherFn });
  if (!fallback) return null;
  const records = Array.isArray(fallback.records) ? fallback.records : [];
  return {
    ok: true,
    fallback: true,
    fallbackLayer: fallback.id,
    fallbackFiles: fallback.files,
    fallbackMissingParts: fallback.missingParts,
    blocked: details,
    layer: spec.key,
    layerId: spec.id,
    label: spec.label,
    unit: spec.unit,
    provider: spec.key,
    geometryKind: fallback.geometryKind,
    bbox,
    zoom,
    objects: records.length,
    objectsRead: records.length,
    placed: records.length,
    unplaced: 0,
    matched: records.length,
    pages: 0,
    bytes: fallback.bytes,
    latencyMs: fallback.latencyMs,
    cached: false,
    complete: true,
    fetchedAt: new Date(clock()).toISOString(),
    source: {
      name: `Repli local existant (${fallback.id})`,
      endpoint: `/data/layers/${fallback.id}.json`,
      license: 'Licence Ouverte 2.0',
    },
    features: records,
  };
}


async function readLocalFallback(env, requestUrl, spec, bbox, { clock, fetcher }) {
  if (!spec?.fallbackLayer) return null;
  const started = clock();
  const fallbackId = spec.fallbackLayer;
  const files = [];
  const missingParts = [];
  const payloads = [];
  let bytes = 0;
  try {
    const manifestPath = `/data/layers/${fallbackId}.json`;
    const manifest = await readAssetJson(env, requestUrl, manifestPath, fetcher);
    if (!manifest) return null;
    bytes += manifest.bytes;
    files.push(manifestPath);
    payloads.push(manifest.payload);
    const parts = Array.isArray(manifest.payload?.parts) ? manifest.payload.parts : [];
    const partFiles = parts
      .map((part) => (typeof part === 'string' ? part : part?.file))
      .filter(Boolean);
    for (const file of partFiles) {
      const path = `/data/layers/${file}`;
      const part = await readAssetJson(env, requestUrl, path, fetcher);
      if (!part) {
        missingParts.push(file);
        continue;
      }
      bytes += part.bytes;
      files.push(path);
      payloads.push(part.payload);
    }
  } catch {
    return null;
  }
  const features = [];
  const points = [];
  for (const payload of payloads) {
    if (!payload) continue;
    // Ne jamais étaler un gros tableau avec `push(...rows)` : 165 844 points
    // dépassent la pile d'appels du Worker. On concatène par boucle.
    if (Array.isArray(payload.features)) {
      for (const feature of payload.features) features.push(feature);
    }
    if (Array.isArray(payload.points)) {
      for (const point of payload.points) points.push(point);
    }
    if (Array.isArray(payload.parts)) {
      for (const part of payload.parts) {
        if (part && typeof part === 'object' && Array.isArray(part.points)) {
          for (const point of part.points) points.push(point);
        }
        if (part && typeof part === 'object' && Array.isArray(part.features)) {
          for (const feature of part.features) features.push(feature);
        }
      }
    }
  }
  const featureRows = filterFallbackToBbox(features, bbox);
  const pointRows = filterFallbackToBbox(points, bbox)
    .map((row, index) => normalizePoint(row, fallbackId, index))
    .filter(Boolean);
  // Un fichier local de points agrégés ne porte pas de formes : on garde toutes
  // les formes locales de la zone s'il y en a, sinon tous les points de la zone.
  const records = featureRows.length ? featureRows : pointRows;
  const geometryKind = featureRows.length
    ? (featureRows.some((f) => f.geometry === 'polygon' || f.geometry === 'MultiPolygon') ? 'polygon' : 'line')
    : 'point';
  return {
    id: fallbackId,
    records,
    geometryKind,
    bytes,
    files,
    missingParts,
    latencyMs: Math.max(0, Math.round(clock() - started)),
  };
}

function blockedFromError(error) {
  if (error instanceof ZoneFluxError && error.details) return error.details;
  const message = String(error?.message || error);
  return {
    reason: message,
    request: null,
    responseStatus: null,
    response: message.slice(0, 300),
    objectsRead: 0,
    matched: null,
    pages: 0,
    bytes: 0,
    latencyMs: 0,
  };
}

function summary(blocked) {
  return `${blocked.reason || 'blocage flux'} · objets lus ${blocked.objectsRead ?? 0}`
    + `${blocked.matched != null ? `/${blocked.matched}` : ''} · pages ${blocked.pages ?? 0}`
    + ` · ${blocked.bytes ?? 0} o · ${blocked.latencyMs ?? 0} ms`;
}

export async function zoneFluxRoute(request, env, options = {}) {
  const url = new URL(request.url);
  if (url.pathname !== ZONE_FLUX_ROUTE) return null;
  if (!['GET', 'HEAD'].includes(request.method)) {
    return json(405, { ok: false, error: 'Lecture uniquement' });
  }
  const layer = String(url.searchParams.get('layer') || '').trim();
  const spec = ZONE_FLUX_LAYERS[layer]
    || Object.values(ZONE_FLUX_LAYERS).find((s) => s.id === layer)
    || (layer === 'france-georisques' ? ZONE_FLUX_LAYERS.georisques : null);
  if (!spec) {
    return json(400, {
      ok: false,
      error: `Couche zone inconnue : utilisez ${Object.keys(ZONE_FLUX_LAYERS).join(', ')}`,
    });
  }
  const bbox = parseBbox(url.searchParams.get('bbox'));
  if (!bbox) return json(400, { ok: false, error: 'bbox invalide : w,s,e,n attendus' });
  const zoomRaw = url.searchParams.get('zoom');
  const zoom = zoomRaw == null ? 1 : Number(zoomRaw);
  if (!Number.isFinite(zoom) || zoom <= 0) return json(400, { ok: false, error: 'zoom invalide' });

  const maxGeocodeRaw = url.searchParams.has('maxGeocode') ? Number(url.searchParams.get('maxGeocode')) : options.maxGeocode;
  if (maxGeocodeRaw != null && (!Number.isFinite(maxGeocodeRaw) || maxGeocodeRaw <= 0)) {
    return json(400, { ok: false, error: 'maxGeocode invalide' });
  }
  const clock = options.clock || (() => Date.now());
  const baseFetch = options.fetchImpl || ((...args) => fetch(...args));
  const fetchImpl = withGeopfApiKey(baseFetch, options.geopfApiKey ?? env?.GEOPF_API_KEY);
  const fetcher = options.assetFetch || env?.ASSETS?.fetch?.bind(env.ASSETS);
  const lireEntier = (nom, min) => {
    if (!url.searchParams.has(nom) || url.searchParams.get(nom) === '') return null;
    const raw = String(url.searchParams.get(nom));
    if (!/^\d+$/.test(raw)) return { erreur: `${nom} invalide : entier positif attendu` };
    const value = Number(raw);
    if (!Number.isFinite(value) || value < min) return { erreur: `${nom} invalide : minimum ${min}` };
    return { valeur: value };
  };
  const maxObjectsLu = lireEntier('maxObjects', 1);
  if (maxObjectsLu?.erreur) return json(400, { ok: false, error: maxObjectsLu.erreur });
  const maxPagesLu = lireEntier('maxPages', 1);
  if (maxPagesLu?.erreur) return json(400, { ok: false, error: maxPagesLu.erreur });
  const maxBytesLu = lireEntier('maxBytes', 1);
  if (maxBytesLu?.erreur) return json(400, { ok: false, error: maxBytesLu.erreur });
  const maxCommunesLu = lireEntier('maxCommunes', 1);
  if (maxCommunesLu?.erreur) return json(400, { ok: false, error: maxCommunesLu.erreur });
  const startIndexLu = lireEntier('startIndex', 0);
  if (startIndexLu?.erreur) return json(400, { ok: false, error: startIndexLu.erreur });
  const slicePagesLu = lireEntier('slicePages', 1);
  if (slicePagesLu?.erreur) return json(400, { ok: false, error: slicePagesLu.erreur });
  const startPageLu = lireEntier('startPage', 1);
  if (startPageLu?.erreur) return json(400, { ok: false, error: startPageLu.erreur });
  const melodiIntervalLu = url.searchParams.has('melodiMinIntervalMs')
    ? lireEntier('melodiMinIntervalMs', 0)
    : null;
  if (melodiIntervalLu?.erreur) return json(400, { ok: false, error: melodiIntervalLu.erreur });
  try {
    const result = await queryZoneFlux({
      layerId: spec.key,
      bbox,
      zoom,
      naf: url.searchParams.get('naf'),
      effectif: url.searchParams.get('effectif'),
      fetchImpl,
      clock,
      cache: options.cache,
      cacheTtlMs: options.cacheTtlMs,
      maxObjects: maxObjectsLu?.valeur ?? options.maxObjects ?? SANS_PLAFOND,
      maxPages: maxPagesLu?.valeur ?? options.maxPages ?? SANS_PLAFOND,
      maxBytes: maxBytesLu?.valeur ?? options.maxBytes ?? SANS_PLAFOND,
      maxCommunes: maxCommunesLu?.valeur ?? options.maxCommunes ?? SANS_PLAFOND,
      maxGeocode: maxGeocodeRaw ?? SANS_PLAFOND,
      melodiMinIntervalMs: melodiIntervalLu?.valeur ?? options.melodiMinIntervalMs,
      aggregate: Boolean(options.aggregate || url.searchParams.get('aggregate') === '1'),
      forceRefresh: Boolean(options.forceRefresh || url.searchParams.get('refresh') === '1'),
      startIndex: startIndexLu?.valeur ?? options.startIndex ?? 0,
      slicePages: slicePagesLu?.valeur ?? options.slicePages ?? null,
      startPage: startPageLu?.valeur ?? options.startPage ?? 1,
    });
    return jsonFlux(200, request.method === 'HEAD' ? {} : result, {
      'Cache-Control': 'public, max-age=60',
      'X-Zone-Flux-Cache': result.cached ? 'hit' : 'miss',
    });
  } catch (error) {
    const details = blockedFromError(error);
    const fallback = await readLocalFallback(env, request.url, spec, bbox, { clock, fetcher });
    if (fallback && fallback.records.length) {
      const body = {
        ok: true,
        fallback: true,
        fallbackLayer: fallback.id,
        fallbackFiles: fallback.files,
        fallbackMissingParts: fallback.missingParts,
        blocked: details,
        layer: spec.key,
        layerId: spec.id,
        label: spec.label,
        unit: spec.unit,
        provider: spec.key,
        geometryKind: fallback.geometryKind,
        bbox,
        zoom,
        objects: fallback.records.length,
        objectsRead: fallback.records.length,
        placed: fallback.records.length,
        unplaced: 0,
        matched: fallback.records.length,
        pages: 0,
        bytes: fallback.bytes,
        latencyMs: fallback.latencyMs,
        cached: false,
        complete: true,
        fetchedAt: new Date(clock()).toISOString(),
        source: {
          name: `Repli local existant (${fallback.id})`,
          endpoint: `/data/layers/${fallback.id}.json`,
          license: 'Licence Ouverte 2.0',
        },
        features: fallback.records,
      };
      return json(200, request.method === 'HEAD' ? {} : body, { 'Cache-Control': 'no-store' });
    }
    // Repli existant sans objet dans la zone : on renvoie explicitement zéro
    // objet de repli et le blocage chiffré (pas une réponse d'erreur muette).
    if (fallback) {
      const body = {
        ok: true,
        fallback: true,
        fallbackLayer: fallback.id,
        fallbackFiles: fallback.files,
        fallbackMissingParts: fallback.missingParts,
        blocked: details,
        layer: spec.key,
        layerId: spec.id,
        label: spec.label,
        unit: spec.unit,
        provider: spec.key,
        geometryKind: fallback.geometryKind,
        bbox,
        zoom,
        objects: 0,
        objectsRead: 0,
        placed: 0,
        unplaced: 0,
        matched: 0,
        pages: 0,
        bytes: fallback.bytes,
        latencyMs: fallback.latencyMs,
        cached: false,
        complete: true,
        fetchedAt: new Date(clock()).toISOString(),
        source: {
          name: `Repli local existant (${fallback.id})`,
          endpoint: `/data/layers/${fallback.id}.json`,
          license: 'Licence Ouverte 2.0',
        },
        features: [],
      };
      return json(200, request.method === 'HEAD' ? {} : body, { 'Cache-Control': 'no-store' });
    }
    const upstreamStatus = Number.isFinite(Number(details.responseStatus)) ? Number(details.responseStatus) : null;
    const saturated = details.saturated === true || upstreamStatus === 429;
    const transitoire = !saturated && (
      details.transitoire === true
      || details.type === 'transitoire'
      || estStatutTransitoire(upstreamStatus)
    );
    const type = saturated ? 'saturation' : transitoire ? 'transitoire' : 'definitif';
    const code = saturated ? 'SOURCE_SATUREE' : transitoire ? 'SOURCE_TRANSITOIRE' : 'SOURCE_EN_ECHEC';
    const retryRaw = Number(details.retryAfterSeconds);
    const retryAfterSeconds = saturated
      ? Math.max(1, Math.ceil(retryRaw || 5))
      : (transitoire && Number.isFinite(retryRaw) && retryRaw > 0 ? Math.ceil(retryRaw) : null);
    const objectsRead = Number(details.objectsRead ?? 0);
    const requestedStartPage = Math.max(1, Math.trunc(Number(startPageLu?.valeur ?? options.startPage ?? url.searchParams.get('startPage') ?? 1) || 1));
    const requestedStartIndex = Math.max(0, Math.trunc(Number(startIndexLu?.valeur ?? options.startIndex ?? url.searchParams.get('startIndex') ?? 0) || 0));
    const avecPage = spec.key === 'entreprises' || url.searchParams.has('startPage');
    const avecIndex = url.searchParams.has('startIndex') || spec.key === 'ban';
    const resumePage = avecPage ? Math.max(1, Math.trunc(Number(details.resumePage) || requestedStartPage)) : null;
    const resumeIndex = avecIndex ? Math.max(0, Math.trunc(Number(details.resumeIndex ?? requestedStartIndex) || 0)) : null;
    const curseur = resumePage != null
      ? { startPage: resumePage }
      : resumeIndex != null ? { startIndex: resumeIndex } : null;
    const blocked = {
      ...details,
      type,
      code,
      transitoire,
      saturated,
      objectsRead,
      ...(retryAfterSeconds != null ? { retryAfterSeconds } : {}),
      ...(resumePage != null ? { resumePage } : {}),
      ...(resumeIndex != null ? { resumeIndex } : {}),
      ...(curseur != null ? { curseur } : {}),
    };
    const matched = details.matched ?? null;
    const messageErreur = saturated
      ? `Source saturée, réessai dans ${retryAfterSeconds} s · objets déjà lus ${objectsRead}${matched != null ? `/${matched}` : ''}`
      : transitoire
        ? `Source temporairement indisponible, reprise possible${retryAfterSeconds != null ? ` dans ${retryAfterSeconds} s` : ''} · objets déjà lus ${objectsRead}${matched != null ? `/${matched}` : ''}${resumePage != null ? ` · reprise page ${resumePage}` : ''}`
        : summary(blocked);
    const body = {
      ok: false,
      code,
      type,
      saturated,
      transitoire,
      ...(retryAfterSeconds != null ? { retryAfterSeconds } : {}),
      objectsRead,
      matched,
      ...(resumePage != null ? { resumePage } : {}),
      ...(resumeIndex != null ? { resumeIndex } : {}),
      ...(curseur != null ? { curseur } : {}),
      error: messageErreur,
      blocked,
      layer: spec.key,
      layerId: spec.id,
      fallbackLayer: spec.fallbackLayer || null,
    };
    return json(503, request.method === 'HEAD' ? {} : body, {
      'Cache-Control': 'no-store',
      ...(retryAfterSeconds != null ? { 'Retry-After': String(retryAfterSeconds) } : {}),
    });
  }
}

export async function zoneSourcesRoute(request, env, options = {}) {
  const url = new URL(request.url);
  if (url.pathname !== ZONE_SOURCES_ROUTE) return null;
  if (!['GET', 'HEAD'].includes(request.method)) {
    return json(405, { ok: false, error: 'Lecture uniquement' });
  }
  const country = String(url.searchParams.get('country') || '').trim();
  if (!country) return json(400, { ok: false, error: 'country requis (code ou nom)' });
  const bboxRaw = url.searchParams.get('bbox');
  const bbox = bboxRaw == null ? null : parseBbox(bboxRaw);
  if (bboxRaw != null && !bbox) return json(400, { ok: false, error: 'bbox invalide : w,s,e,n attendus' });
  const queriesParam = url.searchParams.getAll('q').filter(Boolean);
  const queries = queriesParam.length
    ? queriesParam.flatMap((q) => q.split(',')).map((q) => q.trim()).filter(Boolean)
    : undefined;
  const limit = url.searchParams.has('limit') ? Number(url.searchParams.get('limit')) : options.limit;
  if (limit != null && (!Number.isFinite(limit) || limit <= 0)) return json(400, { ok: false, error: 'limit invalide' });
  const maxProbes = url.searchParams.has('maxProbes') ? Number(url.searchParams.get('maxProbes')) : options.maxProbes;
  if (maxProbes != null && (!Number.isFinite(maxProbes) || maxProbes <= 0)) return json(400, { ok: false, error: 'maxProbes invalide' });
  const clock = options.clock || (() => Date.now());
  const fetchImpl = options.fetchImpl || ((...args) => fetch(...args));
  try {
    const result = await discoverZoneSources({
      country,
      bbox,
      queries,
      limit,
      maxProbes,
      timeoutMs: options.timeoutMs,
      maxProbeBytes: options.maxProbeBytes,
      fetchImpl,
      clock,
      cache: options.cache,
      cacheTtlMs: options.cacheTtlMs,
      forceRefresh: Boolean(options.forceRefresh || url.searchParams.get('refresh') === '1'),
    });
    return json(200, request.method === 'HEAD' ? {} : result, {
      'Cache-Control': 'public, max-age=60',
      'X-Zone-Sources-Cache': result.cached ? 'hit' : 'miss',
    });
  } catch (error) {
    const details = blockedFromError(error);
    return json(503, {
      ok: false,
      error: summary(details),
      blocked: details,
      country,
    });
  }
}

export async function zoneTravelRoute(request, env, options = {}) {
  const url = new URL(request.url);
  if (url.pathname !== ZONE_TRAVEL_ROUTE) return null;
  if (!['GET', 'HEAD'].includes(request.method)) {
    return json(405, { ok: false, error: 'Lecture uniquement' });
  }
  const clock = options.clock || (() => Date.now());
  const fetchImpl = options.fetchImpl || ((...args) => fetch(...args));
  const forceRefresh = Boolean(options.forceRefresh || url.searchParams.get('refresh') === '1');
  const q = url.searchParams.get('q');
  const maxPointsRaw = url.searchParams.has('maxPoints') ? Number(url.searchParams.get('maxPoints')) : options.maxPoints;
  if (maxPointsRaw != null && (!Number.isFinite(maxPointsRaw) || maxPointsRaw < 2)) {
    return json(400, { ok: false, error: 'maxPoints invalide (>= 2)' });
  }
  try {
    let result;
    if (q != null) {
      if (!q.trim()) return json(400, { ok: false, error: 'q vide' });
      result = await geocodeQuery(q, { fetchImpl, clock, forceRefresh });
      return json(200, request.method === 'HEAD' ? {} : result, {
        'Cache-Control': 'public, max-age=60',
        'X-Zone-Travel-Cache': result.cached ? 'hit' : 'miss',
      });
    }
    const pointsParam = url.searchParams.getAll('points').filter(Boolean);
    const points = pointsParam.length > 1 ? pointsParam : (pointsParam[0] || url.searchParams.getAll('point').join(';') || null);
    const fromAddress = url.searchParams.get('fromAddress') || url.searchParams.get('from_address');
    const toAddress = url.searchParams.get('toAddress') || url.searchParams.get('to_address');
    result = await queryZoneTravel({
      from: url.searchParams.get('from'),
      to: url.searchParams.get('to'),
      points,
      fromAddress,
      toAddress,
      profile: url.searchParams.get('profile'),
      optimization: url.searchParams.get('optimization'),
      fetchImpl,
      clock,
      cache: options.travelCache || options.cache,
      maxPoints: maxPointsRaw ?? SANS_PLAFOND,
      forceRefresh,
    });
    return json(200, request.method === 'HEAD' ? {} : result, {
      'Cache-Control': 'public, max-age=60',
      'X-Zone-Travel-Cache': result.cached ? 'hit' : 'miss',
    });
  } catch (error) {
    const details = blockedFromError(error);
    return json(503, {
      ok: false,
      error: summary(details),
      blocked: details,
      route: ZONE_TRAVEL_ROUTE,
    });
  }
}

export async function zoneReferentialsRoute(request, env, options = {}) {
  const url = new URL(request.url);
  if (url.pathname !== ZONE_REFERENTIALS_ROUTE) return null;
  if (!['GET', 'HEAD'].includes(request.method)) {
    return json(405, { ok: false, error: 'Lecture uniquement' });
  }
  const name = String(url.searchParams.get('name') || 'naf').trim().toLowerCase();
  if (!ZONE_REFERENTIAL_NAMES.includes(name)) return json(400, { ok: false, error: `name=${ZONE_REFERENTIAL_NAMES.join(' ou name=')} attendu` });
  const clock = options.clock || (() => Date.now());
  const fetchImpl = options.fetchImpl || ((...args) => fetch(...args));
  try {
    const loader = name === 'effectif' ? loadEffectifReferential : loadNafReferential;
    const result = await loader({
      fetchImpl,
      clock,
      forceRefresh: Boolean(options.forceRefresh || url.searchParams.get('refresh') === '1'),
    });
    const body = {
      ok: true,
      name,
      count: result.count,
      categories: result.categories,
      source: result.source,
      request: result.request,
      bytes: result.bytes,
      latencyMs: result.latencyMs,
      cached: result.cached,
    };
    return json(200, request.method === 'HEAD' ? {} : body, {
      'Cache-Control': 'public, max-age=300',
      'X-Zone-Flux-Cache': result.cached ? 'hit' : 'miss',
    });
  } catch (error) {
    const details = blockedFromError(error);
    return json(503, {
      ok: false,
      error: summary(details),
      blocked: details,
      name,
    });
  }
}

export { resetZoneDiscoveryCaches, resetZoneBusinessCaches };
export default zoneFluxRoute;
