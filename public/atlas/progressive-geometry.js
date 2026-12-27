/* ATLAS — géométrie à la demande pour les couches livrées.
 *
 * La couche `/api/pipeline/deliveries/layer` ne porte que des features légères
 * (bbox, centre, nombre de points, lien `geometryUrl`). Ce module charge les
 * contours complets progressivement : d'abord les zones visibles de niveau
 * région (ou pays) à l'arrivée, puis le détail des zones quand on zoome ou
 * quand on ouvre leur fiche. Chaque géométrie reçue est entière, sans
 * simplification ni plafond ; ce qui n'est pas encore chargé reste en cours de
 * chargement, et le statut donne le nombre de points total.
 */
(function () {
  'use strict';
  const RAD = Math.PI / 180;
  const nf = new Intl.NumberFormat('fr-FR');
  const BATCH_ZONES = 6;
  const COARSE_LEVELS = new Set(['region', 'région', 'state', 'country', 'pays', 'pays entier']);
  const DETAIL_ZOOM = 8;
  const DETAIL_SPAN = { lon: 40, lat: 30 };
  const sessions = new Map();
  let lastCameraKey = '';

  function camera() {
    if (typeof window.ATLAS_LIVE_CAMERA === 'function') {
      const cam = window.ATLAS_LIVE_CAMERA();
      if (cam && Number.isFinite(Number(cam.lat))) return cam;
    }
    const W = globalThis.innerWidth || 1200;
    const H = globalThis.innerHeight || 800;
    return { lat: 28, lon: 7, zoom: 1, lens: 'Globe', CX: W / 2, CY: H * 0.49, W, H };
  }
  function radius(cam) { return Math.min(cam.W * 0.46, cam.H * (cam.W < 750 ? 0.32 : 0.43)) * (Number(cam.zoom) || 1); }
  function unprojectAt(cam, x, y) {
    const R = cam.R || radius(cam);
    const flat = cam.lens === 'Carte';
    const qx = (x - cam.CX) / R, qy = (cam.CY - y) / R;
    if (flat) {
      const la = cam.lat * RAD + qy * Math.PI / 1.92;
      const lo = qx * Math.PI / 1.85 + cam.lon * RAD;
      if (Math.abs(qx) > 1.85 || Math.abs(la) > Math.PI / 2) return null;
      return { lat: la / RAD, lon: ((lo / RAD + 540) % 360) - 180 };
    }
    const r2 = qx * qx + qy * qy;
    if (r2 > 1) return null;
    const z = Math.sqrt(Math.max(0, 1 - r2));
    const sl = Math.sin(cam.lat * RAD), cl = Math.cos(cam.lat * RAD);
    const la = Math.asin(Math.max(-1, Math.min(1, qy * cl + z * sl)));
    const lo = cam.lon * RAD + Math.atan2(qx, z * cl - qy * sl);
    return { lat: la / RAD, lon: ((lo / RAD + 540) % 360) - 180 };
  }
  function viewportBBox(cam) {
    if ((Number(cam.zoom) || 1) <= 1.15) return [-180, -85, 180, 85];
    const pts = [];
    for (let j = 0; j <= 4; j++) for (let i = 0; i <= 4; i++) {
      const p = unprojectAt(cam, cam.W * i / 4, cam.H * j / 4);
      if (p && Number.isFinite(p.lat) && Number.isFinite(p.lon)) pts.push(p);
    }
    if (pts.length < 4) return [-180, -85, 180, 85];
    let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
    for (const p of pts) {
      w = Math.min(w, p.lon); e = Math.max(e, p.lon);
      s = Math.min(s, p.lat); n = Math.max(n, p.lat);
    }
    if (e - w > 300) return [-180, -85, 180, 85];
    return [Math.max(-180, w), Math.max(-85, s), Math.min(180, e), Math.min(85, n)];
  }
  function normalizeBBox(value) {
    if (!Array.isArray(value) || value.length !== 4) return null;
    const box = value.map(Number);
    return box.every(Number.isFinite) ? box : null;
  }
  function centerBBox(center) {
    const lat = Number(center?.lat), lon = Number(center?.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    return [lon, lat, lon, lat];
  }
  function intersects(a, b) {
    if (!a || !b) return true;
    return a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
  }
  function detailVisible(cam, bbox) {
    if ((Number(cam.zoom) || 1) >= DETAIL_ZOOM) return true;
    return (bbox[2] - bbox[0]) <= DETAIL_SPAN.lon && (bbox[3] - bbox[1]) <= DETAIL_SPAN.lat;
  }
  function ringsOf(geometry) {
    if (!geometry || typeof geometry !== 'object') return [];
    if (geometry.type === 'Polygon') return Array.isArray(geometry.coordinates) ? geometry.coordinates : [];
    if (geometry.type === 'MultiPolygon') {
      return (Array.isArray(geometry.coordinates) ? geometry.coordinates : [])
        .flatMap((polygon) => (Array.isArray(polygon) ? polygon : []));
    }
    return [];
  }
  function cameraKey(cam) {
    return [cam.lat, cam.lon, cam.zoom, cam.lens, cam.W, cam.H, cam.CX, cam.CY].join('|');
  }

  function buildZones(features) {
    const zones = new Map();
    for (const feature of features) {
      if (!feature || typeof feature !== 'object' || !feature.geometryUrl) continue;
      const key = String(feature.zone ?? feature.zoneLabel ?? feature.geometryUrl);
      let zone = zones.get(key);
      if (!zone) {
        const level = String(feature.zoneType ?? feature.level ?? '').trim().toLowerCase();
        zone = {
          key,
          zone: key,
          url: String(feature.geometryUrl),
          bbox: normalizeBBox(feature.bbox) || centerBBox(feature.center),
          geometryPoints: Number(feature.geometryPoints) || 0,
          geometryType: feature.geometryType || '',
          level,
          coarse: !level || COARSE_LEVELS.has(level),
          contour: feature.contour || '',
          contourSource: feature.contourSource || null,
          status: 'idle',
          geometry: null,
          attempts: 0,
          forced: false,
          error: null,
          ids: new Set(),
          features: [],
        };
        zones.set(key, zone);
      }
      zone.ids.add(feature.id);
      zone.features.push(feature);
      if (!zone.geometryPoints && Number(feature.geometryPoints) > 0) zone.geometryPoints = Number(feature.geometryPoints);
      if (!zone.contour && feature.contour) zone.contour = feature.contour;
      if (!zone.bbox) zone.bbox = normalizeBBox(feature.bbox) || centerBBox(feature.center);
    }
    return zones;
  }

  function statusText(session) {
    const zones = [...session.zones.values()];
    if (!zones.length) return '';
    const loaded = zones.filter((zone) => zone.status === 'loaded');
    const totalPoints = zones.reduce((sum, zone) => sum + (Number(zone.geometryPoints) || 0), 0);
    const loadedPoints = loaded.reduce((sum, zone) => sum + (Number(zone.geometryPoints) || 0), 0);
    const pending = loaded.length < zones.length;
    let text = `${nf.format(loaded.length)} / ${nf.format(zones.length)} zone${zones.length > 1 ? 's' : ''} chargée${loaded.length > 1 ? 's' : ''} · ${nf.format(totalPoints)} point${totalPoints > 1 ? 's' : ''} au total`;
    if (pending) text += ` · en cours de chargement (${nf.format(loadedPoints)} points dessinés)`;
    return text;
  }

  function publish(session) {
    if (session.closed) return;
    const loaded = [...session.zones.values()].filter((zone) => zone.status === 'loaded' && zone.geometry);
    const lines = [];
    const lineMeta = [];
    for (const zone of loaded) {
      for (const ring of ringsOf(zone.geometry)) {
        if (!Array.isArray(ring) || ring.length < 2) continue;
        lines.push(ring);
        lineMeta.push({
          name: zone.zone,
          zone: zone.zone,
          Zone: zone.zone,
          Contour: zone.contour || '',
          Points: Number(zone.geometryPoints) || 0,
          'Points total': Number(zone.geometryPoints) || 0,
          geometryPoints: Number(zone.geometryPoints) || 0,
          geometryType: zone.geometryType || zone.geometry?.type || '',
          geometryUrl: zone.url,
          layer: session.label,
        });
      }
    }
    window.ATLAS_LIVE?.setExternal?.(session.id, session.points, {
      color: 'rgba(126,224,200,.85)',
      label: session.label,
      source: session.source,
      attribution: session.attribution,
      license: session.license,
      lines,
      lineMeta,
      closed: true,
    });
    window.render?.();
  }

  function applyItems(session, pending, payload) {
    const byZone = new Map();
    for (const item of Array.isArray(payload?.items) ? payload.items : []) {
      if (item && item.zone != null && item.geometry) byZone.set(String(item.zone), item);
    }
    for (const zone of pending) {
      const item = byZone.get(zone.key);
      if (!item) {
        zone.attempts += 1;
        zone.status = zone.attempts > 2 ? 'error' : 'idle';
        zone.error = 'géométrie absente de la réponse';
        zone.forced = false;
        continue;
      }
      zone.geometry = item.geometry;
      zone.geometryType = item.geometryType || item.geometry?.type || zone.geometryType;
      zone.geometryPoints = Number(item.geometryPoints) || zone.geometryPoints;
      zone.bbox = normalizeBBox(item.bbox) || zone.bbox;
      zone.contour = item.contour || zone.contour;
      zone.contourSource = item.contourSource ?? zone.contourSource;
      zone.error = null;
      zone.status = 'loaded';
    }
  }

  function schedule(session) {
    if (session.closed || session.loading) return;
    const cam = camera();
    const bbox = viewportBBox(cam);
    const detail = detailVisible(cam, bbox);
    const wanted = [...session.zones.values()].filter((zone) => (
      zone.status === 'idle' &&
      (zone.forced || (intersects(zone.bbox, bbox) && (zone.coarse || detail)))
    ));
    const pending = wanted.slice(0, session.batchable ? BATCH_ZONES : 1);
    if (!pending.length) return;
    for (const zone of pending) zone.status = 'loading';
    session.loading = true;
    const url = session.batchable
      ? `${session.base}?${pending.map((zone) => `zone=${encodeURIComponent(zone.key)}`).join('&')}`
      : pending[0].url;
    const fetchImpl = window.fetch || globalThis.fetch;
    Promise.resolve()
      .then(() => fetchImpl(url, { cache: 'force-cache' }))
      .then((response) => {
        if (!response?.ok) throw new Error(`HTTP ${response?.status || 0}`);
        return response.json();
      })
      .then((payload) => {
        if (session.closed) return;
        applyItems(session, pending, payload);
      })
      .catch((error) => {
        for (const zone of pending) {
          if (zone.status !== 'loading') continue;
          zone.attempts += 1;
          zone.status = 'error';
          zone.forced = false;
          zone.error = String(error?.message || error);
        }
      })
      .finally(() => {
        session.loading = false;
        if (session.closed) return;
        publish(session);
        schedule(session);
      });
  }

  function open(layer, payload) {
    if (!layer?.id || !payload) return false;
    const id = layer.id;
    if (sessions.has(id)) hide(id);
    const features = Array.isArray(payload.features) ? payload.features : [];
    const points = Array.isArray(payload.points) ? payload.points : [];
    const zones = buildZones(features);
    const urls = [...zones.values()].map((zone) => zone.url);
    const session = {
      id,
      layerId: id,
      label: layer.label || id,
      source: layer.source || payload.provider || '',
      attribution: layer.attribution || payload.attribution || payload.provider || '',
      license: layer.license || payload.license || '',
      points,
      zones,
      base: (urls[0] || '').split('?')[0],
      batchable: urls.length > 0 && urls.every((url) => /(?:[?&])zone=/.test(url)),
      loading: false,
      closed: false,
    };
    sessions.set(id, session);
    publish(session);
    schedule(session);
    return points.length > 0 || zones.size > 0;
  }

  function hide(id) {
    const session = sessions.get(id);
    if (session) session.closed = true;
    sessions.delete(id);
  }

  /** Force le chargement de la géométrie d'une zone (zoom ou fiche ouverte). */
  function ensure(id, zoneOrId) {
    const session = sessions.get(id);
    if (!session) return false;
    const needle = String(zoneOrId ?? '');
    let zone = session.zones.get(needle);
    if (!zone) {
      for (const candidate of session.zones.values()) {
        if (candidate.ids.has(needle)) { zone = candidate; break; }
      }
    }
    if (!zone) return false;
    if (zone.status === 'loaded' || zone.status === 'loading') return true;
    zone.forced = true;
    if (zone.status === 'error') { zone.status = 'idle'; zone.attempts = 0; zone.error = null; }
    schedule(session);
    return true;
  }

  function onCamera() {
    if (!sessions.size) return;
    const cam = camera();
    const key = cameraKey(cam);
    if (key === lastCameraKey) return;
    lastCameraKey = key;
    for (const session of sessions.values()) schedule(session);
  }

  function refresh(id) {
    const session = sessions.get(id);
    if (session) schedule(session);
    return Boolean(session);
  }

  window.ATLAS_PROGRESSIVE_GEOMETRY = {
    open,
    hide,
    ensure,
    onCamera,
    refresh,
    isOn: (id) => sessions.has(id),
    status: (id) => {
      const session = sessions.get(id);
      return session ? statusText(session) : '';
    },
    zones: (id) => {
      const session = sessions.get(id);
      if (!session) return [];
      return [...session.zones.values()].map((zone) => ({
        zone: zone.zone,
        status: zone.status,
        geometryPoints: Number(zone.geometryPoints) || 0,
        geometryType: zone.geometryType || '',
        contour: zone.contour || '',
        coarse: zone.coarse,
        loaded: zone.status === 'loaded',
        error: zone.error || null,
        ids: [...zone.ids],
      }));
    },
    schema: ['id', 'zone', 'geometryUrl', 'bbox', 'center', 'geometryPoints'],
  };
})();
