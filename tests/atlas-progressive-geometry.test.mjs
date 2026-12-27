import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';

import { deliveriesGeometry, deliveriesResolved, geometryPoints } from '../services/pipeline/deliveries.mjs';

const progressiveSource = fs.readFileSync('public/atlas/progressive-geometry.js', 'utf8');
const registrySource = fs.readFileSync('public/atlas/map-registry.js', 'utf8');

function ringAround(lon, lat, radius, count) {
  const ring = [];
  for (let i = 0; i < count; i += 1) {
    const angle = (i / count) * Math.PI * 2;
    ring.push([Number((lon + Math.cos(angle) * radius).toFixed(6)), Number((lat + Math.sin(angle) * radius).toFixed(6))]);
  }
  ring.push(ring[0]);
  return ring;
}

function sample(dir, id, label, type, geometry, writtenAt) {
  const item = {
    schema: 'atlas-delivery/1',
    id,
    theme: 'habitants',
    zone: {
      country: label === 'Piemonte' || label === 'Lombardia' ? 'IT' : 'FR',
      type,
      label,
      geometry,
      contourSource: { dataset: type === 'region' ? 'ISTAT' : 'Etalab', level: type === 'region' ? 'non généralisé' : '100m', points: geometryPoints(geometry) },
    },
    value: 1_000_000,
    unit: 'habitants',
    measuredAt: writtenAt,
    writtenAt,
    source: { name: 'Idle City', dataset: 'Test' },
    bureau: { id: 'analyses', label: 'Bureau des analyses' },
    agent: { id: 'hubu', name: 'Hubu' },
    task: { id: 4, titre: 'Produire les données.' },
  };
  fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify(item));
  return item;
}

