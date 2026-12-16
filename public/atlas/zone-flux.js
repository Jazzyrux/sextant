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
      minZoom: 250,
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

  function viewKey(id, cam, filters = {}) {
    const bbox = viewBBox(cam);
    const round = (n) => Number(n).toFixed(4);
    const extra = [];
    if (filters?.naf != null && String(filters.naf).trim()) extra.push(`naf=${String(filters.naf).trim().toLowerCase()}`);
    if (filters?.effectif != null && String(filters.effectif).trim()) extra.push(`eff=${String(filters.effectif).trim().toLowerCase()}`);
    return `${id}|${bbox.map(round).join(',')}|z${Number(cam?.zoom || 1).toFixed(2)}${extra.length ? `|${extra.join('|')}` : ''}`;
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

  async function read(id, cam, options = {}) {
    const def = LAYERS[id];
    if (!def) throw new Error(`Couche zone inconnue : ${id}`);
    const bbox = options.bbox || viewBBox(cam);
    const zoom = Number(cam?.zoom || 1);
    const filters = options.filters || {};
    const naf = filters.naf ?? options.naf;
    const effectif = filters.effectif ?? options.effectif;
    let url = `/api/atlas/zone-flux?layer=${encodeURIComponent(def.key)}`
      + `&bbox=${bbox.map((n) => Number(n).toFixed(5)).join(',')}&zoom=${Number(zoom.toFixed(2))}`;
    if (naf != null && String(naf).trim()) url += `&naf=${encodeURIComponent(String(naf).trim())}`;
    if (effectif != null && String(effectif).trim()) url += `&effectif=${encodeURIComponent(String(effectif).trim())}`;
    let response = null;
    let payload = null;
    try {
      response = await fetch(url, {
        headers: { Accept: 'application/json' },
        cache: 'no-store',
        signal: options.signal,
      });
      payload = await response.json().catch(() => null);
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
        objectsRead: 0,
        matched: null,
        pages: 0,
        bytes: 0,
        latencyMs: 0,
      };
      if (payload?.fallbackLayer || def.fallback) {
        const fallback = await readFallback(def, bbox, options);
        if (fallback) return fallback;
      }
      const error = new Error(
        `Flux par zone bloqué : ${blocked.reason} · objets lus ${blocked.objectsRead ?? 0}`
        + `${blocked.matched != null ? `/${blocked.matched}` : ''} · ${blocked.bytes ?? 0} o · ${blocked.latencyMs ?? 0} ms`,
      );
      error.blocked = blocked;
      throw error;
    }
    const kind = payload.geometryKind === 'polygon'
      ? 'polygons'
      : payload.geometryKind === 'line'
        ? 'lines'
        : payload.geometryKind === 'mixed' ? 'mixed' : 'points';
    return {
      kind,
      records: Array.isArray(payload.features) ? payload.features : [],
      count: payload.objects ?? payload.features?.length ?? 0,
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
