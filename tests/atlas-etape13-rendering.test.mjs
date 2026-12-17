import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const liveSource = readFileSync(new URL('../public/atlas/live-layers.js', import.meta.url), 'utf8');
const zoneSource = readFileSync(new URL('../public/atlas/zone-flux.js', import.meta.url), 'utf8');

function scene(payloads, { zoom = 300 } = {}) {
  const cam = { W: 1000, H: 800, CX: 500, CY: 400, lat: 0, lon: 0, zoom, lens: 'Carte' };
  const calls = [];
  let currentFill = '';
  let currentStroke = '';
  const ctx = {
    drawImage() {},
    setTransform() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    fill() { calls.push({ op: 'fill', color: currentFill }); },
    stroke() { calls.push({ op: 'stroke', color: currentStroke }); },
    arc(x, y, r) { calls.push({ op: 'arc', x, y, r }); },
    fillRect(x, y, w, h) { calls.push({ op: 'rect', x, y, w, h, color: currentFill }); },
    strokeRect() {},
    clearRect() {},
    save() {},
    restore() {},
    get fillStyle() { return currentFill; },
    set fillStyle(v) { currentFill = v; },
    get strokeStyle() { return currentStroke; },
    set strokeStyle(v) { currentStroke = v; },
    lineWidth: 1,
    lineJoin: 'round',
    globalAlpha: 1,
  };
  const tray = { innerHTML: '', querySelectorAll() { return []; } };
  const document = {
    readyState: 'loading',
    addEventListener() {},
    getElementById(id) { return id === 'liveTray' ? tray : null; },
    querySelector() { return null; },
    createElement() { return { getContext: () => ctx }; },
  };
  const fetch = async (url) => {
    const u = new URL(String(url), 'https://atlas.test');
    if (u.pathname === '/api/atlas/zone-flux') {
      const key = u.searchParams.get('layer');
      const payload = payloads[key];
      if (payload) return { ok: true, status: 200, json: async () => payload };
    }
    return { ok: false, status: 404, json: async () => null };
  };
  const window = { ATLAS_LIVE_CAMERA: () => cam };
  const sandbox = {
    window, document, fetch, performance: { now: () => 100 }, setTimeout: () => 1,
    console: { warn() {} }, Intl, URL, Date, Math, Number, String, Array, Object, Map, Set, Promise, RegExp,
  };
  vm.runInNewContext(zoneSource, sandbox);
  vm.runInNewContext(liveSource, sandbox);
  const api = window.ATLAS_LIVE;
  return { api, cam, calls, ctx, tray, window };
}

function zonePayload(features, geometryKind = 'point', extra = {}) {
  return {
    ok: true,
    geometryKind,
    features,
    objects: features.length,
    source: { name: 'Source test', endpoint: 'https://source.exemple.test', license: 'Licence Ouverte 2.0' },
    pages: 1,
    bytes: 120,
    latencyMs: 5,
    fetchedAt: '2026-12-16T10:00:00.000Z',
    ...extra,
  };
}

const point = (lat, lon, properties = {}, extra = {}) => ({
  id: `p:${lat}:${lon}`, title: 'Point', geometry: 'point', lat, lon, properties, ...extra,
});

