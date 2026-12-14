/* ATLAS — relief du sol.
 *
 * Hauteur du sol lue dans le RGE ALTI de l'IGN, sans clé, par l'API publique
 * d'altimétrie (data.geopf.fr). On échantillonne une grille sur la fenêtre
 * visible, puis on en tire une lumière calculée une fois : pente éclairée par
 * une seule direction de soleil, plus les ombres portées, avec une exagération
 * verticale réglable.
 *
 * Pourquoi une grille et pas des tuiles : les tuiles d'altitude publiques
 * (Terrarium) ne renvoient pas d'en-tête CORS, donc leur lecture dans un canvas
 * est refusée par le navigateur. L'API IGN, elle, l'autorise.
 *
 * Le shader du globe ne lit qu'une texture : la carte reste fluide sur iPhone.
 * Rien n'est inventé : sans réponse de l'IGN, aucune lumière n'est appliquée.
 */
(function () {
  'use strict';

  const ALTI_URL = 'https://data.geopf.fr/altimetrie/1.0/calcul/alti/rest/elevation.json';
  const N = 256; // côté de la texture envoyée au shader
  const G = 48; // côté de la grille échantillonnée chez l'IGN
  const CHUNK = 100; // points par requête : au-delà, l'API répond 400 (URL trop longue)
  const PAUSE = 120; // ms entre deux requêtes : l'API limite le débit (HTTP 429)
  const RAD = Math.PI / 180;
  const SUN = { az: 215, el: 38 }; // une seule direction de soleil, comme les bâtiments
  const MIN_ZOOM = 1.2;
  const MAX_ZOOM = 1200;

  const state = {
    exaggeration: 1.8,
    heights: null, // Float32Array N*N, en mètres
    view: null, // { lon, lonSpan, latMin, latMax }
    version: 0,
    key: '',
    loading: false,
    pending: 0,
    ready: false,
    points: 0,
    error: null,
    source: 'RGE ALTI · IGN',
  };

  const canvas = document.createElement('canvas');
  canvas.width = N;
  canvas.height = N;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  /** Fenêtre géographique visible, avec une petite marge. */
  function windowFor(cam) {
    const R = cam.R || Math.min(cam.W * 0.46, cam.H * (cam.W < 750 ? 0.32 : 0.43)) * cam.zoom;
    const cosLat = Math.max(0.15, Math.cos(cam.lat * RAD));
    const lonSpan = clamp((cam.W / R) / RAD / cosLat * 1.25, 0.002, 60);
    const latSpan = clamp((cam.H / R) / RAD * 1.25, 0.002, 60);
    const latMin = clamp(cam.lat - latSpan / 2, -85, 85);
    const latMax = clamp(cam.lat + latSpan / 2, -85, 85);
    return { lon: cam.lon, lonSpan, latMin, latMax: Math.max(latMin + 0.001, latMax) };
  }

  function windowKey(view) {
    const p = 1000;
    return [Math.round(view.lon * p) / p, Math.round(view.lonSpan * p) / p,
      Math.round(view.latMin * p) / p, Math.round(view.latMax * p) / p].join('|');
  }

  /** Une requête d'altimétrie pour un lot de points (au plus CHUNK). */
  async function fetchChunk(points) {
    const lon = points.map((p) => p.lon.toFixed(5)).join('|');
    const lat = points.map((p) => p.lat.toFixed(5)).join('|');
    const url = `${ALTI_URL}?lon=${lon}&lat=${lat}&resource=ign_rge_alti_wld&delimiter=|&indent=false&measures=false`;
    let res = null;
    for (let essai = 0; essai < 3; essai++) {
      res = await fetch(url, { headers: { Accept: 'application/json' } });
      if (res.status !== 429) break;
      await new Promise((r) => setTimeout(r, 600 * (essai + 1)));
    }
    if (!res || !res.ok) throw new Error(`altimétrie HTTP ${res ? res.status : '?'}`);
    const data = await res.json();
    const list = Array.isArray(data.elevations) ? data.elevations : [];
    if (list.length !== points.length) throw new Error('altimétrie incomplète');
    return list.map((e) => (typeof e === 'number' ? e : Number(e.z)));
  }

  /** Grille G×G de hauteurs pour la fenêtre, en lots. */
  async function sampleWindow(view) {
    const points = [];
    for (let y = 0; y < G; y++) {
      const lat = view.latMax - ((y + 0.5) / G) * (view.latMax - view.latMin);
      for (let x = 0; x < G; x++) {
        const lon = view.lon - view.lonSpan / 2 + ((x + 0.5) / G) * view.lonSpan;
        points.push({ lon, lat });
      }
    }
    // Une requête à la fois : l'API d'altimétrie refuse le parallélisme (429).
    const flat = [];
    for (let i = 0; i < points.length; i += CHUNK) {
      const valeurs = await fetchChunk(points.slice(i, i + CHUNK));
      for (const v of valeurs) flat.push(Number.isFinite(v) ? v : 0);
      if (i + CHUNK < points.length) await new Promise((r) => setTimeout(r, PAUSE));
    }
    return { grid: flat, points: flat.length };
  }

  /** Interpolation bilinéaire de la grille vers la texture. */
  function upsample(grid) {
    const out = new Float32Array(N * N);
    for (let y = 0; y < N; y++) {
      const gy = (y / (N - 1)) * (G - 1);
      const y0 = Math.floor(gy), y1 = Math.min(G - 1, y0 + 1), fy = gy - y0;
      for (let x = 0; x < N; x++) {
        const gx = (x / (N - 1)) * (G - 1);
        const x0 = Math.floor(gx), x1 = Math.min(G - 1, x0 + 1), fx = gx - x0;
        const a = grid[y0 * G + x0], b = grid[y0 * G + x1];
        const c = grid[y1 * G + x0], d = grid[y1 * G + x1];
        const haut = a + (b - a) * fx;
        const bas = c + (d - c) * fx;
        out[y * N + x] = haut + (bas - haut) * fy;
      }
    }
    return out;
  }

  /** Lumière : pente éclairée par un soleil unique, plus les ombres portées. */
  function shade() {
    const h = state.heights;
    const view = state.view;
    if (!h || !view || !ctx) return;
    const out = ctx.createImageData(N, N);
    const d = out.data;
    const latMoy = (view.latMin + view.latMax) / 2;
    const mX = Math.max(30, (view.lonSpan / N) * 111320 * Math.max(0.15, Math.cos(latMoy * RAD)));
    const mY = Math.max(30, ((view.latMax - view.latMin) / N) * 111320);
    const k = state.exaggeration;
    const az = SUN.az * RAD, el = SUN.el * RAD;
    const lx = Math.cos(el) * Math.sin(az), ly = Math.cos(el) * Math.cos(az), lz = Math.sin(el);
    const dirX = Math.sin(az), dirY = Math.cos(az);
    const seuil = Math.tan(el) * 0.9;
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const i = y * N + x;
        const hl = h[i];
        const hx = h[y * N + Math.min(N - 1, x + 1)] - h[y * N + Math.max(0, x - 1)];
        const hy = h[Math.min(N - 1, y + 1) * N + x] - h[Math.max(0, y - 1) * N + x];
        const sx = (hx / (2 * mX)) * k;
        const sy = (hy / (2 * mY)) * k;
        const len = Math.sqrt(sx * sx + sy * sy + 1);
        let lit = (-sx * lx - sy * ly + lz) / len;
        let ombre = 0;
        for (let s = 1; s <= 9; s++) {
          const t = s * 1.6;
          const px = Math.round(x + dirX * t), py = Math.round(y + dirY * t);
          if (px < 0 || py < 0 || px >= N || py >= N) break;
          if (h[py * N + px] > hl + t * Math.max(mX, mY) * seuil) { ombre = 1; break; }
        }
        if (lit < 0) lit = 0;
        let l = 0.5 + 0.8 * lit;
        if (ombre) l *= 0.46;
        const c = Math.round(Math.min(1.25, l) / 1.25 * 255);
        const o = i * 4;
        d[o] = c; d[o + 1] = c; d[o + 2] = c; d[o + 3] = 255;
      }
    }
    ctx.putImageData(out, 0, 0);
    state.version += 1;
    state.ready = true;
  }

  async function build(cam, view, key) {
    state.loading = true;
    state.error = null;
    try {
      const { grid, points } = await sampleWindow(view);
      if (key !== state.key) return; // une autre fenêtre est arrivée entre-temps
      state.heights = upsample(grid);
      state.view = view;
      state.points = points;
      shade();
      window.render?.();
    } catch (error) {
      state.error = String((error && error.message) || error);
      state.ready = false;
    } finally {
      state.loading = false;
    }
  }

  /** Prépare la fenêtre si le zoom s'y prête. Appelé à chaque image. */
  function update(cam) {
    if (!cam || cam.lens === 'Carte') return;
    if (cam.zoom < MIN_ZOOM || cam.zoom > MAX_ZOOM) return;
    const view = windowFor(cam);
    const key = windowKey(view);
    if (key === state.key || state.loading || state.pending) return;
    state.key = key;
    state.pending = setTimeout(() => {
      state.pending = 0;
      build(cam, view, key);
    }, 240);
  }

  function setExaggeration(value) {
    state.exaggeration = clamp(Number(value) || 0, 0, 4);
    if (state.heights) shade();
    window.render?.();
  }

  function reset() {
    state.key = '';
    state.heights = null;
    state.view = null;
    state.ready = false;
  }

  /** Relief appliqué par le shader : nul tant qu'aucune hauteur n'est reçue. */
  function amount() {
    return state.ready && state.exaggeration > 0 ? 1 : 0;
  }

  /* ---------- réglage dans le tiroir des couches ---------- */
  function monterReglage() {
    const tray = document.querySelector('#edgeLayers .tray');
    if (!tray || document.getElementById('reliefTray')) return;
    const block = document.createElement('div');
    block.innerHTML = '<h3 style="margin-top:10px">Relief du sol</h3><div id="reliefTray">' +
      '<label class="layer"><span>Exagération verticale</span>' +
      '<input id="reliefRange" type="range" min="0" max="4" step="0.1" value="' + state.exaggeration + '" style="width:100%">' +
      '<small id="reliefValue">×' + state.exaggeration.toFixed(1) + ' · ' + state.source + '</small></label></div>';
    tray.append(block);
    const range = document.getElementById('reliefRange');
    const value = document.getElementById('reliefValue');
    range.oninput = () => {
      setExaggeration(range.value);
      value.textContent = '×' + state.exaggeration.toFixed(1) + ' · ' + state.source;
    };
  }

  globalThis.ATLAS_TERRAIN = {
    update,
    canvas,
    state,
    amount,
    reset,
    setExaggeration,
    exaggeration: () => state.exaggeration,
    windowFor,
    upsample,
    shade,
    montage: monterReglage,
    sun: SUN,
    grid: G,
    size: N,
  };

  function montage() {
    try { monterReglage(); } catch (error) { console.warn('ATLAS_TERRAIN réglage', error); }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', montage);
  else montage();
})();
