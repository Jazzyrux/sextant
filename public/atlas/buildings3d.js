/* ATLAS · bâtiments réels en volume, au zoom ville.
 *
 * Source : BD TOPO de l'IGN, service WFS public de la Géoplateforme, sans clé.
 * Chaque bâtiment arrive avec son emprise (MultiPolygon) et, quand elle est
 * publiée, sa hauteur `hauteur` (m). Si elle manque, on prend le nombre de
 * niveaux `nombre_d_etages` × 2,8 m ; si les deux manquent, 6 m et la fiche le
 * dit (`hauteurSource`). Aucun cube inventé sans le dire.
 *
 * Fenêtre : la requête WFS porte sur la fenêtre visible, plafonnée à
 * `CAP_DEG` (3,3 km) parce que le WFS rend du GeoJSON, pas des tuiles
 * vectorielles : au-delà, la réponse dépasserait la dizaine de mégaoctets.
 * Rien n'est dessiné en dessous de `MIN_ZOOM`.
 *
 * Coût : le dessin se fait dans un canvas par fenêtre (`job.canvas`), étalé
 * sur plusieurs images avec un budget de temps, puis recopié à chaque image.
 * Après la préparation, le dessin d'une image ne coûte qu'un drawImage.
 */
(function () {
  'use strict';
  const RAD = Math.PI / 180;
  const DEG = 180 / Math.PI;

  const WFS = 'https://data.geopf.fr/wfs/ows?service=WFS&version=2.0.0&request=GetFeature' +
    '&typeName=BDTOPO_V3:batiment&outputFormat=application/json&srsName=EPSG:4326' +
    '&propertyName=cleabs,hauteur,nombre_d_etages,usage_1,geometrie';

  /** En dessous, la fenêtre couvre trop de terrain : la requête serait énorme. */
  const MIN_ZOOM = 350; // zoom ville : les volumes doivent se lire avant le quartier
  /** Fenêtre demandée au plus : 0,03° ≈ 3,3 km à nos latitudes. */
  const CAP_DEG = 0.03;
  /** Hauteur d'un niveau quand la hauteur n'est pas publiée. */
  const LEVEL_M = 2.8;
  /** Hauteur par défaut, dite dans la fiche, quand rien n'est publié. */
  const DEFAULT_H = 6;
  /** Budget de dessin par image. */
  const SLICE_MS = 11;
  /** Bâtiments peints d'un coup avant de rendre la main. */
  const PAINT_CHUNK = 6000;
  /** Une fenêtre périmée ne doit pas bloquer les suivantes. */
  const FETCH_TIMEOUT_MS = 12000;
  /** Le WFS rend 5 000 objets par page : on enchaîne les pages, sans plafond. */
  const PAGE = 5000;
  /** Garde-fou : au-delà, la fenêtre demandée est anormale. */
  const MAX_PAGES = 40;

  const state = {
    enabled: true,
    zoom: 1,
    status: '—',
    count: 0,
    drawn: 0,
    loading: false,
    error: null,
    at: 0,
    pages: 0,
    window: null,
    selected: null,
    windowCapDeg: CAP_DEG,
    minZoom: MIN_ZOOM,
    note: '',
    // Une seule direction de soleil, constante, partagée avec le relief.
    sun: { azimuthDeg: 215, hauteurDeg: 38 },
    // Hauteurs réellement utilisées, pour la fiche et la mesure.
    sources: { hauteur: 0, niveaux: 0, defaut: 0 }
  };

  const job = {
    key: '', lat: 0, lon: 0, halfLat: 0, halfLon: 0,
    items: [], prisms: null, total: 0,
    prepared: 0, painted: 0, done: false,
    canvas: null, ctx: null, dpr: 1, version: 0, started: 0
  };
  let controller = null;

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const finite = (n) => Number.isFinite(Number(n));
  const dprNow = () => clamp(globalThis.devicePixelRatio || 1, 1, 2);

  /* ---------- unités ---------- */
  /** Pixels écran par mètre, à la verticale du centre (même contrat que le globe). */
  function pxPerMeter(R) {
    return (Number(R) || 0) / 111320;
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

  /* ---------- projection, même contrat que app.js / live-layers.js ---------- */
  function projection(cam) {
    const R = Math.min(cam.W * 0.46, cam.H * (cam.W < 750 ? 0.32 : 0.43)) * cam.zoom;
    const lat = cam.lat, lon = cam.lon, CX = cam.CX, CY = cam.CY;
    const flat = cam.lens === 'Carte';
    return function project(la, lo) {
      if (flat) {
        const d = ((lo - lon) * RAD + Math.PI * 3) % (2 * Math.PI) - Math.PI;
        return [CX + (d / Math.PI) * R * 1.85, CY - ((la-lat) * RAD / Math.PI) * R * 1.92, 1];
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

  /** Fenêtre demandée : celle de l'écran, plafonnée à CAP_DEG. */
  function requestWindow(cam) {
    const m = 1.35;
    const ratioW = Math.min(1, (cam.W * 0.5 * m) / Math.max(1, cam.R || 1));
    const ratioH = Math.min(1, (cam.H * 0.5 * m) / Math.max(1, cam.R || 1));
    const cosLat = Math.max(0.12, Math.cos(cam.lat * RAD));
    let halfLat = Math.asin(ratioH) * DEG;
    let halfLon = Math.min(90, Math.asin(Math.min(1, Math.sin(Math.asin(ratioW)) / cosLat)) * DEG);
    halfLat = clamp(halfLat, 1e-6, CAP_DEG / 2);
    halfLon = clamp(halfLon, 1e-6, CAP_DEG / 2);
    return { lat: cam.lat, lon: cam.lon, halfLat, halfLon };
  }

  function windowKey(win) {
    // Bucket de 0,01° : une requête par kilomètre environ, pas par image.
    return `${win.lat.toFixed(2)}|${win.lon.toFixed(2)}`;
  }

  function contains(win, lat, lon) {
    return Math.abs(lat - win.lat) <= win.halfLat && Math.abs(lon - win.lon) <= win.halfLon;
  }

  /* ---------- lecture BD TOPO ---------- */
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
        ring.push([Number(pt[1]), Number(pt[0])]); // [lat, lon]
      }
      if (ring.length >= 4) out.push(ring);
    }
    return out;
  }

  function buildItems(features) {
    const items = [];
    const sources = { hauteur: 0, niveaux: 0, defaut: 0 };
    for (const f of features || []) {
      const p = f.properties || {};
      const rings = ringsOf(f.geometry);
      if (!rings.length) continue;
      const h = heightOf(p);
      sources[h.hauteurSource === 'bdtopo' ? 'hauteur' : h.hauteurSource] += 1;
      items.push({
        cleabs: p.cleabs || f.id || '',
        hauteur: h.hauteur,
        hauteurSource: h.hauteurSource,
        niveaux: h.niveaux ?? (finite(p.nombre_d_etages) ? Number(p.nombre_d_etages) : null),
        usage: p.usage_1 || p.nature || '',
        rings
      });
    }
    // Du plus loin au plus proche : sur le globe, les bâtiments du nord sont
    // derrière, ils se peignent d'abord.
    items.sort((a, b) => b.rings[0][0][0] - a.rings[0][0][0]);
    state.sources = sources;
    return items;
  }

  function resetJob(key, win, cam) {
    if (controller) controller.abort();
    controller = new AbortController();
    job.key = key;
    job.frameKey = '';
    job.lat = win.lat; job.lon = win.lon;
    job.halfLat = win.halfLat; job.halfLon = win.halfLon;
    job.items = [];
    job.prisms = [];
    job.total = 0; job.prepared = 0; job.painted = 0;
    job.done = false; job.started = Date.now();
    const dpr = dprNow();
    if (!job.canvas) job.canvas = document.createElement('canvas');
    if (!job.ctx) job.ctx = job.canvas.getContext('2d');
    job.dpr = dpr;
    const w = Math.max(1, Math.round(cam.W * dpr)), h = Math.max(1, Math.round(cam.H * dpr));
    if (job.canvas.width !== w) job.canvas.width = w;
    if (job.canvas.height !== h) job.canvas.height = h;
    job.ctx.setTransform(1, 0, 0, 1, 0, 0);
    job.ctx.clearRect(0, 0, w, h);
    job.version += 1;
    return controller;
  }

  function fetchWindow(win, key, cam, ctrl) {
    const bbox = [win.lat - win.halfLat, win.lon - win.halfLon, win.lat + win.halfLat, win.lon + win.halfLon]
      .map((v) => v.toFixed(5)).join(',');
    const base = `${WFS}&bbox=${bbox}`;
    state.loading = true;
    state.status = 'chargement…';
    state.window = { lat: win.lat, lon: win.lon, halfLat: win.halfLat, halfLon: win.halfLon, bbox };
    const features = [];
    let pages = 0;
    let timer = null;
    // Le délai court par page : une fenêtre dense enchaîne plusieurs pages.
    const armer = () => {
      clearTimeout(timer);
      timer = setTimeout(() => { try { ctrl.abort(); } catch (e) { /* déjà fini */ } }, FETCH_TIMEOUT_MS);
    };
    const lirePage = (startIndex) => {
      if (job.key !== key || pages >= MAX_PAGES) return Promise.resolve();
      pages += 1;
      armer();
      return fetch(`${base}&startIndex=${startIndex}`, { signal: ctrl.signal })
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
        .then((data) => {
          if (job.key !== key) return;
          const list = data.features || [];
          for (const f of list) features.push(f);
          const total = Number(data.numberMatched);
          if (finite(total) && features.length < total && list.length >= PAGE) {
            state.status = `${features.length} / ${total} bâtiments…`;
            return lirePage(features.length);
          }
          if (list.length >= PAGE && pages < MAX_PAGES) return lirePage(features.length);
          return undefined;
        });
    };
    lirePage(0)
      .then(() => {
        if (job.key !== key) return; // fenêtre périmée
        job.items = buildItems(features);
        job.total = job.items.length;
        state.count = job.total;
        state.at = Date.now();
        state.pages = pages;
        state.status = job.total ? `${job.total} bâtiments` : 'aucun bâtiment';
        state.note = job.total ? '' : 'La BD TOPO ne publie pas de bâtiment dans cette fenêtre.';
        globalThis.render?.(); // une image pour lancer la préparation
      })
      .catch((error) => {
        if (job.key !== key) return;
        if (String(error.name) === 'AbortError') return;
        state.error = String(error.message || error);
        state.status = 'échec';
        state.note = `BD TOPO : ${state.error}`;
      })
      .finally(() => {
        clearTimeout(timer);
        if (job.key === key) state.loading = false;
      });
  }

  /* ---------- préparation puis peinture, par tranches ---------- */
  function prepare(cam, budget) {
    if (!job.items.length) return false;
    const project = projection(cam);
    const scale = pxPerMeter(Math.min(cam.W * 0.46, cam.H * (cam.W < 750 ? 0.32 : 0.43)) * cam.zoom);
    const start = job.prepared;
    const t0 = performance.now();
    let best = null, bestDist = Infinity;
    for (let i = start; i < job.items.length; i++) {
      const b = job.items[i];
      const prisms = [];
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const ring of b.rings) {
        const pts = [];
        for (const [la, lo] of ring) {
          const [x, y, z] = project(la, lo);
          if (z <= 0.02) continue;
          pts.push([x, y]);
          if (x < minX) minX = x; if (x > maxX) maxX = x;
          if (y < minY) minY = y; if (y > maxY) maxY = y;
        }
        if (pts.length >= 3) prisms.push(pts);
      }
      if (prisms.length) {
        const hPx = Math.max(0.6, b.hauteur * scale);
        job.prisms.push({ polys: prisms, hPx, box: [minX, minY, maxX, maxY] });
        const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
        const d = (cx - cam.CX) ** 2 + (cy - cam.CY) ** 2;
        if (d < bestDist) { bestDist = d; best = b; }
      }
      job.prepared = i + 1;
      if (performance.now() - t0 > budget) break;
    }
    if (best) {
      state.selected = {
        cleabs: best.cleabs, hauteur: +best.hauteur.toFixed(1),
        hauteurSource: best.hauteurSource, niveaux: best.niveaux, usage: best.usage
      };
    }
    return job.prepared >= job.items.length;
  }

  function shadowOffset(cam, hPx) {
    // Direction du soleil : ombre à l'opposé, longueur = hauteur / tan(élévation).
    const sun = state.sun;
    const dir = (sun.azimuthDeg + 180) * RAD;
    const len = hPx / Math.max(0.15, Math.tan(clamp(sun.hauteurDeg, 5, 85) * RAD));
    return [Math.sin(dir) * len, -Math.cos(dir) * len];
  }

  function paint(cam, from, to) {
    const ctx = job.ctx;
    if (!ctx || !job.prisms.length) return;
    const dpr = job.dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const sun = state.sun;
    const sunDir = sun.azimuthDeg * RAD;
    // 1. ombres portées, une seule passe, translucides
    ctx.fillStyle = 'rgba(4,14,18,.42)';
    ctx.beginPath();
    for (let i = from; i < to && i < job.prisms.length; i++) {
      const p = job.prisms[i];
      const [dx, dy] = shadowOffset(cam, p.hPx);
      for (const poly of p.polys) {
        for (let k = 0; k < poly.length; k++) {
          const x = poly[k][0] + dx, y = poly[k][1] + dy;
          if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.closePath();
      }
    }
    ctx.fill();
    // 2. murs : deux teintes selon l'orientation de la façade
    const wallA = [], wallB = [], roofs = [];
    for (let i = from; i < to && i < job.prisms.length; i++) {
      const p = job.prisms[i];
      for (const poly of p.polys) {
        for (let k = 0; k < poly.length; k++) {
          const a = poly[k], b = poly[(k + 1) % poly.length];
          if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.05) continue;
          const quad = [a, b, [b[0], b[1] - p.hPx], [a[0], a[1] - p.hPx]];
          const facing = Math.abs(b[0] - a[0]) > Math.abs(b[1] - a[1]);
          // Façade au soleil (sud-ouest) plus claire.
          const lit = facing ? Math.cos(sunDir) > 0 : Math.sin(sunDir) > 0;
          (lit ? wallA : wallB).push(quad);
        }
      }
      // 3. toit
      for (const poly of p.polys) {
        roofs.push(poly.map(([x, y]) => [x, y - p.hPx]));
      }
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
    ctx.strokeStyle = 'rgba(18,38,52,.85)';
    ctx.lineWidth = 1.1;
    ctx.stroke();
    job.painted = to;
  }

  /* ---------- boucle publique ---------- */
  function draw(ctx, cam) {
    if (!state.enabled) return;
    if (!cam || cam.lens === 'Carte') return;
    const zoom = Number(cam.zoom) || 0;
    state.zoom = zoom;
    // Le relief ne prend le relais qu'au-dessus de ce seuil : ici on s'arrête.
    if (zoom < MIN_ZOOM) {
      state.status = 'hors zoom';
      return;
    }
    const withR = { ...cam, R: Math.min(cam.W * 0.46, cam.H * (cam.W < 750 ? 0.32 : 0.43)) * zoom };
    const win = requestWindow(withR);
    const key = windowKey(win);
    if (!job.key || key !== job.key || !contains({ lat: job.lat, lon: job.lon, halfLat: job.halfLat, halfLon: job.halfLon }, withR.lat, withR.lon)) {
      const ctrl = resetJob(key, win, cam);
      fetchWindow(win, key, cam, ctrl);
      return;
    }
    if (!job.items.length) return;
    // Les pixels du canevas sont projetés avec la caméra de leur préparation.
    // Toute autre caméra les invalide : on reprojette les anneaux géographiques
    // avec la caméra de l'image courante, sinon les bâtiments glissent sur le sol.
    const frameKey = [withR.lat, withR.lon, withR.zoom, withR.W, withR.H, withR.CX, withR.CY].join('|');
    if (job.frameKey !== frameKey) {
      job.frameKey = frameKey;
      job.prepared = 0;
      job.prisms = [];
      job.painted = 0;
      job.done = false;
      if (job.ctx && job.canvas) {
        job.ctx.setTransform(1, 0, 0, 1, 0, 0);
        job.ctx.clearRect(0, 0, job.canvas.width, job.canvas.height);
      }
    }
    const t0 = performance.now();
    const prepared = prepare(withR, SLICE_MS);
    if (!prepared) {
      // On montre ce qui est déjà prêt, puis on redemande une image.
      if (job.canvas && job.canvas.width) {
        ctx.drawImage(job.canvas, 0, 0, job.canvas.width, job.canvas.height, 0, 0, cam.W, cam.H);
      }
      globalThis.render?.();
      return;
    }
    if (job.painted < job.prisms.length) {
      const to = Math.min(job.prisms.length, job.painted + PAINT_CHUNK);
      paint(withR, job.painted, to);
      job.drawn = to;
      if (to < job.prisms.length && performance.now() - t0 < SLICE_MS) {
        // reste du travail à l'image suivante
        globalThis.render?.();
      }
    }
    job.done = job.painted >= job.prisms.length;
    state.drawn = job.painted;
    if (job.canvas && job.canvas.width) {
      ctx.drawImage(job.canvas, 0, 0, job.canvas.width, job.canvas.height, 0, 0, cam.W, cam.H);
    }
  }

  globalThis.ATLAS_BUILDINGS = {
    draw,
    state,
    stats: () => ({
      zoom: state.zoom, status: state.status, count: state.count, drawn: state.drawn,
      loading: state.loading, error: state.error, window: state.window,
      sources: state.sources, selected: state.selected, note: state.note
    }),
    setEnabled(value) {
      state.enabled = value !== false;
      if (!state.enabled && job.ctx) job.ctx.clearRect(0, 0, job.canvas.width, job.canvas.height);
      globalThis.render?.();
      return state.enabled;
    },
    isEnabled: () => state.enabled === true,
    count: () => state.count,
    heightOf,
    pxPerMeter,
    requestWindow,
    ringsOf
  };
})();
