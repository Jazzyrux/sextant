import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const liveScript = readFileSync(new URL('../public/atlas/live-layers.js', import.meta.url), 'utf8');
const fluxScript = readFileSync(new URL('../public/atlas/wfs-flux.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

function liveScene(data, clock) {
  const cam = { W: 1000, H: 800, CX: 500, CY: 400, lat: 0, lon: 0, zoom: 1, lens: 'Carte' };
  const images = [];
  const raf = [];
  let redraws = 0;
  let renders = 0;
  const ctx = {
    drawImage(...args) { images.push(args); },
    clearRect() { throw new Error('clearRect interdit pendant le dessin incrémental'); },
    setTransform() {}, beginPath() {}, fill() {}, stroke() {}, save() {}, restore() {},
    lineTo() {}, moveTo() {}, arc() {}, fillRect() {}, closePath() {},
  };
  const document = {
    readyState: 'loading', addEventListener() {}, getElementById() { return null; },
    createElement: () => ({ width: 0, height: 0, getContext: () => ctx }),
  };
  const window = {
    ATLAS_LIVE_CAMERA: () => cam,
    ATLAS_REDRAW: () => { redraws++; },
    render: () => { renders++; },
  };
  const fetch = async (url) => {
    const payload = data[url.split('/').at(-1)];
    return { ok: Boolean(payload), status: payload ? 200 : 404, json: async () => payload };
  };
  vm.runInNewContext(liveScript, {
    window, document, fetch, performance: { now: clock },
    setTimeout: (fn) => { if (typeof fn === 'function') fn(); return 1; },
    clearTimeout() {},
    requestAnimationFrame: (fn) => { raf.push(fn); return raf.length; },
    console: { warn() {} },
  });
  return {
    api: window.ATLAS_LIVE, cam, ctx, images, raf,
    redraws: () => redraws,
    renders: () => renders,
  };
}

test('étape 37 — le dessin des routes avance par lots courts et ne redessine que la zone sale', async () => {
  let now = 0;
  const rows = Array.from({ length: 150 }, () => ({
    geometry: 'line', parts: [[[0, 0], [0.2, 0]]], properties: { nom_officiel: 'Route' },
  }));
  const { api, cam, images, ctx, raf, redraws, renders } = liveScene({ 'rivers.json': { features: rows } }, () => (now += 1.8));
  await api.toggle('rivers');
  const rendersAfterToggle = renders();
  api.draw(ctx);
  assert.ok(api.progress('rivers'), 'le travail est créé au premier dessin');
  assert.equal(api.progress('rivers').done, false, 'le grand calque est découpé en plusieurs lots');
  assert.ok(api.progress('rivers').drawn > 0 && api.progress('rivers').drawn < 150);
  assert.equal(api.wantsFrame(), true);
  assert.equal(images.length, 1, 'le premier dessin complet copie le canvas du travail');

  const series = [api.progress('rivers').drawn];
  let calls = 0;
  while (!api.progress('rivers').done && calls < 80) {
    api.drawIncremental(ctx);
    calls++;
    const p = api.progress('rivers');
    assert.ok(p.drawn >= series.at(-1), 'le compteur progressif ne recule jamais');
    series.push(p.drawn);
  }
  assert.ok(calls > 5, `plusieurs lots par frame attendus (${calls})`);
  assert.equal(api.progress('rivers').done, true);
  assert.equal(api.progress('rivers').drawn, 150);
  assert.equal(api.wantsFrame(), false);
  assert.equal(renders(), rendersAfterToggle, 'aucun render complet pendant les lots');
  assert.equal(raf.length, 1, 'un rendu final unique est programmé');

  const incrementalImages = images.slice(1);
  assert.equal(incrementalImages.length, calls);
  for (const args of incrementalImages) {
    assert.equal(args.length, 9, 'copie limitée à la zone sale');
    assert.ok(args[2] > 0 && args[3] > 0, 'largeur et hauteur sales non nulles');
    assert.ok(args[3] < cam.H, 'la hauteur copiée reste locale');
  }
  assert.ok(incrementalImages.some((args) => args[2] < cam.W / 2), 'la largeur copiée reste locale');

  raf.shift()();
  assert.equal(redraws(), 1, 'le rendu final unique rétablit l’ordre des couches');
});

test('étape 37 — le JSON WFS est lu par tranches sans perdre d’objet', async () => {
  let now = 0;
  let yields = 0;
  const features = Array.from({ length: 300 }, (_, i) => ({
    type: 'Feature',
    geometry: { type: 'LineString', coordinates: [[i * 0.001, 44], [i * 0.001 + 0.01, 44.01]] },
    properties: { cleabs: `R${i}`, nom_officiel: i === 5 ? 'Route "}{" quote' : `Route ${i}` },
  }));
  const body = JSON.stringify({
    ok: true, chunked: true, rawRelay: true, geometryKind: 'line', matched: features.length,
    features, pages: 1, bytes: 100, latencyMs: 1, done: true, nextStartIndex: null,
  });
  const fetch = async () => new Response(body, { status: 200, headers: { 'Content-Type': 'application/json' } });
  const sandbox = {
    window: {}, fetch, Response, URLSearchParams, Date,
    performance: { now: () => (now += 50) },
    setTimeout: (fn) => { yields++; fn(); return 1; },
    clearTimeout() {},
    console: { warn() {} },
  };
  vm.runInNewContext(fluxScript, sandbox);
  const snap = await sandbox.window.ATLAS_WFS_FLUX.read(
    'lignes-france-roads', { zoom: 500 }, { filters: {} },
  );
  assert.ok(yields > 0, 'la lecture rend la main entre les tranches');
  assert.equal(snap.records.length, 300);
  assert.equal(snap.count, 300);
  assert.equal(snap.meta.complete, true);
  assert.equal(snap.records[5].title, 'Route "}{" quote', 'les chaînes avec accolades sont préservées');
  assert.equal(snap.records[0].parts.length, 1);
  assert.equal(snap.records[0].vertices, 2);
  assert.deepEqual(Array.from(snap.records[0].bounds), [0, 44, 0.01, 44.01]);
});

test('étape 37 — les versions des scripts sont incrémentées pour forcer le rechargement', () => {
  assert.ok(html.includes('/atlas/live-layers.js?v=20261224i'));
  assert.ok(html.includes('/atlas/wfs-flux.js?v=20261224i'));
  assert.ok(html.includes('/atlas/app.js?v=20261217c'));
});
