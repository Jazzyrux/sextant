import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// Le module est un script classique servi au navigateur (pas d'export ESM) :
// on l'installe dans un contexte, comme tests/atlas-coordination.test.cjs.
const sandbox = {};
vm.runInNewContext(readFileSync('public/atlas/globe-gestures.js', 'utf8'), sandbox);
const { pinchScale, zoomAbout, install, wrapDelta, normalizeLon } = sandbox.AtlasGlobeGestures;

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;

/** Même projection inverse que app.js (lentille Globe), pour tester zoomAbout. */
function unproject(cam, x, y) {
  const qx = (x - cam.CX) / cam.R;
  const qy = (cam.CY - y) / cam.R;
  const r2 = qx * qx + qy * qy;
  if (r2 > 1) return null;
  const sl = Math.sin(cam.lat * RAD);
  const cl = Math.cos(cam.lat * RAD);
  const z = Math.sqrt(Math.max(0, 1 - r2));
  const la = Math.asin(Math.max(-1, Math.min(1, qy * cl + z * sl)));
  const lo = cam.lon * RAD + Math.atan2(qx, z * cl - qy * sl);
  return { lat: la * DEG, lon: normalise(lo * DEG) };
}

function normalise(lon) {
  return ((((lon + 180) % 360) + 360) % 360) - 180;
}

function camera(overrides = {}) {
  const zoom = overrides.zoom ?? 6;
  const baseR = 179.4;
  return {
    lat: 48.85, lon: 2.35, lens: 'Globe', W: 390, H: 844,
    CX: 195, CY: 413.56, baseR, zoom, R: baseR * zoom, ...overrides,
  };
}

test('pinchScale rend le rapport des distances, jamais zéro', () => {
  assert.equal(pinchScale(100, 200), 2);
  assert.equal(pinchScale(100, 50), 0.5);
  assert.equal(pinchScale(0, 50), 1);
  assert.equal(pinchScale(100, Number.NaN), 1);
});

test('zoomAbout garde le point touché sous le doigt', () => {
  const cam = camera();
  const x = 250;
  const y = 380;
  const before = unproject(cam, x, y);
  const next = zoomAbout(cam, x, y, cam.zoom * 4, { unproject });
  assert.ok(Math.abs(next.zoom - cam.zoom * 4) < 1e-9);
  const after = unproject({ ...cam, ...next, R: cam.baseR * next.zoom }, x, y);
  assert.ok(Math.abs(after.lat - before.lat) < 0.02, `lat ${after.lat} vs ${before.lat}`);
  assert.ok(Math.abs(wrapDelta(before.lon, after.lon)) < 0.02, `lon ${after.lon} vs ${before.lon}`);
});

test('zoomAbout respecte les bornes et le fond du globe', () => {
  const cam = camera();
  const capped = zoomAbout(cam, 195, 413, 1e9, { unproject, max: 20000 });
  assert.equal(capped.zoom, 20000);
  const floor = zoomAbout(cam, 195, 413, 0.0001, { unproject, min: 0.65 });
  assert.equal(floor.zoom, 0.65);
  // Hors du globe (coin de l'écran au zoom 1) : le zoom reste centré.
  const far = camera({ zoom: 1, R: 179.4 });
  assert.equal(unproject(far, 4, 4), null);
  const offGlobe = zoomAbout(far, 4, 4, far.zoom * 2, { unproject });
  assert.equal(offGlobe.lat, far.lat);
  assert.equal(offGlobe.lon, far.lon);
  assert.equal(offGlobe.zoom, far.zoom * 2);
});

function fakeSurface() {
  const listeners = new Map();
  return {
    addEventListener(type, handler) { listeners.set(type, handler); },
    removeEventListener(type) { listeners.delete(type); },
    fire(type, event) { listeners.get(type)?.(event); },
    listeners,
  };
}

function event(touches, changed = []) {
  return {
    touches: touches.map(([x, y]) => ({ clientX: x, clientY: y })),
    changedTouches: changed,
    preventDefault() { this.prevented = true; },
  };
}

