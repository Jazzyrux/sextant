/* ATLAS — flux WFS par zone (IGN France).
 *
 * Chaque couche demande au serveur la seule bbox visible et le zoom courant :
 * GET /api/atlas/wfs-zone?layer=…&bbox=w,s,e,n&zoom=… . Le serveur lit
 * GetCapabilities, pagine toute la zone sans la tronquer et renvoie les tracés
 * complets ; le front les dessine en polylignes (ou contours fermés pour les
 * lacs). Si le WFS ne répond pas, la couche locale existante (rivers, lakes)
 * reste le repli. Aucun jeu entier n'est téléchargé ni stocké ici.
 */
(function () {
  'use strict';

  const RAD = Math.PI / 180;
  const LAYERS = {
    'lignes-france-waterways': {
      id: 'lignes-france-waterways',
      key: 'waterways',
      label: "Cours d'eau (France, IGN — flux WFS)",
      unit: 'tracés (flux WFS)',
      fallback: 'rivers',
      color: 'rgba(110,180,245,.82)',
      geometry: 'line',
      source: 'IGN BD TOPO — WFS data.geopf.fr, requête par zone visible (Licence Ouverte 2.0)',
    },
    'lignes-france-lakes': {
      id: 'lignes-france-lakes',
      key: 'lakes',
      label: 'Lacs (France, IGN — flux WFS)',
      unit: 'tracés (flux WFS)',
      fallback: 'lakes',
      color: 'rgba(90,190,235,.55)',
      geometry: 'polygon',
      source: 'IGN BD TOPO — WFS data.geopf.fr, requête par zone visible (Licence Ouverte 2.0)',
    },
    'lignes-france-roads': {
      id: 'lignes-france-roads',
      key: 'roads',
      label: 'Routes (France, IGN — flux WFS)',
      unit: 'tracés (flux WFS)',
      fallback: null,
      color: 'rgba(245,180,100,.62)',
      geometry: 'line',
      source: 'IGN BD TOPO — WFS data.geopf.fr, requête par zone visible (Licence Ouverte 2.0)',
    },
    'lignes-france-limites': {
      id: 'lignes-france-limites',
      key: 'limites',
      label: 'Limites administratives — départements (France, IGN — flux WFS)',
      unit: 'tracés (flux WFS)',
      fallback: null,
      color: 'rgba(196,181,253,.62)',
      geometry: 'line',
      source: 'IGN Admin Express — WFS data.geopf.fr, anneaux dessinés en lignes complètes (Licence Ouverte 2.0)',
    },
    'lignes-france-limites-regions': {
      id: 'lignes-france-limites-regions',
      key: 'limitesRegions',
      label: 'Limites administratives — régions (France, IGN — flux WFS)',
      unit: 'tracés (flux WFS)',
      fallback: null,
      color: 'rgba(196,181,253,.55)',
      geometry: 'line',
      source: 'IGN Admin Express — WFS data.geopf.fr, anneaux dessinés en lignes complètes (Licence Ouverte 2.0)',
    },
    'lignes-france-limites-epci': {
      id: 'lignes-france-limites-epci',
      key: 'limitesEpci',
      label: 'Limites administratives — EPCI (France, IGN — flux WFS)',
      unit: 'tracés (flux WFS)',
      fallback: null,
      color: 'rgba(196,181,253,.48)',
      geometry: 'line',
      source: 'IGN Admin Express — WFS data.geopf.fr, anneaux dessinés en lignes complètes (Licence Ouverte 2.0)',
    },
    'lignes-france-limites-communes': {
      id: 'lignes-france-limites-communes',
      key: 'limitesCommunes',
      label: 'Limites administratives — communes (France, IGN — flux WFS)',
      unit: 'tracés (flux WFS)',
      fallback: null,
      color: 'rgba(196,181,253,.42)',
      geometry: 'line',
      source: 'IGN Admin Express — WFS data.geopf.fr, anneaux dessinés en lignes complètes (Licence Ouverte 2.0)',
    },
  };

  const has = (id) => Object.prototype.hasOwnProperty.call(LAYERS, id);
  const layer = (id) => LAYERS[id] || null;
  const color = (id) => LAYERS[id]?.color || null;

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
      geometry: item.geometry,
      flux: true,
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
    // bbox exacte épinglée par une action IA : même total que le chat.
    const epingle = Array.isArray(bboxOverride) && bboxOverride.length === 4;
    const bbox = epingle ? bboxOverride.map(Number) : viewBBox(cam);
    const round = (n) => Number(n).toFixed(4);
    return `${id}|${bbox.map(round).join(',')}|${epingle ? 'pin' : `z${Number(cam?.zoom || 1).toFixed(2)}`}`;
  }

  function recordBounds(record) {
    if (Array.isArray(record?.bounds) && record.bounds.length === 4) return record.bounds;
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

  function normalizeRecord(record) {
    if (!record || Array.isArray(record.parts)) return record;
    const geometry = record.geometry;
    if (!geometry || typeof geometry !== 'object' || !Array.isArray(geometry.coordinates)) return record;
    const coords = geometry.coordinates;
    const type = String(geometry.type || '');
    let parts = [];
    if (type === 'MultiPolygon') parts = coords.flat(1);
    else if (type === 'Polygon' || type === 'MultiLineString' || type === 'MultiCurve') parts = coords;
    else if (type === 'LineString') parts = [coords];
    const props = record.properties && typeof record.properties === 'object' ? record.properties : {};
    const id = String(record.id ?? props.cleabs ?? props.code_insee ?? '');
    let vertices = 0;
    for (const part of parts) vertices += Array.isArray(part) ? part.length : 0;
    const normalized = {
      ...record,
      id,
      title: String(props.nom_officiel || props.nom_officiel_en_majuscules || props.cleabs || id),
      kind: record.kind || 'boundary',
      geometry: 'line',
      parts,
      vertices,
      derived: false,
      properties: props,
    };
    const bounds = recordBounds(normalized);
    if (bounds) normalized.bounds = bounds;
    return normalized;
  }

  function filterRecords(features, bbox) {
    const [w, s, e, n] = bbox;
    return (Array.isArray(features) ? features : []).map(normalizeRecord).filter((record) => {
      const bounds = recordBounds(record);
      if (!bounds) return false;
      return bounds[2] >= w && bounds[0] <= e && bounds[3] >= s && bounds[1] <= n;
    });
  }

  async function readFallback(def, bbox, { signal } = {}) {
    if (!def.fallback) return null;
    try {
      const response = await fetch(`/data/layers/${def.fallback}.json`, {
        headers: { Accept: 'application/json' },
        cache: 'no-cache',
        signal,
      });
      if (!response.ok) return null;
      const payload = await response.json();
      const records = filterRecords(payload?.features, bbox);
      if (!records.length) return null;
      return {
        kind: def.fallback === 'lakes' ? 'polygons' : 'lines',
        records,
        count: records.length,
        readAt: payload?.readAt ?? new Date().toISOString(),
        provider: `Repli local existant (${def.fallback})`,
        sourceUrl: `/data/layers/${def.fallback}.json`,
        license: payload?.license || 'Licence Ouverte 2.0',
        attribution: payload?.attribution || `Repli local ${def.fallback}`,
        fallback: true,
        meta: {
          fallback: true,
          fallbackLayer: def.fallback,
          objects: records.length,
          pages: 0,
          bytes: payload?.bytes || 0,
          latencyMs: 0,
          cached: false,
        },
      };
    } catch {
      return null;
    }
  }

  // Lecture JSON en petites tranches : le grand tableau features est découpé
  // et parsé objet par objet dans un budget par image, pour ne pas bloquer le
  // fil principal sur les tranches de 30 000 objets.
  const SLICE_MS = 10;
  const maintenant = () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now());
  const laisserMain = () => {
    if (typeof globalThis !== 'undefined' && globalThis.scheduler && typeof globalThis.scheduler.yield === 'function') return globalThis.scheduler.yield();
    return new Promise((resolve) => { if (typeof setTimeout === 'function') setTimeout(resolve, 0); else resolve(); });
  };
  async function analyserReponse(texte) {
    if (typeof texte !== 'string' || !texte.length) throw new Error('Réponse vide');
    if (texte.charCodeAt(0) === 0xfeff) texte = texte.slice(1);
    const marque = texte.indexOf('"features"');
    if (marque < 0) return { meta: JSON.parse(texte), features: [] };
    const colon = texte.indexOf(':', marque + 10);
    let ouvre = colon + 1;
    while (ouvre < texte.length && /\s/.test(texte[ouvre])) ouvre++;
    if (texte[ouvre] !== '[') return { meta: JSON.parse(texte), features: [] };
    const arrStart = ouvre + 1;
    let i = arrStart, profondeur = 1, chaine = false, echappe = false, debut = -1, arrEnd = -1;
    const features = [];
    let limite = maintenant() + SLICE_MS;
    while (i < texte.length && arrEnd < 0) {
      for (; i < texte.length; i++) {
        if ((i & 4095) === 0 && maintenant() > limite) { await laisserMain(); limite = maintenant() + SLICE_MS; }
        const c = texte.charCodeAt(i);
        if (chaine) {
          if (echappe) echappe = false;
          else if (c === 92) echappe = true;
          else if (c === 34) chaine = false;
          continue;
        }
        if (c === 34) { chaine = true; continue; }
        if (c === 91 || c === 123) {
          if (profondeur === 1 && c === 123 && debut < 0) debut = i;
          profondeur++;
          continue;
        }
        if (c === 93 || c === 125) {
          profondeur--;
          if (c === 125 && profondeur === 1 && debut >= 0) {
            features.push(JSON.parse(texte.slice(debut, i + 1)));
            debut = -1;
          } else if (c === 93 && profondeur === 0) {
            arrEnd = i;
            i++;
            break;
          }
        }
      }
    }
    if (arrEnd < 0) throw new Error('Tableau features incomplet');
    const meta = JSON.parse(texte.slice(0, arrStart) + texte.slice(arrEnd));
    return { meta, features };
  }

  const STATUTS_TRANSITOIRES = [408, 425, 500, 502, 503, 504, 520, 522, 523, 524, 529];

  function statusTransitoire(status) {
    if (status == null || status === '') return true;
    const value = Number(status);
    return !Number.isFinite(value) || STATUTS_TRANSITOIRES.includes(value);
  }

  async function read(id, cam, options = {}) {
    const def = LAYERS[id];
    if (!def) throw new Error(`Couche flux inconnue : ${id}`);
    const bbox = options.bbox || viewBBox(cam);
    const zoom = Number(cam?.zoom || 1);
    const baseUrl = `/api/atlas/wfs-zone?layer=${encodeURIComponent(def.key)}&bbox=${bbox.map((n) => Number(n).toFixed(5)).join(',')}&zoom=${Number(zoom.toFixed(2))}`;
    const raiseBlocked = (blocked, extra = {}) => {
      const saturated = blocked.saturated === true || extra.saturated === true;
      const transitoire = !saturated && (blocked.transitoire === true || extra.transitoire === true);
      const error = new Error(
        transitoire
          ? `Source temporairement indisponible, reprise possible · objets lus ${blocked.objectsRead ?? 0}${blocked.matched != null ? `/${blocked.matched}` : ''}`
          : `Flux WFS bloqué : ${blocked.reason} · objets lus ${blocked.objectsRead ?? 0}${blocked.matched != null ? `/${blocked.matched}` : ''} · ${blocked.bytes ?? 0} o · ${blocked.latencyMs ?? 0} ms`,
      );
      error.blocked = blocked;
      error.saturated = saturated;
      error.transitoire = transitoire;
      Object.assign(error, extra);
      return error;
    };
    // Curseur : le serveur renvoie une tranche de la zone (startIndex,
    // nextStartIndex, done). On enchaîne jusqu'à `done` et on assemble tout :
    // aucun plafond d'objets, de pages ni d'octets, pour toute couche WFS.
    // En cas de reprise, on repart du curseur atteint avec les objets déjà lus.
    let firstPayload = null;
    let response = null;
    const records = Array.isArray(options.initialRecords) ? options.initialRecords.slice() : [];
    let objectsRead = Math.max(0, Math.trunc(Number(options.initialObjectsRead) || 0));
    let matched = options.initialMatched != null && Number.isFinite(Number(options.initialMatched))
      ? Number(options.initialMatched)
      : null;
    let pages = 0;
    let bytes = 0;
    let latencyMs = 0;
    let chunks = 0;
    let cursor = Math.max(0, Math.trunc(Number(options.startIndex) || 0));
    let lastUrl = baseUrl;
    options.onProgress?.({
      kind: 'lines', records, count: records.length, objectsRead, matched, expected: matched,
      done: false, pages: 0, chunks: 0, bytes: 0, latencyMs: 0, resumeIndex: cursor,
    });
    for (;;) {
      const url = `${baseUrl}&startIndex=${encodeURIComponent(cursor)}`;
      lastUrl = url;
      response = null;
      let payload = null;
      try {
        const fetcher = window.ATLAS_RESILIENCE?.fetchResilient || fetch;
        response = await fetcher(url, {
          headers: { Accept: 'application/json' },
          cache: 'no-store',
          signal: options.signal,
        }, { tries: 2, delayMs: 220 });
        if (typeof response?.text === 'function') {
          const texte = await response.text();
          if (texte) {
            try {
              const analyse = await analyserReponse(texte);
              payload = { ...analyse.meta, features: analyse.features };
            } catch { payload = null; }
          }
        } else if (typeof response?.json === 'function') {
          payload = await response.json().catch(() => null);
        }
      } catch (error) {
        if (options.signal?.aborted) throw error;
        response = null;
        payload = null;
      }
      if (!response?.ok || !payload || payload.ok === false) {
        const rawBlocked = payload?.blocked && typeof payload.blocked === 'object' ? payload.blocked : {};
        const statusRaw = rawBlocked.responseStatus ?? response?.status ?? payload?.status ?? null;
        const status = statusRaw == null || statusRaw === '' ? null : Number(statusRaw);
        const saturated = payload?.saturated === true
          || rawBlocked.saturated === true
          || status === 429
          || /satur/i.test(String(payload?.error || rawBlocked.reason || ''));
        const transitoire = !saturated && (
          payload?.transitoire === true
          || rawBlocked.transitoire === true
          || payload?.type === 'transitoire'
          || rawBlocked.type === 'transitoire'
          || payload?.code === 'SOURCE_TRANSITOIRE'
          || rawBlocked.code === 'SOURCE_TRANSITOIRE'
          || statusTransitoire(status)
        );
        const retryRaw = Number(payload?.retryAfterSeconds ?? rawBlocked.retryAfterSeconds);
        const retryConnu = Number.isFinite(retryRaw) && retryRaw > 0 ? Math.ceil(retryRaw) : null;
        const retryAfterSeconds = retryConnu ?? (saturated ? 5 : transitoire ? 2 : null);
        const blocked = {
          ...rawBlocked,
          reason: rawBlocked.reason || payload?.error || (saturated
            ? 'Source saturée'
            : transitoire ? 'Source temporairement indisponible' : `HTTP ${response?.status || 'réseau'}`),
          request: rawBlocked.request || url,
          responseStatus: rawBlocked.responseStatus ?? response?.status ?? null,
          response: rawBlocked.response ?? null,
          objectsRead,
          matched: rawBlocked.matched ?? matched ?? firstPayload?.matched ?? null,
          pages,
          bytes,
          latencyMs,
          ...(saturated ? { saturated: true, type: 'saturation', code: 'SOURCE_SATUREE', retryAfterSeconds } : {}),
          ...(transitoire ? { transitoire: true, type: 'transitoire', code: 'SOURCE_TRANSITOIRE', ...(retryConnu != null ? { retryAfterSeconds: retryConnu } : {}) } : {}),
          resumeIndex: cursor,
          curseur: { startIndex: cursor },
        };
        const partial = { records: records.slice(), objectsRead, matched, chunks, startIndex: cursor, resumeIndex: cursor, pages, bytes, latencyMs };
        if (saturated || transitoire) {
          options.onProgress?.({
            kind: firstPayload?.geometryKind === 'surface' && !firstPayload?.asLines ? 'polygons' : 'lines',
            records, count: records.length, objectsRead, matched, expected: matched, done: false,
            saturated, transitoire: !saturated, retryAfterSeconds,
            message: saturated ? `source saturée, réessai dans ${retryAfterSeconds} s` : `reprise dans ${retryAfterSeconds} s`,
            resumeIndex: cursor, chunks, pages, bytes, latencyMs,
            meta: { ...blocked, resumeIndex: cursor },
          });
          throw raiseBlocked(blocked, { saturated, transitoire, retryAfterSeconds, partial });
        }
        if (payload?.fallbackLayer || def.fallback) {
          const fallback = await readFallback(def, bbox, options);
          if (fallback) return fallback;
        }
        throw raiseBlocked(blocked, { saturated: false, transitoire: false, partial });
      }
      if (!firstPayload) firstPayload = payload;
      const chunk = Array.isArray(payload.features) ? payload.features : [];
      // Normalisation par tranche : la progression et le dessin disposent des
      // objets déjà lus sans attendre la fin du curseur.
      {
        let limite = maintenant() + SLICE_MS;
        for (let i = 0; i < chunk.length; i++) {
          records.push(normalizeRecord(chunk[i]));
          if ((i & 255) === 0 && maintenant() > limite) { await laisserMain(); limite = maintenant() + SLICE_MS; }
        }
      }
      objectsRead += chunk.length;
      if (matched == null && payload.matched != null && Number.isFinite(Number(payload.matched))) {
        matched = Number(payload.matched);
      }
      pages += Number(payload.pages || 0);
      bytes += Number(payload.bytes || 0);
      latencyMs += Number(payload.latencyMs || 0);
      chunks += 1;
      const next = payload.nextStartIndex;
      const done = payload.done === true || next == null;
      const matchedProgress = matched != null && Number.isFinite(Number(matched)) ? Number(matched) : matched;
      const kindProgress = (firstPayload.geometryKind === 'surface' && !firstPayload.asLines) ? 'polygons' : 'lines';
      options.onProgress?.({
        kind: kindProgress, records, count: records.length,
        objectsRead, matched: matchedProgress, expected: matchedProgress,
        done, pages, chunks, bytes, latencyMs,
        resumeIndex: done ? null : Number(next),
        meta: {
          ...firstPayload,
          features: undefined,
          objects: records.length,
          objectsRead,
          matched: matchedProgress,
          pages, bytes, latencyMs, chunks, done,
          ...(firstPayload.rawRelay === true && matchedProgress != null ? { complete: done } : {}),
        },
      });
      if (done) break;
      if (!(Number(next) > cursor)) {
        throw raiseBlocked({
          reason: 'Curseur WFS non progressif',
          request: url,
          responseStatus: response?.status ?? null,
          response: `startIndex=${cursor} · nextStartIndex=${next}`,
          objectsRead,
          matched: matched ?? firstPayload.matched ?? null,
          pages,
          bytes,
          latencyMs,
          resumeIndex: cursor,
        }, { partial: { records: records.slice(), objectsRead, matched, chunks, startIndex: cursor, resumeIndex: cursor } });
      }
      cursor = Number(next);
    }
    const finalMatched = matched != null && Number.isFinite(Number(matched))
      ? Number(matched)
      : (firstPayload.matched != null && Number.isFinite(Number(firstPayload.matched)) ? Number(firstPayload.matched) : null);
    if (firstPayload.rawRelay === true && finalMatched != null && records.length !== finalMatched) {
      throw raiseBlocked({
        reason: 'Pagination WFS incomplète : nombre d’objets reçus différent du nombre annoncé',
        request: lastUrl,
        responseStatus: response?.status ?? null,
        response: `features=${records.length} · matched=${finalMatched}`,
        objectsRead: records.length,
        matched: finalMatched,
        pages,
        bytes,
        latencyMs,
      });
    }
    const payload = {
      ...firstPayload,
      features: undefined,
      objects: records.length,
      objectsRead,
      placed: records.length,
      unplaced: 0,
      matched: finalMatched ?? records.length,
      pages,
      bytes,
      latencyMs,
      ...(firstPayload.chunked ? { chunks, nextStartIndex: null, done: true } : {}),
      ...(firstPayload.rawRelay === true && finalMatched != null ? { complete: true } : {}),
    };
    const kind = (payload.geometryKind === 'surface' && !payload.asLines) ? 'polygons' : 'lines';
    return {
      kind,
      records,
      count: records.length,
      readAt: payload.fetchedAt,
      provider: payload.source?.name || 'IGN WFS',
      sourceUrl: payload.source?.endpoint || '',
      license: payload.source?.license || 'Licence Ouverte 2.0',
      attribution: payload.source?.name || 'IGN WFS',
      fallback: Boolean(payload.fallback),
      blocked: payload.blocked || null,
      meta: payload,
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
    return parts.join(' · ');
  }

  window.ATLAS_WFS_FLUX = {
    catalog,
    has,
    layer,
    color,
    read,
    viewBBox,
    viewKey,
    statusText,
  };
})();