test('étape 13 — rendu : entreprises en points orange, permis en points roses, population en cercles proportionnels à la population', async () => {
  // Population : 2 cercles dont les rayons sont proportionnels à la racine de la population (aire ~ population).
  const pop = scene({
    population: zonePayload([
      point(0, 0, { population: 500, nom: 'Petite commune' }),
      point(0, 0.03, { population: 8000, nom: 'Grande commune' }),
    ]),
  });
  await pop.api.toggle('fr-population-communes');
  pop.api.draw(pop.ctx);
  const arcs = pop.calls.filter((c) => c.op === 'arc');
  assert.equal(arcs.length, 2, 'un cercle par commune');
  const radii = arcs.map((a) => a.r).sort((a, b) => a - b);
  assert.ok(Math.abs(radii[0] - 4) < 0.2, `petit rayon proportionnel : ${radii[0]}`);
  assert.ok(Math.abs(radii[1] - 16) < 0.2, `grand rayon proportionnel : ${radii[1]}`);
  assert.ok(Math.abs((radii[1] / radii[0]) - 4) < 0.05, 'rapport des rayons = racine du rapport de population (≈4)');
  const popFills = pop.calls.filter((c) => c.op === 'fill');
  assert.ok(popFills.length >= 2);
  assert.equal(popFills[0].color, 'rgba(180,196,255,.9)', 'couleur population de la couche');
  const popLegend = pop.api.legend();
  assert.equal(popLegend.title.includes('cercles proportionnels'), true);
  assert.equal(popLegend.unit, 'habitants');
  assert.equal(popLegend.color, 'rgba(180,196,255,.9)');
  assert.equal(popLegend.type, 'proportional-circles');
  assert.equal(popLegend.min, 500);
  assert.equal(popLegend.max, 8000);
  assert.equal(popLegend.scale, true);
  assert.equal(pop.api.style('fr-population-communes').marker, 'proportional-circle');
  assert.ok(pop.api.surfacePoints().every((p) => p.unit === 'habitants'));
  assert.equal(pop.api.surfacePoints().map((p) => p.value).sort((a, b) => a - b).join(','), '500,8000');
  const popHit = pop.api.pick(arcs[0].x, arcs[0].y, 6);
  assert.ok(popHit, 'un cercle de population est sélectionnable');
  assert.equal(popHit.layerId, 'fr-population-communes');

  const ent = scene({
    entreprises: zonePayload([
      point(0, 0, { tranche_effectif: '11' }, { kind: 'etablissement' }),
      point(0, 0.02, { tranche_effectif: '03' }, { kind: 'etablissement' }),
    ]),
  });
  await ent.api.toggle('fr-entreprises');
  ent.api.draw(ent.ctx);
  const entArcs = ent.calls.filter((c) => c.op === 'arc');
  assert.equal(entArcs.length, 2, 'entreprises dessinées en points ronds');
  assert.ok(entArcs.every((a) => Math.abs(a.r - 3.2) < 0.01), 'rayon uniforme entreprises');
  const entFills = ent.calls.filter((c) => c.op === 'fill');
  assert.ok(entFills.every((f) => f.color === 'rgba(255,186,107,.9)'), 'couleur entreprises');
  const entLegend = ent.api.legend();
  assert.equal(entLegend.color, 'rgba(255,186,107,.9)');
  assert.equal(entLegend.type, 'points-circle');
  assert.equal(entLegend.unit, 'établissements');
  assert.equal(entLegend.scale, false);

  const per = scene({
    permis: zonePayload([
      point(0, 0, { methode_localisation: 'ban' }, { kind: 'permit' }),
      point(0, 0.02, { methode_localisation: 'geocode' }, { kind: 'permit' }),
    ], 'point', {
      localization: {
        total: 3, localized: 2, nonLocalized: 1, placed: 2, outsideBbox: 1, rate: 0.6667,
        byMethod: { source: 0, ban: 1, cadastre: 0, geocode: 1 },
        placedByMethod: { source: 0, ban: 1, cadastre: 0, geocode: 1 },
        banIndex: { available: true, records: 4, matched: 1 },
      },
    }),
  });
  await per.api.toggle('fr-permis-construire');
  per.api.draw(per.ctx);
  const perRects = per.calls.filter((c) => c.op === 'rect');
  assert.equal(perRects.length, 2, 'permis dessinés en points carrés');
  assert.ok(perRects.every((r) => Math.abs(r.w - 4.4) < 0.01 && Math.abs(r.h - 4.4) < 0.01));
  assert.ok(perRects.every((r) => r.color === 'rgba(242,143,183,.9)'), 'couleur permis');
  const perLegend = per.api.legend();
  assert.equal(perLegend.color, 'rgba(242,143,183,.9)');
  assert.equal(perLegend.type, 'points-square');
  assert.equal(perLegend.unit, 'autorisations');
  assert.equal(perLegend.scale, false);
  assert.match(perLegend.note, /localisation 2\/3/);
  assert.match(perLegend.note, /BAN=1/);
  assert.match(perLegend.status, /2\/3 localisés/);

  const colors = new Set([popLegend.color, entLegend.color, perLegend.color]);
  assert.equal(colors.size, 3, 'trois couleurs distinctes');
  const titles = [popLegend.title, entLegend.title, perLegend.title];
  assert.equal(new Set(titles).size, 3, 'trois libellés de légende distincts');
  assert.ok(pop.tray.innerHTML.includes('rgba(180,196,255,.9)'), 'pastille de la liste : couleur population');
  assert.ok(ent.tray.innerHTML.includes('rgba(255,186,107,.9)'), 'pastille de la liste : couleur entreprises');
  assert.ok(per.tray.innerHTML.includes('rgba(242,143,183,.9)'), 'pastille de la liste : couleur permis');
});

test('étape 13 — rendu mixed : les points et les polygones sont dessinés et indexés ensemble', async () => {
  const mixed = scene({
    georisques: zonePayload([
      point(0, 0, { nom: 'Cavité' }, { geometry: 'point', title: 'Cavité' }),
      { id: 'zone:1', title: 'Zone inondable', geometry: 'polygon', parts: [[[-0.5, -0.5], [-0.4, -0.5], [-0.4, -0.4], [-0.5, -0.5]]], properties: { nom: 'Zone' } },
    ], 'mixed'),
  });
  await mixed.api.toggle('fr-georisques-risks');
  mixed.api.draw(mixed.ctx);
  assert.ok(mixed.calls.some((c) => c.op === 'rect'), 'point du rendu mixed dessiné');
  assert.ok(mixed.calls.some((c) => c.op === 'fill' || c.op === 'stroke'), 'polygone du rendu mixed dessiné');
  const hit = mixed.api.pick(500, 400, 10);
  assert.ok(hit, 'le point mixed est sélectionnable');
  assert.equal(hit.geometry, 'point');
  assert.equal(hit.name, 'Cavité');
});

test('étape 13 — légendes : le système de légendes lit la couleur de la couche et masque l’échelle des points', () => {
  const controls = readFileSync(new URL('../public/atlas/cartography-controls.js', import.meta.url), 'utf8');
  const results = readFileSync(new URL('../public/atlas/zone-results.js', import.meta.url), 'utf8');
  assert.ok(controls.includes('live.color'), 'controls utilise la couleur de la légende live');
  assert.ok(controls.includes("live.scale === false"), 'controls masque la plage quand échelle=false');
  assert.ok(results.includes('meta.localization'), 'panneau : ligne de localisation dans la preuve');
  assert.ok(results.includes('meta.matrixMethod'), 'panneau : méthode de matrice et plafond');
  assert.ok(results.includes('meta.melodi'), 'panneau : régulation Melodi');
  assert.ok(results.includes('methode_localisation'), 'panneau : colonne méthode de localisation prioritaire');
});
