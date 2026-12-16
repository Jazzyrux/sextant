/* ATLAS · bâtiments réels en volume, flux national BD TOPO.
 *
 * Source officielle : IGN Géoplateforme, tuiles vectorielles TMS
 * `https://data.geopf.fr/tms/1.0.0/BDTOPO/{z}/{x}/{y}.pbf` (CORS ouvert, sans
 * clé). La couche `batiment` y est publiée aux zooms 15 à 19 ; chaque entité
 * porte son emprise et, quand la BD TOPO les publie, `hauteur`,
 * `nombre_d_etages`, `usage_1`, `altitude_minimale_sol`. La hauteur vient de
 * `hauteur` (m), sinon de `nombre_d_etages` × 2,8 m, sinon de 6 m par défaut :
 * cette dernière valeur est écrite dans la fiche du bâtiment (`hauteurDefaut`).
 *
 * Couverture : aucune liste de départements n'est écrite ici. La liste est lue
 * à l'exécution auprès de `geo.api.gouv.fr/departements`, le département sous
 * la caméra auprès de `geo.api.gouv.fr/communes`, et la publication des tuiles
 * auprès du manifeste TMS puis des réponses HTTP réelles. Le total de chaque
 * département est celui annoncé par le WFS BD TOPO (`resultType=hits`).
 *
 * Flux : seules les tuiles visibles sont demandées, par vagues de quatre, et
 * celles qui sortent du champ sont annulées et libérées. Le dessin est découpé
 * en tranches de temps pour ne jamais geler l'interface. Loin (zoom < 9 000)
 * chaque bâtiment est une boîte simple ; près, son emprise complète est
 * extrudée. La base est posée sur l'altitude du DEM (`ATLAS_TERRAIN.altitudeAt`).
 */