test('un doigt déplace le globe de un pixel de doigt par pixel', () => {
  const cam = camera();
  let state = { lat: cam.lat, lon: cam.lon, zoom: cam.zoom };
  const surface = fakeSurface();
  const gestures = install({
    surface,
    camera: () => ({ ...cam, ...state, R: cam.baseR * state.zoom }),
    unproject,
    set: (next) => { state = { ...state, ...next }; },
  });
  surface.fire('touchstart', event([[195, 400]]));
  surface.fire('touchmove', event([[245, 400]]));
  const radius = cam.baseR * cam.zoom;
  assert.ok(Math.abs(wrapDelta(cam.lon, state.lon) + (50 / radius) * DEG) < 1e-9);
  assert.equal(gestures.stats.pan, 1);
  assert.equal(gestures.stats.touchmove, 1);
});

test('deux doigts pincent : le zoom monte et le geste est compté', () => {
  const cam = camera();
  let state = { lat: cam.lat, lon: cam.lon, zoom: cam.zoom };
  const surface = fakeSurface();
  const gestures = install({
    surface,
    camera: () => ({ ...cam, ...state, R: cam.baseR * state.zoom }),
    unproject,
    set: (next) => { state = { ...state, ...next }; },
  });
  surface.fire('touchstart', event([[170, 420], [220, 420]]));
  surface.fire('touchmove', event([[120, 420], [270, 420]]));
  assert.ok(state.zoom > cam.zoom * 2.9, `zoom ${state.zoom}`);
  assert.equal(gestures.stats.pinch, 1);
  // Le pincement se resserre : on redescend.
  surface.fire('touchmove', event([[190, 420], [200, 420]]));
  assert.ok(state.zoom < cam.zoom);
});

test('un pincement ne finit pas en tap', () => {
  const cam = camera();
  let state = { lat: cam.lat, lon: cam.lon, zoom: cam.zoom };
  const taps = [];
  const surface = fakeSurface();
  const gestures = install({
    surface,
    camera: () => ({ ...cam, ...state, R: cam.baseR * state.zoom }),
    unproject,
    set: (next) => { state = { ...state, ...next }; },
    onTap: () => taps.push('tap'),
  });
  surface.fire('touchstart', event([[170, 420], [220, 420]]));
  surface.fire('touchmove', event([[120, 420], [270, 420]]));
  // Le navigateur lève les doigts un par un.
  surface.fire('touchend', event([[270, 420]]));
  surface.fire('touchend', event([]));
  assert.deepEqual(taps, []);
  assert.equal(gestures.stats.tap, 0);
  assert.equal(gestures.stats.pinch, 1);
});

test('double tap zoome autour du point touché', () => {
  const cam = camera();
  let state = { lat: cam.lat, lon: cam.lon, zoom: cam.zoom };
  const taps = [];
  const surface = fakeSurface();
  const gestures = install({
    surface,
    camera: () => ({ ...cam, ...state, R: cam.baseR * state.zoom }),
    unproject,
    set: (next) => { state = { ...state, ...next }; },
    onTap: (x, y) => taps.push(['tap', x, y]),
    onDoubleTap: (x, y) => taps.push(['double', x, y]),
  });
  surface.fire('touchstart', event([[240, 380]]));
  surface.fire('touchend', event([]));
  surface.fire('touchstart', event([[240, 380]]));
  surface.fire('touchend', event([]));
  assert.equal(gestures.stats.doubleTap, 1);
  assert.equal(taps.at(-1)[0], 'double');
  assert.ok(Math.abs(state.zoom - cam.zoom * 2.2) < 1e-9);
});

test('un outil actif garde la main : aucun geste consommé', () => {
  const cam = camera();
  let active = true;
  const surface = fakeSurface();
  const gestures = install({
    surface,
    camera: () => cam,
    unproject,
    set: () => { throw new Error('doit rester inactif'); },
    enabled: () => !active,
  });
  const start = event([[195, 400]]);
  surface.fire('touchstart', start);
  assert.equal(start.prevented, undefined);
  assert.equal(gestures.stats.ignored, 1);
  active = false;
  surface.fire('touchstart', event([[195, 400]]));
  assert.equal(gestures.stats.touchstart, 1);
});
