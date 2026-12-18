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

  function viewKey(id, cam) {
    const bbox = viewBBox(cam);
    const round = (n) => Number(n).toFixed(4);
    return `${id}|${bbox.map(round).join(',')}|z${Number(cam?.zoom || 1).toFixed(2)}`;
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

  async function read(id, cam, options = {}) {
    const def = LAYERS[id];
    if (!def) throw new Error(`Couche flux inconnue : ${id}`);
    const bbox = options.bbox || viewBBox(cam);
    const zoom = Number(cam?.zoom || 1);
    const baseUrl = `/api/atlas/wfs-zone?layer=${encodeURIComponent(def.key)}&bbox=${bbox.map((n) => Number(n).toFixed(5)).join(',')}&zoom=${Number(zoom.toFixed(2))}`;
    const raiseBlocked = (blocked) => {
      const error = new Error(
        `Flux WFS bloqué : ${blocked.reason} · objets lus ${blocked.objectsRead ?? 0}${blocked.matched != null ? `/${blocked.matched}` : ''} · ${blocked.bytes ?? 0} o · ${blocked.latencyMs ?? 0} ms`,
      );
      error.blocked = blocked;
      return error;
    };
    // Curseur : le serveur renvoie une tranche de la zone (startIndex,
    // nextStartIndex, done). On enchaîne jusqu'à `done` et on assemble tout :
    // aucun plafond d'objets, de pages ni d'octets, pour toute couche WFS.
    let firstPayload = null;
    let response = null;
    const features = [];
    const records = [];
    let pages = 0;
    let bytes = 0;
    let latencyMs = 0;
    let chunks = 0;
    let cursor = 0;
    let lastUrl = baseUrl;
    options.onProgress?.({
      kind: 'lines', records, count: 0, objectsRead: 0, matched: null, expected: null,
      done: false, pages: 0, chunks: 0, bytes: 0, latencyMs: 0,
    });
    for (;;) {
      const url = `${baseUrl}&startIndex=${encodeURIComponent(cursor)}`;
      lastUrl = url;
      response = null;
      let payload = null;
      try {
        response = await fetch(url, {
          headers: { Accept: 'application/json' },
          cache: 'no-store',
          signal: options.signal,
        });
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
      } catch {
        response = null;
        payload = null;
      }
      if (!response?.ok || !payload || payload.ok === false) {
        const blocked = payload?.blocked || {
          reason: payload?.error || `HTTP ${response?.status || 'réseau'}`,
          request: url,
          responseStatus: response?.status ?? null,
          response: null,
          objectsRead: features.length,
          matched: firstPayload?.matched ?? null,
          pages,
          bytes,
          latencyMs,
        };
        if (payload?.fallbackLayer || def.fallback) {
          const fallback = await readFallback(def, bbox, options);
          if (fallback) return fallback;
        }
        throw raiseBlocked(blocked);
      }
      if (!firstPayload) firstPayload = payload;
      const chunk = Array.isArray(payload.features) ? payload.features : [];
      for (const feature of chunk) features.push(feature);
      pages += Number(payload.pages || 0);
      bytes += Number(payload.bytes || 0);
      latencyMs += Number(payload.latencyMs || 0);
      chunks += 1;
      // Normalisation par tranche : la progression et le dessin disposent des
      // objets déjà lus sans attendre la fin du curseur.
      {
        let limite = maintenant() + SLICE_MS;
        for (let i = 0; i < chunk.length; i++) {
          records.push(normalizeRecord(chunk[i]));
          if ((i & 255) === 0 && maintenant() > limite) { await laisserMain(); limite = maintenant() + SLICE_MS; }
        }
      }
      const next = payload.nextStartIndex;
      const done = payload.done === true || next == null;
      const matchedProgress = firstPayload.matched != null && Number.isFinite(Number(firstPayload.matched))
        ? Number(firstPayload.matched)
        : null;
      const kindProgress = (firstPayload.geometryKind === 'surface' && !firstPayload.asLines) ? 'polygons' : 'lines';
      options.onProgress?.({
        kind: kindProgress, records, count: records.length,
        objectsRead: features.length, matched: matchedProgress, expected: matchedProgress,
        done, pages, chunks, bytes, latencyMs,
        meta: {
          ...firstPayload,
          features: undefined,
          objects: features.length,
          objectsRead: features.length,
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
          objectsRead: features.length,
          matched: firstPayload.matched ?? null,
          pages,
          bytes,
          latencyMs,
        });
      }
      cursor = Number(next);
    }
    const matched = firstPayload.matched != null && Number.isFinite(Number(firstPayload.matched))
      ? Number(firstPayload.matched)
      : null;
    if (firstPayload.rawRelay === true && matched != null && features.length !== matched) {
      throw raiseBlocked({
        reason: 'Pagination WFS incomplète : nombre d’objets reçus différent du nombre annoncé',
        request: lastUrl,
        responseStatus: response?.status ?? null,
        response: `features=${features.length} · matched=${matched}`,
        objectsRead: features.length,
        matched,
        pages,
        bytes,
        latencyMs,
      });
    }
    const payload = {
      ...firstPayload,
      features,
      objects: features.length,
      objectsRead: features.length,
      placed: features.length,
      unplaced: 0,
      pages,
      bytes,
      latencyMs,
      ...(firstPayload.chunked ? { chunks, nextStartIndex: null, done: true } : {}),
      ...(firstPayload.rawRelay === true && matched != null ? { complete: true } : {}),
    };
    const kind = (payload.geometryKind === 'surface' && !payload.asLines) ? 'polygons' : 'lines';
    return {
      kind,
      records,
      count: payload.objects ?? payload.features?.length ?? 0,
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