(function () {
  'use strict';
  const RAD = Math.PI / 180;
  const DEG = 180 / Math.PI;
  const EARTH_RADIUS_M = 6371000;

  const TMS = 'https://data.geopf.fr/tms/1.0.0/BDTOPO';
  const TMS_META = TMS + '/metadata.json';
  const GEO_DEPTS = 'https://geo.api.gouv.fr/departements?fields=nom,code,codeRegion';
  const GEO_REVERSE = 'https://geo.api.gouv.fr/communes?fields=departement';
  const WFS_ADMIN = 'https://data.geopf.fr/wfs/ows?service=WFS&version=2.0.0&request=GetFeature' +
    '&typeName=ADMINEXPRESS-COG-CARTO.LATEST:departement&outputFormat=application/json&srsName=EPSG:4326' +
    '&propertyName=code_insee,nom_officiel,geometrie';
  const WFS_BAT = 'https://data.geopf.fr/wfs/ows?service=WFS&version=2.0.0&request=GetFeature' +
    '&typeName=BDTOPO_V3:batiment&resultType=hits&srsName=EPSG:4326';

  /** En dessous, la source ne publie plus de tuiles bâtiment (z15 = quartier). */
  const MIN_ZOOM = 4500;
  /** Au-delà, on charge les tuiles visibles ; garde-fou explicite, jamais silencieux. */
  const MAX_TILES = 64;
  const MAX_ACTIVE = 4;
  const FETCH_TIMEOUT_MS = 12000;
  const RETRIES = 3;
  const WFS_SPACING_MS = 1100;
  const LEVEL_M = 2.8;
  const DEFAULT_H = 6;
  /** Exagération verticale de lecture, commune aux volumes et au relief. */
  const HEIGHT_EXAG = 2;
  const RELIEF_EXAG = 0.35;
  const LOD_NEAR_ZOOM = 9000;
  const SLICE_MS = 8;
  const PAINT_CHUNK = 420;

  const state = {
    enabled: true,
    zoom: 1,
    status: '—',
    count: 0,
    drawn: 0,
    loaded: 0,
    loading: false,
    error: null,
    at: 0,
    pages: 0,
    window: null,
    selected: null,
    windowCapDeg: 0.03,
    minZoom: MIN_ZOOM,
    note: '',
    tileZoom: 15,
    tilesVisible: 0,
    tilesLoaded: 0,
    tilesPending: 0,
    bytesLoaded: 0,
    lod: 'loin',
    source: 'BD TOPO IGN · tuiles vectorielles TMS (z15-19)',
    sourceMeta: null,
    sourcePublished: null,
    departmentsSource: [],
    departmentsCovered: [],
    missingDepartments: [],
    unpublished: {},
    activeDepartment: null,
    deptStats: {},
    defaultHeight: DEFAULT_H,
    levelHeight: LEVEL_M,
    verticalExaggeration: HEIGHT_EXAG,
    reliefExaggeration: RELIEF_EXAG,
    // Une seule direction de soleil, constante, partagée avec le relief.
    sun: { azimuthDeg: 215, hauteurDeg: 38 },
    sources: { hauteur: 0, niveaux: 0, defaut: 0 }
  };

  const tiles = new Map();
  const queue = [];
  let activeRequests = 0;
  let tileVersion = 0;
  let wantedKey = '';
  let board = { key: '', items: [], prepared: 0, painted: 0, done: false, canvas: null, ctx: null, dpr: 1, sig: '', prisms: [] };
  let reverseTimer = 0;
  let reverseKey = '';
  let deptsPromise = null;
  let metaPromise = null;
  const deptRequests = {};
  const wfsJobs = [];
  let wfsBusy = false;
  let wfsLastAt = 0;
  let redrawQueued = false;
  let uiLast = '';
  let uiTrayLast = '';
  let lastCamera = null;
  let pointerDown = null;
  let card = null;

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const finite = (n) => Number.isFinite(Number(n));
  const now = () => (globalThis.performance && typeof performance.now === 'function' ? performance.now() : Date.now());
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const dprNow = () => clamp(globalThis.devicePixelRatio || 1, 1, 2);
  const fmt = (n) => (typeof Intl !== 'undefined' ? new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(Number(n) || 0) : String(Math.round(Number(n) || 0)));
  const merY = (lat) => (1 - Math.log(Math.tan(Math.PI / 4 + clamp(lat, -85.05112878, 85.05112878) * RAD / 2)) / Math.PI) / 2;

  const utf8 = typeof TextDecoder === 'function' ? new TextDecoder('utf-8') : null;

  /* ---------- unités ---------- */
  /** Pixels écran par mètre à la verticale du centre : rayon du globe / rayon terrestre. */
  function pxPerMeter(R) {
    return (Number(R) || 0) / EARTH_RADIUS_M;
  }

  /** Hauteur d'un bâtiment et d'où elle vient. */
  function heightOf(props) {
    const p = props || {};
    const h = Number(p.hauteur);
    if (finite(h) && h > 0.5) return { hauteur: h, hauteurSource: 'bdtopo' };
    const niveaux = Number(p.nombre_d_etages);
    if (finite(niveaux) && niveaux > 0) {
      return { hauteur: Math.round(niveaux * LEVEL_M * 10) / 10, hauteurSource: 'niveaux', niveaux };
    }
    return { hauteur: DEFAULT_H, hauteurSource: 'defaut' };
  }

  /** Fiche lisible : la valeur par défaut est écrite noir sur blanc. */
  function ficheOf(props) {
    const h = heightOf(props);
    let texte;
    if (h.hauteurSource === 'bdtopo') texte = `${h.hauteur} m (champ hauteur BD TOPO)`;
    else if (h.hauteurSource === 'niveaux') texte = `${h.hauteur} m (${h.niveaux} niveau${h.niveaux > 1 ? 'x' : ''} × ${LEVEL_M} m, champ hauteur absent)`;
    else texte = `${DEFAULT_H} m (hauteur par défaut : champ hauteur et nombre de niveaux absents de la BD TOPO)`;
    const p = props || {};
    return {
      hauteur: h.hauteur,
      hauteurSource: h.hauteurSource,
      niveaux: h.niveaux ?? (finite(p.nombre_d_etages) && Number(p.nombre_d_etages) > 0 ? Number(p.nombre_d_etages) : null),
      hauteurDefaut: DEFAULT_H,
      niveauReference: LEVEL_M,
      usage: p.usage_1 || p.nature || p.usage || '',
      texte
    };
  }

  /* ---------- projection, même contrat que app.js ---------- */
  function baseRadius(cam) {
    return Math.min(cam.W * 0.46, cam.H * (cam.W < 750 ? 0.32 : 0.43));
  }

  function radiusOf(cam) {
    if (Number.isFinite(Number(cam.R)) && Number(cam.R) > 0) return Number(cam.R);
    return baseRadius(cam) * (Number(cam.zoom) || 1);
  }

  function projection(cam) {
    const R = radiusOf(cam);
    const lat = cam.lat, lon = cam.lon, CX = cam.CX, CY = cam.CY;
    const flat = cam.lens === 'Carte';
    return function project(la, lo) {
      if (flat) {
        const d = ((lo - lon) * RAD + Math.PI * 3) % (2 * Math.PI) - Math.PI;
        return [CX + (d / Math.PI) * R * 1.85, CY - ((la - lat) * RAD / Math.PI) * R * 1.92, 1];
      }
      const LA = la * RAD, LO = (lo - lon) * RAD, L = lat * RAD;
      const z = Math.sin(LA) * Math.sin(L) + Math.cos(LA) * Math.cos(LO) * Math.cos(L);
      return [
        CX + R * Math.cos(LA) * Math.sin(LO),
        CY - R * (Math.sin(LA) * Math.cos(L) - Math.cos(LA) * Math.cos(LO) * Math.sin(L)),
        z
      ];
    };
  }

  /** Fenêtre réelle du champ visible (marge 6 %), sans plafond géographique arbitraire. */
  function windowFor(cam) {
    const R = Math.max(1, radiusOf(cam));
    const m = 1.06;
    const ratioW = Math.min(1, (cam.W * 0.5 * m) / R);
    const ratioH = Math.min(1, (cam.H * 0.5 * m) / R);
    const cosLat = Math.max(0.12, Math.cos(cam.lat * RAD));
    const halfLat = clamp(Math.asin(ratioH) * DEG, 1e-6, 85);
    const halfLon = clamp(Math.min(90, Math.asin(Math.min(1, Math.sin(Math.asin(ratioW)) / cosLat)) * DEG), 1e-6, 180);
    const latMin = clamp(cam.lat - halfLat, -85, 85);
    const latMax = clamp(cam.lat + halfLat, -85, 85);
    return { lat: cam.lat, lon: cam.lon, halfLat, halfLon, latMin, latMax, lonMin: cam.lon - halfLon, lonMax: cam.lon + halfLon };
  }

  /** Fenêtre demandée au WFS, même contrat public que l'ancienne couche. */
  function requestWindow(cam) {
    const w = windowFor(cam);
    return { lat: w.lat, lon: w.lon, halfLat: w.halfLat, halfLon: w.halfLon };
  }

  function tileZoomFor(zoom) {
    if (zoom >= 18000) return 17;
    if (zoom >= 9000) return 16;
    return 15;
  }

  function tilesFor(cam, win) {
    const zoom = Number(cam.zoom) || 0;
    const z = tileZoomFor(zoom);
    const n = 2 ** z;
    let x0 = Math.floor(((win.lonMin + 180) / 360) * n);
    let x1 = Math.floor(((win.lonMax + 180) / 360) * n);
    let y0 = Math.floor(merY(win.latMax) * n);
    let y1 = Math.floor(merY(win.latMin) * n);
    const cx = ((win.lon + 180) / 360) * n;
    const cy = merY(win.lat) * n;
    const out = [];
    x0 = clamp(x0, 0, n - 1); x1 = clamp(x1, 0, n - 1);
    y0 = clamp(y0, 0, n - 1); y1 = clamp(y1, 0, n - 1);
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        out.push({ z, x, y, key: `${z}/${x}/${y}`, distance: (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 });
      }
    }
    out.sort((a, b) => a.distance - b.distance);
    return out;
  }

  /* ---------- lecture BD TOPO (GeoJSON, compatibilité) ---------- */
  function ringsOf(geometry) {
    if (!geometry) return [];
    const polys = geometry.type === 'Polygon' ? [geometry.coordinates]
      : geometry.type === 'MultiPolygon' ? geometry.coordinates : [];
    const out = [];
    for (const poly of polys) {
      const outer = poly && poly[0];
      if (!outer || outer.length < 4) continue;
      const ring = [];
      for (const pt of outer) {
        if (!Array.isArray(pt) || pt.length < 2) continue;
        ring.push([Number(pt[1]), Number(pt[0])]);
      }
      if (ring.length >= 4) out.push(ring);
    }
    return out;
  }

  /* ---------- décodeur MVT minimal (protobuf) ---------- */
  function readVarint(buf, st) {
    let value = 0, shift = 0, b = 0;
    do {
      if (st.i >= buf.length) throw new Error('MVT tronqué');
      b = buf[st.i++];
      value += (b & 0x7f) * 2 ** shift;
      shift += 7;
    } while (b & 0x80);
    return value;
  }

  function skipField(buf, st, wire) {
    if (wire === 0) { readVarint(buf, st); return; }
    if (wire === 1) { st.i += 8; return; }
    if (wire === 2) { const len = readVarint(buf, st); st.i += len; return; }
    if (wire === 5) { st.i += 4; return; }
    throw new Error(`MVT wire ${wire}`);
  }

  function readString(buf, start, end) {
    if (utf8) return utf8.decode(buf.subarray(start, end));
    let s = '';
    for (let i = start; i < end; i++) s += String.fromCharCode(buf[i]);
    return s;
  }

  function readValue(buf, start, end, dv) {
    const st = { i: start };
    let value = null;
    while (st.i < end) {
      const key = readVarint(buf, st);
      const field = Math.floor(key / 8), wire = key & 7;
      if (field <= 7 && value === null) {
        if (field === 1 && wire === 2) { const len = readVarint(buf, st); value = readString(buf, st.i, st.i + len); st.i += len; }
        else if (field === 2 && wire === 5) { value = dv.getFloat32(st.i, true); st.i += 4; }
        else if (field === 3 && wire === 1) { value = dv.getFloat64(st.i, true); st.i += 8; }
        else if (field === 4 && wire === 0) { value = readVarint(buf, st); }
        else if (field === 5 && wire === 0) { value = readVarint(buf, st); }
        else if (field === 6 && wire === 0) { const n = readVarint(buf, st); value = (n % 2 === 1) ? -(n + 1) / 2 : n / 2; }
        else if (field === 7 && wire === 0) { value = readVarint(buf, st) !== 0; }
        else skipField(buf, st, wire);
      } else skipField(buf, st, wire);
    }
    return value;
  }

  function readPacked(buf, start, end, out) {
    const st = { i: start };
    while (st.i < end) out.push(readVarint(buf, st));
  }

  function decodeFeatureGeometry(buf, start, end) {
    const st = { i: start };
    const commands = [];
    while (st.i < end) commands.push(readVarint(buf, st));
    let x = 0, y = 0, ring = null;
    const rings = [];
    let k = 0;
    while (k < commands.length) {
      const cmd = commands[k++];
      const id = cmd & 7, count = Math.floor(cmd / 8);
      if (id === 1) {
        for (let n = 0; n < count && k + 1 < commands.length; n++) {
          const dx = commands[k++], dy = commands[k++];
          x += (dx % 2 === 1) ? -(dx + 1) / 2 : dx / 2;
          y += (dy % 2 === 1) ? -(dy + 1) / 2 : dy / 2;
          if (ring && ring.length >= 3) rings.push(ring);
          ring = [[x, y]];
        }
      } else if (id === 2) {
        for (let n = 0; n < count && k + 1 < commands.length; n++) {
          const dx = commands[k++], dy = commands[k++];
          x += (dx % 2 === 1) ? -(dx + 1) / 2 : dx / 2;
          y += (dy % 2 === 1) ? -(dy + 1) / 2 : dy / 2;
          if (ring) ring.push([x, y]);
        }
      } else if (id === 7) {
        if (ring && ring.length >= 3) rings.push(ring);
        ring = null;
      }
    }
    if (ring && ring.length >= 3) rings.push(ring);
    return rings;
  }

  function decodeTileFeatures(buf, layerStart, layerEnd, layerName) {
    const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    const keys = [], values = [], rawFeatures = [];
    let extent = 4096;
    const st = { i: layerStart };
    while (st.i < layerEnd) {
      const key = readVarint(buf, st);
      const field = Math.floor(key / 8), wire = key & 7;
      if (field === 3 && wire === 2) { const len = readVarint(buf, st); keys.push(readString(buf, st.i, st.i + len)); st.i += len; }
      else if (field === 4 && wire === 2) { const len = readVarint(buf, st); const end = st.i + len; values.push(readValue(buf, st.i, end, dv)); st.i = end; }
      else if (field === 5 && wire === 0) extent = readVarint(buf, st);
      else if (field === 2 && wire === 2) { const len = readVarint(buf, st); rawFeatures.push([st.i, st.i + len]); st.i += len; }
      else skipField(buf, st, wire);
    }
    const out = [];
    for (const [start, end] of rawFeatures) {
      const ft = { i: start };
      let id = 0, type = 0;
      const tags = [];
      let geomStart = -1, geomEnd = -1;
      while (ft.i < end) {
        const key = readVarint(buf, ft);
        const field = Math.floor(key / 8), wire = key & 7;
        if (field === 1 && wire === 0) id = readVarint(buf, ft);
        else if (field === 2 && wire === 2) { const len = readVarint(buf, ft); readPacked(buf, ft.i, ft.i + len, tags); ft.i += len; }
        else if (field === 3 && wire === 0) type = readVarint(buf, ft);
        else if (field === 4 && wire === 2) { const len = readVarint(buf, ft); geomStart = ft.i; geomEnd = ft.i + len; ft.i += len; }
        else skipField(buf, ft, wire);
      }
      const props = {};
      for (let t = 0; t + 1 < tags.length; t += 2) {
        const k = keys[tags[t]], v = values[tags[t + 1]];
        if (k !== undefined) props[k] = v;
      }
      let rings = null;
      if (layerName === 'batiment' && type === 3 && geomStart >= 0) {
        const extentF = extent || 4096;
        const n = 2 ** tileZ;
        const raw = decodeFeatureGeometry(buf, geomStart, geomEnd);
        rings = [];
        for (const ring of raw) {
          if (ring.length < 3) continue;
          const pts = [];
          for (const [px, py] of ring) {
            const lon = ((tileX + px / extentF) / n) * 360 - 180;
            const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (tileY + py / extentF) / n))) * DEG;
            if (Number.isFinite(lat) && Number.isFinite(lon)) pts.push([lat, lon]);
          }
          if (pts.length >= 3) rings.push(pts);
        }
      }
      out.push({ id, type, props, rings });
    }
    return out;
  }

  let tileZ = 0, tileX = 0, tileY = 0;

  function decodeTile(buf, z, x, y) {
    tileZ = z; tileX = x; tileY = y;
    const layers = {};
    const st = { i: 0 };
    while (st.i < buf.length) {
      const key = readVarint(buf, st);
      const field = Math.floor(key / 8), wire = key & 7;
      if (field === 3 && wire === 2) {
        const len = readVarint(buf, st);
        const start = st.i, end = start + len;
        const ls = { i: start };
        let name = '', nameAt = -1, nameLen = 0;
        while (ls.i < end) {
          const lk = readVarint(buf, ls);
          const lf = Math.floor(lk / 8), lw = lk & 7;
          if (lf === 1 && lw === 2) { nameLen = readVarint(buf, ls); nameAt = ls.i; name = readString(buf, nameAt, nameAt + nameLen); ls.i += nameLen; }
          else skipField(buf, ls, lw);
        }
        if (name === 'batiment' || name === 'departement') layers[name] = decodeTileFeatures(buf, start, end, name);
        st.i = end;
      } else skipField(buf, st, wire);
    }
    const buildings = [];
    const sources = { hauteur: 0, niveaux: 0, defaut: 0 };
    for (const f of layers.batiment || []) {
      if (!f.rings || !f.rings.length) continue;
      const p = f.props || {};
      const h = heightOf(p);
      let minLat = Infinity, minLon = Infinity, maxLat = -Infinity, maxLon = -Infinity;
      for (const ring of f.rings) {
        for (const [la, lo] of ring) {
          if (la < minLat) minLat = la; if (la > maxLat) maxLat = la;
          if (lo < minLon) minLon = lo; if (lo > maxLon) maxLon = lo;
        }
      }
      if (!(maxLat > minLat && maxLon > minLon)) continue;
      const altRaw = p.altitude_minimale_sol;
      const altitude = (altRaw !== undefined && altRaw !== null && altRaw !== '' && finite(altRaw)) ? Number(altRaw) : null;
      const source = h.hauteurSource === 'bdtopo' ? 'hauteur' : h.hauteurSource === 'niveaux' ? 'niveaux' : 'defaut';
      sources[source] += 1;
      buildings.push({
        cleabs: String(p.cleabs || (f.id !== undefined ? `mvt-${z}/${x}/${y}/${f.id}` : '')),
        hauteur: h.hauteur,
        hauteurSource: h.hauteurSource,
        niveaux: h.niveaux ?? (finite(p.nombre_d_etages) && Number(p.nombre_d_etages) > 0 ? Number(p.nombre_d_etages) : null),
        usage: p.usage_1 || p.nature || '',
        altitude,
        bbox: [minLat, minLon, maxLat, maxLon],
        rings: f.rings
      });
    }
    buildings.sort((a, b) => ((b.bbox[0] + b.bbox[2]) / 2) - ((a.bbox[0] + a.bbox[2]) / 2));
    const depMap = new Map();
    for (const f of layers.departement || []) {
      const p = f.props || {};
      const code = String(p.code_insee || '');
      const nom = String(p.nom_officiel || '');
      if (code) depMap.set(code, { code, nom });
    }
    return { buildings, departments: [...depMap.values()], sources };
  }

  /* ---------- découverte des départements et du total source ---------- */
  function timeoutFetch(url, ms) {
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => { try { ctrl.abort(); } catch (e) { /* déjà fini */ } }, ms) : 0;
    const p = fetch(url, ctrl ? { signal: ctrl.signal } : undefined);
    if (!timer) return p;
    return p.finally(() => clearTimeout(timer));
  }

  function loadDepartments() {
    if (deptsPromise) return deptsPromise;
    deptsPromise = timeoutFetch(GEO_DEPTS, 12000)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`geo.api HTTP ${r.status}`))))
      .then((list) => {
        state.departmentsSource = (Array.isArray(list) ? list : []).map((d) => ({ code: String(d.code), nom: String(d.nom), codeRegion: String(d.codeRegion || '') }));
        refreshCoverage();
        updateUi();
      })
      .catch((error) => {
        state.note = `Départements non lus (geo.api.gouv.fr) : ${String(error.message || error)}`;
        updateUi();
      });
    return deptsPromise;
  }

  function loadSourceMeta() {
    if (metaPromise) return metaPromise;
    metaPromise = timeoutFetch(TMS_META, 12000)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`TMS HTTP ${r.status}`))))
      .then((meta) => {
        const ids = (meta.vector_layers || []).map((l) => l.id);
        state.sourceMeta = {
          name: meta.name || 'BDTOPO',
          description: meta.description || '',
          minzoom: meta.minzoom ?? 0,
          maxzoom: meta.maxzoom ?? 0,
          bounds: meta.bounds || null,
          tiles: Array.isArray(meta.tiles) ? meta.tiles : [],
          hasBuildings: ids.includes('batiment')
        };
        state.sourcePublished = Boolean(state.sourceMeta.hasBuildings && state.sourceMeta.tiles.length);
        refreshCoverage();
        updateUi();
      })
      .catch((error) => {
        state.sourcePublished = false;
        state.note = `Manifeste TMS illisible : ${String(error.message || error)}`;
        refreshCoverage();
        updateUi();
      });
    return metaPromise;
  }

  function refreshCoverage() {
    const unpublished = state.unpublished || {};
    const list = state.departmentsSource || [];
    if (!list.length) {
      state.departmentsCovered = [];
      state.missingDepartments = [];
      return;
    }
    if (state.sourcePublished === null) {
      state.departmentsCovered = [];
      state.missingDepartments = [];
      return;
    }
    if (!state.sourcePublished) {
      state.departmentsCovered = [];
      state.missingDepartments = list.map((d) => ({ code: d.code, nom: d.nom }));
      return;
    }
    state.departmentsCovered = list.filter((d) => !unpublished[d.code]).map((d) => ({ code: d.code, nom: d.nom }));
    state.missingDepartments = Object.keys(unpublished).map((code) => {
      const known = list.find((d) => d.code === code);
      return { code, nom: known ? known.nom : unpublished[code] };
    });
  }

  function markUnpublished(code, nom) {
    if (!code) return;
    state.unpublished[code] = nom || code;
    refreshCoverage();
    updateUi();
  }

  function markTileAbsent(tile) {
    const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (tile.y + 0.5) / (2 ** tile.z)))) * DEG;
    const lon = ((tile.x + 0.5) / (2 ** tile.z)) * 360 - 180;
    timeoutFetch(`${GEO_REVERSE}&lat=${lat.toFixed(5)}&lon=${lon.toFixed(5)}`, 10000)
      .then((r) => (r.ok ? r.json() : null))
      .then((rows) => {
        const d = rows && rows[0] && rows[0].departement;
        if (d && d.code) markUnpublished(String(d.code), String(d.nom || ''));
      })
      .catch(() => { /* le nom sera redemandé par le centre caméra */ });
  }

  function scheduleReverse(cam) {
    if (typeof fetch !== 'function') return;
    const key = `${cam.lat.toFixed(2)}|${cam.lon.toFixed(2)}`;
    if (key === reverseKey) return;
    reverseKey = key;
    clearTimeout(reverseTimer);
    reverseTimer = setTimeout(() => {
      const url = `${GEO_REVERSE}&lat=${cam.lat.toFixed(5)}&lon=${cam.lon.toFixed(5)}`;
      timeoutFetch(url, 10000)
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
        .then((rows) => {
          const d = rows && rows[0] && rows[0].departement;
          if (!d || !d.code) return;
          const code = String(d.code), nom = String(d.nom || '');
          if (!state.departmentsSource.some((x) => x.code === code)) {
            state.departmentsSource.push({ code, nom, codeRegion: '' });
            refreshCoverage();
          }
          state.activeDepartment = state.deptStats[code] || state.activeDepartment || { code, nom, state: 'loading', totalSource: null };
          if (state.activeDepartment.code !== code) state.activeDepartment = { code, nom, state: 'loading', totalSource: null };
          if (state.deptStats[code]) state.activeDepartment = state.deptStats[code];
          else requestDeptTotal(code, nom);
          updateUi();
        })
        .catch(() => { /* pas de département nommé si l'API est muette */ });
    }, 280);
  }

  async function wfsOnce(url) {
    let last = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      const wait = Math.max(0, WFS_SPACING_MS - (Date.now() - wfsLastAt));
      if (wait) await sleep(wait);
      wfsLastAt = Date.now();
      try {
        const res = await timeoutFetch(url, FETCH_TIMEOUT_MS);
        if (res.status === 429) {
          const retry = Number(res.headers && res.headers.get && res.headers.get('Retry-After'));
          await sleep(Math.max(600, Math.min(5000, (Number.isFinite(retry) ? retry : 1.2) * 1000)));
          last = new Error('WFS HTTP 429');
          continue;
        }
        if (!res.ok) throw new Error(`WFS HTTP ${res.status}`);
        return await res.text();
      } catch (error) {
        last = error;
        if (attempt < 2) await sleep(500 * (attempt + 1));
      }
    }
    throw last || new Error('WFS indisponible');
  }

  function scheduleWfs(fn) {
    return new Promise((resolve, reject) => {
      wfsJobs.push({ fn, resolve, reject });
      drainWfs();
    });
  }

  async function drainWfs() {
    if (wfsBusy) return;
    wfsBusy = true;
    while (wfsJobs.length) {
      const job = wfsJobs.shift();
      try { job.resolve(await job.fn()); } catch (error) { job.reject(error); }
    }
    wfsBusy = false;
  }

  function bboxOfGeometry(geometry) {
    let minLon = Infinity, minLat = Infinity, maxLon = -Infinity, maxLat = -Infinity;
    const walk = (a) => {
      if (!Array.isArray(a)) return;
      if (typeof a[0] === 'number') {
        const lon = Number(a[0]), lat = Number(a[1]);
        if (!Number.isFinite(lon) || !Number.isFinite(lat)) return;
        if (lon < minLon) minLon = lon; if (lon > maxLon) maxLon = lon;
        if (lat < minLat) minLat = lat; if (lat > maxLat) maxLat = lat;
        return;
      }
      for (const item of a) walk(item);
    };
    if (geometry && geometry.coordinates) walk(geometry.coordinates);
    if (!(maxLon > minLon && maxLat > minLat)) return null;
    return [minLon, minLat, maxLon, maxLat];
  }

  function requestDeptTotal(code, nom) {
    if (deptRequests[code]) return deptRequests[code];
    if (state.deptStats[code] && state.deptStats[code].state === 'ok') return Promise.resolve(state.deptStats[code]);
    state.deptStats[code] = { code, nom, state: 'loading', totalSource: null, bbox: null, at: 0 };
    state.activeDepartment = state.deptStats[code];
    updateUi();
    if (!/^[0-9A-Za-z]{1,4}$/.test(String(code))) return Promise.resolve(state.deptStats[code]);
    const job = scheduleWfs(async () => {
      const filter = encodeURIComponent(`code_insee='${code}'`);
      const admin = await wfsOnce(`${WFS_ADMIN}&CQL_FILTER=${filter}`);
      let bbox = null;
      try {
        const json = JSON.parse(admin);
        const feature = (json.features || [])[0];
        if (feature && feature.geometry) bbox = bboxOfGeometry(feature.geometry);
      } catch (e) { bbox = null; }
      if (!bbox) throw new Error('contour départemental absent');
      const bboxText = bbox.map((v) => v.toFixed(5)).join(',');
      const xml = await wfsOnce(`${WFS_BAT}&bbox=${bboxText},EPSG:4326`);
      const matched = /numberMatched=["'](\d+)["']/.exec(xml);
      if (!matched) throw new Error('total WFS absent');
      const stat = { code, nom, state: 'ok', totalSource: Number(matched[1]), bbox, at: Date.now() };
      state.deptStats[code] = stat;
      if (state.activeDepartment && state.activeDepartment.code === code) state.activeDepartment = stat;
      updateUi();
      return stat;
    }).catch((error) => {
      const current = state.deptStats[code] || { code, nom };
      current.state = 'error';
      current.error = String(error.message || error);
      state.deptStats[code] = current;
      if (state.activeDepartment && state.activeDepartment.code === code) state.activeDepartment = current;
      updateUi();
      return current;
    }).finally(() => { delete deptRequests[code]; });
    deptRequests[code] = job;
    return job;
  }

  /* ---------- chargement et libération des tuiles ---------- */
  function requestRedraw() {
    if (redrawQueued) return;
    redrawQueued = true;
    const run = () => {
      redrawQueued = false;
      const fn = globalThis.ATLAS_REDRAW || globalThis.render;
      if (typeof fn === 'function') { try { fn(); } catch (e) { console.warn('ATLAS_BUILDINGS redessin', e); } }
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
    else setTimeout(run, 16);
  }

  function safeAbort(tile) {
    if (tile && tile.controller) {
      try { tile.controller.abort(); } catch (e) { /* déjà fini */ }
      tile.controller = null;
    }
  }

  function releaseTiles() {
    for (const tile of tiles.values()) safeAbort(tile);
    tiles.clear();
    queue.length = 0;
    wantedKey = '';
    tileVersion += 1;
    resetBoard();
    updateLoadedSnapshot();
  }

  async function loadTile(tile) {
    activeRequests += 1;
    tile.status = 'loading';
    try {
      let lastError = null;
      for (let attempt = 0; attempt < RETRIES; attempt++) {
        if (tiles.get(tile.key) !== tile) return;
        const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
        tile.controller = ctrl;
        const timer = ctrl ? setTimeout(() => { try { ctrl.abort(); } catch (e) { /* déjà fini */ } }, FETCH_TIMEOUT_MS) : 0;
        let res = null;
        try {
          res = await fetch(`${TMS}/${tile.z}/${tile.x}/${tile.y}.pbf`, ctrl ? { signal: ctrl.signal } : undefined);
          if (timer) clearTimeout(timer);
          tile.controller = null;
          if (tiles.get(tile.key) !== tile) return;
          if (res.status === 404) {
            tile.status = 'absent';
            tile.error = 'HTTP 404';
            markTileAbsent(tile);
            updateLoadedSnapshot();
            updateUi();
            requestRedraw();
            return;
          }
          if (res.status === 429 || res.status >= 500) {
            const retry = Number(res.headers && res.headers.get && res.headers.get('Retry-After'));
            lastError = new Error(`HTTP ${res.status}`);
            if (attempt < RETRIES - 1) await sleep(Math.max(600, Math.min(5000, (Number.isFinite(retry) ? retry : 0.7 + attempt) * 1000)));
            continue;
          }
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const buffer = await res.arrayBuffer();
          if (tiles.get(tile.key) !== tile) return;
          await sleep(0); // laisse respirer l'interface avant le décodage
          if (tiles.get(tile.key) !== tile) return;
          const decoded = decodeTile(new Uint8Array(buffer), tile.z, tile.x, tile.y);
          tile.buildings = decoded.buildings;
          tile.departments = decoded.departments;
          tile.sources = decoded.sources;
          tile.bytes = buffer.byteLength;
          tile.status = 'ready';
          tile.loadedAt = Date.now();
          tile.error = null;
          state.sourcePublished = state.sourcePublished === null ? true : state.sourcePublished;
          refreshCoverage();
          tileVersion += 1;
          updateLoadedSnapshot();
          updateUi();
          requestRedraw();
          return;
        } catch (error) {
          if (timer) clearTimeout(timer);
          tile.controller = null;
          if (tiles.get(tile.key) !== tile) return;
          if (error && error.name === 'AbortError') {
            lastError = error;
            if (attempt < RETRIES - 1) { await sleep(300 * (attempt + 1)); continue; }
          } else {
            lastError = error;
            if (attempt < RETRIES - 1) { await sleep(400 * (attempt + 1)); continue; }
          }
        }
      }
      if (tiles.get(tile.key) === tile) {
        tile.status = 'error';
        tile.error = String((lastError && lastError.message) || lastError || 'échec');
        state.error = tile.error;
        state.note = `Tuile BD TOPO ${tile.key} : ${tile.error}`;
        updateLoadedSnapshot();
        updateUi();
        requestRedraw();
      }
    } finally {
      activeRequests = Math.max(0, activeRequests - 1);
      kickQueue();
    }
  }

  function kickQueue() {
    while (activeRequests < MAX_ACTIVE && queue.length) {
      const tile = queue.shift();
      if (!tile || tiles.get(tile.key) !== tile || tile.status !== 'queued') continue;
      loadTile(tile);
    }
  }

  function syncTiles(list) {
    const wanted = new Set(list.map((t) => t.key));
    const key = [...wanted].sort().join('|');
    if (key === wantedKey) return;
    wantedKey = key;
    let changed = false;
    for (const [tKey, tile] of [...tiles]) {
      if (!wanted.has(tKey)) {
        safeAbort(tile);
        tiles.delete(tKey);
        changed = true;
      }
    }
    for (let i = queue.length - 1; i >= 0; i--) {
      if (!wanted.has(queue[i].key) || tiles.get(queue[i].key) !== queue[i]) queue.splice(i, 1);
    }
    const order = new Map(list.map((t, i) => [t.key, i]));
    for (const t of list) {
      if (tiles.has(t.key)) continue;
      const tile = { key: t.key, z: t.z, x: t.x, y: t.y, status: 'queued', controller: null, buildings: [], departments: [], sources: { hauteur: 0, niveaux: 0, defaut: 0 }, bytes: 0, error: null, loadedAt: 0 };
      tiles.set(t.key, tile);
      queue.push(tile);
    }
    queue.sort((a, b) => (order.get(a.key) ?? 1e9) - (order.get(b.key) ?? 1e9));
    if (changed) { tileVersion += 1; resetBoard(); }
    kickQueue();
    updateLoadedSnapshot();
  }

  function updateLoadedSnapshot() {
    let total = 0, bytes = 0, readyTiles = 0, pending = 0;
    const sources = { hauteur: 0, niveaux: 0, defaut: 0 };
    for (const tile of tiles.values()) {
      if (tile.status === 'ready') {
        readyTiles += 1;
        total += tile.buildings.length;
        bytes += tile.bytes || 0;
        sources.hauteur += tile.sources.hauteur;
        sources.niveaux += tile.sources.niveaux;
        sources.defaut += tile.sources.defaut;
      } else if (tile.status === 'queued' || tile.status === 'loading') pending += 1;
    }
    state.loaded = total;
    state.count = total;
    state.bytesLoaded = bytes;
    state.tilesLoaded = readyTiles;
    state.tilesPending = pending;
    state.tilesVisible = tiles.size;
    state.tilesLoaded = readyTiles;
    state.sources = sources;
    state.loading = pending > 0;
    if (!tiles.size) {
      state.drawn = 0;
      state.lod = 'loin';
    }
  }

  /* ---------- préparation et peinture par tranches ---------- */
  function resetBoard() {
    board.key = '';
    board.items = [];
    board.prepared = 0;
    board.painted = 0;
    board.done = false;
    board.sig = '';
    board.prisms = [];
    state.drawn = 0;
    if (board.ctx && board.canvas) board.ctx.clearRect(0, 0, board.canvas.width, board.canvas.height);
  }

  function projectAltitude(item, cam, scale) {
    const terrain = globalThis.ATLAS_TERRAIN;
    if (!terrain || typeof terrain.altitudeAt !== 'function') return { alt: null, px: 0 };
    const lat = (item.bbox[0] + item.bbox[2]) / 2;
    const lon = (item.bbox[1] + item.bbox[3]) / 2;
    const alt = terrain.altitudeAt(lat, lon);
    if (!Number.isFinite(alt)) return { alt: null, px: 0 };
    let ref = terrain.__b3dRef;
    if (!ref || ref.cam !== cam || ref.version !== terrain.state?.version) {
      const refAlt = typeof terrain.altitudeAt === 'function' ? terrain.altitudeAt(cam.lat, cam.lon) : null;
      ref = { cam, version: terrain.state?.version, alt: Number.isFinite(refAlt) ? refAlt : alt };
      terrain.__b3dRef = ref;
    }
    return { alt, px: -(alt - ref.alt) * scale * HEIGHT_EXAG * RELIEF_EXAG };
  }

  function buildPrism(cam, item, scale, lod) {
    const project = projection(cam);
    const [cx, cy, cz] = project((item.bbox[0] + item.bbox[2]) / 2, (item.bbox[1] + item.bbox[3]) / 2);
    if (!(cz > 0.02)) return null;
    const relief = projectAltitude(item, cam, scale);
    const hPx = Math.max(0.7, item.hauteur * scale * HEIGHT_EXAG);
    const rings = lod === 'proche' ? item.rings : [[
      [item.bbox[0], item.bbox[1]], [item.bbox[0], item.bbox[3]],
      [item.bbox[2], item.bbox[3]], [item.bbox[2], item.bbox[1]]
    ]];
    const polys = [];
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const ring of rings) {
      const pts = [];
      for (const [la, lo] of ring) {
        const [x, y, z] = project(la, lo);
        if (!(z > 0.02)) continue;
        pts.push([x, y + relief.px]);
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
      if (pts.length >= 3) polys.push(pts);
    }
    if (!polys.length) return null;
    if (maxX < -24 || minX > cam.W + 24 || maxY < -24 || minY - hPx > cam.H + 24) return null;
    return { polys, hPx, box: [minX, minY, maxX, maxY], item, relief: relief.alt, reliefPx: relief.px };
  }

  function prepareStep(cam, deadline) {
    const scale = pxPerMeter(radiusOf(cam));
    const lod = board.lod;
    while (board.prepared < board.items.length) {
      const item = board.items[board.prepared++];
      const prism = buildPrism(cam, item, scale, lod);
      if (prism) board.prisms.push(prism);
      if ((board.prepared & 31) === 0 && now() > deadline) break;
    }
  }

  function shadowOffset(hPx) {
    const sun = state.sun;
    const dir = (sun.azimuthDeg + 180) * RAD;
    const len = hPx / Math.max(0.15, Math.tan(clamp(sun.hauteurDeg, 5, 85) * RAD));
    return [Math.sin(dir) * len, -Math.cos(dir) * len];
  }

  function paintChunk(cam, from, to) {
    const ctx = board.ctx;
    if (!ctx || !board.prisms.length) return;
    const dpr = board.dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const sunDir = state.sun.azimuthDeg * RAD;
    const end = Math.min(to, board.prisms.length);
    // 1. ombres portées
    ctx.fillStyle = 'rgba(4,14,18,.32)';
    ctx.beginPath();
    for (let i = from; i < end; i++) {
      const p = board.prisms[i];
      const [dx, dy] = shadowOffset(p.hPx);
      for (const poly of p.polys) {
        for (let k = 0; k < poly.length; k++) {
          const x = poly[k][0] + dx, y = poly[k][1] + dy;
          if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.closePath();
      }
    }
    ctx.fill();
    // 2. murs et 3. toits
    const wallA = [], wallB = [], roofs = [];
    for (let i = from; i < end; i++) {
      const p = board.prisms[i];
      for (const poly of p.polys) {
        for (let k = 0; k < poly.length; k++) {
          const a = poly[k], b = poly[(k + 1) % poly.length];
          if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.05) continue;
          const quad = [a, b, [b[0], b[1] - p.hPx], [a[0], a[1] - p.hPx]];
          const facing = Math.abs(b[0] - a[0]) > Math.abs(b[1] - a[1]);
          const lit = facing ? Math.cos(sunDir) > 0 : Math.sin(sunDir) > 0;
          (lit ? wallA : wallB).push(quad);
        }
      }
      for (const poly of p.polys) roofs.push(poly.map(([x, y]) => [x, y - p.hPx]));
    }
    const fillQuads = (list, color) => {
      if (!list.length) return;
      ctx.fillStyle = color;
      ctx.beginPath();
      for (const quad of list) {
        for (let k = 0; k < quad.length; k++) {
          if (k === 0) ctx.moveTo(quad[k][0], quad[k][1]);
          else ctx.lineTo(quad[k][0], quad[k][1]);
        }
        ctx.closePath();
      }
      ctx.fill();
    };
    fillQuads(wallB, 'rgba(96,158,182,.97)');
    fillQuads(wallA, 'rgba(182,214,226,.98)');
    fillQuads(roofs, 'rgba(246,236,206,1)');
    ctx.strokeStyle = 'rgba(18,38,52,.72)';
    ctx.lineWidth = 0.75;
    ctx.stroke();
  }

  function boardWork(cam) {
    const t0 = now();
    const deadline = t0 + SLICE_MS;
    let paintedAny = false;
    while (now() < deadline) {
      if (board.prepared < board.items.length) {
        prepareStep(cam, deadline);
        if (board.prepared >= board.items.length) continue;
        if (now() >= deadline) break;
        continue;
      }
      if (board.painted < board.prisms.length) {
        const to = Math.min(board.prisms.length, board.painted + PAINT_CHUNK);
        paintChunk(cam, board.painted, to);
        board.painted = to;
        paintedAny = true;
        if (now() >= deadline) break;
        continue;
      }
      board.done = true;
      break;
    }
    if (board.prepared >= board.items.length && board.painted >= board.prisms.length) board.done = true;
    state.drawn = board.painted;
    if (paintedAny) updateUi();
    return board.done;
  }

  /* ---------- fiche au clic ---------- */
  function pickBuilding(x, y) {
    let best = null, bestArea = Infinity;
    for (const p of board.prisms || []) {
      const b = p.box;
      if (x < b[0] - 1 || x > b[2] + 1 || y < b[1] - p.hPx - 1 || y > b[3] + 1) continue;
      const area = Math.max(1, (b[2] - b[0]) * (b[3] - b[1] + p.hPx));
      if (area < bestArea) { bestArea = area; best = p; }
    }
    return best;
  }

  function hideFiche() {
    if (card && card.parentNode) card.parentNode.removeChild(card);
    card = null;
  }

  function showFiche(prism) {
    const item = prism.item;
    const f = ficheOf(item);
    if (typeof document === 'undefined' || typeof document.createElement !== 'function' || !document.body) return;
    hideFiche();
    card = document.createElement('article');
    card.id = 'buildings3dCard';
    card.className = 'b3d-card';
    const title = document.createElement('h4');
    title.textContent = 'Bâtiment BD TOPO';
    const close = document.createElement('button');
    close.className = 'close';
    close.type = 'button';
    close.setAttribute('aria-label', 'Fermer la fiche du bâtiment');
    close.textContent = '×';
    close.onclick = hideFiche;
    const body = document.createElement('div');
    body.textContent = `Hauteur : ${f.texte}\nUsage : ${f.usage || 'non renseigné'}\nClé ABS : ${item.cleabs || 'non publiée'}${prism.relief !== null && Number.isFinite(prism.relief) ? `\nAltitude du sol (DEM) : ${Math.round(prism.relief)} m` : ''}`;
    (body.style || {}).whiteSpace = 'pre-line';
    card.append(title, close, body);
    document.body.append(card);
  }

  function attachPointer() {
    const over = typeof document !== 'undefined' && document.getElementById ? document.getElementById('overlay') : null;
    if (!over || over.__b3dBound) return;
    over.__b3dBound = true;
    over.addEventListener('pointerdown', (e) => { pointerDown = { x: e.clientX, y: e.clientY }; }, { passive: true });
    over.addEventListener('click', (e) => {
      if (!state.enabled) return;
      if (pointerDown && Math.hypot(e.clientX - pointerDown.x, e.clientY - pointerDown.y) > 6) return;
      const prism = pickBuilding(e.clientX, e.clientY);
      if (!prism) return;
      const f = ficheOf(prism.item);
      state.selected = {
        cleabs: prism.item.cleabs, hauteur: Math.round(f.hauteur * 10) / 10, hauteurSource: f.hauteurSource,
        niveaux: f.niveaux, usage: prism.item.usage, hauteurDefaut: f.hauteurDefaut,
        altitude: prism.item.altitude, relief: prism.relief === null ? null : Math.round(prism.relief), texte: f.texte
      };
      showFiche(prism);
      updateUi();
    });
  }

  /* ---------- interface : compteur et état de couverture ---------- */
  function mountUi() {
    if (typeof document === 'undefined' || typeof document.querySelector !== 'function') return;
    const tray = document.querySelector('#edgeLayers .tray');
    if (tray && !document.getElementById('buildings3dTray')) {
      const block = document.createElement('div');
      block.id = 'buildings3dTray';
      block.className = 'b3d-block';
      block.innerHTML = '<h3>Bâtiments 3D</h3>' +
        '<label class="layer b3d-toggle" for="buildings3dToggle">' +
        '<input id="buildings3dToggle" type="checkbox"' + (state.enabled ? ' checked' : '') + '>' +
        '<span>Volumes BD TOPO</span><small id="buildings3dToggleState">' + (state.enabled ? 'actifs' : 'coupés') + '</small></label>' +
        '<div id="buildings3dStatus" class="b3d-status" aria-live="polite">Chargement de la couche…</div>' +
        '<div id="buildings3dDepts" class="b3d-depts"></div>';
      tray.append(block);
      const toggle = document.getElementById('buildings3dToggle');
      if (toggle) toggle.onchange = () => setEnabled(toggle.checked);
    }
    const hud = document.querySelector('.hud');
    if (hud && !document.getElementById('buildings3dHud')) {
      const line = document.createElement('div');
      line.className = 'counts';
      line.id = 'buildings3dHud';
      line.setAttribute('aria-live', 'polite');
      hud.append(line);
    }
    attachPointer();
  }

  function updateUi() {
    if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return;
    const zoom = Number(state.zoom) || 0;
    const active = state.activeDepartment;
    const missing = state.missingDepartments || [];
    const totalDepts = state.departmentsSource.length;
    const covered = state.departmentsCovered.length;
    const totalText = active && active.state === 'ok' && Number.isFinite(Number(active.totalSource))
      ? `${active.nom} : ${fmt(active.totalSource)} bâtiments annoncés par la source (BD TOPO)`
      : active && active.state === 'loading' ? `${active.nom || active.code} : total source en cours…`
        : active && active.state === 'error' ? `${active.nom || active.code} : total source indisponible`
          : '';
    const missingText = missing.length ? `Non publiés en tuiles : ${missing.map((d) => d.nom || d.code).join(', ')}` : '';
    const activeLabel = active ? `${active.nom || active.code}${active.code ? ` (${active.code})` : ''}` : '';
    const totalHud = active && active.state === 'ok' && Number.isFinite(Number(active.totalSource))
      ? `${activeLabel} : ${fmt(active.totalSource)} bâtiments annoncés par la source BD TOPO`
      : active && active.state === 'loading' ? `${activeLabel} : total source en cours…`
        : active && active.state === 'error' ? `${activeLabel} : total source indisponible` : '';
    let line;
    if (!state.enabled) line = 'Bâtiments 3D · désactivé';
    else if (state.error) line = `Bâtiments 3D · erreur : ${state.error}${missingText ? ' · ' + missingText : ''}`;
    else if (zoom < MIN_ZOOM) line = `Bâtiments 3D · rapprochez-vous (zoom ≥ ${fmt(MIN_ZOOM)}) : la BD TOPO ne publie les tuiles bâtiment qu’au zoom quartier` + (totalDepts ? ` · ${covered}/${totalDepts} départements publiés` : '') + (totalHud ? ` · ${totalHud}` : '') + (missingText ? ` · ${missingText}` : '');
    else if (state.status === 'vue trop large') line = `Bâtiments 3D · vue trop large (${state.tilesVisible} tuiles visibles) : rapprochez-vous` + (missingText ? ` · ${missingText}` : '');
    else if (!state.loading && !state.loaded) line = `Bâtiments 3D · aucun bâtiment chargé${active ? ' · ' + activeLabel : ''}` + (missingText ? ` · ${missingText}` : '');
    else line = `Bâtiments 3D · ${fmt(state.drawn)} dessinés · ${fmt(state.loaded)} chargés · ${state.tilesLoaded}/${state.tilesVisible} tuiles · LOD ${state.lod}` +
      (totalHud ? ` · ${totalHud}` : '') + (missingText ? ` · ${missingText}` : '') + (state.loading ? ' · chargement…' : '');
    if (line !== uiLast) {
      uiLast = line;
      const hudEl = document.getElementById('buildings3dHud');
      if (hudEl) hudEl.textContent = line;
    }
    const status = document.getElementById('buildings3dStatus');
    const toggleState = document.getElementById('buildings3dToggleState');
    const toggle = document.getElementById('buildings3dToggle');
    if (toggle) toggle.checked = state.enabled;
    if (toggleState) toggleState.textContent = state.enabled ? 'actifs' : 'coupés';
    const trayLines = [
      state.enabled ? 'Couche active.' : 'Couche coupée : aucune requête, tuiles libérées.',
      `Source : ${state.source}${state.sourceMeta && state.sourceMeta.description ? ` · ${state.sourceMeta.description}` : ''}`,
      `Tuiles : ${state.tilesLoaded} chargées / ${state.tilesVisible} visibles · ${fmt(state.loaded)} bâtiments chargés · ${fmt(state.drawn)} dessinés`,
      `LOD : ${state.lod === 'proche' ? 'emprises complètes' : 'boîtes simples'} · hauteurs ×${HEIGHT_EXAG}, relief ×${RELIEF_EXAG}`,
      `Hauteurs lues : ${fmt(state.sources.hauteur)} publiées · ${fmt(state.sources.niveaux)} par niveaux (×${LEVEL_M} m) · ${fmt(state.sources.defaut)} par défaut (${DEFAULT_H} m)`,
      totalDepts ? `Départements découverts : ${totalDepts} (geo.api.gouv.fr) · publiés en tuiles : ${covered} · non publiés : ${missing.length}` : 'Départements : lecture de geo.api.gouv.fr…',
      totalText ? totalText + '.' : '',
      missingText ? missingText + '.' : '',
      state.note || ''
    ].filter(Boolean);
    const trayText = trayLines.join('\n');
    if (status && trayText !== uiTrayLast) {
      uiTrayLast = trayText;
      status.textContent = trayText;
    }
    const depts = document.getElementById('buildings3dDepts');
    if (depts && missingText && depts.textContent !== missingText) depts.textContent = missingText;
    else if (depts && !missingText && depts.textContent) depts.textContent = '';
  }

  /* ---------- boucle publique ---------- */
  function draw(ctx, cam) {
    if (!state.enabled) return;
    if (!cam) return;
    if (cam.lens === 'Carte') {
      if (tiles.size || state.status !== 'carte 2D') {
        releaseTiles();
        state.status = 'carte 2D';
        state.loading = false;
        updateUi();
      }
      return;
    }
    const zoom = Number(cam.zoom) || 0;
    state.zoom = zoom;
    lastCamera = cam;
    if (zoom >= MIN_ZOOM && state.status === 'hors zoom') {
      state.status = 'chargement…';
      state.note = '';
    }
    scheduleReverse(cam);
    if (zoom < MIN_ZOOM) {
      if (tiles.size || state.status !== 'hors zoom') {
        releaseTiles();
        state.status = 'hors zoom';
        state.note = 'La BD TOPO ne publie les tuiles bâtiment qu’à partir du zoom 15 (vue quartier).';
        state.loading = false;
        updateUi();
      }
      return;
    }
    const withR = { ...cam, R: radiusOf(cam) };
    const win = windowFor(withR);
    const list = tilesFor(withR, win);
    state.window = win;
    state.tileZoom = list[0] ? list[0].z : tileZoomFor(zoom);
    state.tilesVisible = list.length;
    if (list.length > MAX_TILES) {
      if (tiles.size) releaseTiles();
      state.status = 'vue trop large';
      state.note = `Vue trop large : ${list.length} tuiles visibles (maximum ${MAX_TILES}). Rapprochez-vous.`;
      state.loading = false;
      updateUi();
      return;
    }
    syncTiles(list);
    const readyTiles = [...tiles.values()].filter((t) => t.status === 'ready');
    if (!readyTiles.length) {
      state.status = state.loading ? 'chargement…' : 'aucun bâtiment';
      state.note = state.error && !state.loading ? `BD TOPO : ${state.error}` : state.note;
      state.drawn = 0;
      if (!state.loading && !state.error) state.note = 'Aucune tuile publiée pour cette vue.';
      updateUi();
      return;
    }
    const terrain = globalThis.ATLAS_TERRAIN;
    const terrainVersion = terrain && terrain.state && terrain.state.ready ? terrain.state.version : 0;
    const sig = [withR.lat, withR.lon, withR.zoom, withR.W, withR.H, withR.CX, withR.CY, tileVersion, terrainVersion, withR.lens || ''].join('|');
    if (sig !== board.sig) {
      board.sig = sig;
      board.prepared = 0;
      board.painted = 0;
      board.done = false;
      board.prisms = [];
      board.items = [];
      board.lod = zoom >= LOD_NEAR_ZOOM ? 'proche' : 'loin';
      state.lod = board.lod;
      const order = new Map(list.map((t, i) => [t.key, i]));
      const ordered = [...tiles.values()].filter((t) => t.status === 'ready' && order.has(t.key))
        .sort((a, b) => (order.get(a.key) ?? 0) - (order.get(b.key) ?? 0));
      // Peintre : du nord au sud, tuile par tuile.
      ordered.sort((a, b) => b.y - a.y || a.x - b.x);
      for (const t of ordered) for (const b of t.buildings) board.items.push(b);
      const dpr = dprNow();
      if (!board.canvas) board.canvas = document.createElement('canvas');
      if (!board.ctx) board.ctx = board.canvas.getContext('2d');
      board.dpr = dpr;
      const w = Math.max(1, Math.round(withR.W * dpr)), h = Math.max(1, Math.round(withR.H * dpr));
      if (board.canvas.width !== w) board.canvas.width = w;
      if (board.canvas.height !== h) board.canvas.height = h;
      board.ctx.setTransform(1, 0, 0, 1, 0, 0);
      board.ctx.clearRect(0, 0, w, h);
      state.drawn = 0;
      state.selected = null;
      state.status = 'chargement…';
      state.note = '';
    }
    const finished = boardWork(withR);
    if (board.canvas && board.canvas.width) {
      ctx.drawImage(board.canvas, 0, 0, board.canvas.width, board.canvas.height, 0, 0, withR.W, withR.H);
    }
    if (finished) {
      state.drawn = board.painted;
      state.status = state.loaded ? `${state.drawn} bâtiments` : 'aucun bâtiment';
      state.at = Date.now();
      state.note = '';
      if (state.loading) state.status = `${state.drawn} bâtiments (chargement…)`;
    } else {
      requestRedraw();
    }
    state.loading = state.tilesPending > 0;
    updateUi();
  }

  function setEnabled(value) {
    state.enabled = value !== false;
    if (!state.enabled) {
      releaseTiles();
      hideFiche();
      state.status = 'désactivé';
      state.error = null;
      state.note = '';
      state.loading = false;
    } else {
      state.status = 'prêt';
      state.error = null;
      state.note = '';
    }
    updateUi();
    if (typeof globalThis.ATLAS_REDRAW === 'function') globalThis.ATLAS_REDRAW();
    else if (typeof globalThis.render === 'function') globalThis.render();
    return state.enabled;
  }

  function boot() {
    try {
      if (typeof document === 'undefined' || typeof document.querySelector !== 'function') return;
      mountUi();
      loadDepartments();
      loadSourceMeta();
      updateUi();
    } catch (error) {
      console.warn('ATLAS_BUILDINGS interface', error);
    }
  }

  globalThis.ATLAS_BUILDINGS = {
    draw,
    state,
    stats: () => ({
      zoom: state.zoom, status: state.status, count: state.count,
      drawn: state.drawn, loaded: state.loaded,
      loading: state.loading, error: state.error, window: state.window,
      sources: state.sources, selected: state.selected, note: state.note,
      tileZoom: state.tileZoom, tilesVisible: state.tilesVisible,
      tilesLoaded: state.tilesLoaded, tilesPending: state.tilesPending,
      bytesLoaded: state.bytesLoaded, lod: state.lod,
      tileUrl: TMS + '/{z}/{x}/{y}.pbf', minZoom: MIN_ZOOM,
      defaultHeight: DEFAULT_H, levelHeight: LEVEL_M,
      verticalExaggeration: HEIGHT_EXAG, reliefExaggeration: RELIEF_EXAG,
      source: state.source, sourceMeta: state.sourceMeta,
      sourcePublished: state.sourcePublished,
      departmentsSource: state.departmentsSource,
      departmentsCovered: state.departmentsCovered,
      missingDepartments: state.missingDepartments,
      activeDepartment: state.activeDepartment,
      departmentTotals: state.deptStats
    }),
    setEnabled,
    isEnabled: () => state.enabled === true,
    count: () => state.count,
    heightOf,
    fiche: ficheOf,
    pxPerMeter,
    requestWindow,
    ringsOf,
    decodeTile,
    /** Tuiles chargées, pour vérifier la libération hors champ. */
    tiles: () => [...tiles.values()].map((t) => ({ key: t.key, status: t.status, buildings: t.buildings ? t.buildings.length : 0, bytes: t.bytes || 0 })),
    pick: (x, y) => { const p = pickBuilding(x, y); return p ? { item: p.item, relief: p.relief, box: p.box } : null; }
  };

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading' && typeof document.addEventListener === 'function') document.addEventListener('DOMContentLoaded', boot);
    else boot();
  }
})();
