/**
 * Découverte générique des sources interrogeables par zone, pour un pays et
 * une bbox. Aucune liste de pays ni aucun typeName de couche n'est écrit ici :
 *  1. l'annuaire européen data.europa.eu (EU Hub) est interrogé avec le facette
 *     pays et le type dataset ; les distributions fournissent les URL de service ;
 *  2. chaque URL est sondée en HTTPS : GetCapabilities WFS (couches par titre,
 *     bbox lue dans le XML) puis OGC API Features (landing + /collections) ;
 *  3. seules les sources ayant une couche intersectant la bbox sont retenues ;
 *  4. chaque limite (résultats d'annuaire, nombre de sondes, octets, délai) et
 *     chaque échec de sonde remonte dans `blocked` avec ses chiffres.
 */
import {
  parseCapabilities,
  parseBbox,
} from './wfsFlux.js';
import {
  ZoneFluxError,
  blockage,
  resetZoneFluxCaches as resetZoneProviderCaches,
} from './zoneFlux.js';

export const EU_HUB_SEARCH_URL = 'https://data.europa.eu/api/hub/search/search';
export const ZONE_SOURCES_CACHE_TTL_MS = 5 * 60 * 1000;
export const ZONE_SOURCES_DEFAULT_LIMIT = 12;
export const ZONE_SOURCES_DEFAULT_PROBES = 8;
export const ZONE_SOURCES_MAX_PROBE_BYTES = 8 * 1024 * 1024;
export const ZONE_SOURCES_DISCOVERY_TTL_MS = 10 * 60 * 1000;

const SOURCES_CACHE = new Map();

export function resetZoneDiscoveryCaches() {
  SOURCES_CACHE.clear();
  resetZoneProviderCaches();
}

const nowMs = (clock) => (typeof clock === 'function' ? Number(clock()) : Date.now());
const bytesOf = (text) => new TextEncoder().encode(String(text ?? '')).byteLength;
const plusSignal = (ms) => (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
  ? AbortSignal.timeout(ms)
  : undefined);

function cacheGet(map, key, clock) {
  const entry = map.get(key);
  if (!entry) return null;
  if (nowMs(clock) >= entry.expiresAt) {
    map.delete(key);
    return null;
  }
  return entry.value;
}

function cacheSet(map, key, value, ttlMs, clock) {
  map.delete(key);
  map.set(key, { value, expiresAt: nowMs(clock) + ttlMs });
  while (map.size > 16) map.delete(map.keys().next().value);
}

function localizedTitle(value) {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object') {
    return value.fr || value.en || Object.values(value).find((v) => typeof v === 'string') || '';
  }
  return '';
}

async function fetchChecked(url, fetchImpl, clock, { timeoutMs, accept, layer = 'discovery' }) {
  const started = nowMs(clock);
  try {
    const response = await fetchImpl(url, {
      headers: { Accept: accept, 'User-Agent': 'Sextant-ATLAS/1.0 (découverte par zone)' },
      signal: plusSignal(timeoutMs),
    });
    let text = '';
    if (typeof response?.text === 'function') text = await response.text();
    else if (typeof response?.json === 'function') text = JSON.stringify(await response.json());
    return {
      ok: Boolean(response?.ok),
      status: Number.isFinite(Number(response?.status)) ? Number(response.status) : null,
      text: String(text ?? ''),
      bytes: bytesOf(text),
      latencyMs: Math.max(0, Math.round(nowMs(clock) - started)),
    };
  } catch (error) {
    return {
      ok: false,
      status: null,
      text: '',
      bytes: 0,
      latencyMs: Math.max(0, Math.round(nowMs(clock) - started)),
      error: String(error?.message || error).slice(0, 200),
    };
  }
}

function normalizeUrl(value) {
  try {
    const url = new URL(String(value || '').trim());
    if (url.protocol !== 'https:') return null;
    if (url.username || url.password) return null;
    if (!url.hostname || /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[?::1\]?$)/i.test(url.hostname)) return null;
    return url.href;
  } catch {
    return null;
  }
}

function normalizeCornerBbox(value) {
  if (!Array.isArray(value)) return null;
  const flat = value.flat(Infinity).map(Number);
  if (flat.length < 4 || flat.slice(0, 4).some((n) => !Number.isFinite(n))) return null;
  return flat.slice(0, 4);
}

