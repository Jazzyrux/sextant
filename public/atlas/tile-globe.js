/* ATLAS · imagerie par tuiles pour le globe.
 *
 * Le shader de app.js échantillonne une texture. Ce module peint les tuiles
 * visibles (satellite ou plan) dans un canvas de fenêtre lat/lon-Mercator, et
 * app.js l'envoie comme texture. La fenêtre suit la caméra.
 *
 * Netteté, dans cet ordre :
 *   1. le niveau des tuiles se calcule sur la densité RÉELLE de l'écran
 *      (`innerWidth × devicePixelRatio`, plafonné à 3), pas sur une taille de
 *      canvas fixe : descendre sur une ville monte donc vraiment de niveau ;
 *   2. le canvas de mosaïque suit cette densité (environ 1,5 px de texture par
 *      pixel physique, plafonné à 3072) ;
 *   3. la fenêtre publiée au shader (`canvas.dataset.view`) est mise à jour
 *      EN MÊME TEMPS que les pixels qu'elle décrit. Avant, elle était publiée
 *      après le chargement des tuiles : une fenêtre périmée était étirée sur
 *      le globe, d'où l'image molle même en zoomant.
 * Le niveau le plus fin atteint z19. Les zones absentes restent transparentes.
 */
(function () {
  'use strict';
  const RAD = Math.PI / 180, DEG = 180 / Math.PI;
  const TILE = 256;
  const TILE_MAX = 19;
  // Qualité adaptative partagée (render-quality.js) : plafonds de densité et de
  // mosaïque, un seul jeu de bornes pour tous les appareils.
  const qualite = () => globalThis.ATLAS_QUALITY || null;
  const plafondDpr = () => {
    const n = Number(qualite()?.tileDprMax);
    return Number.isFinite(n) ? clamp(n, 1, 3) : 3;
  };
  const plafondMosaique = () => {
    const n = Number(qualite()?.tileMosaicMax);
    return Number.isFinite(n) ? clamp(n, 768, 3072) : 3072;
  };
  const echelleMosaique = () => {
    const n = Number(qualite()?.tileScale);
    return Number.isFinite(n) ? clamp(n, 1, 2) : 1.5;
  };
  const niveauQualite = () => String(qualite()?.tier || '');
  const CACHE_MAX = 1200;

  const PROVIDERS = {
    satellite: {
      label: 'Satellite',
      attribution: 'Imagerie : Esri World Imagery',
      url: (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`
    },
    plan: {
      label: 'Plan',
      attribution: 'Fond de plan : © OpenStreetMap contributors',
      url: (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`
    }
  };

  const canvas = document.createElement('canvas');
  const g = canvas.getContext('2d', { alpha: true });
  const images = new Map();

  const state = {
    mode: 'satellite',
    version: 0,
    ready: false,
    view: null,
    key: '',
    gen: 0,
    pending: 0,
    loaded: 0,
    failed: 0,
    zoomTile: 0,
    cache: images,
    coast: null,
    coasts: 'chargement',
    lastCam: null,
    dpr: 1,
    requested: 0
  };

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const merc = (la) => Math.log(Math.tan(Math.PI / 4 + clamp(la, -85.05112878, 85.05112878) * RAD / 2));
  const devicePixelRatioNow = (cam) => clamp(cam.dpr || globalThis.devicePixelRatio || 1, 1, plafondDpr());
  const redraw = () => (globalThis.ATLAS_REDRAW || globalThis.render)?.();

  function window_(cam) {
    const { lat, lon, zoom, lens, W, H, R } = cam;
    const m = 1.35;
    const ratioW = Math.min(1, (W * 0.5 * m) / Math.max(1, R));
    const ratioH = Math.min(1, (H * 0.5 * m) / Math.max(1, R));
    let halfLon, halfLat;
    if (lens === 'Carte') {
      halfLon = W * .5 * m / R * 180 / 1.85;
      halfLat = (ratioH * Math.PI / 1.92) * DEG;
    } else {
      // La projection orthographique comprime l'est-ouest par cos(latitude) :
      // la fenêtre doit s'élargir d'autant pour couvrir l'écran.
      const cosLat = Math.max(0.12, Math.cos(lat * RAD));
      halfLat = Math.asin(ratioH) * DEG;
      halfLon = Math.min(90, Math.asin(Math.min(1, Math.sin(Math.asin(ratioW)) / cosLat)) * DEG);
    }
    halfLon = clamp(halfLon, 0.000004, 180);
    halfLat = clamp(halfLat, 0.000004, 85);
    const lonSpan = halfLon * 2;
    const latMin = clamp(lat - halfLat, -85, 85);
    const latMax = clamp(lat + halfLat, -85, 85);
    const mercMin = merc(latMin), mercMax = merc(latMax);
    return { lon, lonSpan, mercMin, mercSpan: Math.max(1e-9, mercMax - mercMin), latMin, latMax, zoom };
  }

  /**
   * Niveau de tuile utile : celui qui remplit les pixels PHYSIQUES de l'écran.
   * `Math.ceil` garantit au moins un texel de tuile par pixel de l'écran.
   */
  function targetTileZoom(win, cam) {
    const dpr = devicePixelRatioNow(cam);
    const cap = plafondMosaique();
    const devicePxPerDegree = Math.min(cap, Math.max(1, cam.W) * dpr) / Math.max(1e-9, win.lonSpan);
    const z = Math.ceil(Math.log2(Math.max(1e-9, devicePxPerDegree * 360 / TILE)));
    // La hauteur Mercator peut dépasser de loin la largeur aux hautes latitudes.
    const maxY = Math.ceil(Math.log2(cap * Math.PI * 2 / (win.mercSpan * TILE)));
    return clamp(Math.min(z, maxY), 1, TILE_MAX);
  }

  /** Taille de la mosaïque : densité de l'écran, un peu de marge. */
  function sizeCanvas(win, cam) {
    const dpr = devicePixelRatioNow(cam);
    state.dpr = dpr;
    const cap = plafondMosaique();
    const w = clamp(Math.round((Math.max(1, cam.W) * echelleMosaique() * dpr) / 256) * 256, 768, cap);
    const h = Math.round(clamp(w * (win.mercSpan / (win.lonSpan * RAD)), 256, cap));
    return { w, h };
  }

  /** Cases de tuiles nécessaires à une fenêtre, en pixels de mosaïque. */
  function planTiles(win, z, provider, size) {
    const out = [];
    const n = 2 ** z;
    const lon0 = win.lon - win.lonSpan / 2;
    const lon1 = win.lon + win.lonSpan / 2;
    const x0 = Math.floor(((lon0 + 180) / 360) * n);
    const x1 = Math.ceil(((lon1 + 180) / 360) * n);
    const yOf = (my) => ((1 - my / Math.PI) / 2) * n;
    const y0 = Math.floor(yOf(win.mercMin + win.mercSpan));
    const y1 = Math.ceil(yOf(win.mercMin));
    for (let tx = x0; tx < x1; tx++) {
      const tileLon0 = (tx / n) * 360 - 180;
      const tileLon1 = ((tx + 1) / n) * 360 - 180;
      const dx = ((tileLon0 - lon0) / win.lonSpan) * size.w;
      const dw = ((tileLon1 - tileLon0) / win.lonSpan) * size.w;
      for (let ty = Math.max(0, y0); ty < Math.min(n, y1); ty++) {
        const tileMercTop = Math.PI - (ty / n) * 2 * Math.PI;
        const tileMercBot = Math.PI - ((ty + 1) / n) * 2 * Math.PI;
        const dy = ((win.mercMin + win.mercSpan - tileMercTop) / win.mercSpan) * size.h;
        const dh = ((tileMercTop - tileMercBot) / win.mercSpan) * size.h;
        out.push({ url: provider.url(z, ((tx % n) + n) % n, ty), dx, dy, dw, dh });
      }
    }
    return out;
  }

  function cached(url) {
    const img = images.get(url);
    return img && img.complete && img.naturalWidth ? img : null;
  }

  function trimCache() {
    if (images.size <= CACHE_MAX) return;
    const extra = images.size - CACHE_MAX;
    let removed = 0;
    for (const key of images.keys()) {
      images.delete(key);
      if (++removed >= extra) break;
    }
  }

  // Les requêtes communes à deux fenêtres sont partagées. Les autres sont
  // interrompues avant de lancer les téléchargements du nouveau cadre.
  const inflight = new Map();
  function getImage(url) {
    if (inflight.has(url)) return inflight.get(url).promise;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    state.requested++;
    let resolve;
    const promise = new Promise((done) => { resolve = done; });
    const finish = (ok) => {
      if (inflight.get(url)?.promise !== promise) return;
      clearTimeout(timeout);
      inflight.delete(url);
      if (ok) {
        images.set(url, img);
        trimCache();
      } else {
        img.removeAttribute?.('src');
      }
      resolve(ok ? img : null);
    };
    const timeout = setTimeout(() => finish(false), 10000);
    inflight.set(url, { promise, cancel: () => finish(false) });
    img.addEventListener('load', () => finish(img.naturalWidth > 0), { once: true });
    img.addEventListener('error', () => finish(false), { once: true });
    img.src = url;
    return promise;
  }

  function draw(img, tile) {
    // Léger recouvrement d'un pixel pour éviter les coutures.
    g.drawImage(img, tile.dx - 0.5, tile.dy - 0.5, tile.dw + 1, tile.dh + 1);
  }

  /** Publie la fenêtre et les pixels qui vont avec, en une seule fois. */
  function publish(gen) {
    if (gen !== state.gen) return;
    const view = state.pendingView;
    if (!view) return;
    state.view = view;
    // La fenêtre voyage avec l'image : l'upload lit ces quatre nombres, jamais
    // un état plus récent que le canvas.
    canvas.dataset.view = [view.centerLon, view.mercMin, view.lonSpan, view.mercSpan].join(',');
    state.ready = true;
    state.version += 1;
    redraw();
  }

  let updateTimer, publishTimer, retryTimer;
  function paint(cam, retry = false) {
    clearTimeout(publishTimer);
    publishTimer = null;
    clearTimeout(retryTimer);
    const win = window_(cam);
    const gen = ++state.gen;
    const z = state.zoomTile = targetTileZoom(win, cam);
    const provider = PROVIDERS[state.mode];
    const size = sizeCanvas(win, cam);
    state.pendingView = {
      centerLon: win.lon, mercMin: win.mercMin, lonSpan: win.lonSpan,
      mercSpan: win.mercSpan, latMin: win.latMin, latMax: win.latMax
    };
    if (canvas.width !== size.w) canvas.width = size.w;
    if (canvas.height !== size.h) canvas.height = size.h;
    // L'alpha laisse apparaître le fond mondial du shader entre les arrivées.
    g.clearRect(0, 0, size.w, size.h);
    for (let level = Math.max(1, z - 3); level < z; level++) {
      for (const tile of planTiles(win, level, provider, size)) {
        const img = cached(tile.url);
        if (img) draw(img, tile);
      }
    }
    const plan = planTiles(win, z, provider, size);
    const missing = new Map();
    state.tiles = plan.length;
    state.loaded = state.failed = 0;
    for (const tile of plan) {
      const img = cached(tile.url);
      if (img) {
        draw(img, tile);
        state.loaded++;
      } else {
        if (!missing.has(tile.url)) missing.set(tile.url, []);
        missing.get(tile.url).push(tile);
      }
    }
    state.pending = state.tiles - state.loaded;
    for (const [url, job] of inflight) if (!missing.has(url)) job.cancel();
    publish(gen);
    if (!state.pending) return;

    // Priorité au centre. Une tuile lente ne bloque ni les autres images ni
    // leur publication. Un lot au plus par 50 ms limite les transferts GPU.
    const distance = ([, [t]]) => Math.hypot(t.dx + t.dw / 2 - size.w / 2, t.dy + t.dh / 2 - size.h / 2);
    // Réutiliser d'abord les téléchargements encore pertinents, afin qu'ils
    // occupent une des dix places même lorsque leur priorité a changé.
    const queue = [...missing].sort((a, b) =>
      Number(inflight.has(b[0])) - Number(inflight.has(a[0])) || distance(a) - distance(b)
    );
    let next = 0;
    function pump() {
      if (gen !== state.gen || next >= queue.length) return;
      const [url, tiles] = queue[next++];
      getImage(url).then((img) => {
        if (gen !== state.gen) return;
        state.pending -= tiles.length;
        if (img) {
          for (const tile of tiles) draw(img, tile);
          state.loaded += tiles.length;
          if (!publishTimer) publishTimer = setTimeout(() => {
            publishTimer = null;
            publish(gen);
          }, 50);
        } else state.failed += tiles.length;
        if (!state.pending) {
          clearTimeout(publishTimer);
          publishTimer = null;
          publish(gen);
          if (state.failed && !retry && !cam.moving) {
            retryTimer = setTimeout(() => {
              if (gen === state.gen) paint(cam, true);
            }, 1500);
          }
        } else pump();
      });
    }
    for (let i = 0; i < 10; i++) pump();
  }

  function update(cam, immediate = false) {
    if (!(cam?.W > 0 && cam.H > 0 && cam.R > 0) ||
        ![cam.lat, cam.lon, cam.zoom, cam.W, cam.H, cam.R].every(Number.isFinite)) return;
    const dpr = devicePixelRatioNow(cam);
    const key = [cam.lens, cam.lat, cam.lon, cam.zoom, cam.R, cam.W, cam.H,
      state.mode, dpr, niveauQualite()].join('|');
    if (key === state.key && !immediate) return;
    state.key = key;
    state.lastCam = { ...cam, dpr };
    clearTimeout(retryTimer);
    // Une temporisation réarmée à chaque image ne s'exécute jamais pendant
    // un glissement continu. Lire la dernière caméra au moment du rendu.
    if (updateTimer && cam.moving && !immediate) return;
    clearTimeout(updateTimer);
    function refresh() {
      updateTimer = null;
      paint(state.lastCam);
    }
    if (immediate) refresh();
    else updateTimer = setTimeout(refresh, cam.moving ? 125 : 20);
  }

  /* ---------- côtes Natural Earth 1:10m, détail progressif ---------- */
  function loadCoasts() {
    if (state.coast || state.coasts === 'échec' || state.coasts === 'chargement') return;
    state.coasts = 'chargement';
    fetch('/data/natural-earth/countries-10m.json', { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((data) => {
        state.coast = { countries: data.countries || [], loadedAt: Date.now(), vertices: (data.countries || []).length };
        state.coasts = 'chargé';
        redraw();
      })
      .catch((error) => { state.coasts = 'échec'; state.coastError = String(error.message || error); });
  }

  function project(cam, la, lo) {
    const l = cam.lat * RAD;
    let d = (lo - cam.lon) * RAD;
    if (cam.lens === 'Carte') {
      d = ((d + Math.PI * 3) % (2 * Math.PI)) - Math.PI;
      return [cam.CX + (d / Math.PI) * cam.R * 1.85, cam.CY - ((la-cam.lat) * RAD / Math.PI) * cam.R * 1.92, 1];
    }
    const z = Math.sin(la * RAD) * Math.sin(l) + Math.cos(la * RAD) * Math.cos(d) * Math.cos(l);
    return [cam.CX + cam.R * Math.cos(la * RAD) * Math.sin(d), cam.CY - cam.R * (Math.sin(la * RAD) * Math.cos(l) - Math.cos(la * RAD) * Math.cos(d) * Math.sin(l)), z];
  }

  function drawCoasts(ctx, cam) {
    if (!state.coast) { loadCoasts(); return; }
    if (cam.zoom < 4 || cam.lens === 'Carte') return;
    const step = cam.zoom > 6 ? 1 : 2;
    ctx.save();
    ctx.strokeStyle = 'rgba(198,236,231,.30)';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    for (const country of state.coast.countries) {
      const geom = country.geometry;
      if (!geom) continue;
      const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.type === 'MultiPolygon' ? geom.coordinates : [];
      for (const poly of polys) {
        for (const ring of poly) {
          let started = false;
          for (let i = 0; i < ring.length; i += step) {
            const lon = ring[i][0], lat = ring[i][1];
            if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
            const [x, y, z] = project(cam, lat, lon);
            if (z <= 0.02) { started = false; continue; }
            if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
          }
        }
      }
    }
    ctx.stroke();
    ctx.restore();
  }

  /* ---------- parcelles cadastrales réelles, à l'échelle de la rue ---------- */
  const parcels = { key: '', items: null, loading: false, error: null, count: 0, drawn: 0, at: 0 };
  /** Largeur de fenêtre à laquelle le cadastre a un sens (≈ 9 km à 48° N). */
  const PARCELS_MAX_LON_SPAN = 0.12;
  /** Fenêtre réellement demandée à l'IGN : 2 km au plus, sinon la requête traîne. */
  const PARCELS_MAX_HALF_SPAN = 0.01;

  function parcelsRing(cam) {
    const win = window_(cam);
    if (win.lonSpan > PARCELS_MAX_LON_SPAN) return null;
    const halfLon = Math.min(win.lonSpan / 2, PARCELS_MAX_HALF_SPAN);
    const halfLat = Math.min((win.latMax - win.latMin) / 2, PARCELS_MAX_HALF_SPAN);
    if (!(halfLon > 0 && halfLat > 0)) return null;
    const lonMin = win.lon - halfLon, lonMax = win.lon + halfLon;
    const latMin = clamp(cam.lat - halfLat, -85, 85), latMax = clamp(cam.lat + halfLat, -85, 85);
    return [[lonMin, latMin], [lonMax, latMin], [lonMax, latMax], [lonMin, latMax], [lonMin, latMin]];
  }

  function fetchParcels(ring, key) {
    if (parcels.loading) return;
    parcels.loading = true;
    parcels.started = Date.now();
    parcels.error = null;
    const geom = encodeURIComponent(JSON.stringify({ type: 'Polygon', coordinates: [ring] }));
    fetch(`https://apicarto.ign.fr/api/cadastre/parcelle?geom=${geom}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((data) => {
        parcels.items = (data.features || []).map((f) => f.geometry).filter(Boolean);
        parcels.count = parcels.items.length;
        parcels.key = key; // la fenêtre à laquelle ces parcelles correspondent
        parcels.at = Date.now();
        redraw();
      })
      .catch((error) => { parcels.error = String(error.message || error); parcels.items = null; })
      .finally(() => { parcels.loading = false; parcels.started = 0; });
  }

  function drawParcels(ctx, cam) {
    if (!cam || cam.lens === 'Carte') return;
    const ring = parcelsRing(cam);
    if (!ring) return;
    const key = [cam.lat.toFixed(3), cam.lon.toFixed(3), state.zoomTile].join('|');
    // Une requête qui traîne ne doit pas bloquer les suivantes.
    if (parcels.loading && parcels.started && Date.now() - parcels.started > 8000) parcels.loading = false;
    if (key !== parcels.key && !parcels.loading) fetchParcels(ring, key);
    if (key !== parcels.key || !parcels.items || !parcels.items.length) return;
    ctx.save();
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = 'rgba(255,232,176,.95)';
    ctx.fillStyle = 'rgba(255,214,150,.12)';
    let drawnPolys = 0;
    for (const geom of parcels.items) {
      const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.type === 'MultiPolygon' ? geom.coordinates : [];
      for (const poly of polys) {
        ctx.beginPath();
        let drawn = 0;
        for (const part of poly) {
          for (let i = 0; i < part.length; i++) {
            const [x, y, z] = project(cam, part[i][1], part[i][0]);
            if (z <= 0.02) continue;
            if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
            drawn++;
          }
        }
        if (drawn > 2) { ctx.fill(); ctx.stroke(); drawnPolys++; }
      }
    }
    parcels.drawn = drawnPolys;
    ctx.restore();
  }

  globalThis.ATLAS_TILES = {
    drawParcels,
    parcels: () => ({ count: parcels.count, drawn: parcels.drawn || 0, error: parcels.error, at: parcels.at }),
    update,
    drawCoasts,
    setMode(mode) {
      if (!Object.hasOwn(PROVIDERS, mode)) return state.mode;
      state.mode = mode;
      state.key = '';
      const cam = state.lastCam || {
        lat: 28, lon: 7, zoom: 1, lens: 'Globe',
        W: innerWidth, H: innerHeight,
        R: Math.min(innerWidth * 0.46, innerHeight * (innerWidth < 750 ? 0.32 : 0.43)),
        CX: innerWidth * 0.5, CY: innerHeight * 0.49
      };
      update(cam, true);
      return state.mode;
    },
    modes: Object.keys(PROVIDERS),
    get state() { return { ...state, canvas: undefined }; },
    get canvas() { return canvas; },
    get version() { return state.version; },
    get ready() { return state.ready; },
    get view() { return state.view; },
    get attribution() { return (PROVIDERS[state.mode] || PROVIDERS.satellite).attribution; },
    /** Mesures de netteté : niveau de tuile, taille de mosaïque, densité. */
    metrics() {
      return {
        zoomTile: state.zoomTile,
        mosaic: [canvas.width, canvas.height],
        dpr: state.dpr,
        screen: [innerWidth, innerHeight],
        tilePixelsPerScreenPixel: state.view
          ? (canvas.width / state.view.lonSpan) / ((innerWidth * state.dpr) / state.view.lonSpan)
          : null,
        tiles: state.tiles || 0,
        loaded: state.loaded || 0,
        pending: state.pending || 0,
        failed: state.failed || 0,
        requested: state.requested || 0
      };
    },
    coasts() {
      return { status: state.coasts, countries: state.coast ? state.coast.countries.length : 0, error: state.coastError || null };
    }
  };
})();
