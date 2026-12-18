/**
 * Route HTTP du flux WFS par zone.
 *
 * `GET /api/atlas/wfs-zone?layer=roads&bbox=2.3,48.84,2.36,48.87&zoom=500`
 * lit GetCapabilities, interroge la seule zone visible page par page, renvoie
 * les tracés complets et les mesures. En cas d'échec WFS, la couche locale
 * existante (`rivers`, `lakes`) sert de repli sans être modifiée ; sinon la
 * réponse est un blocage chiffré (objets lus, demande, réponse, octets,
 * latence), jamais une couche tronquée en silence.
 */
import {
  DEFAULT_WFS_ENDPOINT,
  FLUX_LAYERS,
  WFS_ALLOWED_HOSTS,
  resolveWfsFluxLayer,
  WfsFluxError,
  filterRecordsToBbox,
  WFS_STREAM_MAX_BYTES,
  parseBbox,
  queryZone,
  queryZoneStream,
  queryZoneRaw,
  queryZoneDirect,
  WFS_RAW_SLICE_PAGES,
  withGeopfApiKey,
} from '../src/layers/franceIgn/wfsFlux.js';

export const WFS_ZONE_ROUTE = '/api/atlas/wfs-zone';

const STATUTS_WFS_TRANSITOIRES = Object.freeze([408, 425, 500, 502, 503, 504, 520, 522, 523, 524, 529]);

function estStatutWfsTransitoire(status) {
  if (status == null || status === '') return true;
  const value = Number(status);
  if (!Number.isFinite(value)) return true;
  return STATUTS_WFS_TRANSITOIRES.includes(value);
}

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

