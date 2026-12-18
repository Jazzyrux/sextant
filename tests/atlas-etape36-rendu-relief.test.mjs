import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const qualitySource = read('../public/atlas/render-quality.js');
const terrainSource = read('../public/atlas/terrain-dem.js');
const tilesSource = read('../public/atlas/tile-globe.js');
const integrationSource = read('../public/atlas/cartography-integration.js');
const rendererSource = read('../public/atlas/cartography-renderer.js');

function qualityEnv() {
  const sandbox = vm.createContext({ console });
  vm.runInContext(qualitySource, sandbox);
  return { RQ: sandbox.AtlasRenderQuality, quality: sandbox.ATLAS_QUALITY };
}

test('La classe de rendu suit le renderer webgl, le pointeur et le coût mesuré', () => {
  const { RQ } = qualityEnv();
  assert.equal(RQ.classifier({ renderer: 'Google SwiftShader', vendor: 'Google Inc.' }), 'logiciel');
  assert.equal(RQ.classifier({ renderer: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device))' }), 'logiciel');
  assert.equal(RQ.classifier({ renderer: 'llvmpipe (LLVM 15.0, 256 bits)' }), 'logiciel');
  assert.equal(RQ.classifier({ renderer: 'Mesa basic render', coarse: false }), 'logiciel');
  assert.equal(RQ.classifier({ renderer: 'ANGLE (AMD Radeon)', coarse: true }), 'mobile');
  assert.equal(RQ.classifier({ renderer: 'ANGLE (AMD Radeon)', coarse: false }), 'gpu');
  assert.equal(RQ.classifier({ webgl: false }), 'logiciel');

  const gpu = RQ.paramsPour('gpu');
  const mobile = RQ.paramsPour('mobile');
  const logiciel = RQ.paramsPour('logiciel');
  assert.deepEqual(
    [gpu.antialias, gpu.reliefN, gpu.overlayStep, gpu.tileDprMax, gpu.tileMosaicMax, gpu.animation],
    [true, 1024, 2, 3, 3072, true],
  );
  assert.equal(mobile.reliefN, 768);
  assert.equal(mobile.antialias, true);
  assert.equal(mobile.tileDprMax, 2);
  assert.equal(logiciel.antialias, false);
  assert.equal(logiciel.reliefN, 512);
  assert.equal(logiciel.overlayStep, 3);
  assert.equal(logiciel.tileDprMax, 1);
  assert.equal(logiciel.tileMosaicMax, 1536);
  assert.equal(logiciel.animation, false);
  assert.ok(gpu.reliefN > mobile.reliefN && mobile.reliefN > logiciel.reliefN);
  assert.ok(gpu.tileMosaicMax > mobile.tileMosaicMax && mobile.tileMosaicMax > logiciel.tileMosaicMax);
});

test('Cinq images lentes font descendre la qualité ; un GPU rapide garde la 3D', () => {
  const { RQ } = qualityEnv();
  const gpu = RQ.creer({ renderer: 'ANGLE (NVIDIA GeForce)', coarse: false });
  assert.equal(gpu.tier, 'gpu');
  for (let i = 0; i < 20; i++) gpu.observe(8);
  assert.equal(gpu.tier, 'gpu');
  assert.equal(gpu.animation, true);
  for (let i = 0; i < RQ.IMAGES_LENTES; i++) gpu.observe(120);
  assert.equal(gpu.tier, 'mobile');
  assert.equal(gpu.animation, true);
  for (let i = 0; i < RQ.IMAGES_LENTES; i++) gpu.observe(120);
  assert.equal(gpu.tier, 'logiciel');
  assert.equal(gpu.animation, false);
  assert.equal(gpu.reliefN, 512);
  assert.equal(gpu.antialias, false);
  for (let i = 0; i < 10; i++) gpu.observe(4);
  assert.equal(gpu.tier, 'logiciel', 'la qualité ne remonte pas pendant la session');

  const mobile = RQ.creer({ renderer: 'ANGLE (ARM Mali)', coarse: true });
  assert.equal(mobile.tier, 'mobile');
  assert.equal(mobile.animation, true);
  const reduit = RQ.creer({ renderer: 'ANGLE (NVIDIA)', coarse: false, reducedMotion: true });
  assert.equal(reduit.tier, 'gpu');
  assert.equal(reduit.animation, false);
  assert.equal(reduit.antialias, true);
});

test('Sans animation continue autorisée, la cartographie ne redessine pas à vide', () => {
  const context = {
    save() {}, restore() {}, beginPath() {}, arc() {}, rect() {}, clip() {}, stroke() {}, fill() {},
    setTransform() {}, clearRect() {}, drawImage() {},
  };
  const monter = (qualite) => {
    const sandbox = vm.createContext({
      window: { ATLAS_CARTO_DATA: { indicators: [{ id: 'activity', unit: 'u' }] } },
      OffscreenCanvas: class { getContext() { return context; } },
    });
    vm.runInContext(rendererSource, sandbox);
    const w = sandbox.window;
    const rows = [{ id: 'a', kind: 'live', nature: 'real', value: 10, lat: 0, lon: 0 }];
    w.ATLAS_QUALITY = qualite;
    Object.assign(w, {
      AtlasCartographyControls: {
        mount: () => ({
          getState: () => ({ indicator: 'activity', enabled: ['flows'], motion: true, opacity: 0.8 }),
          updateSummary() {},
        }),
      },
      ATLAS_LIVE: { surfacePoints: () => rows, legend: () => ({ min: 0, max: 20, unit: 'm' }) },
      ATLAS_SET_CAMERA() {}, ATLAS_ZOOM_BY() {},
    });
    Object.assign(sandbox, {
      performance: { now: () => 100 }, lens: 'Globe', lat: 0, lon: 0, zoom: 1, W: 640, H: 400, R: 170, CX: 320, CY: 200,
      density: 1, month: 0, active: new Set(), points: [], pins: [], selected: null, dirty: false, anim: null,
      $: () => ({ style: {} }), over: { addEventListener() {} }, matchMedia: () => ({}),
      project: (a, b) => [320 + b, 200 - a, 1],
      document: {
        readyState: 'complete', hidden: false,
        createElement: () => ({ setAttribute() {} }),
        getElementById: () => ({ setAttribute() {} }),
        body: { append() {} },
        addEventListener() {},
      },
    });
    vm.runInContext(integrationSource, sandbox);
    const api = w.ATLAS_CARTOGRAPHY;
    sandbox.dirty = false;
    api.draw(context);
    sandbox.dirty = false;
    return { sandbox, api };
  };

  const coupe = monter({ animation: false, motionMs: 0, tier: 'logiciel' });
  coupe.api.tick(101);
  coupe.api.tick(500);
  assert.equal(coupe.sandbox.dirty, false);

  // Les types animés simulés (flux, itinéraires, vent, courants) ne sont plus
  // dessinés par la cartographie : même avec l’animation autorisée, aucun
  // rendu continu n’est demandé à vide.
  const anime = monter({ animation: true, motionMs: 33, tier: 'gpu' });
  anime.api.tick(101);
  assert.equal(anime.sandbox.dirty, false);
  anime.api.draw(context);
  anime.sandbox.dirty = false;
  anime.api.tick(110);
  assert.equal(anime.sandbox.dirty, false);
  anime.api.tick(140);
  assert.equal(anime.sandbox.dirty, false);
});

test('L’ombre du relief est mise en cache et ne relit pas les pixels à chaque render', () => {
  let overlayPositions = 0;
  const moduleCanvas = {
    width: 0, height: 0,
    getContext: () => ({
      getImageData() { throw new Error('lecture des pixels du relief inattendue'); },
      createImageData(w, h) { return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h }; },
      putImageData() {},
    }),
  };
  const env = {
    document: {
      readyState: 'complete', hidden: false,
      querySelector: () => null, getElementById: () => null,
      addEventListener() {},
      createElement: () => moduleCanvas,
    },
    ATLAS_QUALITY: { reliefN: 1024, overlayStep: 2, tier: 'gpu', animation: true },
    setTimeout, clearTimeout, console,
  };
  env.window = env;
  vm.runInNewContext(terrainSource, env);
  const T = env.ATLAS_TERRAIN;
  T.state.ready = true;
  T.state.grille = 4;
  T.state.pixels = new Uint8ClampedArray(16 * 4).fill(128);
  T.state.version = 1;
  T.state.view = { lon: 2.4, lonSpan: 8.093, latMin: 40.583, latMax: 52.617 };
  const target = {
    createImageData(w, h) { return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h }; },
    putImageData() {},
    save() {}, restore() {},
    drawImage() { overlayPositions += 1; },
    globalCompositeOperation: 'source-over', globalAlpha: 1,
  };
  const cam = { lat: 46.6, lon: 2.4, zoom: 28, R: 200, W: 120, H: 80, CX: 60, CY: 40, lens: 'Globe' };
  assert.equal(T.drawOverlay(target, cam), true);
  const premier = T.debug();
  assert.equal(premier.overlay.builds, 1);
  assert.equal(premier.overlay.hits, 0);
  assert.equal(premier.pas, 2);
  assert.equal(overlayPositions, 1);
  assert.equal(T.drawOverlay(target, cam), true);
  const second = T.debug();
  assert.equal(second.overlay.builds, 1);
  assert.equal(second.overlay.hits, 1);
  assert.equal(overlayPositions, 2);

  env.ATLAS_QUALITY = { reliefN: 512, overlayStep: 3, tier: 'logiciel', animation: false };
  assert.equal(T.drawOverlay(target, { ...cam, moving: true }), false, 'pendant un déplacement sans animation, l’ombre attend');
  assert.equal(T.drawOverlay(target, { ...cam, lat: 46.7 }), true);
  const troisieme = T.debug();
  assert.equal(troisieme.overlay.builds, 2);
  assert.equal(troisieme.pas, 3);
  assert.equal(T.state.pixels.length, 16 * 4, 'les pixels du relief sont réutilisés sans getImageData');
});

