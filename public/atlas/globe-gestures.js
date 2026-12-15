/* ATLAS · gestes tactiles du globe.
 *
 * Pourquoi ce fichier existe : le globe n'écoutait que les Pointer Events
 * (`pointerdown/pointermove/pointerup`) et n'avait aucun code à deux doigts.
 * Sur iPhone, le pincement ne pouvait donc rien faire, et le glissement
 * dépendait d'un seul canal (`setPointerCapture` + pointermove) que Safari
 * interrompt dès qu'il traite le doigt comme un geste de page.
 *
 * Ce module prend les touch events directement, avec des écouteurs non
 * passifs et `preventDefault()`, et il ne demande rien à Safari :
 *   - un doigt  : le contenu suit le doigt (1:1, sans accélération) ;
 *   - deux doigts: pincement = zoom autour du point touché, doigt médian
 *                 déplacé = glissement ;
 *   - double tap : zoom avant autour du point touché.
 * Il publie des compteurs (`stats`) pour prouver ce qui est reconnu.
 *
 * Les fonctions pures (`pinchScale`, `zoomAbout`) sont exportées pour les
 * tests (`node --test`), sans DOM.
 */
(function (root) {
  'use strict';
  const DEG = 180 / Math.PI;
  const RAD = Math.PI / 180;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  /** Longueur la plus courte entre deux longitudes, en degrés. */
  function wrapDelta(from, to) {
    return ((((to - from) % 360) + 540) % 360) - 180;
  }
  function normalizeLon(lon) {
    return ((((lon + 180) % 360) + 360) % 360) - 180;
  }

  /** Rapport de pincement entre deux distances doigt-à-doigt. */
  function pinchScale(startDistance, currentDistance) {
    if (!(startDistance > 0) || !Number.isFinite(currentDistance)) return 1;
    return Math.max(0.02, currentDistance / startDistance);
  }

  /**
   * Zoom autour d'un point de l'écran : le point géographique sous le doigt
   * reste sous le doigt. On corrige la caméra par itérations, parce que la
   * projection dépend de la latitude et du rayon (donc du zoom).
   * @param {{lat:number, lon:number, zoom:number, R:number, baseR:number,
   *   CX:number, CY:number}} cam
   * @param {number} x
   * @param {number} y
   * @param {number} targetZoom
   * @param {{unproject: (cam: object, x: number, y: number) => ({lat:number, lon:number}|null),
   *   min?: number, max?: number}} opts
   * @returns {{lat:number, lon:number, zoom:number}}
   */
  function zoomAbout(cam, x, y, targetZoom, opts) {
    const min = opts?.min ?? 0.65;
    const max = opts?.max ?? 20000;
    const zoom = clamp(targetZoom, min, max);
    const clampLat = (value) => clamp(value, -80, 80);
    if (!opts?.unproject || !(zoom > 0) || zoom === cam.zoom)
      return { lat: cam.lat, lon: cam.lon, zoom };
    const before = opts.unproject(cam, x, y);
    // Hors du globe (fond, bord) : on zoome sur le centre.
    if (!before) return { lat: cam.lat, lon: cam.lon, zoom };
    let lat = cam.lat;
    let lon = cam.lon;
    for (let i = 0; i < 3; i += 1) {
      const probe = { ...cam, lat, lon, zoom, R: cam.baseR * zoom };
      const after = opts.unproject(probe, x, y);
      if (!after) break;
      lat = clampLat(lat + (before.lat - after.lat));
      lon = normalizeLon(lon + wrapDelta(after.lon, before.lon));
    }
    return { lat: clampLat(lat), lon: normalizeLon(lon), zoom };
  }

  /** Distance et milieu de deux doigts. */
  function pinchGeometry(a, b) {
    const dx = a.x - b.x;
    const dy = a.y - b.y;
    return {
      distance: Math.hypot(dx, dy),
      midX: (a.x + b.x) / 2,
      midY: (a.y + b.y) / 2,
    };
  }

  const DOUBLE_TAP_MS = 320;
  const TAP_SLOP_PX = 12;

  /**
   * Installe les gestes sur la surface du globe (voir app.js).
   * @param {object} options
   * @param {HTMLElement} options.surface Le canvas qui reçoit le toucher.
   * @param {() => object} options.camera Caméra courante (lat, lon, zoom,
   *   baseR, CX, CY, W, H, lens).
   * @param {(cam: object, x: number, y: number) => ({lat:number, lon:number}|null)} options.unproject
   * @param {(next: {lat?: number, lon?: number, zoom?: number}) => void} options.set
   * @param {(x: number, y: number) => void} [options.onTap]
   * @param {(x: number, y: number) => void} [options.onDoubleTap]
   * @param {number} [options.minZoom]
   * @param {number} [options.maxZoom]
   * @returns {{stats: object, destroy: () => void, handleTouch: (type: string, event: TouchEvent) => void}}
   */
  function install({
    surface,
    camera,
    unproject,
    set,
    onTap = () => {},
    onDoubleTap = () => {},
    minZoom = 0.65,
    maxZoom = 20000,
    // Un outil de dessin actif garde la main sur le toucher.
    enabled = () => true,
    now = () => (root.performance?.now?.() ?? Date.now()),
  } = {}) {
    if (!surface || typeof camera !== 'function' || typeof set !== 'function')
      throw new TypeError('install() requires a surface, a camera and a set');

    const stats = {
      touchstart: 0,
      touchmove: 0,
      touchend: 0,
      touchcancel: 0,
      pan: 0,
      pinch: 0,
      tap: 0,
      doubleTap: 0,
      ignored: 0,
      zoom: 0,
      lastZoom: null,
      lastTileZoom: null,
    };

    let mode = 'idle'; // 'pan' | 'pinch'
    let panStart = null; // {x, y, lat, lon, at}
    let pinchStart = null; // {distance, zoom, lat, lon, midX, midY}
    let lastTap = null; // {x, y, at}
    // Un pincement ne finit jamais en « tap » : sinon le dernier doigt levé
    // épinglerait un point au hasard.
    let pinched = false;

    const pointOf = (touch) => ({ x: touch.clientX, y: touch.clientY });

    function beginPan(touch) {
      const cam = camera();
      mode = 'pan';
      const p = pointOf(touch);
      panStart = { x: p.x, y: p.y, lat: cam.lat, lon: cam.lon, at: now() };
    }

    function beginPinch(event) {
      const cam = camera();
      const [a, b] = Array.from(event.touches).slice(0, 2).map(pointOf);
      const geometry = pinchGeometry(a, b);
      mode = 'pinch';
      pinched = true;
      pinchStart = {
        distance: geometry.distance,
        zoom: cam.zoom,
        lat: cam.lat,
        lon: cam.lon,
        midX: geometry.midX,
        midY: geometry.midY,
      };
    }

    /**
     * Corps commun, also used by tests: applique un état de toucher.
     * @param {string} type 'touchstart' | 'touchmove' | 'touchend' | 'touchcancel'
     * @param {{touches: ArrayLike<{clientX:number, clientY:number}>, changedTouches?: ArrayLike<object>, preventDefault?: () => void}} event
     */
    function handleTouch(type, event) {
      let allowed = true;
      try { allowed = enabled() !== false; } catch { allowed = true; }
      if (!allowed) { stats.ignored += 1; return; }
      event?.preventDefault?.();
      stats[type] = (stats[type] || 0) + 1;
      const touches = Array.from(event.touches || []);

      if (type === 'touchstart') {
        if (touches.length >= 2) { beginPinch({ touches }); lastTap = null; }
        else if (touches.length === 1) { if (mode === 'idle') pinched = false; beginPan(touches[0]); }
        return;
      }

      if (type === 'touchmove') {
        const cam = camera();
        if (touches.length >= 2) {
          if (mode !== 'pinch' || !pinchStart) beginPinch({ touches });
          const [a, b] = touches.slice(0, 2).map(pointOf);
          const geometry = pinchGeometry(a, b);
          const factor = pinchScale(pinchStart.distance, geometry.distance);
          const target = pinchStart.zoom * factor;
          // Le milieu du pincement tient le zoom ; son déplacement tient le
          // glissement, donc on corrige aussi lat/lon du mouvement médian.
          const zoomed = zoomAbout(
            { ...cam, lat: pinchStart.lat, lon: pinchStart.lon, zoom: pinchStart.zoom, R: cam.baseR * pinchStart.zoom },
            pinchStart.midX,
            pinchStart.midY,
            target,
            { unproject, min: minZoom, max: maxZoom },
          );
          const reference = cam.baseR * zoomed.zoom;
          const dx = geometry.midX - pinchStart.midX;
          const dy = geometry.midY - pinchStart.midY;
          set({
            lat: clamp(zoomed.lat + (dy / Math.max(1, reference)) * (cam.lens==='Carte'?180/1.92:DEG), -80, 80),
            lon: normalizeLon(zoomed.lon - (dx / Math.max(1, reference)) * (cam.lens==='Carte'?180/1.85:DEG)),
            zoom: zoomed.zoom,
          });
          stats.pinch += 1;
          stats.zoom += 1;
          stats.lastZoom = zoomed.zoom;
          return;
        }
        if (touches.length === 1 && mode === 'pan' && panStart) {
          const p = pointOf(touches[0]);
          const dx = p.x - panStart.x;
          const dy = p.y - panStart.y;
          const radius = Math.max(1, cam.baseR * cam.zoom);
          // 1:1 avec le doigt : un pixel de doigt = un pixel de globe.
          set({
            lat: clamp(panStart.lat + (dy / radius) * (cam.lens==='Carte'?180/1.92:DEG), -80, 80),
            lon: normalizeLon(panStart.lon - (dx / radius) * (cam.lens==='Carte'?180/1.85:DEG)),
          });
          if (Math.abs(dx) + Math.abs(dy) > TAP_SLOP_PX) { panStart.moved = true; lastTap = null; }
          stats.pan += 1;
          return;
        }
        stats.ignored += 1;
        return;
      }

      // touchend / touchcancel
      const remaining = touches.length;
      // L'horodatage de l'événement, pas celui du gestionnaire : un rendu
      // lourd peut retarder le second tap de plusieurs centaines de ms.
      const stamp = Number.isFinite(event?.timeStamp) ? event.timeStamp : now();
      if (type === 'touchend' && mode === 'pan' && panStart && !panStart.moved && !pinched) {
        const at = stamp;
        const x = panStart.x;
        const y = panStart.y;
        if (lastTap && at - lastTap.at < DOUBLE_TAP_MS &&
            Math.hypot(x - lastTap.x, y - lastTap.y) < TAP_SLOP_PX * 2) {
          lastTap = null;
          stats.doubleTap += 1;
          const cam = camera();
          const zoomed = zoomAbout(cam, x, y, cam.zoom * 2.2, {
            unproject,
            min: minZoom,
            max: maxZoom,
          });
          set({ lat: zoomed.lat, lon: zoomed.lon, zoom: zoomed.zoom });
          stats.lastZoom = zoomed.zoom;
          onDoubleTap(x, y);
        } else {
          lastTap = { x, y, at };
          stats.tap += 1;
          onTap(x, y);
        }
      }
      if (remaining >= 2) beginPinch({ touches });
      else if (remaining === 1) beginPan(touches[0]);
      else {
        mode = 'idle';
        panStart = null;
        pinchStart = null;
      }
    }

    const listeners = [];
    const on = (type, handler, options) => {
      surface.addEventListener(type, handler, options);
      listeners.push(() => surface.removeEventListener(type, handler, options));
    };
    const handler = (type) => (event) => handleTouch(type, event);
    // `passive: false` : sans preventDefault, iOS Safari reprend le geste pour
    // la page (défilement, barre d'adresse) et annule les événements du globe.
    on('touchstart', handler('touchstart'), { passive: false });
    on('touchmove', handler('touchmove'), { passive: false });
    on('touchend', handler('touchend'), { passive: false });
    on('touchcancel', handler('touchcancel'), { passive: false });

    return {
      stats,
      handleTouch,
      destroy() {
        for (const remove of listeners) remove();
        listeners.length = 0;
      },
      get mode() {
        return mode;
      },
    };
  }

  const api = { install, pinchScale, pinchGeometry, zoomAbout, wrapDelta, normalizeLon };
  root.AtlasGlobeGestures = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
