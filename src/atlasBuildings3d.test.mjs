import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// buildings3d.js est un script classique servi au navigateur. On l'installe
// dans un contexte sans DOM : canvas et fetch ne sont créés qu'au zoom quartier,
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
    TextDecoder,
    setTimeout,
    clearTimeout,
    fetch: (url) => { appels.push(String(url)); return Promise.reject(new Error('réseau coupé dans ce test')); },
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
  assert.ok(Math.abs(B.pxPerMeter(6371000) - 1) < 1e-9);
  // 179 × 2767 = 495 293 : un mètre fait 0,0777 px de rayon, soit 4,45 px avec l'exagération ×2 du dessin.
  assert.ok(Math.abs(B.pxPerMeter(179 * 2767) - 0.077743) < 0.001);
  assert.equal(B.stats().verticalExaggeration, 2);
});

test('la hauteur vient de la BD TOPO, sinon des niveaux, sinon du défaut', () => {
  const { B } = load();
  assert.deepEqual(plat(B.heightOf({ hauteur: 21.6, nombre_d_etages: 7 })), { hauteur: 21.6, hauteurSource: 'bdtopo' });
  assert.deepEqual(plat(B.heightOf({ hauteur: null, nombre_d_etages: 3 })), { hauteur: 8.4, hauteurSource: 'niveaux', niveaux: 3 });
  assert.deepEqual(plat(B.heightOf({})), { hauteur: 6, hauteurSource: 'defaut' });
  const fiche = B.fiche({});
  assert.equal(fiche.hauteurDefaut, 6);
  assert.match(fiche.texte, /hauteur par défaut/);
});

test('l’emprise garde l’anneau extérieur en [lat, lon]', () => {
  const { B } = load();
  const rings = plat(B.ringsOf({ type: 'MultiPolygon', coordinates: [[[[2.34, 48.85, 42], [2.35, 48.85, 42], [2.35, 48.86, 42], [2.34, 48.85, 42]]]] }));
  assert.equal(rings.length, 1);
  assert.deepEqual(rings[0][0], [48.85, 2.34]);
});

test('la fenêtre suit la caméra sans plafond silencieux', () => {
  const { B } = load();
  const large = plat(B.requestWindow({ lat: 45.76, lon: 4.83, zoom: 10, lens: 'Globe', W: 390, H: 844, R: 1790, CX: 195, CY: 414 }));
  assert.ok(large.halfLon > 6 && large.halfLat > 5);
  const serree = plat(B.requestWindow({ lat: 45.76, lon: 4.83, zoom: 20000, lens: 'Globe', W: 390, H: 844, R: 179 * 20000, CX: 195, CY: 414 }));
  assert.ok(serree.halfLat < 0.008 && serree.halfLat > 0);
});

test('rien n’est dessiné ni demandé sous le seuil de zoom', () => {
  const { B, appels } = load();
  const e = espion();
  B.draw(e.ctx, cam(300));
  assert.equal(e.compte(), 0);
  assert.equal(appels.length, 0);
  assert.equal(B.state.status, 'hors zoom');
});

test('setEnabled(false) coupe le dessin et la requête, puis la tuile TMS reprend', () => {
  const { B, appels } = load();
  const e = espion();
  B.setEnabled(false);
  assert.equal(B.isEnabled(), false);
  B.draw(e.ctx, cam(5000));
  assert.equal(e.compte(), 0);
  assert.equal(appels.length, 0);
  B.setEnabled(true);
  B.draw(e.ctx, cam(5000));
  assert.ok(appels.length >= 1);
  // Depuis l'étape 38, l'activation lance d'abord les départements et le
  // manifeste TMS ; la tuile arrive ensuite.
  assert.ok(appels.includes('https://geo.api.gouv.fr/departements?fields=nom,code,codeRegion'));
  const tuiles = appels.filter((u) => /^https:\/\/data\.geopf\.fr\/tms\/1\.0\.0\/BDTOPO\/15\/\d+\/\d+\.pbf$/.test(u));
  assert.ok(tuiles.length >= 1, 'au moins une tuile TMS demandée');
  // Mercator : la tuile de Lyon tombe bien sur y≈11688 au z15.
  assert.ok(appels.some((u) => /\/15\/1682\d\/1168\d\.pbf$/.test(u)));
  assert.equal(B.state.lod, 'loin');
});

function varint(n) {
  const out = [];
  let v = BigInt(n);
  do { let b = Number(v & 0x7fn); v >>= 7n; if (v) b |= 0x80; out.push(b); } while (v);
  return out;
}
function champ(num, wire, bytes) { return [...varint((num << 3) | wire), ...bytes]; }
function octets(txt) { return [...Buffer.from(txt, 'utf8')]; }
function message(num, bytes) { return champ(num, 2, [...varint(bytes.length), ...bytes]); }
function chaine(num, txt) { return message(num, octets(txt)); }
function double(num, value) {
  const b = Buffer.alloc(8); b.writeDoubleLE(value, 0);
  return champ(num, 1, [...b]);
}
function mvtBatiment(hauteur) {
  const tags = [...varint(0), ...varint(0), ...varint(1), ...varint(1)];
  const geom = [9, 0, 0, 26, ...varint(200), 0, 0, ...varint(200), ...varint(199), 0, 0, ...varint(199), 15];
  const feature = [
    ...champ(1, 0, varint(1)),
    ...champ(2, 2, [...varint(tags.length), ...tags]),
    ...champ(3, 0, varint(3)),
    ...champ(4, 2, [geom.length, ...geom])
  ];
  const layer = [
    ...chaine(1, 'batiment'),
    ...message(2, feature),
    ...chaine(3, 'cleabs'),
    ...chaine(3, 'hauteur'),
    ...message(4, chaine(1, 'BAT-TEST')),
    ...message(4, double(3, hauteur)),
    ...champ(5, 0, varint(4096))
  ];
  return new Uint8Array(message(3, layer));
}

test('decodeTile lit une tuile MVT BD TOPO (hauteur, emprise, département)', () => {
  const { B } = load();
  const d = B.decodeTile(mvtBatiment(12.5), 15, 16824, 11688);
  assert.equal(d.buildings.length, 1);
  assert.equal(d.buildings[0].hauteur, 12.5);
  assert.equal(d.buildings[0].hauteurSource, 'bdtopo');
  assert.equal(d.buildings[0].cleabs, 'BAT-TEST');
  assert.ok(d.buildings[0].rings[0].length >= 4);
  assert.ok(d.buildings[0].bbox[0] > 45.7 && d.buildings[0].bbox[2] < 45.9);
  assert.ok(d.buildings[0].bbox[1] > 4.7 && d.buildings[0].bbox[3] < 5.0);
  assert.equal(d.sources.hauteur, 1);
});