function tilesSetup(quality) {
  let now = 0, id = 0, redraws = 0;
  const timers = new Map(), requests = [], draws = [];
  async function advance(ms) {
    const stop = now + ms;
    await Promise.resolve();
    for (;;) {
      const next = [...timers.values()].filter(t => t.at <= stop).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      now = next.at;
      timers.delete(next.id);
      next.fn();
      await Promise.resolve();
    }
    now = stop;
  }
  class Image {
    addEventListener(event, callback) { this[event] = callback; }
    set src(url) { this.url = url; requests.push(this); }
    removeAttribute() { this.aborted = true; }
    succeed() { this.complete = true; this.naturalWidth = 256; this.load(); }
  }
  const ctx = { clearRect() { draws.length = 0; }, drawImage(img, ...coords) { draws.push({ img, coords }); } };
  const env = {
    Image, innerWidth: 680, innerHeight: 480,
    document: { createElement: () => ({ dataset: {}, getContext: () => ctx }) },
    ATLAS_REDRAW: () => { redraws++; },
    setTimeout(fn, delay) { timers.set(++id, { id, fn, at: now + delay }); return id; },
    clearTimeout: key => timers.delete(key),
  };
  if (quality) env.ATLAS_QUALITY = quality;
  vm.runInNewContext(tilesSource, env);
  return { T: env.ATLAS_TILES, advance, requests, draws, redraws: () => redraws };
}