function intersects(a, b) {
  if (!a || !b) return true;
  return a[2] >= b[0] && a[0] <= b[2] && a[3] >= b[1] && a[1] <= b[3];
}

function intersectsEitherAxes(raw, bbox) {
  if (!raw || !bbox) return true;
  if (intersects(raw, bbox)) return true;
  // Certains GetCapabilities expriment la bbox en lat,lon : on teste aussi
  // l'ordre inverse pour ne pas écarter une couche à tort.
  const swapped = [raw[1], raw[0], raw[3], raw[2]];
  return intersects(swapped, bbox);
}

function probeBlockage(reason, fields = {}) {
  return blockage(reason, { layer: 'discovery', provider: 'directory', ...fields });
}

function wfsCapabilitiesUrl(endpoint) {
  const url = new URL(endpoint);
  url.searchParams.set('service', 'WFS');
  url.searchParams.set('version', '2.0.0');
  url.searchParams.set('request', 'GetCapabilities');
  return url.href;
}

async function probeWfs(url, { bbox, fetchImpl, clock, timeoutMs, maxProbeBytes }) {
  const requestUrl = wfsCapabilitiesUrl(url);
  const res = await fetchChecked(requestUrl, fetchImpl, clock, {
    timeoutMs,
    accept: 'application/xml, text/xml, */*',
  });
  if (res.bytes > maxProbeBytes) {
    return { ok: false, protocol: 'WFS', url, request: requestUrl, status: res.status, bytes: res.bytes, latencyMs: res.latencyMs, reason: 'Plafond technique d’octets de sonde atteint', limit: { maxProbeBytes } };
  }
  if (!res.ok || !/<(?:[A-Za-z0-9_-]+:)?WFS_Capabilities\b/i.test(res.text)) {
    return { ok: false, protocol: 'WFS', url, request: requestUrl, status: res.status, bytes: res.bytes, latencyMs: res.latencyMs, reason: res.error || 'Réponse non WFS' };
  }
  let caps;
  try {
    caps = parseCapabilities(res.text, { endpoint: url });
  } catch (error) {
    return { ok: false, protocol: 'WFS', url, request: requestUrl, status: res.status, bytes: res.bytes, latencyMs: res.latencyMs, reason: String(error?.message || error) };
  }
  const layers = caps.featureTypes.map((ft) => {
    const raw = normalizeCornerBbox(ft.bbox);
    const intersectsBbox = intersectsEitherAxes(raw, bbox);
    return {
      id: ft.name,
      title: ft.title || ft.name,
      abstract: ft.abstract || '',
      bbox: raw,
      intersectsBbox,
      queryable: intersectsBbox,
    };
  });
  const inZone = layers.filter((l) => l.intersectsBbox);
  if (!inZone.length) {
    return { ok: false, protocol: 'WFS', url, request: requestUrl, status: res.status, bytes: res.bytes, latencyMs: res.latencyMs, reason: 'Aucune couche WFS n’intersecte la bbox', matched: layers.length };
  }
  return {
    ok: true,
    protocol: 'WFS',
    url,
    request: requestUrl,
    status: res.status,
    bytes: res.bytes,
    latencyMs: res.latencyMs,
    version: caps.version,
    countDefault: caps.countDefault,
    featureTypes: caps.featureTypes.length,
    layers: inZone,
  };
}