export function allowedWfsEndpoint(value) {
  let url;
  try {
    url = new URL(String(value || ''));
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  if (!WFS_ALLOWED_HOSTS.has(url.hostname)) return null;
  return url.href;
}

async function readLocalFallback(env, requestUrl, layerKey, bbox, { clock, fetcher }) {
  const spec = resolveWfsFluxLayer(layerKey);
  const fallbackId = spec?.fallbackLayer;
  if (!fallbackId || typeof fetcher !== 'function') return null;
  const path = `/data/layers/${fallbackId}.json`;
  const request = new Request(new URL(path, requestUrl), { method: 'GET' });
  const started = clock();
  try {
    const response = await fetcher(request);
    if (!response?.ok) return null;
    const text = typeof response.text === 'function' ? await response.text() : JSON.stringify(await response.json());
    const payload = JSON.parse(text);
    const features = filterRecordsToBbox(Array.isArray(payload?.features) ? payload.features : [], bbox);
    return {
      id: fallbackId,
      features,
      bytes: new TextEncoder().encode(text).byteLength,
      latencyMs: Math.max(0, Math.round(clock() - started)),
      geometry: payload?.features?.some((f) => f.geometry === 'polygon') ? 'polygon' : 'line',
    };
  } catch {
    return null;
  }
}

export async function wfsZoneRoute(request, env, options = {}) {
  const url = new URL(request.url);
  if (url.pathname !== WFS_ZONE_ROUTE) return null;
  if (!['GET', 'HEAD'].includes(request.method)) {
    return json(405, { ok: false, error: 'Lecture uniquement' });
  }
  const layer = String(url.searchParams.get('layer') || '').trim();
  const title = String(url.searchParams.get('title') || '').trim();
  if (!resolveWfsFluxLayer(layer) && !title) {
    return json(400, {
      ok: false,
      error: `Couche WFS inconnue : utilisez ${Object.keys(FLUX_LAYERS).join(', ')} ou le paramètre title`,
    });
  }
  const bbox = parseBbox(url.searchParams.get('bbox'));
  if (!bbox) return json(400, { ok: false, error: 'bbox invalide : w,s,e,n attendus' });
  const zoom = Number(url.searchParams.get('zoom') || 1);
  if (!Number.isFinite(zoom) || zoom <= 0) return json(400, { ok: false, error: 'zoom invalide' });
  const endpoint = allowedWfsEndpoint(url.searchParams.get('endpoint') || DEFAULT_WFS_ENDPOINT);
  if (!endpoint) return json(400, { ok: false, error: 'Endpoint WFS refusé' });
  const startRaw = url.searchParams.get('startIndex');
  let startIndex = null;
  if (startRaw != null && startRaw !== '') {
    if (!/^\d+$/.test(startRaw)) {
      return json(400, { ok: false, error: 'startIndex invalide : entier positif ou nul attendu' });
    }
    startIndex = Number(startRaw);
  }
  const resumeIndexBrut = startIndex;
  const sliceOptions = startIndex != null
    ? { startIndex, slicePages: options.slicePages ?? WFS_RAW_SLICE_PAGES }
    : {};

  const rawBaseFetch = options.fetchImpl || ((...args) => fetch(...args));
  const baseFetch = withGeopfApiKey(rawBaseFetch, options.geopfApiKey ?? env?.GEOPF_API_KEY);
  const fetchImpl = options.fetchImpl ? baseFetch : async (...args) => {
    const freshArgs = () => {
      const [input, init] = args;
      if (!init || !init.signal) return args;
      const { signal: _signal, ...rest } = init;
      return [input, { ...rest, signal: AbortSignal.timeout(120000) }];
    };
    const retry = async () => {
      await new Promise((resolve) => setTimeout(resolve, 700));
      return baseFetch(...freshArgs());
    };
    try {
      const response = await baseFetch(...freshArgs());
      if (response && (response.status === 429 || response.status >= 500)) {
        try { await response.body?.cancel(); } catch { /* corps déjà fermé */ }
        return await retry();
      }
      return response;
    } catch {
      return retry();
    }
  };
  const clock = options.clock || (() => Date.now());
  const fetcher = options.assetFetch || env?.ASSETS?.fetch?.bind(env.ASSETS);

  try {
    const spec = resolveWfsFluxLayer(layer);
    const isWorkerRuntime = typeof WebSocketPair !== 'undefined'
      || (typeof navigator !== 'undefined' && /Cloudflare-Workers/i.test(navigator.userAgent || ''));
    if (request.method === 'GET' && isWorkerRuntime && spec && ['limitesRegions', 'limites', 'limitesEpci'].includes(spec.key)) {
      return await queryZoneDirect({
        layerId: layer || undefined,
        title: title || null,
        endpoint,
        bbox,
        fetchImpl,
        clock,
      });
    }
    if (request.method === 'GET' && isWorkerRuntime && spec && ['limitesEpci', 'limitesCommunes'].includes(spec.key)) {
      const opened = await queryZoneRaw({
        layerId: layer || undefined,
        title: title || null,
        endpoint,
        bbox,
        zoom,
        fetchImpl,
        clock,
        ...sliceOptions,
      });
      return new Response(opened.stream, {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'public, max-age=60',
          'X-WFS-Flux-Cache': 'miss',
          'X-WFS-Stream': '1',
          'X-WFS-Mode': 'raw-relay',
        },
      });
    }
    if (request.method === 'GET' && ['roads', 'waterways'].includes(spec?.key)) {
      // Routes et cours d'eau : relais brut multi-pages, sans plafond applicatif
      // d'objets, de pages ni d'octets ; le comptage source (resultType=hits) et
      // les features lues sont vérifiés avant tout rendu.
      const opened = await queryZoneRaw({
        layerId: layer || undefined,
        title: title || null,
        endpoint,
        bbox,
        zoom,
        fetchImpl,
        clock,
        pageSize: options.pageSize,
        pageConcurrency: options.pageConcurrency,
        ...sliceOptions,
      });
      return new Response(opened.stream, {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'public, max-age=60',
          'X-WFS-Flux-Cache': 'miss',
          'X-WFS-Stream': '1',
          'X-WFS-Mode': 'raw-relay',
        },
      });
    }
    if (request.method === 'GET' && spec?.asLines && startIndex != null) {
      const opened = await queryZoneRaw({
        layerId: layer || undefined,
        title: title || null,
        endpoint,
        bbox,
        zoom,
        fetchImpl,
        clock,
        ...sliceOptions,
      });
      return new Response(opened.stream, {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'public, max-age=60',
          'X-WFS-Flux-Cache': 'miss',
          'X-WFS-Stream': '1',
          'X-WFS-Mode': 'raw-relay',
        },
      });
    }
    if (request.method === 'GET' && spec?.asLines) {
      const opened = await queryZoneStream({
        layerId: layer || undefined,
        title: title || null,
        endpoint,
        bbox,
        zoom,
        fetchImpl,
        clock,
        maxObjects: options.maxObjects,
        maxPages: options.maxPages,
        maxBytes: options.maxBytes ?? WFS_STREAM_MAX_BYTES,
        targetPageBytes: options.targetPageBytes,
      });
      return new Response(opened.stream, {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'public, max-age=60',
          'X-WFS-Flux-Cache': 'miss',
          'X-WFS-Stream': '1',
        },
      });
    }
    const result = await queryZone({
      layerId: layer || undefined,
      title: title || null,
      endpoint,
      bbox,
      zoom,
      fetchImpl,
      clock,
      cache: options.cache,
      cacheTtlMs: options.cacheTtlMs,
      maxObjects: options.maxObjects,
      maxPages: options.maxPages,
      maxBytes: options.maxBytes,
      forceRefresh: Boolean(options.forceRefresh),
      ...sliceOptions,
    });
    const body = request.method === 'HEAD' ? {} : result;
    return json(200, body, {
      'Cache-Control': 'public, max-age=60',
      'X-WFS-Flux-Cache': result.cached ? 'hit' : 'miss',
    });
  } catch (error) {
    const details = error instanceof WfsFluxError
      ? error.details
      : {
          reason: String(error?.message || error),
          request: null,
          responseStatus: null,
          response: String(error?.message || error).slice(0, 300),
          objectsRead: 0,
          matched: null,
          pages: 0,
          bytes: 0,
          latencyMs: 0,
        };
    const fallbackSpec = resolveWfsFluxLayer(layer);
    const fallback = await readLocalFallback(env, request.url, fallbackSpec?.key || layer, bbox, { clock, fetcher });
    if (fallback) {
      const body = {
        ok: true,
        fallback: true,
        fallbackLayer: fallback.id,
        blocked: details,
        layer: layer || null,
        label: fallbackSpec?.label || layer,
        typeName: null,
        crs: null,
        geometryKind: fallback.geometry === 'polygon' ? 'surface' : 'line',
        asLines: Boolean(fallbackSpec?.asLines),
        objects: fallback.features.length,
        objectsRead: fallback.features.length,
        placed: fallback.features.length,
        unplaced: 0,
        matched: fallback.features.length,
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
        features: fallback.features,
      };
      return json(200, request.method === 'HEAD' ? {} : body, { 'Cache-Control': 'no-store' });
    }
    const upstreamStatus = Number.isFinite(Number(details.responseStatus)) ? Number(details.responseStatus) : null;
    const saturated = details.saturated === true || upstreamStatus === 429;
    const transitoire = !saturated && (
      details.transitoire === true
      || details.type === 'transitoire'
      || estStatutWfsTransitoire(upstreamStatus)
    );
    const type = saturated ? 'saturation' : transitoire ? 'transitoire' : 'definitif';
    const code = saturated ? 'SOURCE_SATUREE' : transitoire ? 'SOURCE_TRANSITOIRE' : 'SOURCE_EN_ECHEC';
    const retryRaw = Number(details.retryAfterSeconds);
    const retryAfterSeconds = saturated
      ? Math.max(1, Math.ceil(retryRaw || 5))
      : (transitoire && Number.isFinite(retryRaw) && retryRaw > 0 ? Math.ceil(retryRaw) : null);
    const objectsRead = Number(details.objectsRead ?? 0);
    const matched = details.matched ?? null;
    const resumeIndex = startIndex != null
      ? Math.max(0, Math.trunc(Number(details.resumeIndex ?? resumeIndexBrut) || 0))
      : null;
    const curseur = resumeIndex != null ? { startIndex: resumeIndex } : null;
    const blocked = {
      ...details,
      type,
      code,
      saturated,
      transitoire,
      objectsRead,
      ...(retryAfterSeconds != null ? { retryAfterSeconds } : {}),
      ...(resumeIndex != null ? { resumeIndex } : {}),
      ...(curseur != null ? { curseur } : {}),
    };
    const summary = `${details.reason || 'blocage WFS'} · objets lus ${objectsRead}${matched != null ? `/${matched}` : ''} · ${details.bytes ?? 0} o · ${details.latencyMs ?? 0} ms`;
    const messageErreur = saturated
      ? `Source saturée, réessai dans ${retryAfterSeconds} s · objets déjà lus ${objectsRead}${matched != null ? `/${matched}` : ''}`
      : transitoire
        ? `Source temporairement indisponible, reprise possible${retryAfterSeconds != null ? ` dans ${retryAfterSeconds} s` : ''} · objets lus ${objectsRead}${matched != null ? `/${matched}` : ''}${resumeIndex != null ? ` · reprise curseur ${resumeIndex}` : ''}`
        : summary;
    return json(503, {
      ok: false,
      code,
      type,
      saturated,
      transitoire,
      ...(retryAfterSeconds != null ? { retryAfterSeconds } : {}),
      objectsRead,
      matched,
      ...(resumeIndex != null ? { resumeIndex, curseur } : {}),
      error: messageErreur,
      blocked,
      layer: layer || null,
      fallbackLayer: fallbackSpec?.fallbackLayer || null,
    }, retryAfterSeconds != null ? { 'Retry-After': String(retryAfterSeconds) } : {});
  }
}

export default wfsZoneRoute;
