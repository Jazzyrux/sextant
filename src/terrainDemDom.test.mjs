import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// terrain-dem.js est un script classique du navigateur. On l'installe avec un
// canvas minimal et un fetch espion : aucune requête ne part sur le réseau.
function load() {
  const urls = [];
  const imageData = (w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h });
  const ctx2d = {
    drawImage() {},
    getImageData: (x, y, w, h) => imageData(w, h),
    createImageData: (w, h) => imageData(w, h),
    putImageData() {},
    save() {},
    restore() {},
  };
  const makeCanvas = () => ({ width: 0, height: 0, getContext: () => ctx2d });
  const sandbox = {
    document: {
      readyState: 'complete',
      createElement: () => makeCanvas(),
      querySelector: () => null,
      getElementById: () => null,
    },
    fetch: (url) => {
      urls.push(String(url));
      return Promise.resolve({ status: 200, ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)) });
    },
    createImageBitmap: () => Promise.resolve({ width: 256, height: 256 }),
    AbortController,
    Blob,
    setTimeout,
    clearTimeout,
    console: { info() {}, warn() {}, error() {} },
    render: () => {},
  };
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;
  vm.runInNewContext(readFileSync('public/atlas/terrain-dem.js', 'utf8'), sandbox);
  return { T: sandbox.ATLAS_TERRAIN, urls };
}

test('le relief d’un DOM lit ses tuiles z11 sans borne métropolitaine', async () => {
  const { T, urls } = load();
  const cam = { lat: -20.882, lon: 55.451, zoom: 9000, lens: 'Globe', W: 1024, H: 659, R: 283 * 9000, CX: 512, CY: 329 };
  T.update(cam);
  await new Promise((r) => setTimeout(r, 650));
  const d = T.debug();
  assert.equal(d.niveau, 11);
  assert.ok(d.chargees >= 1, `aucune tuile chargée (${JSON.stringify(d)})`);
  assert.ok(Math.abs(d.fenetre.lon - 55.451) < 0.001, `fenêtre déplacée : ${d.fenetre.lon}`);
  assert.ok(urls.some((u) => /\/t11_1339_1145\.png$/.test(u)), `tuile La Réunion absente : ${urls.join(', ')}`);
  assert.ok(!urls.some((u) => /\/t11_101\d_/.test(u)), `tuile métropolitaine demandée : ${urls.join(', ')}`);
});