async function flush(rounds = 8) {
  for (let i = 0; i < rounds; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
}

function loadProgressive({ view, camera }) {
  const calls = [];
  const external = [];
  const window = {
    fetch: async (url) => {
      calls.push(String(url));
      const parsed = new URL(String(url), 'http://local');
      const zones = parsed.searchParams.getAll('zone');
      return { ok: true, status: 200, json: async () => deliveriesGeometry(view, { zones }) };
    },
    ATLAS_LIVE_CAMERA: () => ({ ...camera }),
    ATLAS_LIVE: {
      setExternal(id, points, options = {}) {
        external.push({ id, points, lines: options.lines || [], lineMeta: options.lineMeta || [] });
        return points.length + (options.lines || []).length;
      },
    },
    render() {},
  };
  const sandbox = { window, console, Intl, URL, setTimeout, clearTimeout, innerWidth: 1200, innerHeight: 800 };
  vm.runInNewContext(progressiveSource, sandbox, { filename: 'progressive-geometry.js' });
  return { api: window.ATLAS_PROGRESSIVE_GEOMETRY, calls, external, window, camera };
}

test('géométrie progressive : région visible à l’arrivée, entier sans troncature, détail au zoom', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'progressive-'));
  try {
    const piemonte = { type: 'MultiPolygon', coordinates: [[ringAround(7.5, 45.0, 0.5, 1205)]] };
    const lombardia = { type: 'Polygon', coordinates: [ringAround(9.5, 45.5, 0.5, 700)] };
    const cantal = { type: 'MultiPolygon', coordinates: [[ringAround(2.7, 45.0, 0.4, 300)]] };
    sample(dir, 'piemonte', 'Piemonte', 'region', piemonte, '2026-12-27T01:00:00.000Z');
    sample(dir, 'lombardia', 'Lombardia', 'region', lombardia, '2026-12-27T01:00:00.000Z');
    sample(dir, 'cantal', 'Cantal', 'departement', cantal, '2026-12-27T01:00:00.000Z');
    const view = await deliveriesResolved({ dirs: [dir], geocoder: async () => [], cacheFile: null, delayMs: 0 });
    const layer = view.layer;
    assert.equal(layer.features.length, 3);
    assert.equal(JSON.stringify(layer).includes('"coordinates"'), false);
    assert.deepEqual(layer.features.map((f) => f.zoneType).sort(), ['departement', 'region', 'region']);

    const camera = { lat: 45, lon: 7, zoom: 1, lens: 'Globe', CX: 600, CY: 392, W: 1200, H: 800 };
    const { api, calls, external } = loadProgressive({ view, camera });
    const layerDesc = { id: 'deliveries', label: 'Livraisons de données', source: 'Idle City', license: 'IODL' };
    assert.equal(api.open(layerDesc, layer), true);
    await flush();

    // À l'arrivée : les deux régions visibles, groupées en une requête ; pas le département.
    assert.equal(calls.length, 1);
    assert.match(calls[0], /\/api\/pipeline\/deliveries\/geometry\?zone=(Piemonte&zone=Lombardia|Lombardia&zone=Piemonte)/);
    let last = external.at(-1);
    assert.equal(last.points.length, 3, 'les points des livraisons sont posés');
    assert.equal(last.lines.length, 2);
    const piemonteLine = last.lines.find((line) => line.length === geometryPoints(piemonte));
    const lombardiaLine = last.lines.find((line) => line.length === geometryPoints(lombardia));
    assert.ok(piemonteLine, 'Piemonte tracé avec tous ses points');
    assert.ok(lombardiaLine, 'Lombardia tracée avec tous ses points');
    assert.deepEqual(piemonteLine, piemonte.coordinates[0][0], 'point pour point identique au fichier');
    const piemonteMeta = last.lineMeta.find((meta) => meta.zone === 'Piemonte');
    assert.equal(piemonteMeta.Points, geometryPoints(piemonte));
    assert.match(piemonteMeta.Contour, /géométrie livrée — ISTAT/);
    let status = api.status('deliveries');
    assert.match(status, /2 \/ 3 zones chargées/);
    assert.match(status, /en cours de chargement/);
    const totalPoints = geometryPoints(piemonte) + geometryPoints(lombardia) + geometryPoints(cantal);
    assert.match(status, new RegExp(`${new Intl.NumberFormat('fr-FR').format(totalPoints)} points au total`));
    assert.equal(api.zones('deliveries').find((zone) => zone.zone === 'Cantal').loaded, false);

    // Zoom sur le Cantal : le détail de la zone se charge, entier.
    Object.assign(camera, { lat: 45, lon: 2.7, zoom: 12 });
    api.onCamera();
    await flush();
    assert.equal(calls.length, 2);
    assert.match(calls[1], /zone=Cantal/);
    last = external.at(-1);
    assert.equal(last.lines.length, 3);
    const cantalLine = last.lines.find((line) => line.length === geometryPoints(cantal));
    assert.ok(cantalLine, 'Cantal tracé avec tous ses points');
    assert.deepEqual(cantalLine, cantal.coordinates[0][0]);
    status = api.status('deliveries');
    assert.match(status, /3 \/ 3 zones chargées/);
    assert.equal(status.includes('en cours de chargement'), false);
    assert.match(status, /points au total/);

    api.hide('deliveries');
    assert.equal(api.status('deliveries'), '');
    assert.equal(api.isOn('deliveries'), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('géométrie progressive : ouvrir la fiche d’une zone charge son détail sans attendre le zoom', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'progressive-'));
  try {
    const piemonte = { type: 'MultiPolygon', coordinates: [[ringAround(7.5, 45.0, 0.5, 205)]] };
    const cantal = { type: 'MultiPolygon', coordinates: [[ringAround(2.7, 45.0, 0.4, 120)]] };
    sample(dir, 'piemonte', 'Piemonte', 'region', piemonte, '2026-12-27T01:00:00.000Z');
    sample(dir, 'cantal', 'Cantal', 'departement', cantal, '2026-12-27T01:00:00.000Z');
    const view = await deliveriesResolved({ dirs: [dir], geocoder: async () => [], cacheFile: null, delayMs: 0 });
    const camera = { lat: 45, lon: 7, zoom: 1, lens: 'Globe', CX: 600, CY: 392, W: 1200, H: 800 };
    const { api, calls, external } = loadProgressive({ view, camera });
    api.open({ id: 'deliveries', label: 'Livraisons de données' }, view.layer);
    await flush();
    assert.equal(calls.length, 1, 'seule la région est chargée à l’arrivée');
    assert.equal(api.ensure('deliveries', 'cantal'), true, 'la fiche d’une livraison retrouve sa zone par identifiant');
    await flush();
    assert.equal(calls.length, 2);
    const last = external.at(-1);
    assert.ok(last.lines.some((line) => line.length === geometryPoints(cantal)), 'détail demandé chargé en entier');
    assert.equal(api.zones('deliveries').every((zone) => zone.loaded), true);
    assert.match(api.status('deliveries'), /2 \/ 2 zones chargées/);
    api.hide('deliveries');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('registre : une couche distante légère passe par la géométrie progressive et la fiche dit le total', async () => {
  const opened = [];
  const hidden = [];
  const shown = new Set();
  const panels = [];
  const window = {
    fetch: async (url) => {
      if (String(url).includes('/catalog')) return { ok: true, json: async () => ({ layers: [] }) };
      if (String(url).includes('/data/layers/index.json')) return { ok: false, json: async () => ({}) };
      return {
        ok: true,
        json: async () => ({ points: [{ lat: 45, lon: 7 }], features: [{ id: 'piemonte', zone: 'Piemonte', geometryUrl: '/api/pipeline/deliveries/geometry?zone=Piemonte', geometryPoints: 22364 }] }),
      };
    },
    ATLAS_LIVE: { enabledIds: () => [], setExternal: () => 0, toggle: async () => {} },
    ATLAS_LIVE_WORLD: { layers: [], getState: () => ({ enabled: [], layers: {} }) },
    ATLAS_LIVE_SOURCES: { entries: () => [], isOn: () => false, toggle: () => {} },
    ATLAS_PROGRESSIVE_GEOMETRY: {
      open(layer, payload) { opened.push({ id: layer.id, features: payload.features.length }); return true; },
      hide(id) { hidden.push(id); },
      status(id) { return shown.has(id) ? '1 / 2 zones chargées · 22 364 points au total · en cours de chargement' : ''; },
    },
    panel: (key, title, content) => {
      const el = { key, title, html: content, querySelector: (selector) => (selector === '.body' ? el : null) };
      panels.push(el);
      return el;
    },
    render() {},
    ATLAS_REDRAW() {},
  };
  window.window = window;
  const registryData = {
    layers: [{
      id: 'deliveries', label: 'Livraisons de données', unit: 'mesures', count: 3, points: 3, records: 0,
      url: '/api/pipeline/deliveries/layer?id=deliveries', source: 'Idle City',
      contour: 'Piemonte : géométrie livrée — ISTAT (non généralisé) : MultiPolygon, 22364 points',
    }],
  };
  const fetchImpl = window.fetch;
  window.fetch = async (url, options) => {
    if (String(url) === '/data/layers/index.json') return { ok: true, json: async () => ({ layers: [] }) };
    if (String(url).includes('/deliveries/catalog')) return { ok: true, json: async () => registryData };
    return fetchImpl(url, options);
  };
  const document = {
    readyState: 'complete',
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
  };
  const sandbox = {
    window, document, console, setTimeout, clearTimeout, fetch: window.fetch,
    Event: class { constructor(type) { this.type = type; } },
  };
  vm.runInNewContext(registrySource, sandbox, { filename: 'map-registry.js' });
  const registry = window.ATLAS_MAP_REGISTRY;
  await registry.load();
  const entry = registry.get('layer:deliveries');
  assert.equal(entry.geometryLabel, 'Points');
  const toggled = await registry.toggle('layer:deliveries');
  assert.equal(toggled.onMap, true);
  assert.deepEqual(opened, [{ id: 'deliveries', features: 1 }]);
  shown.add('deliveries');
  registry.card('layer:deliveries');
  const html = panels.at(-1).html;
  assert.ok(html.includes('<span>Chargement</span>'), 'la fiche porte la ligne Chargement');
  assert.match(html, /22 364 points au total/);
  assert.match(html, /en cours de chargement/);
  const off = await registry.toggle('layer:deliveries');
  assert.equal(off.onMap, false);
  assert.deepEqual(hidden, ['deliveries']);
});