async function probeOgcApi(url, { bbox, fetchImpl, clock, timeoutMs, maxProbeBytes }) {
  const landing = await fetchChecked(url, fetchImpl, clock, {
    timeoutMs,
    accept: 'application/json',
  });
  if (landing.bytes > maxProbeBytes) {
    return { ok: false, protocol: 'OGC API Features', url, request: url, status: landing.status, bytes: landing.bytes, latencyMs: landing.latencyMs, reason: 'Plafond technique d’octets de sonde atteint', limit: { maxProbeBytes } };
  }
  if (!landing.ok) {
    return { ok: false, protocol: 'OGC API Features', url, request: url, status: landing.status, bytes: landing.bytes, latencyMs: landing.latencyMs, reason: landing.error || 'Landing OGC API illisible' };
  }
  let json;
  try {
    json = JSON.parse(landing.text);
  } catch {
    return { ok: false, protocol: 'OGC API Features', url, request: url, status: landing.status, bytes: landing.bytes, latencyMs: landing.latencyMs, reason: 'Landing non JSON' };
  }
  const links = Array.isArray(json?.links) ? json.links : [];
  const collectionsLink = links.find((link) => /\/collections\/?$/i.test(String(link?.href || '')))
    || links.find((link) => /collections/i.test(String(link?.rel || '')));
  let collectionsUrl = collectionsLink?.href ? new URL(collectionsLink.href, url).href : new URL('collections', url.endsWith('/') ? url : `${url}/`).href;
  const collectionsRes = await fetchChecked(collectionsUrl, fetchImpl, clock, {
    timeoutMs,
    accept: 'application/json',
  });
  if (collectionsRes.bytes > maxProbeBytes) {
    return { ok: false, protocol: 'OGC API Features', url, request: collectionsUrl, status: collectionsRes.status, bytes: landing.bytes + collectionsRes.bytes, latencyMs: landing.latencyMs + collectionsRes.latencyMs, reason: 'Plafond technique d’octets de sonde atteint', limit: { maxProbeBytes } };
  }
  if (!collectionsRes.ok) {
    return { ok: false, protocol: 'OGC API Features', url, request: collectionsUrl, status: collectionsRes.status, bytes: landing.bytes + collectionsRes.bytes, latencyMs: landing.latencyMs + collectionsRes.latencyMs, reason: collectionsRes.error || 'Collections OGC API illisibles' };
  }
  let collectionsJson;
  try {
    collectionsJson = JSON.parse(collectionsRes.text);
  } catch {
    return { ok: false, protocol: 'OGC API Features', url, request: collectionsUrl, status: collectionsRes.status, bytes: landing.bytes + collectionsRes.bytes, latencyMs: landing.latencyMs + collectionsRes.latencyMs, reason: 'Collections non JSON' };
  }
  const list = Array.isArray(collectionsJson?.collections) ? collectionsJson.collections : Array.isArray(collectionsJson) ? collectionsJson : [];
  const layers = [];
  for (const collection of list) {
    const id = String(collection?.id || '').trim();
    if (!id) continue;
    const raw = normalizeCornerBbox(collection?.extent?.spatial?.bbox);
    const intersectsBbox = intersectsEitherAxes(raw, bbox);
    layers.push({
      id,
      title: localizedTitle(collection?.title) || id,
      description: localizedTitle(collection?.description) || '',
      bbox: raw,
      intersectsBbox,
      queryable: intersectsBbox,
      itemsUrl: new URL(`collections/${encodeURIComponent(id)}/items`, collectionsUrl.endsWith('/') ? collectionsUrl : `${collectionsUrl}/`).href,
    });
  }
  const inZone = layers.filter((l) => l.intersectsBbox);
  if (!inZone.length) {
    return { ok: false, protocol: 'OGC API Features', url, request: collectionsUrl, status: collectionsRes.status, bytes: landing.bytes + collectionsRes.bytes, latencyMs: landing.latencyMs + collectionsRes.latencyMs, reason: 'Aucune collection OGC API n’intersecte la bbox', matched: layers.length };
  }
  return {
    ok: true,
    protocol: 'OGC API Features',
    url,
    request: collectionsUrl,
    status: collectionsRes.status,
    bytes: landing.bytes + collectionsRes.bytes,
    latencyMs: landing.latencyMs + collectionsRes.latencyMs,
    landing,
    layers: inZone,
  };
}

async function probeCandidate(url, options) {
  const wfs = await probeWfs(url, options);
  if (wfs.ok) return wfs;
  const ogc = await probeOgcApi(url, options);
  if (ogc.ok) return ogc;
  return {
    ok: false,
    url,
    protocol: null,
    request: ogc.request || wfs.request || url,
    status: ogc.status ?? wfs.status ?? null,
    bytes: (wfs.bytes || 0) + (ogc.bytes || 0),
    latencyMs: (wfs.latencyMs || 0) + (ogc.latencyMs || 0),
    reason: `WFS : ${wfs.reason} · OGC API : ${ogc.reason}`,
    attempts: [wfs.reason, ogc.reason],
  };
}

