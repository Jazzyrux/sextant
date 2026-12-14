import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// buildings3d.js est un script classique servi au navigateur. On l'installe
// dans un contexte sans DOM : canvas et fetch ne sont créés qu'au zoom ville,
// donc les tests d'en dessous et d'activation restent hors réseau.
// Les objets rendus vivent dans un autre « realm » : on les compare après
// passage par JSON, pour ne pas dépendre de leurs prototypes.
const plat = (v) => JSON.parse(JSON.stringify(v));

function load() {
  const appels = [];
  const sandbox = {
    document: {
      createElement: () => ({ width: 0, height: 0, getContext: () => ({ setTransform() {}, clearRect() {} }) })
    },
    performance,
    console,
    devicePixelRatio: 2,
    AbortController,
    setTimeout,
    clearTimeout,
    fetch: (url) => { appels.push(url); return Promise.reject(new Error('réseau coupé dans ce test')); },
    render: () => {}
  };
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;
  vm.runInNewContext(readFileSync('public/atlas/buildings3d.js', 'utf8'), sandbox);
  return { B: sandbox.ATLAS_BUILDINGS, appels };
}

const cam = (zoom) => ({ lat: 45.76, lon: 4.835, zoom, lens: 'Globe', W: 390, H: 844, R: 179 * zoom, CX: 195, CY: 414 });

function espion() {
  let n = 0;
  const ctx = new Proxy({}, { get: () => () => { n += 1; } });
  return { ctx, compte: () => n };
}

test('l’échelle verticale vient du rayon du globe', () => {
  const { B } = load();
  assert.equal(B.pxPerMeter(111320), 1);
  // 179 × 2767 = 495 293 : un mètre fait 4,45 px, un immeuble de 20 m, 89 px.
  assert.ok(Math.abs(B.pxPerMeter(179 * 2767) - 4.4493) < 0.001);
});

test('la hauteur vient de la BD TOPO, sinon des niveaux, sinon du défaut', () => {
  const { B } = load();
  assert.deepEqual(plat(B.heightOf({ hauteur: 21.6, nombre_d_etages: 7 })), { hauteur: 21.6, hauteurSource: 'bdtopo' });
  assert.deepEqual(plat(B.heightOf({ hauteur: null, nombre_d_etages: 3 })), { hauteur: 8.4, hauteurSource: 'niveaux', niveaux: 3 });
  assert.deepEqual(plat(B.heightOf({})), { hauteur: 6, hauteurSource: 'defaut' });
});

test('l’emprise garde l’anneau extérieur en [lat, lon]', () => {
  const { B } = load();
  const rings = plat(B.ringsOf({ type: 'MultiPolygon', coordinates: [[[[2.34, 48.85, 42], [2.35, 48.85, 42], [2.35, 48.86, 42], [2.34, 48.85, 42]]]] }));
  assert.equal(rings.length, 1);
  assert.deepEqual(rings[0][0], [48.85, 2.34]);
});

test('la fenêtre demandée est plafonnée à 0,03°', () => {
  const { B } = load();
  const large = plat(B.requestWindow({ lat: 45.76, lon: 4.83, zoom: 10, lens: 'Globe', W: 390, H: 844, R: 1790, CX: 195, CY: 414 }));
  assert.ok(large.halfLat <= 0.015001 && large.halfLon <= 0.015001);
  assert.ok(large.halfLat > 0.014 && large.halfLon > 0.014);
  // Au zoom rue, la fenêtre de l'écran est plus petite que le plafond : elle est suivie.
  const serree = plat(B.requestWindow({ lat: 45.76, lon: 4.83, zoom: 20000, lens: 'Globe', W: 390, H: 844, R: 179 * 20000, CX: 195, CY: 414 }));
  assert.ok(serree.halfLat < 0.014 && serree.halfLat > 0);
});

test('rien n’est dessiné ni demandé sous le seuil de zoom', () => {
  const { B, appels } = load();
  const e = espion();
  B.draw(e.ctx, cam(300));
  assert.equal(e.compte(), 0);
  assert.equal(appels.length, 0);
  assert.equal(B.state.status, 'hors zoom');
});

test('setEnabled(false) coupe le dessin et la requête', () => {
  const { B, appels } = load();
  const e = espion();
  B.setEnabled(false);
  assert.equal(B.isEnabled(), false);
  B.draw(e.ctx, cam(5000));
  assert.equal(e.compte(), 0);
  assert.equal(appels.length, 0);
  B.setEnabled(true);
  B.draw(e.ctx, cam(5000));
  assert.equal(appels.length, 1);
  assert.match(appels[0], /typeName=BDTOPO_V3:batiment/);
  assert.match(appels[0], /bbox=45\.7/);
});