test('Les tuiles suivent les plafonds de qualité et ne se repeignent plus quand le mouvement cesse', async () => {
  const cam = { lat: -37.81, lon: 144.96, zoom: 100, lens: 'Globe', R: 21000, W: 680, H: 480, dpr: 2 };
  const { T, advance, requests } = tilesSetup({ tileDprMax: 1, tileMosaicMax: 1536, tileScale: 1.2, tier: 'logiciel' });
  T.update(cam);
  await advance(30);
  assert.equal(T.metrics().dpr, 1);
  assert.ok(T.metrics().mosaic[0] <= 1536 && T.metrics().mosaic[1] <= 1536, 'mosaïque plafonnée');
  assert.ok(T.metrics().zoomTile >= 1);

  const normal = tilesSetup();
  normal.T.update({ ...cam, moving: true });
  await normal.advance(200);
  normal.requests.forEach(r => r.succeed());
  await normal.advance(80);
  const version = normal.T.version;
  assert.ok(version >= 1);
  normal.T.update({ ...cam, moving: false });
  await normal.advance(200);
  assert.equal(normal.T.version, version, 'aucun repaint quand seul le drapeau moving change');
  assert.equal(normal.redraws(), version);
});

test('Le front charge la qualité adaptative avant le rendu et branche ses mesures', () => {
  const html = read('../index.html');
  const boot = read('../public/atlas/boot-deferred.js');
  const app = read('../public/atlas/app.js');
  const iQuality = html.indexOf('/atlas/render-quality.js');
  assert.ok(iQuality > 0);
  assert.ok(iQuality < html.indexOf('/atlas/tile-globe.js'));
  assert.ok(iQuality < html.indexOf('/atlas/app.js'));
  assert.ok(html.includes('/atlas/tile-globe.js?v=20261217a'));
  assert.ok(html.includes('/atlas/app.js?v=20261217c'));
  assert.ok(boot.includes('/atlas/terrain-dem.js?v=20261218a'));
  assert.ok(boot.includes('/atlas/cartography-integration.js?v=20261217a'));
  assert.ok(app.includes("window.ATLAS_QUALITY?.antialias!==false"));
  assert.ok(app.includes('window.ATLAS_QUALITY?.observe?.('));
});