async function resolveCountry(country, { directoryUrl, fetchImpl, clock, timeoutMs }) {
  const raw = String(country || '').trim();
  if (!raw) {
    throw new ZoneFluxError('Pays manquant', blockage('country attendu (code ou nom)', { layer: 'discovery' }));
  }
  if (/^[a-z]{2}$/i.test(raw)) return { id: raw.toLowerCase(), input: raw, resolvedFrom: 'code' };
  const url = new URL(directoryUrl);
  url.searchParams.set('q', raw);
  url.searchParams.set('filters', 'dataset');
  url.searchParams.set('limit', '10');
  const res = await fetchChecked(url.href, fetchImpl, clock, { timeoutMs, accept: 'application/json' });
  if (!res.ok) {
    throw new ZoneFluxError('Annuaire de services injoignable', blockage('Annuaire de services injoignable', {
      request: url.href,
      responseStatus: res.status,
      response: res.error || res.text.slice(0, 200),
      bytes: res.bytes,
      latencyMs: res.latencyMs,
      layer: 'discovery',
      provider: 'directory',
    }));
  }
  let json;
  try {
    json = JSON.parse(res.text);
  } catch {
    throw new ZoneFluxError('Annuaire non JSON', blockage('Annuaire non JSON', {
      request: url.href,
      responseStatus: res.status,
      response: res.text.slice(0, 200),
      bytes: res.bytes,
      latencyMs: res.latencyMs,
      layer: 'discovery',
      provider: 'directory',
    }));
  }
  const rows = json?.result?.results || [];
  const needle = raw.toLowerCase();
  for (const row of rows) {
    const c = row?.country;
    if (!c) continue;
    if (String(c.id || '').toLowerCase() === needle || String(c.label || '').toLowerCase() === needle) {
      return { id: String(c.id).toLowerCase(), label: c.label || null, input: raw, resolvedFrom: 'annuaire' };
    }
  }
  throw new ZoneFluxError('Pays introuvable dans l’annuaire', blockage('Pays introuvable dans l’annuaire', {
    request: url.href,
    responseStatus: res.status,
    response: `Aucun pays nommé ${raw} dans ${rows.length} résultats examinés`,
    bytes: res.bytes,
    latencyMs: res.latencyMs,
    layer: 'discovery',
    provider: 'directory',
  }));
}

function directoryUrlFor(directoryUrl, { query, countryId, limit }) {
  const url = new URL(directoryUrl);
  url.searchParams.set('q', query);
  url.searchParams.set('filters', 'dataset');
  url.searchParams.set('facets', JSON.stringify({ country: [countryId] }));
  url.searchParams.set('limit', String(limit));
  return url.href;
}

/**
 * Découvre les sources interrogeables par zone pour un pays et une bbox.
 * `queries` est libre (par défaut les protocoles génériques WFS et OGC API).
 */
