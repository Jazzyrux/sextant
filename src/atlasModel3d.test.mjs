import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// model3d.js est un script classique servi au navigateur. On l'installe dans un
// contexte sans DOM : il ne dessine rien tant qu'aucune maquette n'est chargée,
// et `fetch` est simulé pour le glTF minimal.
function gltfMinimal() {
  // Un seul triangle, trois sommets en 32 bits flottants.
  const positions = new Float32Array([0, 0, 0, 10, 0, 0, 0, 10, 0]);
  const base64 = Buffer.from(positions.buffer).toString('base64');
  return JSON.stringify({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, translation: [0, 0, 0] }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, mode: 4 }] }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }],
    buffers: [{ byteLength: 36, uri: `data:application/octet-stream;base64,${base64}` }]
  });
}

function install({ fichierExiste = true } = {}) {
  const appels = [];
  const sandbox = {
    console,
    setTimeout: () => 0,
    clearTimeout: () => {},
    TextDecoder,
    TextEncoder,
    URL,
    fetch: async (url) => {
      appels.push(String(url));
      if (!fichierExiste) return { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) };
      return { ok: true, status: 200, arrayBuffer: async () => new TextEncoder().encode(gltfMinimal()).buffer };
    }
  };
  sandbox.window = sandbox;
  sandbox.innerWidth = 390;
  sandbox.innerHeight = 844;
  sandbox.ATLAS_LIVE_CAMERA = () => ({ lat: 48.8586, lon: 2.347, zoom: 900, lens: 'Globe', CX: 195, CY: 414, W: 390, H: 844 });
  vm.runInNewContext(readFileSync('public/atlas/model3d.js', 'utf8'), sandbox);
  return { api: sandbox.ATLAS_MODEL3D, appels };
}

/** Faux contexte 2D : on compte les triangles remplis. */
function fauxCtx() {
  const trace = { remplis: 0, chemins: 0 };
  return {
    trace,
    save() {}, restore() {}, beginPath() { trace.chemins++; }, moveTo() {}, lineTo() {},
    closePath() {}, fill() { trace.remplis++; }, set fillStyle(v) { this._f = v; }, get fillStyle() { return this._f; }
  };
}

test('sans maquette, rien ne se dessine', () => {
  const { api } = install();
  assert.equal(api.list().length, 0);
  const ctx = fauxCtx();
  assert.equal(api.draw(ctx, api.state.sun && undefined), 0);
  assert.equal(ctx.trace.remplis, 0);
});

test('place() enregistre un emplacement sans inventer de géométrie', () => {
  const { api } = install();
  api.place({ id: 'rivoli', lat: 48.8656, lon: 2.335, altitude: 0, scale: 1, rotationDeg: 30 });
  const [m] = api.list();
  assert.equal(m.id, 'rivoli');
  assert.equal(m.statut, 'vide');
  assert.equal(m.triangles, 0);
  assert.equal(m.rotationDeg, 30);
  const ctx = fauxCtx();
  assert.equal(api.draw(ctx), 0);
  assert.equal(ctx.trace.remplis, 0);
});

test('load() lit un glTF et dessine ses triangles', async () => {
  const { api, appels } = install();
  const m = await api.load('https://exemple.test/maquette.gltf', { id: 'rivoli', lat: 48.8656, lon: 2.335, scale: 1 });
  assert.equal(appels.length, 1);
  assert.equal(m.status, 'chargé');
  assert.equal(m.triangles, 1);
  const ctx = fauxCtx();
  const dessines = api.draw(ctx);
  assert.equal(dessines, 1);
  assert.equal(ctx.trace.remplis, 1);
  // La fiche dit l'emplacement, l'échelle et le statut, sans valeur inventée.
  const [fiche] = api.list();
  assert.equal(fiche.lat, 48.8656);
  assert.equal(fiche.scale, 1);
  assert.equal(fiche.statut, 'chargé');
});

test('un fichier absent laisse la maquette en échec et ne dessine rien', async () => {
  const { api } = install({ fichierExiste: false });
  const m = await api.load('https://exemple.test/absent.gltf', { id: 'absent' });
  assert.equal(m.status, 'échec');
  assert.match(String(m.error), /404/);
  const ctx = fauxCtx();
  assert.equal(api.draw(ctx), 0);
  assert.equal(ctx.trace.remplis, 0);
});

test('clear() retire la maquette', async () => {
  const { api } = install();
  await api.load('https://exemple.test/maquette.gltf', { id: 'rivoli' });
  assert.equal(api.list().length, 1);
  assert.equal(api.clear('rivoli'), true);
  assert.equal(api.list().length, 0);
  assert.equal(api.draw(fauxCtx()), 0);
});

test('une seule direction de soleil, explicite', () => {
  const { api } = install();
  assert.equal(api.sun.azimuthDeg, 215);
  assert.equal(api.sun.hauteurDeg, 38);
});
