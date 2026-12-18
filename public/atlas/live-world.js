/* ATLAS — couches réelles en direct sur le globe.
 *
 * Chaque couche lit une source ouverte réelle, affiche sa source, l'heure de la
 * donnée et son compteur. Si une source tombe, la couche reste vide avec la
 * raison exacte : aucune position, trajectoire ou cible n'est inventée ni
 * interpolée. Les positions ADS-B et FIRMS sont limitées au rayon réel du
 * relais du site autour du centre de la vue ; les autres sources publient
 * leur propre couverture, indiquée dans le panneau.
 */
(function () {
  'use strict';
  if (typeof window === 'undefined') return;
  const doc = window.document;
  const nf = new Intl.NumberFormat('fr-FR');
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const RAD = Math.PI / 180;
  const STORE_KEY = 'atlas-live-world-enabled-v1';
  const DIGITRAFFIC_HEADERS = { 'Digitraffic-User': 'SextantAtlas/1.0 (https://github.com/Jazzyrux/sextant)' };
  const CELESTRAK_GROUPS = ['stations', 'weather', 'goes', 'gps-ops', 'galileo', 'visual'];
  const RADAR_LAYER = 'conus_base_reflectivity_mosaic';
  const RADAR_BBOX = [-125, 24, -66, 50];
  const LIGHTNING_LAYER = 'lightning_detection:ldn_lightning_strike_density';
  const LIGHTNING_BBOX = [-180, -25, 180, 80];

  const LAYERS = [
    {
      id: 'flights', label: 'Avions ADS-B', color: '#7fe0ff', refreshMs: 45000, defaultOn: true,
      source: 'adsb.lol · adsb.fi · AvioADSB · OpenSky (relais du site)',
      license: 'Données ADS-B ouvertes (ODbL / OpenSky)',
      coverage: 'rayon 250 km autour du centre de la vue',
    },
    {
      id: 'vessels', label: 'Bateaux AIS', color: '#8ef0c8', refreshMs: 60000, defaultOn: true,
      source: 'Digitraffic Meri — Traficom (Finlande)',
      license: 'CC BY 4.0',
      coverage: 'eaux finlandaises / mer Baltique',
    },
    {
      id: 'satellites', label: 'Satellites', color: '#d9d2ff', refreshMs: 900000, defaultOn: true,
      source: 'CelesTrak (T.S. Kelso) — propagation SGP4',
      license: 'Données orbitales publiques CelesTrak',
      coverage: 'stations, météo, GOES, GPS, Galileo, objets visibles',
    },
    {
      id: 'starlink', label: 'Starlink', color: '#bfe9ff', refreshMs: 1800000, defaultOn: false,
      source: 'CelesTrak (T.S. Kelso) — constellation Starlink, SGP4',
      license: 'Données orbitales publiques CelesTrak',
      coverage: 'constellation Starlink (groupe CelesTrak)',
    },
    {
      id: 'earthquakes', label: 'Séismes 24 h', color: '#ffb36b', refreshMs: 60000, defaultOn: true,
      source: 'USGS Earthquake Hazards Program',
      license: 'Domaine public USGS',
      coverage: 'monde, dernières 24 h',
    },
    {
      id: 'fires', label: 'Incendies actifs', color: '#ff8a4c', refreshMs: 300000, defaultOn: false,
      source: 'NASA FIRMS (VIIRS NOAA-20/21, MODIS)',
      license: 'Données NASA FIRMS',
      coverage: 'rayon 500 km autour du centre de la vue, 24 h',
    },
    {
      id: 'launches', label: 'Lancements', color: '#ffe08a', refreshMs: 600000, defaultOn: false,
      source: 'Launch Library 2 — The Space Devs',
      license: 'CC BY 4.0',
      coverage: '40 prochains lancements mondiaux',
    },
    {
      id: 'cyclones', label: 'Cyclones NHC', color: '#ff9bd2', refreshMs: 300000, defaultOn: false,
      source: 'NOAA/NWS NHC & CPHC — CurrentStorms',
      license: 'Domaine public NOAA',
      coverage: 'bassins Atlantique, Pacifique Est et Central',
    },
    {
      id: 'weather', label: 'Alertes météo NOAA', color: '#ffd166', refreshMs: 300000, defaultOn: false,
      source: 'NOAA/NWS API — alertes actives sévères',
      license: 'Domaine public NOAA',
      coverage: 'États-Unis, alertes actives de sévérité Severe',
    },
    {
      id: 'radar', label: 'Radar NOAA', color: '#6fd3ff', refreshMs: 240000, defaultOn: false,
      source: 'NOAA nowCOAST — MRMS base reflectivity',
      license: 'Domaine public NOAA',
      coverage: 'États-Unis contigus (CONUS)',
    },
    {
      id: 'lightning', label: 'Orages / éclairs', color: '#ffe66d', refreshMs: 300000, defaultOn: false,
      source: 'NOAA nowCOAST — densité d’éclairs (NLDN / GLD360)',
      license: 'Domaine public NOAA (produit dérivé)',
      coverage: '25° S–80° N, 110° E–0° (fenêtre de 15 min)',
    },
    {
      id: 'cameras', label: 'Caméras publiques', color: '#b8f28a', refreshMs: 3600000, defaultOn: false,
      source: 'MTQ Québec 511 — caméras routières',
      license: 'Données publiques Québec 511',
      coverage: 'Québec, positions fixes publiées',
    },
    {
      id: 'transit', label: 'Trains en direct', color: '#ffc46b', refreshMs: 60000, defaultOn: false,
      source: 'Digitraffic Rata — Fintraffic (Finlande)',
      license: 'CC BY 4.0',
      coverage: 'réseau ferroviaire finlandais, positions GPS publiées',
    },
  ];
  const BY_ID = Object.fromEntries(LAYERS.map(layer => [layer.id, layer]));
  const state = {
    enabled: new Set(),
    layers: new Map(),
    seq: new Map(),
    lastAttempt: new Map(),
    panel: null,
    rows: new Map(),
    timer: null,
    cameraTimer: null,
    cameraKey: '',
    cameraMovedAt: 0,
    started: false,
  };

  function nowIso() { return new Date().toISOString(); }
  function finite(value) { const n = Number(value); return Number.isFinite(n) ? n : null; }
  function isoFrom(value) {
    if (value == null || value === '') return null;
    if (typeof value === 'number') return new Date(value < 1e12 ? value * 1000 : value).toISOString();
    const text = String(value).trim();
    const date = new Date(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(text) ? text + 'Z' : text);
    return Number.isFinite(date.getTime()) ? date.toISOString() : null;
  }
  function fmtTime(value) {
    if (!value) return 'heure inconnue';
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return String(value);
    return new Intl.DateTimeFormat('fr-FR', {
      day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'UTC',
    }).format(date) + ' UTC';
  }
  function camera() {
    if (typeof window.ATLAS_LIVE_CAMERA === 'function') {
      try { const cam = window.ATLAS_LIVE_CAMERA(); if (cam && Number.isFinite(cam.W)) return cam; } catch { /* repli */ }
    }
    const W = window.innerWidth || 1000, H = window.innerHeight || 700;
    return { lat: 28, lon: 7, zoom: 1, lens: 'Globe', W, H, CX: W * 0.5, CY: H * 0.49, R: Math.min(W * 0.46, H * 0.43) };
  }
  function makeProject(cam) {
    const R = cam.R || Math.min(cam.W * 0.46, cam.H * (cam.W < 750 ? 0.32 : 0.43)) * (cam.zoom || 1);
    const flat = cam.lens === 'Carte';
    return function project(lat, lon) {
      const la = Number(lat) * RAD, lo = Number(lon) * RAD;
      if (flat) {
        let d = ((lo - cam.lon * RAD) + Math.PI * 3) % (Math.PI * 2) - Math.PI;
        return [cam.CX + (d / Math.PI) * R * 1.85, cam.CY - ((la - cam.lat * RAD) / Math.PI) * R * 1.92, 1];
      }
      const L = cam.lat * RAD, LO = (Number(lon) - cam.lon) * RAD;
      const z = Math.sin(la) * Math.sin(L) + Math.cos(la) * Math.cos(LO) * Math.cos(L);
      return [
        cam.CX + R * Math.cos(la) * Math.sin(LO),
        cam.CY - R * (Math.sin(la) * Math.cos(L) - Math.cos(la) * Math.cos(LO) * Math.sin(L)),
        z,
      ];
    };
  }

  /* ---------- lecture réseau ---------- */
  async function fetchJson(url, options = {}) {
    const headers = { Accept: 'application/json', ...(options.headers || {}) };
    const signal = typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(options.timeoutMs || 20000) : undefined;
    let res;
    try { res = await fetch(url, { cache: 'no-store', headers, signal, redirect: 'follow' }); }
    catch (error) {
      const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
      throw new Error(timedOut ? `délai dépassé (${Math.round((options.timeoutMs || 20000) / 1000)} s)` : `source injoignable (${String(error?.message || error).slice(0, 100)})`);
    }
    if (!res.ok) {
      let detail = '';
      try { const body = await res.json(); detail = body?.reason || body?.error || body?.message || ''; } catch { /* corps non JSON */ }
      throw new Error(`HTTP ${res.status}${detail ? ' — ' + String(detail).slice(0, 140) : ''}`);
    }
    try { return await res.json(); }
    catch { throw new Error('réponse non JSON'); }
  }
  async function fetchText(url, options = {}) {
    const headers = { Accept: 'text/xml, application/xml, */*', ...(options.headers || {}) };
    const signal = typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(options.timeoutMs || 20000) : undefined;
    let res;
    try { res = await fetch(url, { cache: 'no-store', headers, signal, redirect: 'follow' }); }
    catch (error) {
      const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
      throw new Error(timedOut ? 'délai dépassé' : `source injoignable (${String(error?.message || error).slice(0, 100)})`);
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.text();
  }
  async function fetchImage(url, options = {}) {
    const signal = typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(options.timeoutMs || 20000) : undefined;
    let res;
    try { res = await fetch(url, { cache: 'no-store', signal, redirect: 'follow' }); }
    catch (error) {
      const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
      throw new Error(timedOut ? 'délai dépassé' : `source injoignable (${String(error?.message || error).slice(0, 100)})`);
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    if (typeof createImageBitmap === 'function') return createImageBitmap(blob);
    return new Promise((resolve, reject) => {
      const image = new Image();
      const objectUrl = URL.createObjectURL(blob);
      image.onload = () => { URL.revokeObjectURL(objectUrl); resolve(image); };
      image.onerror = () => { URL.revokeObjectURL(objectUrl); reject(new Error('image radar illisible')); };
      image.src = objectUrl;
    });
  }

  /* ---------- parseurs purs (testés) ---------- */
  function parseAdsb(payload) {
    if (!payload || payload.ok === false) throw new Error(payload?.reason || payload?.error || 'réponse ADS-B invalide');
    const rows = Array.isArray(payload.aircraft) ? payload.aircraft : [];
    const items = [];
    for (const row of rows) {
      const lat = finite(row?.lat), lon = finite(row?.lon);
      if (lat == null || lon == null || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
      items.push({
        lat, lon,
        heading: finite(row.heading) ?? finite(row.track) ?? 0,
        altitudeM: finite(row.altitudeM) ?? finite(row.geoAltitudeM),
        callsign: String(row.callsign || '').trim(),
        icao24: String(row.icao24 || '').trim(),
        onGround: row.onGround === true,
        label: String(row.callsign || row.icao24 || 'aéronef').trim(),
      });
    }
    const time = payload.time != null ? isoFrom(payload.time) : isoFrom(payload.fetchedAt);
    return {
      items,
      count: Number.isFinite(Number(payload.count)) ? Number(payload.count) : items.length,
      time,
      readAt: isoFrom(payload.fetchedAt) || nowIso(),
      sourceLabel: payload.provider?.name || 'ADS-B ouvert',
      note: `rayon ${Math.round(Number(payload.radiusKm) || 250)} km${payload.stale ? ` · cache ${Math.round(Number(payload.ageSeconds) || 0)} s` : ''}`,
    };
  }
  function parseAis(payload) {
    if (!payload || !Array.isArray(payload.features)) throw new Error('réponse AIS invalide');
    const items = [];
    for (const feature of payload.features) {
      const coords = feature?.geometry?.coordinates;
      if (!Array.isArray(coords) || coords.length < 2) continue;
      const lon = finite(coords[0]), lat = finite(coords[1]);
      if (lat == null || lon == null) continue;
      const p = feature.properties || {};
      const mmsi = String(feature.mmsi ?? p.mmsi ?? '').trim();
      items.push({
        lat, lon,
        heading: finite(p.heading) ?? finite(p.cog) ?? 0,
        sog: finite(p.sog),
        mmsi,
        label: mmsi ? `MMSI ${mmsi}` : 'navire',
        time: isoFrom(p.timestampExternal),
      });
    }
    return {
      items,
      count: items.length,
      time: isoFrom(payload.dataUpdatedTime) || nowIso(),
      readAt: nowIso(),
      sourceLabel: 'Digitraffic Meri (Traficom)',
      note: 'eaux finlandaises',
    };
  }
  function parseCelesTrak(groups) {
    const seen = new Set();
    const items = [];
    const failed = [];
    let latestEpoch = null;
    for (const group of groups || []) {
      if (!group || group.error) { if (group?.group) failed.push(`${group.group} (${group.error})`); continue; }
      const rows = Array.isArray(group.data) ? group.data : [];
      for (const row of rows) {
        const id = String(row?.NORAD_CAT_ID ?? row?.OBJECT_ID ?? row?.OBJECT_NAME ?? '');
        if (!id || seen.has(id)) continue;
        seen.add(id);
        const epoch = isoFrom(row.EPOCH);
        if (epoch && (!latestEpoch || epoch > latestEpoch)) latestEpoch = epoch;
        items.push({
          name: String(row.OBJECT_NAME || id).trim(),
          noradId: id,
          group: group.group,
          epoch,
          omm: row,
        });
      }
    }
    if (!items.length) throw new Error(failed.length ? `CelesTrak : ${failed.join(' ; ')}` : 'CelesTrak : 0 objet orbital');
    return {
      items,
      count: items.length,
      time: latestEpoch || nowIso(),
      readAt: nowIso(),
      sourceLabel: 'CelesTrak (SGP4)',
      note: failed.length ? `groupes en échec : ${failed.join(', ')}` : 'stations, météo, GOES, GPS, Galileo, visibles',
    };
  }
  function parseUsgs(payload) {
    if (!payload || !Array.isArray(payload.features)) throw new Error('réponse USGS invalide');
    const items = [];
    for (const feature of payload.features) {
      const coords = feature?.geometry?.coordinates;
      if (!Array.isArray(coords) || coords.length < 2) continue;
      const lon = finite(coords[0]), lat = finite(coords[1]);
      if (lat == null || lon == null) continue;
      const p = feature.properties || {};
      const ms = finite(p.time);
      items.push({
        lat, lon,
        mag: finite(p.mag),
        depthKm: finite(coords[2]),
        place: String(p.place || 'séisme').trim(),
        time: ms != null ? isoFrom(ms) : null,
        url: p.url || '',
        label: `M ${p.mag ?? '?'} — ${p.place || ''}`.trim(),
      });
    }
    const generated = isoFrom(payload.metadata?.generated);
    return {
      items,
      count: items.length,
      time: generated || items.reduce((max, item) => item.time && (!max || item.time > max) ? item.time : max, null) || nowIso(),
      readAt: nowIso(),
      sourceLabel: 'USGS Earthquake Hazards Program',
      note: 'dernières 24 h, monde',
    };
  }
  function parseFirms(payload) {
    if (!payload || payload.error) throw new Error(payload?.reason || payload?.error || 'réponse FIRMS invalide');
    const rows = Array.isArray(payload.fires) ? payload.fires : [];
    const items = [];
    for (const row of rows) {
      const lat = finite(row?.latitude), lon = finite(row?.longitude);
      if (lat == null || lon == null) continue;
      items.push({
        lat, lon,
        frp: finite(row.frp) ?? 0,
        confidence: String(row.confidence ?? ''),
        acqDate: row.acq_date || '',
        acqTime: row.acq_time || '',
        source: row.source || '',
        label: `Feu ${row.source || ''} ${row.acq_date || ''} ${row.acq_time || ''}`.trim(),
      });
    }
    const count = Number.isFinite(Number(payload.count)) ? Number(payload.count) : items.length;
    return {
      items,
      count,
      time: isoFrom(payload.fetchedAt) || isoFrom(payload.readAt) || nowIso(),
      readAt: isoFrom(payload.readAt) || nowIso(),
      sourceLabel: 'NASA FIRMS',
      note: `rayon ${Math.round(Number(payload.radiusKm) || 500)} km${payload.truncated ? ` · ${items.length} affichés sur ${count}` : ''}`,
    };
  }
  function parseLaunches(payload) {
    if (!payload || !Array.isArray(payload.results)) throw new Error('réponse Launch Library invalide');
    const items = [];
    for (const row of payload.results) {
      const pad = row?.pad || {};
      const lat = finite(pad.latitude ?? pad.lat), lon = finite(pad.longitude ?? pad.lon);
      if (lat == null || lon == null) continue;
      items.push({
        lat, lon,
        name: String(row.name || 'lancement').trim(),
        net: isoFrom(row.net),
        provider: String(row.launch_service_provider?.name || '').trim(),
        status: String(row.status?.name || '').trim(),
        pad: String(pad.name || '').trim(),
        location: String(pad.location?.name || '').trim(),
        label: String(row.name || 'lancement').trim(),
      });
    }
    return {
      items,
      count: items.length,
      time: nowIso(),
      readAt: nowIso(),
      sourceLabel: 'Launch Library 2 — The Space Devs',
      note: `${items.length} prochains lancements localisés${Number.isFinite(Number(payload.count)) ? ` sur ${nf.format(Number(payload.count))} annoncés` : ''}`,
    };
  }
  function nhcCoord(value) {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    const match = /^([+-]?\d+(?:\.\d+)?)\s*([NSEW])?$/i.exec(String(value ?? '').trim());
    if (!match) return null;
    let n = Number(match[1]);
    const hemi = (match[2] || '').toUpperCase();
    if (hemi === 'S' || hemi === 'W') n = -Math.abs(n);
    return Number.isFinite(n) ? n : null;
  }
  function parseNhc(payload) {
    if (!payload || payload.ok === false) throw new Error(payload?.reason || payload?.error || 'réponse NHC invalide');
    const storms = Array.isArray(payload.activeStorms) ? payload.activeStorms : [];
    const items = [];
    for (const storm of storms) {
      const lat = nhcCoord(storm.latitude ?? storm.lat);
      const lon = nhcCoord(storm.longitude ?? storm.lon);
      if (lat == null || lon == null) continue;
      items.push({
        lat, lon,
        name: String(storm.name || storm.id || 'tempête').trim(),
        classification: String(storm.classification || '').trim(),
        intensity: finite(storm.intensity),
        pressure: finite(storm.pressure),
        label: `${storm.name || 'Tempête'}${storm.classification ? ' · ' + storm.classification : ''}`,
      });
    }
    return {
      items,
      count: storms.length,
      time: isoFrom(payload.fetchedAt) || nowIso(),
      readAt: isoFrom(payload.fetchedAt) || nowIso(),
      sourceLabel: 'NOAA/NWS NHC & CPHC',
      note: storms.length ? `${items.length} tempête(s) localisée(s)` : 'aucune tempête active publiée par le NHC',
    };
  }
  function parseNws(payload) {
    if (!payload || !Array.isArray(payload.features)) throw new Error('réponse NOAA/NWS invalide');
    const items = [];
    let located = 0;
    for (const feature of payload.features) {
      const p = feature?.properties || {};
      const geometry = feature?.geometry;
      let rings = [], point = null;
      if (geometry?.type === 'Polygon' && Array.isArray(geometry.coordinates)) {
        rings = geometry.coordinates.map(ring => ring.map(pt => [finite(pt[1]), finite(pt[0])]).filter(pt => pt[0] != null && pt[1] != null)).filter(ring => ring.length >= 3);
      } else if (geometry?.type === 'MultiPolygon' && Array.isArray(geometry.coordinates)) {
        rings = geometry.coordinates.flatMap(poly => poly.map(ring => ring.map(pt => [finite(pt[1]), finite(pt[0])]).filter(pt => pt[0] != null && pt[1] != null)).filter(ring => ring.length >= 3));
      } else if (geometry?.type === 'Point' && Array.isArray(geometry.coordinates)) {
        const lon = finite(geometry.coordinates[0]), lat = finite(geometry.coordinates[1]);
        if (lat != null && lon != null) point = { lat, lon };
      }
      if (rings.length || point) located += 1;
      if (!rings.length && !point) continue;
      items.push({
        rings, point,
        event: String(p.event || 'alerte').trim(),
        severity: String(p.severity || '').trim(),
        area: String(p.areaDesc || '').trim(),
        sent: isoFrom(p.sent),
        label: String(p.event || 'alerte').trim(),
      });
    }
    const updated = isoFrom(payload.updated) || items.reduce((max, item) => item.sent && (!max || item.sent > max) ? item.sent : max, null) || nowIso();
    return {
      items,
      count: payload.features.length,
      located,
      time: updated,
      readAt: nowIso(),
      sourceLabel: 'NOAA/NWS API',
      note: `${located} localisée(s) sur ${payload.features.length} alerte(s) sévère(s)`,
    };
  }
  function parseWmsTime(xml, layerName) {
    const text = String(xml || '');
    const layerIndex = text.indexOf(`<Name>${layerName}</Name>`);
    const scope = layerIndex >= 0 ? text.slice(layerIndex) : text;
    const match = /<Extent\s+name="time"[^>]*default="([^"]+)"/i.exec(scope) || /<Extent\s+name="time"[^>]*default="([^"]+)"/i.exec(text);
    return { time: match ? isoFrom(match[1]) : null, rawTime: match ? match[1] : null };
  }
  function parseRadarCapabilities(xml) { return parseWmsTime(xml, RADAR_LAYER); }
  function parseCameras(payload) {
    const rows = Array.isArray(payload) ? payload : Array.isArray(payload?.cameras) ? payload.cameras : [];
    if (!rows.length) throw new Error('fichier caméras vide ou invalide');
    const items = [];
    for (const row of rows) {
      const lat = finite(row?.lat), lon = finite(row?.lon);
      if (lat == null || lon == null) continue;
      items.push({
        lat, lon,
        name: String(row.name || row.id || 'caméra').trim(),
        operator: String(row.operator || '').trim(),
        url: row.viewerUrl || '',
        label: String(row.name || row.id || 'caméra').trim(),
      });
    }
    return {
      items,
      count: items.length,
      time: null,
      readAt: nowIso(),
      sourceLabel: 'MTQ Québec 511',
      note: `${items.length} caméras fixes publiées (instantané local)`,
    };
  }
  function parseTrains(payload) {
    if (!Array.isArray(payload)) throw new Error('réponse trains invalide');
    const items = [];
    let latest = null;
    for (const row of payload) {
      const coords = row?.location?.coordinates;
      if (!Array.isArray(coords) || coords.length < 2) continue;
      const lon = finite(coords[0]), lat = finite(coords[1]);
      if (lat == null || lon == null) continue;
      const ts = isoFrom(row.timestamp);
      if (ts && (!latest || ts > latest)) latest = ts;
      items.push({
        lat, lon,
        trainNumber: row.trainNumber ?? '',
        speed: finite(row.speed),
        gps: row.isGpsLocation === true,
        time: ts,
        label: `Train ${row.trainNumber ?? ''}`.trim(),
      });
    }
    return {
      items,
      count: items.length,
      time: latest || nowIso(),
      readAt: nowIso(),
      sourceLabel: 'Digitraffic Rata (Fintraffic)',
      note: `${items.length} positions GPS publiées`,
    };
  }

  /* ---------- chargeurs réels ---------- */
  const loaders = {
    async flights(ctx) {
      const lat = Number(ctx.lat).toFixed(3), lon = Number(ctx.lon).toFixed(3);
      const data = await fetchJson(`/api/atlas/air?kind=adsb&op=states&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&radiusKm=250`, { timeoutMs: 15000 });
      return parseAdsb(data);
    },
    async vessels() {
      const data = await fetchJson('https://meri.digitraffic.fi/api/ais/v1/locations', { headers: DIGITRAFFIC_HEADERS, timeoutMs: 20000 });
      return parseAis(data);
    },
    async satellites() {
      const settled = await Promise.allSettled(CELESTRAK_GROUPS.map(async group => {
        const data = await fetchJson(`https://celestrak.org/NORAD/elements/gp.php?GROUP=${encodeURIComponent(group)}&FORMAT=json`, { timeoutMs: 25000 });
        return { group, data };
      }));
      const groups = settled.map((result, index) => result.status === 'fulfilled'
        ? result.value
        : { group: CELESTRAK_GROUPS[index], error: String(result.reason?.message || result.reason).slice(0, 80) });
      return parseCelesTrak(groups);
    },
    async starlink() {
      const data = await fetchJson('https://celestrak.org/NORAD/elements/gp.php?GROUP=starlink&FORMAT=json', { timeoutMs: 30000 });
      return parseCelesTrak([{ group: 'starlink', data }]);
    },
    async earthquakes() {
      const data = await fetchJson('https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson', { timeoutMs: 20000 });
      return parseUsgs(data);
    },
    async fires(ctx) {
      const lat = Number(ctx.lat).toFixed(3), lon = Number(ctx.lon).toFixed(3);
      const data = await fetchJson(`/api/firms?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&radius=500`, { timeoutMs: 30000 });
      return parseFirms(data);
    },
    async launches() {
      const data = await fetchJson('https://ll.thespacedevs.com/2.2.0/launch/upcoming/?limit=40', { timeoutMs: 20000 });
      return parseLaunches(data);
    },
    async cyclones() {
      const data = await fetchJson('/api/atlas/live/nhc', { timeoutMs: 15000 });
      return parseNhc(data);
    },
    async weather() {
      const data = await fetchJson('https://api.weather.gov/alerts/active?status=actual&severity=Severe', { timeoutMs: 25000 });
      return parseNws(data);
    },
    async radar() {
      const capsUrl = `https://nowcoast.noaa.gov/geoserver/observations/weather_radar/ows?service=WMS&version=1.1.1&request=GetCapabilities`;
      const caps = await fetchText(capsUrl, { timeoutMs: 20000 });
      const { time, rawTime } = parseRadarCapabilities(caps);
      const params = new URLSearchParams({
        service: 'WMS', version: '1.1.1', request: 'GetMap', layers: RADAR_LAYER, styles: '',
        srs: 'EPSG:4326', bbox: RADAR_BBOX.join(','), width: '512', height: '256',
        format: 'image/png', transparent: 'true',
      });
      if (rawTime || time) params.set('time', rawTime || time);
      const image = await fetchImage(`https://nowcoast.noaa.gov/geoserver/observations/weather_radar/ows?${params.toString()}`, { timeoutMs: 25000 });
      return {
        items: [], count: 1, time: time || nowIso(), readAt: nowIso(),
        sourceLabel: 'NOAA nowCOAST (MRMS)', note: 'image radar composite CONUS', image, bbox: RADAR_BBOX,
      };
    },
    async lightning() {
      const capsUrl = 'https://nowcoast.noaa.gov/geoserver/lightning_detection/ows?service=WMS&version=1.1.1&request=GetCapabilities';
      const caps = await fetchText(capsUrl, { timeoutMs: 20000 });
      const { time, rawTime } = parseWmsTime(caps, LIGHTNING_LAYER);
      const params = new URLSearchParams({
        service: 'WMS', version: '1.1.1', request: 'GetMap', layers: LIGHTNING_LAYER, styles: '',
        srs: 'EPSG:4326', bbox: LIGHTNING_BBOX.join(','), width: '512', height: '256',
        format: 'image/png', transparent: 'true',
      });
      if (rawTime || time) params.set('time', rawTime || time);
      const image = await fetchImage(`https://nowcoast.noaa.gov/geoserver/lightning_detection/ows?${params.toString()}`, { timeoutMs: 25000 });
      return {
        items: [], count: 1, time: time || nowIso(), readAt: nowIso(),
        sourceLabel: 'NOAA nowCOAST (NLDN / GLD360)', note: 'densité d’éclairs sur 15 min', image, bbox: LIGHTNING_BBOX,
      };
    },
    async cameras() {
      const data = await fetchJson('/quebec-cameras.json', { timeoutMs: 15000 });
      return parseCameras(data);
    },
    async transit() {
      const data = await fetchJson('https://rata.digitraffic.fi/api/v1/train-locations/latest', { headers: DIGITRAFFIC_HEADERS, timeoutMs: 20000 });
      return parseTrains(data);
    },
  };

  /* ---------- état, panneau et rafraîchissement ---------- */
  function loadEnabled() {
    try {
      const raw = window.localStorage?.getItem(STORE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return new Set(parsed.filter(id => BY_ID[id]));
      }
    } catch { /* stockage indisponible */ }
    return new Set(LAYERS.filter(layer => layer.defaultOn).map(layer => layer.id));
  }
  function saveEnabled() {
    try { window.localStorage?.setItem(STORE_KEY, JSON.stringify([...state.enabled])); } catch { /* stockage indisponible */ }
  }
  function describeLayer(layer, entry) {
    const source = entry?.sourceLabel || layer.source;
    if (!entry || entry.status === 'idle') return { count: '—', state: `inactif · ${source}`, tone: 'idle' };
    if (entry.status === 'loading') return { count: '…', state: `chargement… · ${source}`, tone: 'loading' };
    if (entry.status === 'error') return { count: '—', state: `indisponible : ${entry.error || 'source en échec'} · ${source} · ${fmtTime(entry.readAt)}`, tone: 'error' };
    const count = nf.format(Number(entry.count) || 0);
    const when = entry.time ? fmtTime(entry.time) : fmtTime(entry.readAt);
    const suffix = entry.note ? ` · ${entry.note}` : '';
    if (entry.status === 'empty') return { count: '0', state: `${source} · ${when} · ${entry.note || '0 objet publié'}`, tone: 'empty' };
    return { count, state: `${source} · ${when}${suffix}`, tone: 'ready' };
  }
  function renderRow(layer) {
    const row = state.rows.get(layer.id);
    if (!row) return;
    const entry = state.layers.get(layer.id);
    const info = describeLayer(layer, entry);
    const count = row.querySelector('[data-lw-count]');
    const status = row.querySelector('[data-lw-state]');
    const toggle = row.querySelector('[data-lw-toggle]');
    if (count) count.textContent = info.count;
    if (status) status.textContent = info.state;
    if (toggle) toggle.checked = state.enabled.has(layer.id);
    row.dataset.tone = info.tone;
    row.title = `${layer.label} — ${layer.source} · ${layer.coverage} · ${layer.license}`;
  }
  function buildPanel() {
    if (!doc || !doc.body || state.panel) return;
    const panel = doc.createElement('aside');
    panel.id = 'liveWorld';
    panel.className = 'lw-panel';
    panel.setAttribute('aria-label', 'Couches de données réelles en direct');
    panel.innerHTML = `<header class="lw-head"><div><span class="lw-kicker">DONNÉES RÉELLES</span><strong>Direct sur le globe</strong></div><button type="button" class="lw-collapse" aria-expanded="true" aria-label="Réduire le panneau direct">−</button></header>
      <div class="lw-rows" id="lwRows">${LAYERS.map(layer => `<label class="lw-row" data-lw-row="${layer.id}">
        <input type="checkbox" data-lw-toggle="${layer.id}" aria-label="Afficher ${esc(layer.label)}">
        <span class="lw-main"><span class="lw-title"><b>${esc(layer.label)}</b><em class="lw-count" data-lw-count>—</em></span>
        <span class="lw-state" data-lw-state>inactif · ${esc(layer.source)}</span></span>
      </label>`).join('')}</div>
      <p class="lw-foot">Source, heure de la donnée et compteur réels par couche. Si une source tombe, la couche reste vide avec la raison : aucune cible simulée.</p>`;
    doc.body.append(panel);
    state.panel = panel;
    for (const layer of LAYERS) {
      const row = panel.querySelector(`[data-lw-row="${layer.id}"]`);
      state.rows.set(layer.id, row);
      const toggle = row?.querySelector('[data-lw-toggle]');
      if (toggle) toggle.addEventListener('change', () => setEnabled(layer.id, toggle.checked));
    }
    const collapse = panel.querySelector('.lw-collapse');
    if (collapse) collapse.addEventListener('click', () => {
      const collapsed = panel.classList.toggle('collapsed');
      collapse.textContent = collapsed ? '+' : '−';
      collapse.setAttribute('aria-expanded', String(!collapsed));
      collapse.setAttribute('aria-label', collapsed ? 'Déplier le panneau direct' : 'Réduire le panneau direct');
    });
    for (const layer of LAYERS) renderRow(layer);
  }
  function setEnabled(id, on) {
    if (!BY_ID[id]) return;
    if (on) state.enabled.add(id); else state.enabled.delete(id);
    saveEnabled();
    renderRow(BY_ID[id]);
    if (on) refresh(id);
    else { state.seq.set(id, (state.seq.get(id) || 0) + 1); state.layers.set(id, { status: 'idle', items: [], count: 0 }); renderRow(BY_ID[id]); }
    window.ATLAS_REDRAW?.();
  }
  function toggle(id, on) { setEnabled(id, typeof on === 'boolean' ? on : !state.enabled.has(id)); }
  async function refresh(id, options = {}) {
    const layer = BY_ID[id];
    if (!layer || !state.enabled.has(id)) return null;
    const seq = (state.seq.get(id) || 0) + 1;
    state.seq.set(id, seq);
    state.lastAttempt.set(id, Date.now());
    const previous = state.layers.get(id);
    state.layers.set(id, { ...(previous || {}), status: 'loading', sourceLabel: previous?.sourceLabel || layer.source });
    renderRow(layer);
    try {
      const result = await loaders[id](camera());
      if (state.seq.get(id) !== seq || !state.enabled.has(id)) return null;
      const items = Array.isArray(result.items) ? result.items : [];
      const count = Number.isFinite(Number(result.count)) ? Number(result.count) : items.length;
      const entry = {
        ...result,
        items,
        count,
        status: count > 0 || result.image ? 'ready' : 'empty',
        error: null,
        sourceLabel: result.sourceLabel || layer.source,
        readAt: result.readAt || nowIso(),
        time: result.time || null,
        note: result.note || '',
        fetchedAtMs: Date.now(),
      };
      if (id === 'satellites' || id === 'starlink') entry.satrecs = buildSatrecs(items);
      state.layers.set(id, entry);
      renderRow(layer);
      window.ATLAS_REDRAW?.();
      return entry;
    } catch (error) {
      if (state.seq.get(id) !== seq || !state.enabled.has(id)) return null;
      const entry = {
        status: 'error', items: [], count: 0, error: String(error?.message || error).slice(0, 180),
        sourceLabel: layer.source, readAt: nowIso(), time: null, note: '', fetchedAtMs: Date.now(),
      };
      state.layers.set(id, entry);
      renderRow(layer);
      window.ATLAS_REDRAW?.();
      return entry;
    }
  }
  function buildSatrecs(items) {
    const sat = window.satellite;
    if (!sat || typeof sat.json2satrec !== 'function') return [];
    const out = [];
    for (const item of items) {
      try {
        const satrec = sat.json2satrec(item.omm);
        if (satrec) out.push({ item, satrec });
      } catch { /* objet orbital ignoré si éphéméride illisible */ }
    }
    return out;
  }
  function tick() {
    const now = Date.now();
    for (const layer of LAYERS) {
      if (!state.enabled.has(layer.id)) continue;
      const entry = state.layers.get(layer.id);
      if (entry?.status === 'loading') continue;
      const last = state.lastAttempt.get(layer.id) || 0;
      if (!entry || now - last >= layer.refreshMs) refresh(layer.id);
    }
    if (state.enabled.has('satellites')) window.ATLAS_REDRAW?.();
  }
  function cameraCheck() {
    const cam = camera();
    const key = [cam.lat, cam.lon, cam.zoom, cam.lens].map(v => Number(v).toFixed(3)).join('|');
    if (!state.cameraKey) { state.cameraKey = key; return; }
    if (key === state.cameraKey) return;
    const previous = state.cameraKey.split('|').map(Number);
    const moved = Math.abs(Number(cam.lat) - previous[0]) > 0.75 || Math.abs(Number(cam.lon) - previous[1]) > 0.75 || Math.abs(Math.log((Number(cam.zoom) || 1) / (previous[2] || 1))) > 0.4;
    state.cameraKey = key;
    if (!moved) return;
    state.cameraMovedAt = Date.now();
    for (const id of ['flights', 'fires']) {
      if (!state.enabled.has(id)) continue;
      const entry = state.layers.get(id);
      if (entry?.status === 'loading') continue;
      refresh(id);
    }
  }

  /* ---------- dessin sur le canvas overlay ---------- */
  function drawFlights(ctx, entry, cam, project) {
    const size = cam.W < 750 ? 3.2 : 4.2;
    for (const item of entry.items) {
      const p = project(item.lat, item.lon);
      if (p[2] <= 0.02) continue;
      const heading = (Number(item.heading) || 0) * RAD;
      ctx.save();
      ctx.translate(p[0], p[1]);
      ctx.rotate(heading);
      ctx.beginPath();
      ctx.moveTo(0, -size);
      ctx.lineTo(size * 0.78, size * 0.82);
      ctx.lineTo(0, size * 0.36);
      ctx.lineTo(-size * 0.78, size * 0.82);
      ctx.closePath();
      ctx.fillStyle = item.onGround ? '#9fb7b8' : '#7fe0ff';
      ctx.fill();
      ctx.restore();
    }
  }
  function drawVessels(ctx, entry, cam, project) {
    const size = cam.W < 750 ? 2 : 2.6;
    for (const item of entry.items) {
      const p = project(item.lat, item.lon);
      if (p[2] <= 0.02) continue;
      const moving = (item.sog || 0) > 0.5;
      ctx.beginPath();
      ctx.arc(p[0], p[1], moving ? size : size * 0.72, 0, Math.PI * 2);
      ctx.fillStyle = moving ? '#8ef0c8' : '#6fb9a4';
      ctx.fill();
      if (moving && Number.isFinite(item.heading)) {
        const h = item.heading * RAD;
        ctx.beginPath();
        ctx.moveTo(p[0], p[1]);
        ctx.lineTo(p[0] + Math.sin(h) * size * 3.2, p[1] - Math.cos(h) * size * 3.2);
        ctx.strokeStyle = 'rgba(142,240,200,.75)';
        ctx.lineWidth = 0.9;
        ctx.stroke();
      }
    }
  }
  function drawSatellites(ctx, entry, cam, project) {
    const sat = window.satellite;
    if (!sat || !entry.satrecs?.length) return;
    const now = Date.now();
    if (!entry._propAt || now - entry._propAt > 1000) {
      const date = new Date(now);
      const gmst = sat.gstime(date);
      const positions = [];
      for (const { item, satrec } of entry.satrecs) {
        try {
          const state = sat.propagate(satrec, date);
          if (!state?.position) continue;
          const geo = sat.eciToGeodetic(state.position, gmst);
          const lat = geo.latitude / RAD, lon = geo.longitude / RAD;
          if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
          positions.push({ lat, lon, name: item.name, group: item.group, height: geo.height });
        } catch { /* satellite illisible à cette date */ }
      }
      entry._positions = positions;
      entry._propAt = now;
    }
    const positions = entry._positions || [];
    const size = cam.W < 750 ? 1.5 : 1.9;
    for (const pos of positions) {
      const p = project(pos.lat, pos.lon);
      if (p[2] <= 0.02) continue;
      ctx.beginPath();
      ctx.arc(p[0], p[1], size, 0, Math.PI * 2);
      ctx.fillStyle = pos.group === 'stations' ? '#ffffff' : pos.group === 'weather' || pos.group === 'goes' ? '#ffe08a' : '#d9d2ff';
      ctx.fill();
      if (/ISS|ZARYA/i.test(pos.name) && cam.zoom > 0.8) {
        ctx.font = '10px system-ui, sans-serif';
        ctx.fillStyle = '#eaf7ff';
        ctx.fillText(pos.name, p[0] + 6, p[1] - 5);
      }
    }
  }
  function drawEarthquakes(ctx, entry, cam, project) {
    const now = Date.now();
    for (const item of entry.items) {
      const p = project(item.lat, item.lon);
      if (p[2] <= 0.02) continue;
      const mag = Number(item.mag) || 0;
      const radius = Math.max(1.6, Math.min(15, (mag + 1.2) * 1.7));
      const ageH = item.time ? (now - new Date(item.time).getTime()) / 3600000 : 24;
      const fresh = ageH <= 1;
      ctx.beginPath();
      ctx.arc(p[0], p[1], radius, 0, Math.PI * 2);
      ctx.fillStyle = fresh ? 'rgba(255,138,76,.34)' : 'rgba(255,179,107,.16)';
      ctx.fill();
      ctx.strokeStyle = fresh ? '#ffb36b' : 'rgba(255,179,107,.7)';
      ctx.lineWidth = mag >= 4 ? 1.6 : 1;
      ctx.stroke();
    }
  }
  function drawFires(ctx, entry, cam, project) {
    for (const item of entry.items) {
      const p = project(item.lat, item.lon);
      if (p[2] <= 0.02) continue;
      const r = Math.max(1.4, Math.min(4.5, 1.4 + Math.sqrt(Math.max(0, item.frp || 0)) * 0.35));
      ctx.beginPath();
      ctx.arc(p[0], p[1], r, 0, Math.PI * 2);
      ctx.fillStyle = '#ff8a4c';
      ctx.fill();
    }
  }
  function drawLaunches(ctx, entry, cam, project) {
    for (const item of entry.items) {
      const p = project(item.lat, item.lon);
      if (p[2] <= 0.02) continue;
      ctx.beginPath();
      ctx.arc(p[0], p[1], 3, 0, Math.PI * 2);
      ctx.strokeStyle = '#ffe08a';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(p[0] - 5, p[1]);
      ctx.lineTo(p[0] + 5, p[1]);
      ctx.moveTo(p[0], p[1] - 5);
      ctx.lineTo(p[0], p[1] + 5);
      ctx.stroke();
      if (cam.zoom > 1.4 || cam.W > 900) {
        ctx.font = '10px system-ui, sans-serif';
        ctx.fillStyle = '#ffe9b0';
        ctx.fillText(item.name.slice(0, 34), p[0] + 7, p[1] - 4);
      }
    }
  }
  function drawCyclones(ctx, entry, cam, project) {
    for (const item of entry.items) {
      const p = project(item.lat, item.lon);
      if (p[2] <= 0.02) continue;
      ctx.beginPath();
      ctx.arc(p[0], p[1], 7, 0, Math.PI * 2);
      ctx.strokeStyle = '#ff9bd2';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(p[0], p[1], 2.2, 0, Math.PI * 2);
      ctx.fillStyle = '#ff9bd2';
      ctx.fill();
      ctx.font = '11px system-ui, sans-serif';
      ctx.fillStyle = '#ffe3f2';
      ctx.fillText(item.label, p[0] + 10, p[1] - 6);
    }
  }
  function drawWeather(ctx, entry, cam, project) {
    for (const item of entry.items) {
      if (item.point) {
        const p = project(item.point.lat, item.point.lon);
        if (p[2] <= 0.02) continue;
        ctx.beginPath();
        ctx.arc(p[0], p[1], 3, 0, Math.PI * 2);
        ctx.fillStyle = '#ffd166';
        ctx.fill();
        continue;
      }
      for (const ring of item.rings || []) {
        let started = false;
        ctx.beginPath();
        for (const [lat, lon] of ring) {
          const p = project(lat, lon);
          if (p[2] <= 0.02) { started = false; continue; }
          if (!started) { ctx.moveTo(p[0], p[1]); started = true; } else ctx.lineTo(p[0], p[1]);
        }
        ctx.closePath();
        ctx.fillStyle = 'rgba(255,209,102,.12)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,209,102,.8)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }
  }
  function drawRadar(ctx, entry, cam, project) {
    if (!entry.image) return;
    if (!entry._pixels) {
      try {
        const source = doc.createElement('canvas');
        source.width = 512; source.height = 256;
        const sctx = source.getContext('2d', { willReadFrequently: true });
        sctx.drawImage(entry.image, 0, 0, 512, 256);
        entry._pixels = sctx.getImageData(0, 0, 512, 256);
      } catch { entry._pixels = null; }
    }
    if (!entry._pixels) return;
    const key = [cam.lat, cam.lon, cam.zoom, cam.lens, cam.W, cam.H, cam.CX, cam.CY, cam.R].map(v => Number(v).toFixed(3)).join('|');
    if (entry._rasterKey !== key) {
      try {
        const canvas = doc.createElement('canvas');
        canvas.width = Math.max(1, Math.round(cam.W)); canvas.height = Math.max(1, Math.round(cam.H));
        const rctx = canvas.getContext('2d');
        const out = rctx.createImageData(canvas.width, canvas.height);
        const pixels = entry._pixels.data, width = 512, height = 256;
        const step = cam.W < 750 ? 3 : 2;
        const [west, south, east, north] = entry.bbox || RADAR_BBOX;
        for (let py = 0; py < height; py += step) {
          const lat = north - (py / (height - 1)) * (north - south);
          for (let px = 0; px < width; px += step) {
            const lon = west + (px / (width - 1)) * (east - west);
            const p = project(lat, lon);
            if (p[2] <= 0.02 || p[0] < 0 || p[1] < 0 || p[0] >= canvas.width || p[1] >= canvas.height) continue;
            const si = (py * width + px) * 4;
            const alpha = pixels[si + 3];
            if (alpha < 18) continue;
            const x0 = Math.floor(p[0]), y0 = Math.floor(p[1]);
            for (let dy = 0; dy < step; dy += 1) for (let dx = 0; dx < step; dx += 1) {
              const x = x0 + dx, y = y0 + dy;
              if (x < 0 || y < 0 || x >= canvas.width || y >= canvas.height) continue;
              const di = (y * canvas.width + x) * 4;
              out.data[di] = pixels[si]; out.data[di + 1] = pixels[si + 1]; out.data[di + 2] = pixels[si + 2];
              out.data[di + 3] = Math.min(210, Math.round(alpha * 0.78));
            }
          }
        }
        rctx.putImageData(out, 0, 0);
        entry._raster = canvas;
        entry._rasterKey = key;
      } catch { entry._raster = null; }
    }
    if (entry._raster) ctx.drawImage(entry._raster, 0, 0, cam.W, cam.H);
  }
  function drawCameras(ctx, entry, cam, project) {
    const size = cam.W < 750 ? 1.4 : 1.8;
    for (const item of entry.items) {
      const p = project(item.lat, item.lon);
      if (p[2] <= 0.02) continue;
      ctx.fillStyle = '#b8f28a';
      ctx.fillRect(p[0] - size, p[1] - size, size * 2, size * 2);
    }
  }
  function drawTransit(ctx, entry, cam, project) {
    const size = cam.W < 750 ? 2.4 : 3;
    for (const item of entry.items) {
      const p = project(item.lat, item.lon);
      if (p[2] <= 0.02) continue;
      ctx.beginPath();
      ctx.arc(p[0], p[1], size, 0, Math.PI * 2);
      ctx.fillStyle = item.gps ? '#ffc46b' : '#c79a5b';
      ctx.fill();
      if (cam.zoom > 2.2) {
        ctx.font = '10px system-ui, sans-serif';
        ctx.fillStyle = '#ffe0ad';
        ctx.fillText(item.label, p[0] + 6, p[1] - 4);
      }
    }
  }
  const DRAWERS = {
    flights: drawFlights, vessels: drawVessels, satellites: drawSatellites, earthquakes: drawEarthquakes,
    fires: drawFires, launches: drawLaunches, cyclones: drawCyclones, weather: drawWeather,
    radar: drawRadar, lightning: drawRadar, cameras: drawCameras, transit: drawTransit,
  };
  function draw(ctx) {
    if (!ctx) return;
    const cam = camera();
    if (!cam || !Number.isFinite(cam.W) || !Number.isFinite(cam.H)) return;
    const project = makeProject(cam);
    for (const layer of LAYERS) {
      if (!state.enabled.has(layer.id)) continue;
      const entry = state.layers.get(layer.id);
      if (!entry || entry.status === 'loading' || entry.status === 'error' || entry.status === 'idle') continue;
      if (!entry.items?.length && !entry.image) continue;
      ctx.save();
      try { DRAWERS[layer.id]?.(ctx, entry, cam, project); } catch { /* un dessin en échec ne bloque pas les autres couches */ }
      ctx.restore();
    }
  }

  function init() {
    if (state.started) return;
    state.started = true;
    state.enabled = loadEnabled();
    buildPanel();
    state.cameraKey = '';
    cameraCheck();
    for (const id of state.enabled) refresh(id);
    state.timer = window.setInterval(tick, 10000);
    state.cameraTimer = window.setInterval(cameraCheck, 1500);
    if (doc && typeof doc.addEventListener === 'function') {
      doc.addEventListener('visibilitychange', () => {
        if (doc.hidden) return;
        const now = Date.now();
        for (const id of state.enabled) {
          const layer = BY_ID[id];
          if (now - (state.lastAttempt.get(id) || 0) >= layer.refreshMs) refresh(id);
        }
      });
    }
  }

  window.ATLAS_LIVE_WORLD = {
    layers: LAYERS.map(layer => ({ ...layer })),
    init,
    draw,
    refresh,
    toggle,
    setEnabled,
    getState: () => ({
      enabled: [...state.enabled],
      layers: Object.fromEntries(LAYERS.map(layer => [layer.id, state.layers.get(layer.id) || { status: 'idle', items: [], count: 0 }])),
    }),
    parsers: {
      parseAdsb, parseAis, parseCelesTrak, parseUsgs, parseFirms, parseLaunches,
      parseNhc, parseNws, parseRadarCapabilities, parseWmsTime, parseCameras, parseTrains,
    },
    __test: { describeLayer, fmtTime, nhcCoord, makeProject, LAYERS, loaders },
  };
  if (doc && doc.body) init();
  else if (doc && typeof doc.addEventListener === 'function') doc.addEventListener('DOMContentLoaded', init);
})();