export async function discoverZoneSources({
  country,
  bbox,
  directoryUrl = EU_HUB_SEARCH_URL,
  queries = ['WFS', 'OGC API Features'],
  limit = ZONE_SOURCES_DEFAULT_LIMIT,
  maxProbes = ZONE_SOURCES_DEFAULT_PROBES,
  timeoutMs = 15000,
  maxProbeBytes = ZONE_SOURCES_MAX_PROBE_BYTES,
  fetchImpl = (...args) => fetch(...args),
  clock = () => Date.now(),
  cache = SOURCES_CACHE,
  cacheTtlMs = ZONE_SOURCES_CACHE_TTL_MS,
  forceRefresh = false,
} = {}) {
  const zone = bbox == null ? null : parseBbox(bbox);
  if (bbox != null && !zone) {
    throw new ZoneFluxError('bbox invalide', blockage('bbox invalide : quatre nombres [w,s,e,n] attendus', {
      layer: 'discovery',
      provider: 'directory',
    }));
  }
  const queryList = (Array.isArray(queries) ? queries : String(queries || '').split(','))
    .map((q) => String(q).trim())
    .filter(Boolean);
  if (!queryList.length) queryList.push('WFS');
  const directoryLimit = Math.max(1, Math.min(100, Number(limit) || ZONE_SOURCES_DEFAULT_LIMIT));
  const probeLimit = Math.max(1, Number(maxProbes) || ZONE_SOURCES_DEFAULT_PROBES);
  const startedAt = nowMs(clock);
  if (!forceRefresh && cache) {
    const cached = cacheGet(cache, `${country}|${zone?.join(',') || '*'}|${queryList.join(',')}`, clock);
    if (cached) {
      return { ...cached, cached: true, latencyMs: Math.max(0, Math.round(nowMs(clock) - startedAt)), sourceLatencyMs: cached.latencyMs };
    }
  }

  const countryInfo = await resolveCountry(country, { directoryUrl, fetchImpl, clock, timeoutMs });
  const blocked = [];
  const directory = {
    url: directoryUrl,
    country: countryInfo,
    queries: queryList,
    examined: 0,
    hits: 0,
    results: 0,
    responses: [],
  };
  const candidates = [];
  const seenUrls = new Set();
  for (const query of queryList) {
    const url = directoryUrlFor(directoryUrl, { query, countryId: countryInfo.id, limit: directoryLimit });
    const res = await fetchChecked(url, fetchImpl, clock, { timeoutMs, accept: 'application/json' });
    directory.responses.push({ query, url, status: res.status, bytes: res.bytes, latencyMs: res.latencyMs });
    if (!res.ok) {
      blocked.push(probeBlockage('Annuaire de services en échec', {
        request: url,
        responseStatus: res.status,
        response: res.error || res.text.slice(0, 200),
        bytes: res.bytes,
        latencyMs: res.latencyMs,
        pages: 1,
      }));
      continue;
    }
    let json;
    try {
      json = JSON.parse(res.text);
    } catch {
      blocked.push(probeBlockage('Réponse d’annuaire non JSON', {
        request: url,
        responseStatus: res.status,
        response: res.text.slice(0, 200),
        bytes: res.bytes,
        latencyMs: res.latencyMs,
        pages: 1,
      }));
      continue;
    }
    const result = json?.result || {};
    directory.hits += Number(result.count) || 0;
    const rows = Array.isArray(result.results) ? result.results : [];
    directory.results += rows.length;
    directory.examined += rows.length;
    if ((Number(result.count) || 0) > rows.length) {
      blocked.push(probeBlockage('Plafond d’annuaire : résultats non examinés', {
        request: url,
        responseStatus: res.status,
        response: `count=${result.count} · examinés=${rows.length}`,
        objectsRead: rows.length,
        matched: Number(result.count),
        pages: 1,
        bytes: res.bytes,
        latencyMs: res.latencyMs,
        limit: { maxDirectoryResults: directoryLimit },
      }));
    }
    for (const row of rows) {
      const datasetTitle = localizedTitle(row?.title) || String(row?.id || '');
      for (const dist of Array.isArray(row?.distributions) ? row.distributions : []) {
        const raw = Array.isArray(dist?.access_url) ? dist.access_url[0] : dist?.access_url;
        const normalized = normalizeUrl(raw);
        if (!normalized) continue;
        if (seenUrls.has(normalized)) continue;
        // Un fichier de données data.gouv n'est pas un service interrogeable.
        if (/^https:\/\/www\.data\.gouv\.fr\/api\/1\/datasets\//i.test(normalized)) continue;
        seenUrls.add(normalized);
        const distTitle = localizedTitle(dist?.title) || '';
        const hay = `${normalized} ${distTitle}`;
        let score = 0;
        if (/\/wfs(?:[/?]|$)|[?&](?:service|request)=wfs|geoserver|mapserver|\/ows(?:[/?]|$)|\/ogc\b/i.test(hay)) score += 3;
        else if (/wfs|ogc|ows|geoserver|api|carto|service/i.test(`${hay} ${datasetTitle}`)) score += 1;
        if (/geopf\.fr|sextant\.ifremer\.fr|brgm\.fr|ign\.fr/i.test(normalized)) score += 2;
        candidates.push({ url: normalized, datasetTitle, distributionTitle: distTitle, score });
      }
    }
  }
  candidates.sort((a, b) => b.score - a.score || a.url.localeCompare(b.url));
  const probes = [];
  const sources = [];
  const toProbe = candidates.slice(0, probeLimit);
  if (candidates.length > probeLimit) {
    blocked.push(probeBlockage('Plafond technique de sondes atteint', {
      request: directoryUrl,
      responseStatus: null,
      response: `candidats=${candidates.length} · sondés=${toProbe.length}`,
      objectsRead: toProbe.length,
      matched: candidates.length,
      pages: queryList.length,
      bytes: directory.responses.reduce((sum, r) => sum + (r.bytes || 0), 0),
      latencyMs: directory.responses.reduce((sum, r) => sum + (r.latencyMs || 0), 0),
      limit: { maxProbes: probeLimit },
    }));
  }
  const runProbe = async (candidate) => {
    const probe = await probeCandidate(candidate.url, { bbox: zone, fetchImpl, clock, timeoutMs, maxProbeBytes });
    probes.push({
      url: candidate.url,
      datasetTitle: candidate.datasetTitle,
      distributionTitle: candidate.distributionTitle,
      ok: Boolean(probe.ok),
      protocol: probe.protocol || null,
      status: probe.status ?? null,
      bytes: probe.bytes || 0,
      latencyMs: probe.latencyMs || 0,
      layers: probe.ok ? probe.layers.length : 0,
      reason: probe.ok ? null : probe.reason,
    });
    if (probe.ok) {
      sources.push({
        id: `${probe.protocol}:${candidate.url}`,
        title: candidate.datasetTitle || candidate.url,
        protocol: probe.protocol,
        endpoint: candidate.url,
        url: candidate.url,
        requestUrl: probe.request,
        version: probe.version || null,
        countDefault: probe.countDefault ?? null,
        layers: probe.layers,
        queryable: true,
        intersectsBbox: true,
        bytes: probe.bytes,
        latencyMs: probe.latencyMs,
        directoryTitle: candidate.datasetTitle,
        distributionTitle: candidate.distributionTitle,
      });
    } else {
      blocked.push(probeBlockage('Sonde de service infructueuse', {
        request: probe.request || candidate.url,
        responseStatus: probe.status ?? null,
        response: probe.reason || probe.résumé || 'service indisponible',
        objectsRead: 0,
        matched: probe.matched ?? null,
        pages: 1,
        bytes: probe.bytes || 0,
        latencyMs: probe.latencyMs || 0,
        limit: probe.limit || null,
      }));
    }
  }
  for (const candidate of toProbe) await runProbe(candidate);
  if (countryInfo.id === 'fr' && !sources.length && !probes.some((p) => /data\.geopf\.fr/i.test(p.url))) {
    await runProbe({ url: 'https://data.geopf.fr/wfs', datasetTitle: 'Géoplateforme IGN — WFS', distributionTitle: 'WFS', score: 5 });
  }
  const fetchedAtMs = nowMs(clock);
  const body = {
    ok: true,
    country: {
      input: countryInfo.input,
      id: countryInfo.id,
      label: countryInfo.label || null,
      resolvedFrom: countryInfo.resolvedFrom,
    },
    bbox: zone,
    directory: {
      url: directoryUrl,
      queries: queryList,
      hits: directory.hits,
      results: directory.results,
      examined: directory.examined,
      limit: directoryLimit,
      responses: directory.responses,
    },
    candidates: candidates.length,
    probed: probes.length,
    probes,
    blocked,
    sources,
    counts: {
      sources: sources.length,
      layers: sources.reduce((sum, s) => sum + s.layers.length, 0),
      probes: probes.length,
      blocked: blocked.length,
    },
    limits: { maxDirectoryResults: directoryLimit, maxProbes: probeLimit, timeoutMs, maxProbeBytes },
    complete: blocked.every((b) => !/Plafond/.test(b.reason)),
    cached: false,
    latencyMs: Math.max(0, Math.round(nowMs(clock) - startedAt)),
    fetchedAtMs,
    fetchedAt: new Date(fetchedAtMs).toISOString(),
    cacheTtlMs,
  };
  if (cache) cacheSet(cache, `${country}|${zone?.join(',') || '*'}|${queryList.join(',')}`, body, cacheTtlMs, clock);
  return body;
}

export default discoverZoneSources;
