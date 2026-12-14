/* ATLAS · imagerie par tuiles pour le globe.
 *
 * Le shader de app.js échantillonne une texture. Ce module peint les tuiles
 * visibles (satellite ou plan) dans un canvas de fenêtre lat/lon-Mercator, et
 * app.js l'envoie comme texture. La fenêtre suit la caméra : quand on zoome,
 * elle rétrécit, le niveau de tuile monte (jusqu'à z19) et la résolution
 * augmente. Aucun plafond de tuiles ni de niveaux.
 */
(function () {
  'use strict';
  const RAD = Math.PI / 180, DEG = 180 / Math.PI;
  const TILE = 256;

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
  const g = canvas.getContext('2d', { alpha: false });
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
    cache: new Map(),
    coast: null,
    coasts: 'chargement'
  };

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const merc = (la) => Math.log(Math.tan(Math.PI / 4 + clamp(la, -85.05112878, 85.05112878) * RAD / 2));

  function window_(cam) {
    const { lat, lon, zoom, lens, W, H, R } = cam;
    const m = 1.35;
    const ratioW = Math.min(1, (W * 0.5 * m) / Math.max(1, R));
    const ratioH = Math.min(1, (H * 0.5 * m) / Math.max(1, R));
    let halfLon, halfLat;
    if (lens === 'Carte') {
      halfLon = (ratioW * Math.PI / 1.85) * DEG;
      halfLat = (ratioH * Math.PI / 1.92) * DEG;
    } else {
      // La projection orthographique comprime l'est-ouest par cos(latitude) :
      // la fenêtre doit s'élargir d'autant pour couvrir l'écran.
      const cosLat = Math.max(0.12, Math.cos(lat * RAD));
      halfLat = Math.asin(ratioH) * DEG;
      halfLon = Math.min(90, Math.asin(Math.min(1, Math.sin(Math.asin(ratioW)) / cosLat)) * DEG);
    }
    halfLon = clamp(halfLon, 0.002, 180);
    halfLat = clamp(halfLat, 0.002, 85);
    const lonSpan = halfLon * 2;
    const latMin = clamp(lat - halfLat, -85, 85);
    const latMax = clamp(lat + halfLat, -85, 85);
    const mercMin = merc(latMin), mercMax = merc(latMax);
    return { lon, lonSpan, mercMin, mercSpan: Math.max(1e-6, mercMax - mercMin), latMin, latMax, zoom };
  }

  function pickZoom(win, cam) {
    const px = canvas.width / Math.max(1e-6, win.lonSpan);
    const z = Math.round(Math.log2(Math.max(1e-6, px / (TILE / 360))));
    return clamp(z, 1, 19);
  }

  async function paint(cam) {
    const win = window_(cam);
    const gen = ++state.gen;
    const wide = win.lonSpan > 60;
    // Textures plus grandes à mesure qu'on descend : le niveau de tuile monte
    // avec la taille du canvas, donc la résolution augmente au zoom.
    const w = wide ? 2048 : win.lonSpan > 8 ? 3072 : 4096;
    const h = Math.round(clamp(w * (win.mercSpan / (win.lonSpan * RAD)), 256, Math.min(w, 4096)));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const z = pickZoom({ ...win, lonSpan: win.lonSpan }, cam);
    state.zoomTile = z;
    const n = 2 ** z;
    const lon0 = win.lon - win.lonSpan / 2, lon1 = win.lon + win.lonSpan / 2;
    const x0 = Math.floor(((lon0 + 180) / 360) * n);
    const x1 = Math.ceil(((lon1 + 180) / 360) * n);
    const yOf = (my) => ((1 - my / Math.PI) / 2) * n;
    const y0 = Math.floor(yOf(win.mercMin + win.mercSpan));
    const y1 = Math.ceil(yOf(win.mercMin));
    g.fillStyle = '#0a1a22';
    g.fillRect(0, 0, w, h);

    const provider = PROVIDERS[state.mode] || PROVIDERS.satellite;
    const jobs = [];
    for (let tx = x0; tx <= x1; tx++) {
      for (let ty = Math.max(0, y0); ty <= Math.min(n - 1, y1); ty++) {
        const wx = ((tx % n) + n) % n;
        const url = provider.url(z, wx, ty);
        // Position de la tuile dans la fenêtre.
        const tileLon0 = (tx / n) * 360 - 180;
        const tileLon1 = ((tx + 1) / n) * 360 - 180;
        const tileMercTop = Math.PI - (ty / n) * 2 * Math.PI;
        const tileMercBot = Math.PI - ((ty + 1) / n) * 2 * Math.PI;
        const dx = ((tileLon0 - lon0) / win.lonSpan) * w;
        const dw = ((tileLon1 - tileLon0) / win.lonSpan) * w;
        const dy = ((win.mercMin + win.mercSpan - tileMercTop) / win.mercSpan) * h;
        const dh = ((tileMercTop - tileMercBot) / win.mercSpan) * h;
        jobs.push(loadTile(url, dx, dy, dw, dh, gen));
      }
    }
    const tiles = jobs.length;
    const results = await Promise.all(jobs);
    if (gen !== state.gen) return;
    state.loaded = results.filter((r) => r && r.ok).length;
    state.failed = tiles - state.loaded;
    state.view = { centerLon: win.lon, mercMin: win.mercMin, lonSpan: win.lonSpan, mercSpan: win.mercSpan, latMin: win.latMin, latMax: win.latMax };
    // La fenêtre voyage avec l'image : l'upload lit ces quatre nombres, jamais
    // un état plus récent que le canvas.
    canvas.dataset.view = [state.view.centerLon, state.view.mercMin, state.view.lonSpan, state.view.mercSpan].join(',');
    state.ready = state.loaded > 0;
    state.version += 1;
    state.tiles = tiles;
    window.render?.();
  }

  function loadTile(url, dx, dy, dw, dh, gen) {
    return new Promise((resolve) => {
      const cached = state.cache.get(url);
      if (cached && cached.complete && cached.naturalWidth) {
        draw(cached, dx, dy, dw, dh);
        resolve({ ok: true });
        return;
      }
      const img = cached || new Image();
      state.cache.set(url, img);
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        if (gen === state.gen) draw(img, dx, dy, dw, dh);
        resolve({ ok: true });
      };
      img.onerror = () => resolve({ ok: false });
      if (!cached || !img.src) img.src = url;
    });
  }

  function draw(img, dx, dy, dw, dh) {
    // Léger recouvrement d'un pixel pour éviter les coutures.
    g.drawImage(img, dx - 0.5, dy - 0.5, dw + 1, dh + 1);
  }

  function update(cam) {
    if (!cam || !cam.W) return;
    const win = window_(cam);
    const key = [cam.lens, cam.lat.toFixed(4), cam.lon.toFixed(4), cam.zoom.toFixed(3), cam.W, cam.H, state.mode].join('|');
    if (key === state.key) return;
    state.key = key;
    clearTimeout(update.timer);
    update.timer = setTimeout(() => { paint(cam).catch((error) => { state.error = String(error && error.message || error); }); }, state.ready ? 140 : 30);
  }

  /* ---------- côtes Natural Earth 1:10m, détail progressif ---------- */
  function loadCoasts() {
    if (state.coast || state.coasts === 'échec') return;
    state.coasts = 'chargement';
    fetch('/data/natural-earth/countries-10m.json', { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((data) => {
        state.coast = { countries: data.countries || [], loadedAt: Date.now(), vertices: (data.countries || []).length };
        state.coasts = 'chargé';
        window.render?.();
      })
      .catch((error) => { state.coasts = 'échec'; state.coastError = String(error.message || error); });
  }

  function project(cam, la, lo) {
    const l = cam.lat * RAD;
    let d = (lo - cam.lon) * RAD;
    if (cam.lens === 'Carte') {
      d = ((d + Math.PI * 3) % (2 * Math.PI)) - Math.PI;
      return [cam.CX + (d / Math.PI) * cam.R * 1.85, cam.CY - (la * RAD / Math.PI) * cam.R * 1.92, 1];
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
  const parcels = { key: '', items: null, loading: false, error: null, count: 0, at: 0 };

  function bboxOf(cam) {
    const win = window_(cam);
    const lonMin = win.lon - win.lonSpan / 2, lonMax = win.lon + win.lonSpan / 2;
    if (!(win.latMin > -85 && win.latMax < 85)) return null;
    if (win.lonSpan > 0.05) return null; // trop large pour le cadastre : l'API IGN mettrait des minutes
    return [[lonMin, win.latMin], [lonMax, win.latMin], [lonMax, win.latMax], [lonMin, win.latMax], [lonMin, win.latMin]];
  }

  function fetchParcels(cam, ring, key) {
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
        window.render?.();
      })
      .catch((error) => { parcels.error = String(error.message || error); parcels.items = null; })
      .finally(() => { parcels.loading = false; parcels.started = 0; });
  }

  function drawParcels(ctx, cam) {
    if (!cam || cam.lens === 'Carte') return;
    if (cam.zoom < 400) return; // le cadastre n'a de sens qu'à l'échelle de la ville
    const ring = bboxOf(cam);
    if (!ring) return;
    const key = [cam.lat.toFixed(3), cam.lon.toFixed(3), Math.round(cam.zoom / 4)].join('|');
    // On redemande la fenêtre courante tant que les parcelles chargées ne sont pas
    // celles de cette fenêtre (pendant une animation de zoom, la première réponse
    // correspond à un cadrage plus large).
    // Une requête qui traîne ne doit pas bloquer les suivantes.
    if (parcels.loading && parcels.started && Date.now() - parcels.started > 8000) parcels.loading = false;
    if (key !== parcels.key && !parcels.loading) fetchParcels(cam, ring, key);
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

  window.ATLAS_TILES = {
    drawParcels,
    parcels: () => ({ count: parcels.count, drawn: parcels.drawn || 0, error: parcels.error, at: parcels.at }),
    update,
    drawCoasts,
    setMode(mode) {
      if (!PROVIDERS[mode]) return state.mode;
      state.mode = mode;
      state.key = '';
      paint({
        lat: window.__atlasCam?.lat ?? 28, lon: window.__atlasCam?.lon ?? 7,
        zoom: window.__atlasCam?.zoom ?? 1, lens: window.__atlasCam?.lens ?? 'Globe',
        W: innerWidth, H: innerHeight,
        R: Math.min(innerWidth * 0.46, innerHeight * (innerWidth < 750 ? 0.32 : 0.43)) * (window.__atlasCam?.zoom ?? 1),
        CX: innerWidth * 0.5, CY: innerHeight * 0.49
      }).catch(() => {});
      return state.mode;
    },
    modes: Object.keys(PROVIDERS),
    get state() { return { ...state, canvas: undefined }; },
    get canvas() { return canvas; },
    get version() { return state.version; },
    get ready() { return state.ready; },
    get view() { return state.view; },
    get attribution() { return (PROVIDERS[state.mode] || PROVIDERS.satellite).attribution; },
    coasts() {
      return { status: state.coasts, countries: state.coast ? state.coast.countries.length : 0, error: state.coastError || null };
    }
  };
})();
