/* ATLAS — flux par zone BAN, Cadastre, DVF, Géorisques, Entreprises, Population, Permis.
 *
 * Chaque couche demande au serveur la seule bbox visible :
 * GET /api/atlas/zone-flux?layer=…&bbox=w,s,e,n&zoom=… . Le serveur interroge
 * la source en direct pour cette zone (WFS BAN/Géorisques, API cadastre
 * Etalab par commune, fichiers DVF ciblés par commune), pagine tout et renvoie
 * les objets complets. En cas d'échec, la couche locale existante reste le
 * repli. Aucun jeu entier n'est téléchargé ni stocké ici.
 */
(function () {
  'use strict';

  const RAD = Math.PI / 180;
  const LAYERS = {
    'fr-ban-adresses': {
      id: 'fr-ban-adresses',
      key: 'ban',
      label: 'Adresses (BAN — flux par zone)',
      unit: 'adresses',
      fallback: 'fr-ban-adresses',
      color: 'rgba(129,230,191,.88)',
      geometry: 'points',
      minZoom: 250,
      source: 'Base Adresse Nationale — WFS data.geopf.fr, requête bbox (Licence Ouverte 2.0)',
    },
    'fr-cadastre-parcels': {
      id: 'fr-cadastre-parcels',
      key: 'cadastre',
      label: 'Parcelles cadastrales (Etalab — flux par commune)',
      unit: 'parcelles',
      fallback: 'fr-cadastre-parcels',
      color: 'rgba(126,224,200,.42)',
      geometry: 'polygons',
      minZoom: 180,
      source: 'API Cadastre Etalab — parcelles par commune (Licence Ouverte 2.0)',
    },
    'fr-dvf-sales': {
      id: 'fr-dvf-sales',
      key: 'dvf',
      label: 'Ventes immobilières (DVF — flux par commune)',
      unit: 'ventes',
      fallback: 'fr-dvf-sales',
      color: 'rgba(220,245,135,.85)',
      geometry: 'points',
      minZoom: 250,
      source: 'DVF — fichiers communaux ciblés par millésime (Licence Ouverte 2.0)',
    },
    'fr-georisques-risks': {
      id: 'fr-georisques-risks',
      key: 'georisques',
      label: 'Risques localisés (Géorisques — flux WFS par zone)',
      unit: 'objets',
      fallback: 'fr-georisques-risks',
      color: 'rgba(226,107,92,.45)',
      geometry: 'mixed',
      minZoom: 120,
      source: 'Géorisques WFS — dangers par zone (Licence Ouverte 2.0)',
    },
    'fr-entreprises': {
      id: 'fr-entreprises',
      key: 'entreprises',
      label: 'Entreprises et établissements actifs (SIRENE — flux par zone)',
      unit: 'établissements',
      fallback: 'fr-entreprises',
      color: 'rgba(255,186,107,.9)',
      geometry: 'points',
      minZoom: 120,
      cursor: true,
      filters: ['naf', 'effectif'],
      source: 'API Recherche d’Entreprises (SIRENE) — flux par zone, filtres NAF/effectif (Licence Ouverte 2.0)',
    },
    'fr-population-communes': {
      id: 'fr-population-communes',
      key: 'population',
      label: 'Population légale par commune (INSEE Melodi — flux par zone)',
      unit: 'communes',
      fallback: 'fr-population-communes',
      color: 'rgba(180,196,255,.9)',
      geometry: 'points',
      minZoom: 80,
      source: 'INSEE Melodi — populations légales par commune, millésime le plus récent (Licence Ouverte 2.0)',
    },
    'fr-permis-construire': {
      id: 'fr-permis-construire',
      cursor: true,
      key: 'permis',
      label: 'Permis de construire et autorisations d’urbanisme (Sitadel / SDES — flux par commune)',
      unit: 'autorisations',
      fallback: 'fr-permis-construire',
      color: 'rgba(242,143,183,.9)',
      geometry: 'points',
      minZoom: 160,
      source: 'SDES DiDo / Sitadel — autorisations d’urbanisme par commune (Licence Ouverte 2.0)',
    },
  };

  const has = (id) => Object.prototype.hasOwnProperty.call(LAYERS, id);
  const layer = (id) => LAYERS[id] || null;
  const color = (id) => LAYERS[id]?.color || null;
  const minZoom = (id) => LAYERS[id]?.minZoom || 1;
  const use = (id, cam) => has(id) && Number(cam?.zoom || 1) >= minZoom(id);

  function catalog() {
    const readAt = new Date().toISOString();
    return Object.values(LAYERS).map((item) => ({
      id: item.id,
      label: item.label,
      unit: item.unit,
      count: 0,
      bytes: 0,
      readAt,
      source: item.source,
      license: 'Licence Ouverte 2.0',
      geometry: item.geometry === 'polygons' ? 'polygon' : item.geometry === 'points' ? 'point' : 'mixed',
      flux: true,
      zoneFlux: true,
    }));
  }

  function unprojectAt(cam, x, y) {
    const R = Math.min(cam.W * 0.46, cam.H * (cam.W < 750 ? 0.32 : 0.43)) * cam.zoom;
    const flat = cam.lens === 'Carte';
    const qx = (x - cam.CX) / R;
    const qy = (cam.CY - y) / R;
    if (flat) {
      const la = cam.lat * RAD + (qy * Math.PI) / 1.92;
      const lo = (qx * Math.PI) / 1.85 + cam.lon * RAD;
      if (Math.abs(qx) > 1.85 || Math.abs(la) > Math.PI / 2) return null;
      return { lat: la / RAD, lon: ((lo / RAD + 540) % 360) - 180 };
    }
    const r2 = qx * qx + qy * qy;
    if (r2 > 1) return null;
    const z = Math.sqrt(Math.max(0, 1 - r2));
    const sl = Math.sin(cam.lat * RAD);
    const cl = Math.cos(cam.lat * RAD);
    const la = Math.asin(Math.max(-1, Math.min(1, qy * cl + z * sl)));
    const lo = cam.lon * RAD + Math.atan2(qx, z * cl - qy * sl);
    return { lat: la / RAD, lon: ((lo / RAD + 540) % 360) - 180 };
  }

  function viewBBox(cam) {
    if (!cam || cam.zoom <= 1.15) return [-180, -85, 180, 85];
    const pts = [];
    for (let j = 0; j <= 4; j += 1) {
      for (let i = 0; i <= 4; i += 1) {
        const p = unprojectAt(cam, (cam.W * i) / 4, (cam.H * j) / 4);
        if (p && Number.isFinite(p.lat) && Number.isFinite(p.lon)) pts.push(p);
      }
    }
    if (pts.length < 4) return [-180, -85, 180, 85];
    let w = Infinity;
    let s = Infinity;
    let e = -Infinity;
    let n = -Infinity;
    for (const p of pts) {
      w = Math.min(w, p.lon);
      e = Math.max(e, p.lon);
      s = Math.min(s, p.lat);
      n = Math.max(n, p.lat);
    }
    if (e - w > 300) return [-180, -85, 180, 85];
    return [Math.max(-180, w), Math.max(-85, s), Math.min(180, e), Math.min(85, n)];
  }

  function viewKey(id, cam, filters = {}, bboxOverride = null) {
    // bbox exacte épinglée par une action IA : la clé ne dépend plus du cadrage
    // de la caméra, la couche chargée porte le même total que le chat.
    const epingle = Array.isArray(bboxOverride) && bboxOverride.length === 4;
    const bbox = epingle ? bboxOverride.map(Number) : viewBBox(cam);
    const round = (n) => Number(n).toFixed(4);
    const extra = [];
    if (filters?.naf != null && String(filters.naf).trim()) extra.push(`naf=${String(filters.naf).trim().toLowerCase()}`);
    if (filters?.effectif != null && String(filters.effectif).trim()) extra.push(`eff=${String(filters.effectif).trim().toLowerCase()}`);
    return `${id}|${bbox.map(round).join(',')}|${epingle ? 'pin' : `z${Number(cam?.zoom || 1).toFixed(2)}`}${extra.length ? `|${extra.join('|')}` : ''}`;
  }

  function recordBounds(record) {
    if (Array.isArray(record?.bounds) && record.bounds.length === 4) return record.bounds;
    if (Number.isFinite(Number(record?.lat)) && Number.isFinite(Number(record?.lon))) {
      const lat = Number(record.lat);
      const lon = Number(record.lon);
      return [lon, lat, lon, lat];
    }
    let minLon = Infinity;
    let minLat = Infinity;
    let maxLon = -Infinity;
    let maxLat = -Infinity;
    for (const part of record?.parts || []) {
      for (const point of part || []) {
        const lon = Number(point?.[0]);
        const lat = Number(point?.[1]);
        if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
        minLon = Math.min(minLon, lon);
        maxLon = Math.max(maxLon, lon);
        minLat = Math.min(minLat, lat);
        maxLat = Math.max(maxLat, lat);
      }
    }
    return Number.isFinite(minLon) ? [minLon, minLat, maxLon, maxLat] : null;
  }

  function filterRecords(rows, bbox) {
    const [w, s, e, n] = bbox;
    return (Array.isArray(rows) ? rows : []).filter((record) => {
      const bounds = recordBounds(record);
      if (!bounds) return false;
      return bounds[2] >= w && bounds[0] <= e && bounds[3] >= s && bounds[1] <= n;
    });
  }

  function normalizeFallbackPoint(row, fallbackId, index) {
    const lat = Number(row?.lat ?? row?.latitude);
    const lon = Number(row?.lon ?? row?.lng ?? row?.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    return {
      ...row,
      id: String(row?.id || `fallback:${fallbackId}:${index}`),
      title: row?.title || row?.name || `${fallbackId} (${index + 1})`,
      lat,
      lon,
      geometry: 'point',
      properties: row?.properties || row,
    };
  }

  async function readJson(file, signal) {
    const response = await fetch(`/data/layers/${file}`, {
      headers: { Accept: 'application/json' },
      cache: 'no-cache',
      signal,
    });
    if (!response.ok) return null;
    return response.json();
  }

  async function readFallback(def, bbox, { signal } = {}) {
    if (!def.fallback) return null;
    try {
      const manifest = await readJson(`${def.fallback}.json`, signal);
      if (!manifest) return null;
      const payloads = [manifest];
      if (Array.isArray(manifest.parts)) {
        for (const part of manifest.parts) {
          const file = typeof part === 'string' ? part : part?.file;
          if (!file) continue;
          const payload = await readJson(file, signal);
          if (payload) payloads.push(payload);
        }
      }
      const features = [];
      const points = [];
      for (const payload of payloads) {
        if (!payload) continue;
        if (Array.isArray(payload.features)) features.push(...payload.features);
        if (Array.isArray(payload.points)) points.push(...payload.points);
      }
      const featureRows = filterRecords(features, bbox);
      const pointRows = filterRecords(points, bbox)
        .map((row, index) => normalizeFallbackPoint(row, def.fallback, index))
        .filter(Boolean);
      const records = featureRows.length ? featureRows : pointRows;
      if (!records.length) return null;
      const kind = featureRows.length
        ? (featureRows.some((f) => f.geometry === 'polygon' || f.geometry === 'Polygon' || f.geometry === 'MultiPolygon') ? 'polygons' : 'lines')
        : 'points';
      return {
        kind,
        records,
        count: records.length,
        readAt: new Date().toISOString(),
        provider: `Repli local existant (${def.fallback})`,
        sourceUrl: `/data/layers/${def.fallback}.json`,
        license: 'Licence Ouverte 2.0',
        attribution: `Repli local ${def.fallback}`,
        fallback: true,
        zoneFlux: true,
        meta: {
          fallback: true,
          fallbackLayer: def.fallback,
          objects: records.length,
          pages: 0,
          bytes: 0,
          latencyMs: 0,
          cached: false,
        },
      };
    } catch {
      return null;
    }
  }

  const CURSOR_SLICE_PAGES = 8;
  const CURSOR_SATURATION_RETRIES = 3;
  const CURSOR_TRANSITOIRE_RETRIES = 2;

  function attendre(ms, signal) {
    return new Promise((resolve, reject) => {
      const abortError = () => {
        const error = new Error('Lecture annulée');
        error.name = 'AbortError';
        return error;
      };
      if (signal?.aborted) { reject(abortError()); return; }
      let timer = null;
      const onAbort = () => {
        if (timer != null) clearTimeout(timer);
        reject(abortError());
      };
      timer = setTimeout(() => {
        signal?.removeEventListener?.('abort', onAbort);
        resolve();
      }, Math.max(0, ms));
      signal?.addEventListener?.('abort', onAbort, { once: true });
    });
  }

  const STATUTS_TRANSITOIRES = [408, 425, 500, 502, 503, 504, 520, 522, 523, 524, 529];

  function statusTransitoire(status) {
    if (status == null || status === '') return true;
    const value = Number(status);
    return !Number.isFinite(value) || STATUTS_TRANSITOIRES.includes(value);
  }

  function normalizeBlocked(payload, response, url, prior = {}) {
    const raw = payload?.blocked && typeof payload.blocked === 'object' ? payload.blocked : {};
    const retryRaw = payload?.retryAfterSeconds ?? raw.retryAfterSeconds;
    const retryAfterSeconds = Number.isFinite(Number(retryRaw)) && Number(retryRaw) > 0
      ? Math.max(1, Math.ceil(Number(retryRaw)))
      : null;
    const status = raw.responseStatus ?? response?.status ?? payload?.status ?? null;
    const saturated = payload?.saturated === true
      || raw.saturated === true
      || Number(status) === 429
      || /satur/i.test(String(payload?.error || raw.reason || ''));
    const transitoire = !saturated && (
      payload?.transitoire === true
      || raw.transitoire === true
      || payload?.type === 'transitoire'
      || raw.type === 'transitoire'
      || payload?.code === 'SOURCE_TRANSITOIRE'
      || raw.code === 'SOURCE_TRANSITOIRE'
      || statusTransitoire(status)
    );
    const objectsReadRaw = Number(payload?.objectsRead ?? raw.objectsRead ?? prior.objectsRead ?? 0);
    const objectsRead = Number.isFinite(objectsReadRaw) ? Math.max(0, objectsReadRaw) : 0;
    const matchedRaw = payload?.matched ?? raw.matched ?? prior.matched;
    const matched = matchedRaw != null && Number.isFinite(Number(matchedRaw)) ? Number(matchedRaw) : null;
    const delay = saturated ? (retryAfterSeconds || 5) : transitoire ? (retryAfterSeconds || 2) : null;
    const retryConnu = saturated ? delay : (transitoire ? retryAfterSeconds : null);
    return {
      reason: raw.reason || payload?.error || (saturated
        ? `Source saturée, réessai dans ${delay} s`
        : transitoire ? 'Source temporairement indisponible' : `HTTP ${response?.status || 'réseau'}`),
      request: raw.request || url,
      responseStatus: status,
      response: raw.response ?? null,
      objectsRead,
      matched,
      pages: raw.pages ?? 0,
      bytes: raw.bytes ?? 0,
      latencyMs: raw.latencyMs ?? 0,
      ...(saturated ? { saturated: true, retryAfterSeconds: delay, type: 'saturation' } : {}),
      ...(transitoire ? { transitoire: true, ...(retryConnu != null ? { retryAfterSeconds: retryConnu } : {}), type: 'transitoire' } : {}),
      ...(payload?.resumePage ?? raw.resumePage != null ? { resumePage: payload?.resumePage ?? raw.resumePage } : {}),
      ...(payload?.resumeIndex ?? raw.resumeIndex != null ? { resumeIndex: payload?.resumeIndex ?? raw.resumeIndex } : {}),
      ...(payload?.curseur || raw.curseur ? { curseur: payload?.curseur ?? raw.curseur } : {}),
    };
  }

  function fluxError(blocked, extra = {}) {
    const saturated = blocked.saturated === true;
    const transitoire = !saturated && blocked.transitoire === true;
    const message = saturated
      ? `Source saturée, réessai dans ${blocked.retryAfterSeconds || 5} s · objets déjà lus ${blocked.objectsRead ?? 0}${blocked.matched != null ? `/${blocked.matched}` : ''}`
      : transitoire
        ? `Source temporairement indisponible, reprise possible · objets lus ${blocked.objectsRead ?? 0}${blocked.matched != null ? `/${blocked.matched}` : ''}`
        : `Flux par zone bloqué : ${blocked.reason} · objets lus ${blocked.objectsRead ?? 0}${blocked.matched != null ? `/${blocked.matched}` : ''} · ${blocked.bytes ?? 0} o · ${blocked.latencyMs ?? 0} ms`;
    const error = new Error(message);
    error.blocked = blocked;
    error.saturated = saturated;
    error.transitoire = transitoire;
    Object.assign(error, extra);
    return error;
  }

  async function requeteJson(url, options) {
    let response = null;
    let payload = null;
    try {
      const fetcher = window.ATLAS_RESILIENCE?.fetchResilient || fetch;
      response = await fetcher(url, {
        headers: { Accept: 'application/json' },
        cache: 'no-store',
        signal: options.signal,
      }, { tries: 2, delayMs: 220 });
      payload = await response.json().catch(() => null);
    } catch (error) {
      if (options.signal?.aborted) throw error;
      response = null;
      payload = null;
    }
    return { response, payload };
  }

  function kindOfPayload(payload) {
    return payload.geometryKind === 'polygon'
      ? 'polygons'
      : payload.geometryKind === 'line'
        ? 'lines'
        : payload.geometryKind === 'mixed' ? 'mixed' : 'points';
  }

  async function read(id, cam, options = {}) {
    const def = LAYERS[id];
    if (!def) throw new Error(`Couche zone inconnue : ${id}`);
    const bbox = options.bbox || viewBBox(cam);
    const zoom = Number(cam?.zoom || 1);
    const filters = options.filters || {};
    const naf = filters.naf ?? options.naf;
    const effectif = filters.effectif ?? options.effectif;
    let baseUrl = `/api/atlas/zone-flux?layer=${encodeURIComponent(def.key)}`
      + `&bbox=${bbox.map((n) => Number(n).toFixed(5)).join(',')}&zoom=${Number(zoom.toFixed(2))}`;
    if (naf != null && String(naf).trim()) baseUrl += `&naf=${encodeURIComponent(String(naf).trim())}`;
    if (effectif != null && String(effectif).trim()) baseUrl += `&effectif=${encodeURIComponent(String(effectif).trim())}`;

    if (!def.cursor) {
      const url = baseUrl;
      const { response, payload } = await requeteJson(url, options);
      if (!response?.ok || !payload || payload.ok === false) {
        const blocked = normalizeBlocked(payload, response, url);
        if (!blocked.saturated && (payload?.fallbackLayer || def.fallback)) {
          const fallback = await readFallback(def, bbox, options);
          if (fallback) return fallback;
        }
        throw fluxError(blocked);
      }
      const kind = kindOfPayload(payload);
      const records = Array.isArray(payload.features) ? payload.features : [];
      const count = payload.objects ?? records.length;
      const snapshot = {
        kind,
        records,
        count,
        readAt: payload.fetchedAt,
        provider: payload.source?.name || def.source,
        sourceUrl: payload.source?.endpoint || '',
        license: payload.source?.license || 'Licence Ouverte 2.0',
        attribution: payload.source?.name || def.source,
        fallback: Boolean(payload.fallback),
        blocked: payload.blocked || null,
        zoneFlux: true,
        meta: payload,
      };
      options.onProgress?.({
        kind, zoneFlux: true, records, count,
        objectsRead: Number(payload.objectsRead ?? count),
        matched: Number(payload.matched ?? count),
        expected: Number(payload.matched ?? count),
        done: true, slices: 1, meta: payload,
      });
      return snapshot;
    }

    // Curseur entreprises : le serveur renvoie des tranches (slicePages,
    // startPage → nextPage/done). On accumule, on publie la progression et on
    // réessaie proprement après saturation (Retry-After respecté).
    const records = Array.isArray(options.initialRecords) ? options.initialRecords.slice() : [];
    let page = Math.max(1, Math.trunc(Number(options.startPage) || 1));
    let objectsRead = Math.max(0, Math.trunc(Number(options.initialObjectsRead) || 0));
    let matched = options.initialMatched != null && Number.isFinite(Number(options.initialMatched))
      ? Number(options.initialMatched)
      : null;
    let pages = 0;
    let bytes = 0;
    let latencyMs = 0;
    let slices = 0;
    let firstPayload = null;
    let retriesSaturation = 0;
    let retriesTransitoires = 0;
    let done = false;
    options.onProgress?.({
      kind: 'points', zoneFlux: true, records, count: records.length,
      objectsRead, matched, expected: matched, done: false, slices: 0, resumePage: page,
    });
    for (;;) {
      const url = `${baseUrl}&slicePages=${CURSOR_SLICE_PAGES}&startPage=${page}`;
      const { response, payload } = await requeteJson(url, options);
      if (!response?.ok || !payload || payload.ok === false) {
        const blocked = normalizeBlocked(payload, response, url, { objectsRead, matched });
        blocked.matched = blocked.matched ?? matched;
        blocked.objectsRead = Math.max(blocked.objectsRead ?? 0, objectsRead);
        if (blocked.saturated || blocked.transitoire) {
          const saturated = blocked.saturated === true;
          const delayConnu = blocked.retryAfterSeconds != null && Number(blocked.retryAfterSeconds) > 0;
          const delay = Math.max(1, Math.ceil(Number(blocked.retryAfterSeconds) || (saturated ? 5 : 2)));
          if (saturated || delayConnu) blocked.retryAfterSeconds = delay;
          blocked.resumePage = page;
          const max = saturated ? CURSOR_SATURATION_RETRIES : CURSOR_TRANSITOIRE_RETRIES;
          const used = saturated ? retriesSaturation : retriesTransitoires;
          if (used < max) {
            if (saturated) retriesSaturation += 1;
            else retriesTransitoires += 1;
            options.onProgress?.({
              kind: 'points', zoneFlux: true, records, count: records.length,
              objectsRead, matched, expected: matched,
              saturated, transitoire: !saturated,
              retryAfterSeconds: delay,
              message: saturated ? `source saturée, réessai dans ${delay} s` : `reprise dans ${delay} s`,
              done: false, slices, resumePage: page, resumeIndex: page,
            });
            await attendre(delay * 1000, options.signal);
            continue;
          }
          throw fluxError(blocked, {
            partial: { records: records.slice(), objectsRead, matched, slices, resumePage: page, resumeIndex: page },
          });
        }
        if (payload?.fallbackLayer || def.fallback) {
          const fallback = await readFallback(def, bbox, options);
          if (fallback) return fallback;
        }
        blocked.resumePage = page;
        throw fluxError(blocked, {
          partial: { records: records.slice(), objectsRead, matched, slices, resumePage: page, resumeIndex: page },
        });
      }
      retriesSaturation = 0;
      retriesTransitoires = 0;
      if (!firstPayload) firstPayload = payload;
      const features = Array.isArray(payload.features) ? payload.features : [];
      for (const feature of features) records.push(feature);
      slices += 1;
      const sliceRead = Number(payload.objectsRead);
      objectsRead += Number.isFinite(sliceRead) && sliceRead >= 0 ? sliceRead : features.length;
      if (matched == null && payload.matched != null && Number.isFinite(Number(payload.matched))) {
        matched = Number(payload.matched);
      }
      pages += Number(payload.pages || 0);
      bytes += Number(payload.bytes || 0);
      latencyMs += Number(payload.latencyMs || 0);
      const nextRaw = payload.nextPage;
      const next = Number.isFinite(Number(nextRaw)) && Number(nextRaw) > 0 ? Number(nextRaw) : null;
      done = payload.done === true || next == null;
      if (!done && next <= page) {
        const blocked = {
          reason: 'Curseur entreprises non progressif',
          request: url,
          responseStatus: response.status ?? null,
          response: `startPage=${page} · nextPage=${payload.nextPage}`,
          objectsRead, matched, pages, bytes, latencyMs,
          resumePage: page,
        };
        throw fluxError(blocked, { partial: { records: records.slice(), objectsRead, matched, slices, resumePage: page } });
      }
      const meta = {
        ...firstPayload,
        objects: records.length,
        placed: records.length,
        objectsRead,
        matched: matched ?? records.length,
        pages,
        bytes,
        latencyMs,
        slices,
        chunks: slices,
        chunked: true,
        complete: done,
        done,
        cached: Boolean(payload.cached || firstPayload.cached),
        fetchedAt: firstPayload.fetchedAt || new Date().toISOString(),
      };
      delete meta.features;
      const progress = {
        kind: 'points', zoneFlux: true, records, count: records.length,
        objectsRead, matched, expected: matched, done, slices,
        resumePage: done ? null : next, meta,
      };
      options.onProgress?.(progress);
      if (done) break;
      page = next;
    }
    const meta = {
      ...firstPayload,
      objects: records.length,
      placed: records.length,
      objectsRead,
      matched: matched ?? records.length,
      pages,
      bytes,
      latencyMs,
      slices,
      chunks: slices,
      chunked: true,
      complete: true,
      done: true,
      cached: Boolean(firstPayload.cached),
      fetchedAt: firstPayload.fetchedAt || new Date().toISOString(),
    };
    delete meta.features;
    return {
      kind: 'points',
      records,
      count: records.length,
      readAt: meta.fetchedAt,
      provider: firstPayload.source?.name || def.source,
      sourceUrl: firstPayload.source?.endpoint || '',
      license: firstPayload.source?.license || 'Licence Ouverte 2.0',
      attribution: firstPayload.source?.name || def.source,
      fallback: Boolean(firstPayload.fallback),
      blocked: firstPayload.blocked || null,
      zoneFlux: true,
      meta,
    };
  }

  function statusText(entry) {
    const meta = entry?.fluxMeta;
    if (!meta) return '';
    const parts = [
      `${entry.count ?? 0} objets`,
      `${meta.pages ?? 0} page(s)`,
      `${meta.bytes ?? 0} o`,
      `${meta.latencyMs ?? 0} ms`,
    ];
    if (meta.cached) parts.push('cache');
    if (meta.fallback) parts.push(`repli local ${meta.fallbackLayer || ''}`.trim());
    if (Array.isArray(meta.layers) && meta.layers.length) parts.push(`${meta.layers.length} familles`);
    return parts.join(' · ');
  }

  window.ATLAS_ZONE_FLUX = {
    catalog,
    has,
    layer,
    color,
    minZoom,
    use,
    read,
    viewBBox,
    viewKey,
    statusText,
  };
})();
