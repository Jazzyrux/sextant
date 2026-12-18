/* ATLAS — relief du sol, lu dans nos tuiles d'altitude.
 *
 * Les tuiles sont publiées sur la branche `terrain-data` du dépôt : France
 * métropolitaine et départements d'outre-mer, au zoom 11 avec les replis 9 et
 * 7 (tuiles PNG Terrarium). Encodage Terrarium :
 * hauteur = R × 256 + G + B / 256 − 32768 mètres.
 *
 * On lit le niveau le plus fin disponible pour la fenêtre, puis on comble les
 * cases manquantes avec le zoom de repli. Aucune emprise n'est écrite ici :
 * toute fenêtre est demandée telle quelle, et les tuiles absentes sont
 * comptées dans le diagnostic. Si rien ne répond : sol plat, message clair.
 * Une lumière est calculée une fois par fenêtre (pente + ombres portées), le
 * shader ne lit qu'une texture : la carte reste fluide sur iPhone.
 */
(function () {
  'use strict';

  // raw.githubusercontent sert la branche terrain-data en image/png avec CORS,
  // sans la limite de 50 Mo du miroir jsDelivr. Le SHA et la liste des tuiles
  // réellement publiées sont découverts par l'API GitHub (branche terrain-data)
  // et mis en cache ; ce SHA fixe reste le repli si l'API est indisponible.
  const BASE = 'https://raw.githubusercontent.com/Jazzyrux/sextant/cf3b49e6f86eefc30934c9d435e01701276c55a2';
  // Manifeste local des tuiles réellement publiées (étape 51) : une tuile hors
  // couverture (océan, bord de fenêtre) est ignorée sans requête réseau, donc
  // sans 404, même si l'API GitHub est indisponible.
  let manifesteLocalPromesse = null;
  function chargerManifesteLocal() {
    if (manifesteLocalPromesse) return manifesteLocalPromesse;
    manifesteLocalPromesse = (async () => {
      try {
        const res = await fetch('/atlas/terrain-tiles.json');
        if (!res || !res.ok || typeof res.text !== 'function') return null;
        const json = JSON.parse(await res.text());
        return json && json.zooms && typeof json.zooms === 'object' ? json.zooms : null;
      } catch {
        return null;
      }
    })();
    return manifesteLocalPromesse;
  }
  const BRANCHE_TERRAIN = 'terrain-data';
  const MANIFESTE_REF = `https://api.github.com/repos/Jazzyrux/sextant/git/ref/heads/${BRANCHE_TERRAIN}`;
  const CLE_CACHE_MANIFESTE = 'atlas_terrain_manifest_v1';
  const CACHE_MANIFESTE_MS = 60 * 60 * 1000;
  const NIVEAUX_TERRAIN = [11, 9, 7];
  // Le CDN met une tuile en cache à la première demande : le premier appel
  // peut prendre plus de 3 s. Un abandon ne doit jamais rendre la tuile
  // définitivement nulle, sinon le relief reste vide jusqu'au rechargement.
  const DELAI = 12000; // ms par tuile
  const ESSAIS = 2;
  const ATTENTE = 400; // ms entre deux essais
  const N_DEFAUT = 1024;
  const RAD = Math.PI / 180;
  // Qualité adaptative partagée (render-quality.js) : grille du relief et pas
  // de l'ombre suivent le niveau courant, sans table par machine.
  const qualite = () => globalThis.ATLAS_QUALITY || null;
  const grille = () => {
    const n = Math.round(Number(qualite()?.reliefN) || N_DEFAUT);
    return Math.max(128, Math.min(N_DEFAUT, n));
  };
  const pasOverlay = () => {
    const p = Math.round(Number(qualite()?.overlayStep) || 2);
    return Math.max(2, Math.min(8, p));
  };
  const SUN = { az: 215, el: 38 };
  const MIN_ZOOM = 1.2;
  const MAX_ZOOM = 20000;

  const state = {
    exaggeration: 1.8,
    heights: null,
    view: null,
    version: 0,
    key: '',
    loading: false,
    pending: 0,
    ready: false,
    error: null,
    source: 'tuiles terrain-data (Terrarium)',
    base: BASE,
    manifeste: null,
    debug: { demandees: 0, chargees: 0, manquantes: 0, min: null, max: null, niveau: null, niveaux: [], repli: 0, repliDemandees: 0, ecartees: 0 },
    grille: grille(),
    pixels: null,
    overlay: null,
    overlayStats: { builds: 0, hits: 0 },
  };

  const canvas = document.createElement('canvas');
  canvas.width = grille();
  canvas.height = grille();
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  /** Plafond de tuiles par niveau : au-delà, une tuile sur deux. */
  const PLAFOND = 700;
  /** En dessous, la case n'a pas de hauteur : pixel vide (-32768) de Terrarium.
   *  La mer profonde descend vers -11 000 m : c'est une hauteur réelle, pas un trou. */
  const PLANCHER = -12000;

  const cache = new Map(); // url -> ImageData | null
  const enCours = new Map();

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const merY = (lat) => (1 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / Math.PI) / 2;
  const latOfY = (y) => (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;

  function windowFor(cam) {
    const R = cam.R || Math.min(cam.W * 0.46, cam.H * (cam.W < 750 ? 0.32 : 0.43)) * cam.zoom;
    const cosLat = Math.max(0.15, Math.cos(cam.lat * RAD));
    const lonSpan = clamp((cam.W / R) / RAD / cosLat * 1.25, 0.002, 60);
    const latSpan = clamp((cam.H / R) / RAD * 1.25, 0.002, 60);
    const latMin = clamp(cam.lat - latSpan / 2, -85, 85);
    const latMax = clamp(cam.lat + latSpan / 2, -85, 85);
    return { lon: cam.lon, lonSpan, latMin, latMax: Math.max(latMin + 0.001, latMax) };
  }

  function lireCacheManifeste() {
    try {
      if (typeof localStorage === 'undefined') return null;
      const raw = localStorage.getItem(CLE_CACHE_MANIFESTE);
      if (!raw) return null;
      const value = JSON.parse(raw);
      return value && typeof value === 'object' ? value : null;
    } catch {
      return null;
    }
  }

  function ecrireCacheManifeste(value) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(CLE_CACHE_MANIFESTE, JSON.stringify(value));
      }
    } catch {
      // Stockage plein ou interdit : le manifeste reste en mémoire de page.
    }
  }

  async function fetchJsonCourt(url, timeoutMs) {
    const options = { cache: 'no-cache', headers: { accept: 'application/json' } };
    if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
      options.signal = AbortSignal.timeout(timeoutMs);
    }
    const res = await fetch(url, options);
    if (!res || !res.ok) throw new Error(`HTTP ${res ? res.status : '?'}`);
    return res.json();
  }

  function normaliserManifeste(value) {
    const sets = new Map();
    for (const [z, liste] of Object.entries(value?.niveaux || {})) {
      if (Array.isArray(liste) && liste.length) sets.set(Number(z), new Set(liste));
    }
    return { base: value.base || BASE, sha: value.sha || null, sets };
  }

  let manifestePromise = null;

  /** Découvre le SHA et les tuiles réellement publiées sur la branche terrain-data. */
  function chargerDisponibilite() {
    if (manifestePromise) return manifestePromise;
    manifestePromise = (async () => {
      const cache = lireCacheManifeste();
      if (
        cache && cache.base && cache.niveaux &&
        Date.now() - Number(cache.at || 0) < CACHE_MANIFESTE_MS
      ) {
        return normaliserManifeste(cache);
      }
      try {
        const ref = await fetchJsonCourt(MANIFESTE_REF, 6000);
        const sha = ref?.object?.sha;
        if (!sha) throw new Error('SHA de la branche absent');
        if (cache && cache.sha === sha && cache.niveaux) {
          const frais = { ...cache, at: Date.now() };
          ecrireCacheManifeste(frais);
          return normaliserManifeste(frais);
        }
        const arbre = await fetchJsonCourt(
          `https://api.github.com/repos/Jazzyrux/sextant/git/trees/${encodeURIComponent(sha)}?recursive=1`,
          9000,
        );
        const niveaux = {};
        for (const item of Array.isArray(arbre?.tree) ? arbre.tree : []) {
          const m = /^t(\d+)_(\d+)_(\d+)\.png$/i.exec(String(item?.path || ''));
          if (!m) continue;
          const z = Number(m[1]);
          if (!niveaux[z]) niveaux[z] = [];
          niveaux[z].push(`${Number(m[2])}/${Number(m[3])}`);
        }
        if (!Object.keys(niveaux).length) throw new Error('manifeste terrain vide');
        const manifeste = {
          at: Date.now(),
          sha,
          base: `https://raw.githubusercontent.com/Jazzyrux/sextant/${sha}`,
          niveaux,
        };
        ecrireCacheManifeste(manifeste);
        return normaliserManifeste(manifeste);
      } catch (error) {
        console.warn('ATLAS_TERRAIN manifeste indisponible, repli heuristique :', (error && error.message) || error);
        if (cache && cache.base && cache.niveaux) return normaliserManifeste(cache);
        return null;
      }
    })();
    return manifestePromise;
  }

  /** Octets → image → pixels. */
  async function chargerTuile(z, x, y, base = BASE) {
    const url = `${base}/t${z}_${x}_${y}.png`;
    if (cache.has(url)) return cache.get(url);
    if (enCours.has(url)) return enCours.get(url);
    const manifeste = await chargerManifesteLocal();
    if (manifeste && Array.isArray(manifeste[String(z)]) && !manifeste[String(z)].includes(`${x}_${y}`)) {
      cache.set(url, null);
      return null;
    }
    const job = (async () => {
      for (let essai = 1; essai <= ESSAIS; essai++) {
        const debut = Date.now();
        console.info(`ATLAS_TERRAIN lecture ${url} (essai ${essai})`);
        const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
        const minuteur = ctrl ? setTimeout(() => ctrl.abort(), DELAI) : 0;
        try {
          const res = await fetch(url, ctrl ? { signal: ctrl.signal } : undefined);
          if (res.status === 404) {
            console.warn('ATLAS_TERRAIN tuile absente :', url);
            cache.set(url, null); // un 404 est définitif
            return null;
          }
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          console.info(`ATLAS_TERRAIN ${url} réponse ${res.status} en ${Date.now() - debut} ms`);
          const buf = await res.arrayBuffer();
          const blob = new Blob([buf], { type: 'image/png' });
          const bitmap = await createImageBitmap(blob);
          console.info(`ATLAS_TERRAIN ${url} image ${bitmap.width}×${bitmap.height} en ${Date.now() - debut} ms`);
          const c = document.createElement('canvas');
          c.width = bitmap.width;
          c.height = bitmap.height;
          const g = c.getContext('2d', { willReadFrequently: true });
          g.drawImage(bitmap, 0, 0);
          const data = g.getImageData(0, 0, bitmap.width, bitmap.height);
          cache.set(url, data);
          return data;
        } catch (error) {
          const abandon = error && error.name === 'AbortError';
          console.warn(`ATLAS_TERRAIN ${url} ${abandon ? 'abandon après ' + DELAI + ' ms' : 'échec'} (essai ${essai})`);
          // Un abandon ne met rien en cache : la tuile reste réessayable.
          if (!abandon) cache.set(url, null);
          if (essai < ESSAIS) await new Promise((r) => setTimeout(r, ATTENTE));
        } finally {
          if (minuteur) clearTimeout(minuteur);
        }
      }
      enCours.delete(url);
      return null;
    })();
    enCours.set(url, job);
    return job;
  }

  function tuilesDe(view, z) {
    const max = 2 ** z;
    const x0 = Math.floor(((view.lon - view.lonSpan / 2) + 180) / 360 * max);
    const x1 = Math.floor(((view.lon + view.lonSpan / 2) + 180) / 360 * max);
    const y0 = Math.floor(merY(view.latMax) * max);
    const y1 = Math.floor(merY(view.latMin) * max);
    const out = [];
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push({ z, x, y });
    return out;
  }

  function plafonner(liste) {
    if (liste.length <= PLAFOND) return liste;
    const pas = Math.ceil(liste.length / PLAFOND);
    const out = liste.filter((_, i) => i % pas === 0);
    state.debug.ecartees = liste.length - out.length;
    return out;
  }

  /** Altitude d'un point lu dans une tuile (encodage Terrarium). */
  function altitude(data, z, lon, lat) {
    const max = 2 ** z;
    const fx = (lon + 180) / 360 * max;
    const fy = merY(lat) * max;
    const tx = Math.floor(fx), ty = Math.floor(fy);
    if (Math.floor(fx) !== tx) return null;
    if (Math.floor(fx) !== tx || Math.floor(fy) !== ty) return null;
    const px = Math.floor((fx - tx) * data.width);
    const py = Math.floor((fy - ty) * data.height);
    const i = (clamp(py, 0, data.height - 1) * data.width + clamp(px, 0, data.width - 1)) * 4;
    const d = data.data;
    return (d[i] * 256 + d[i + 1] + d[i + 2] / 256) - 32768;
  }

  /** Table de correspondance tuile → image, pour un niveau. */
  function indexer(view, z, images) {
    const carte = new Map();
    for (const t of images) if (t.data) carte.set(`${t.x}/${t.y}`, t.data);
    return { z, carte };
  }

  function echantillonner(view, niveaux, cote = grille()) {
    const N = cote;
    const heights = new Float32Array(N * N);
    let charges = 0, manquantes = 0, repli = 0, min = Infinity, max = -Infinity;
    for (let py = 0; py < N; py++) {
      const lat = view.latMax - ((py + 0.5) / N) * (view.latMax - view.latMin);
      for (let px = 0; px < N; px++) {
        const lon = view.lon - view.lonSpan / 2 + ((px + 0.5) / N) * view.lonSpan;
        let v = null, rang = -1;
        for (let k = 0; k < niveaux.length; k++) {
          const niveau = niveaux[k];
          const max = 2 ** niveau.z;
          const tx = Math.floor((lon + 180) / 360 * max);
          const ty = Math.floor(merY(lat) * max);
          const data = niveau.carte.get(`${tx}/${ty}`);
          if (!data) continue;
          const ax = ((lon + 180) / 360 * max - tx) * data.width;
          const ay = (merY(lat) * max - ty) * data.height;
          const i = (clamp(Math.floor(ay), 0, data.height - 1) * data.width + clamp(Math.floor(ax), 0, data.width - 1)) * 4;
          const brut = (data.data[i] * 256 + data.data[i + 1] + data.data[i + 2] / 256) - 32768;
          // Une case sans hauteur au niveau fin passe au niveau de repli.
          if (!Number.isFinite(brut) || brut <= PLANCHER) continue;
          v = brut; rang = k;
          break;
        }
        if (v === null) { v = 0; manquantes++; }
        else { if (rang > 0) repli++; if (v < min) min = v; if (v > max) max = v; }
        heights[py * N + px] = v;
      }
    }
    return { heights, charges, manquantes, repli, min, max };
  }


  /** Altitude du sol en mètres, interpolée dans la grille DEM courante. */
  function altitudeAt(lat, lon) {
    const h = state.heights, v = state.view;
    if (!h || !v || !state.ready) return null;
    const N = state.grille || N_DEFAUT;
    if (h.length !== N * N) return null;
    const la = Number(lat), lo = Number(lon);
    if (!Number.isFinite(la) || !Number.isFinite(lo)) return null;
    if (la < v.latMin || la > v.latMax) return null;
    let dlon = ((lo - v.lon + 540) % 360) - 180;
    if (Math.abs(dlon) > v.lonSpan / 2) return null;
    const fx = clamp((dlon / v.lonSpan + 0.5) * N - 0.5, 0, N - 1);
    const fy = clamp(((v.latMax - la) / (v.latMax - v.latMin)) * N - 0.5, 0, N - 1);
    const x0 = Math.floor(fx), y0 = Math.floor(fy);
    const x1 = Math.min(N - 1, x0 + 1), y1 = Math.min(N - 1, y0 + 1);
    const tx = fx - x0, ty = fy - y0;
    const a = h[y0 * N + x0], b = h[y0 * N + x1];
    const c = h[y1 * N + x0], d = h[y1 * N + x1];
    const top = a + (b - a) * tx;
    const bot = c + (d - c) * tx;
    const value = top + (bot - top) * ty;
    return Number.isFinite(value) ? value : null;
  }

  /** Projette le canevas de lumière sur le globe, en 2D, avant les points. */
  function drawOverlay(c, cam) {
    const v = state.view;
    if (!state.ready || !v || !c || !cam || !cam.R) return false;
    const W = cam.W, H = cam.H, R = cam.R, CX = cam.CX, CY = cam.CY;
    if (!W || !H || !R) return false;
    // Le relief ne se dessine que s'il apporte du détail : à l'échelle de la rue,
    // la fenêtre couvre bien plus que l'écran et l'ombrage serait un voile uni.
    const spanEcran = (W / R) / (Math.PI / 180);
    if (!(spanEcran > 0) || v.lonSpan / spanEcran > 6) return false;
    // Pendant un déplacement sur un niveau sans animation continue, l'ombre
    // attend le cadre posé : le déplacement reste fluide.
    const q = qualite();
    if (cam.moving && q && q.animation === false) return false;
    const pas = pasOverlay(), w = Math.ceil(W / pas), h = Math.ceil(H / pas);
    const N2 = state.grille || canvas.width || N_DEFAUT;
    const key = [state.version, state.grille, W, H, R, CX, CY, cam.lat, cam.lon, cam.zoom, cam.lens || '', pas].join('|');
    const stats = state.overlayStats;
    const dessiner = (source) => {
      c.save();
      c.globalCompositeOperation = 'source-over';
      c.globalAlpha = 1;
      c.drawImage(source, 0, 0, W, H);
      c.restore();
      return true;
    };
    if (state.overlay && state.overlay.key === key) {
      stats.hits += 1;
      return dessiner(state.overlay.canvas);
    }
    const img = c.createImageData(w, h), d = img.data;
    const src = state.pixels || (state.pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data);
    const lat0 = cam.lat * Math.PI / 180, sl = Math.sin(lat0), cl = Math.cos(lat0);
    const lon0 = cam.lon * Math.PI / 180;
    let vus = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4;
        const qx = (x * pas - CX) / R, qy = (CY - y * pas) / R;
        const r2 = qx * qx + qy * qy;
        if (r2 > 1) { d[o + 3] = 0; continue; }
        const z = Math.sqrt(1 - r2);
        const la = Math.asin(Math.max(-1, Math.min(1, qy * cl + z * sl)));
        const lo = lon0 + Math.atan2(qx, z * cl - qy * sl);
        const laDeg = la * 180 / Math.PI, loDeg = lo * 180 / Math.PI;
        const td = (laDeg - v.latMin) / (v.latMax - v.latMin);
        const tu = 0.5 + (loDeg - v.lon) / v.lonSpan;
        if (tu <= 0 || tu >= 1 || td <= 0 || td >= 1) { d[o + 3] = 0; continue; }
        const px = Math.min(N2 - 1, Math.max(0, Math.floor(tu * N2)));
        const py = Math.min(N2 - 1, Math.max(0, Math.floor((1 - td) * N2)));
        // Ombres seules : le relief assombrit les versants, il n'éclaircit jamais
        // la carte. Un gris clair en mode « multiply » ne se multiplie pas avec
        // l'imagerie (le calque est transparent) : il posait un voile blanc.
        const l = clamp(src[(py * N2 + px) * 4] / 255, 0, 1);
        const ombre = clamp((0.75 - l) / 0.75, 0, 1) * 0.55;
        d[o] = 0; d[o + 1] = 0; d[o + 2] = 0;
        const bord = Math.min(1, Math.min(tu, 1 - tu, td, 1 - td) / 0.08);
        d[o + 3] = Math.round(255 * ombre * bord);
        vus++;
      }
    }
    if (!vus) return false;
    const tmp = state.overlay?.canvas || document.createElement('canvas');
    tmp.width = w; tmp.height = h;
    tmp.getContext('2d').putImageData(img, 0, 0);
    state.overlay = { key, canvas: tmp };
    stats.builds += 1;
    return dessiner(tmp);
  }

  function shade() {
    const h = state.heights;
    const view = state.view;
    if (!h || !view || !ctx) return;
    const N = state.grille || N_DEFAUT;
    if (h.length !== N * N) return;
    if (canvas.width !== N || canvas.height !== N) {
      canvas.width = N;
      canvas.height = N;
    }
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
    // La mer garde un sol plat : seule la terre porte des pentes.
    const sol = (v) => (v > 0 ? v : 0);
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const i = y * N + x;
        const hx = sol(h[y * N + Math.min(N - 1, x + 1)]) - sol(h[y * N + Math.max(0, x - 1)]);
        const hy = sol(h[Math.min(N - 1, y + 1) * N + x]) - sol(h[Math.max(0, y - 1) * N + x]);
        const sx = (hx / (2 * mX)) * k;
        const sy = (hy / (2 * mY)) * k;
        const len = Math.sqrt(sx * sx + sy * sy + 1);
        let lit = (-sx * lx - sy * ly + lz) / len;
        if (lit < 0) lit = 0;
        // Lumière centrée sur 1 : 0,72 au plat, 1,27 au plein soleil, 0,55 dans l'ombre.
        // Contraste autour du plat : le sol plat vaut 0,75 (facteur 1,0 dans le shader),
        // un versant au soleil monte, un versant à l'ombre descend.
        // Gradient de pente seul : plat à 0,5, pente au soleil claire, pente opposée sombre.
        let l = 0.5 + 6 * (-sx * lx - sy * ly);
        // Fondu sur 5 % du bord : le contour de la fenêtre ne se voit plus.
        const bord = Math.min(1, Math.min(x, N - 1 - x, y, N - 1 - y) / (N * 0.05));
        l = 0.75 + (l - 0.75) * bord;
        const lc = Math.min(0.92, Math.max(0.08, l));
        const c = Math.round(lc * 255);
        const o = i * 4;
        d[o] = c; d[o + 1] = c; d[o + 2] = c; d[o + 3] = 255;
      }
    }
    ctx.putImageData(out, 0, 0);
    state.pixels = d;
    state.version += 1;
    state.ready = true;
  }

  async function build(cam, view, key) {
    state.loading = true;
    state.error = null;
    try {
      const dispo = await chargerDisponibilite();
      if (key !== state.key) return;
      const base = dispo?.base || BASE;
      state.base = base;
      state.manifeste = dispo?.sha || null;
      state.debug.ecartees = 0;
      // Niveau fin z11 seulement pour une fenêtre locale ; z9 et z7 servent
      // de repli pour les pixels hors massif. Avec manifeste, on ne demande
      // jamais une tuile absente de la branche (zéro 404).
      const ordre = view.lonSpan > 0.6 ? [9, 7] : NIVEAUX_TERRAIN;
      const plan = [];
      for (const z of ordre) {
        const toutes = tuilesDe(view, z);
        let retenues;
        if (dispo) {
          const publiees = dispo.sets.get(z);
          if (!publiees) continue;
          retenues = toutes.filter((t) => publiees.has(`${t.x}/${t.y}`));
        } else {
          if (z === 11 && view.lonSpan > 0.6) continue;
          retenues = toutes;
        }
        if (!retenues.length) continue;
        plan.push({ z, tuiles: plafonner(retenues) });
      }
      if (!plan.length) {
        state.heights = null;
        state.view = null;
        state.ready = false;
        state.error = 'aucune tuile publiée pour cette fenêtre';
        state.debug.niveau = null;
        state.debug.niveaux = [];
        state.debug.demandees = 0;
        state.debug.charges = 0;
        state.debug.chargees = 0;
        state.debug.manquantes = 0;
        state.debug.repli = 0;
        state.debug.repliDemandees = 0;
        window.render?.();
        return;
      }
      const tout = [];
      for (const niveau of plan) for (const t of niveau.tuiles) tout.push({ ...t, base });
      state.debug.repliDemandees = plan.slice(1).reduce((n, niveau) => n + niveau.tuiles.length, 0);
      state.debug.demandees = new Set(tout.map((t) => `${t.z}/${t.x}/${t.y}`)).size;
      const images = await Promise.all(tout.map(async (t) => ({ ...t, data: await chargerTuile(t.z, t.x, t.y, t.base) })));
      if (key !== state.key) return;
      const niveaux = plan.map((niveau) => indexer(view, niveau.z, images.filter((t) => t.z === niveau.z)));
      const cote = grille();
      state.grille = cote;
      const mesure = echantillonner(view, niveaux, cote);
      state.heights = mesure.heights;
      state.view = view;
      state.debug.charges = images.filter((t) => t.data).length;
      state.debug.chargees = state.debug.charges;
      state.debug.manquantes = mesure.manquantes;
      state.debug.repli = mesure.repli;
      state.debug.min = Number.isFinite(mesure.min) ? Math.round(mesure.min) : null;
      state.debug.max = Number.isFinite(mesure.max) ? Math.round(mesure.max) : null;
      state.debug.niveau = plan[0].z;
      state.debug.niveaux = plan.map((niveau) => niveau.z);
      if (!state.debug.charges) {
        state.ready = false;
        state.error = 'aucune tuile reçue';
        console.warn('ATLAS_TERRAIN aucune tuile d’altitude reçue : sol plat');
      } else {
        shade();
      }
      window.render?.();
    } catch (error) {
      state.error = String((error && error.message) || error);
      state.ready = false;
      console.warn('ATLAS_TERRAIN', state.error, '· sol plat');
    } finally {
      state.loading = false;
    }
  }

  function update(cam) {
    if (!cam || cam.lens === 'Carte') return;
    if (cam.zoom < MIN_ZOOM || cam.zoom > MAX_ZOOM) return;
    const view = windowFor(cam);
    if (!state.manuel) state.exaggeration = cam.zoom < 30 ? 3 : 1.8;
    const key = [Math.round(view.lon * 1000), Math.round(view.lonSpan * 1000),
      Math.round(view.latMin * 1000), Math.round(view.latMax * 1000),
      grille(), pasOverlay(), qualite()?.tier || ''].join('|');
    if (key === state.key || state.loading || state.pending) return;
    state.key = key;
    state.pending = setTimeout(() => {
      state.pending = 0;
      build(cam, view, key);
    }, 240);
  }

  function setExaggeration(value) {
    state.exaggeration = clamp(Number(value) || 0, 0, 4);
    state.manuel = true;
    if (state.heights) shade();
    window.render?.();
  }

  function reset() { state.key = ''; state.heights = null; state.view = null; state.ready = false; state.pixels = null; state.overlay = null; }

  function amount() { return 0; } // le relief est dessiné en 2D, plus dans le shader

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
    update, canvas, state, amount, reset, setExaggeration, drawOverlay, altitudeAt,
    exaggeration: () => state.exaggeration,
    viewMode: (m) => { window.__terrainDbg = m === 'shade'; window.render?.(); return window.__terrainDbg ? 'shade' : 'normal'; },
    /** Sonde lisible : ce que la fenêtre courante a réellement lu. */
    debug: () => ({
      ...state.debug,
      pret: state.ready,
      erreur: state.error,
      grille: state.grille,
      pas: pasOverlay(),
      overlay: { ...state.overlayStats },
      base: state.base,
      manifeste: state.manifeste,
      fenetre: state.view ? {
        lon: Number(state.view.lon.toFixed(3)),
        lonSpan: Number(state.view.lonSpan.toFixed(3)),
        latMin: Number(state.view.latMin.toFixed(3)),
        latMax: Number(state.view.latMax.toFixed(3)),
      } : null,
    }),
    montage: monterReglage,
    sun: SUN,
  };
  globalThis.TERRAIN = globalThis.ATLAS_TERRAIN;

  function boot() { try { monterReglage(); } catch (e) { console.warn('ATLAS_TERRAIN réglage', e); } }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
