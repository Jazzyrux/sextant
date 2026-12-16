import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

function loadOrder() {
  const sandbox = { console };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(readFileSync('public/atlas/selection-order.js', 'utf8'), sandbox);
  return sandbox.ATLAS_SELECTION_ORDER;
}

test('un bâtiment 3D gagne contre point, ligne, polygone et pays', () => {
  const order = loadOrder();
  const chosen = order.choose([
    { type: 'borders', area: 1e12, distance: 0, name: 'France' },
    { type: 'zones', area: 10, distance: 0, name: 'zone locale' },
    { type: 'line', distance: 0, name: 'route' },
    { type: 'point', distance: 2, name: 'point' },
    { kind: 'building', distance: 9, area: 0, name: 'bâtiment' },
  ]);
  assert.equal(chosen.name, 'bâtiment');
});

test('point et ligne gagnent contre tout polygone, même plus proche', () => {
  const order = loadOrder();
  const line = order.choose([
    { type: 'borders', area: 1e12, distance: 0, name: 'pays' },
    { type: 'zones', area: 1, distance: 0, name: 'petit polygone' },
    { type: 'line', distance: 5, name: 'ligne' },
  ]);
  assert.equal(line.name, 'ligne');
  const point = order.choose([
    { type: 'zones', area: 1, distance: 0, name: 'petit polygone' },
    { type: 'point', distance: 7, name: 'point 2D' },
  ]);
  assert.equal(point.name, 'point 2D');
});

test('parmi les polygones, la plus petite emprise gagne ; le pays perd toujours', () => {
  const order = loadOrder();
  const chosen = order.choose([
    { type: 'borders', area: 1e15, distance: 0, name: 'France' },
    { type: 'zones', area: 8000, distance: 0, name: 'grande zone' },
    { type: 'zones', area: 120, distance: 2, name: 'parcelle' },
  ]);
  assert.equal(chosen.name, 'parcelle');
  assert.equal(order.compare({ type: 'zones', area: 10 }, { type: 'borders', area: 0 }), -1);
});

test('l’ordre de sélection de app.js reste bâtiment > live > point 2D > cartographie', () => {
  const src = readFileSync('public/atlas/app.js', 'utf8');
  const start = src.indexOf('function selectAtlasObject');
  assert.ok(start >= 0);
  const body = src.slice(start, src.indexOf('function getPoint', start));
  const building = body.indexOf('ATLAS_BUILDINGS.selectAt');
  const live = body.indexOf('ATLAS_LIVE?.pick');
  const point2d = body.indexOf('if(point){');
  const carto = body.indexOf('ATLAS_CARTOGRAPHY?.selectAt(x,y,false)');
  assert.ok(building >= 0 && live > building, 'bâtiment avant couches live');
  assert.ok(point2d > live && carto > point2d, 'point 2D avant polygone cartographique');
  assert.match(body.slice(0, building), /ATLAS_CARTOGRAPHY\?\.selectAt\(x,y,true\)/);
});

test('à l’échelle locale, un contour de pays ne masque pas le point cliqué', () => {
  const src = readFileSync('public/atlas/cartography-integration.js', 'utf8');
  const start = src.indexOf('function selectAt');
  assert.ok(start >= 0);
  const body = src.slice(start, src.indexOf('function showFeature', start));
  assert.match(body, /typeOf\(hit\)==='borders'\s*&&\s*zoom\s*>\s*40/);
});
