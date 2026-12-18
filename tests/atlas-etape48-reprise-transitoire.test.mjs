import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

import { resetZoneFluxCaches } from '../src/layers/franceIgn/zoneFlux.js';
import { resetZoneBusinessCaches } from '../src/layers/franceIgn/zoneBusiness.js';
import { zoneFluxRoute } from '../scripts/atlas-zone-flux.mjs';
import { wfsZoneRoute } from '../scripts/atlas-wfs-zone.mjs';
import { trancheZoneFluxAgregee } from '../scripts/atlas-simulation.mjs';

const jsonRes = (value, status = 200, headers = {}) => new Response(JSON.stringify(value), {
  status,
  headers: { 'Content-Type': 'application/json', ...headers },
});

function nafValues(count = 732) {
  const values = [
    { code: '99.99Z', libelle: 'Activité test' },
    { code: '88.88Z', libelle: 'Autre activité' },
    { code: '77.77Z', libelle: 'Troisième activité' },
  ];
  for (let i = values.length; i < count; i += 1) {
    values.push({ code: `X${String(i).padStart(3, '0')}`, libelle: `Activité test ${i}` });
  }
  return values.slice(0, count);
}

function entreprisesTransitoireMock() {
  let nearPointCalls = 0;
  const openapi = {
    servers: [{ url: 'https://entreprises.exemple.test' }],
    paths: {
      '/near_point': {
        get: {
          parameters: [
            { name: 'lat', in: 'query', description: 'latitude', schema: { type: 'number' } },
            { name: 'long', in: 'query', description: 'longitude', schema: { type: 'number' } },
            { name: 'radius', in: 'query', description: 'Rayon de recherche en km entre 0.001 et 50 km', schema: { type: 'number' } },
            { name: 'activite_principale', in: 'query', description: 'Code NAF ou APE', schema: { type: 'string' } },
            { name: 'limite_matching_etablissements', in: 'query', description: 'Nombre maximum entre 1 et 100', schema: { type: 'integer' } },
            { name: 'page', in: 'query', description: 'Page demandée', schema: { type: 'integer' } },
            { name: 'per_page', in: 'query', description: 'Résultats par page, limité à 25', schema: { type: 'integer' } },
          ],
        },
      },
    },
  };
  const fetchImpl = async (url) => {
    const parsed = new URL(String(url));
    if (parsed.hostname === 'www.data.gouv.fr' && parsed.pathname === '/api/1/dataservices/') {
      const q = parsed.searchParams.get('q') || '';
      if (/recherche/i.test(q)) return jsonRes({ data: [{ title: 'API Recherche d’Entreprises', base_api_url: 'https://entreprises.exemple.test' }] });
      return jsonRes({ data: [] });
    }
    if (parsed.hostname === 'www.data.gouv.fr' && parsed.pathname === '/api/1/datasets/') {
      return jsonRes({
        data: [{
          title: 'Codes NAF INSEE',
          slug: 'codes-naf-insee',
          resources: [{ format: 'json', title: 'Référentiel NAF JSON', url: 'https://ref.exemple.test/naf.json' }],
        }],
      });
    }
    if (parsed.hostname === 'ref.exemple.test' && parsed.pathname === '/naf.json') return jsonRes({ values: nafValues(732) });
    if (parsed.hostname === 'entreprises.exemple.test' && parsed.pathname === '/openapi.json') return jsonRes(openapi);
    if (parsed.hostname === 'entreprises.exemple.test' && parsed.pathname === '/near_point') {
      nearPointCalls += 1;
      return new Response('panne amont passagère', { status: 522 });
    }
    return new Response('not found', { status: 404 });
  };
  return { fetchImpl, get nearPointCalls() { return nearPointCalls; } };
}

test('étape 48 — Worker zone-flux : erreur transitoire non saturée structurée avec curseur de reprise', async () => {
  resetZoneFluxCaches();
  resetZoneBusinessCaches();
  const mock = entreprisesTransitoireMock();
  const request = new Request('https://sextant.test/api/atlas/zone-flux?layer=entreprises&bbox=1.5,44.84,1.5004,44.8404&zoom=500&slicePages=8&startPage=177');
  const response = await zoneFluxRoute(request, {}, { fetchImpl: mock.fetchImpl, clock: () => 1000 });
  assert.equal(response.status, 503);
  const body = await response.json();
  assert.equal(body.ok, false);
  assert.equal(body.code, 'SOURCE_TRANSITOIRE');
  assert.equal(body.type, 'transitoire');
  assert.equal(body.saturated, false);
  assert.equal(body.transitoire, true);
  assert.equal(body.objectsRead, 0);
  assert.equal(body.resumePage, 177);
  assert.deepEqual(body.curseur, { startPage: 177 });
  assert.equal(body.blocked.transitoire, true);
  assert.equal(body.blocked.responseStatus, 522);
  assert.equal(body.blocked.resumePage, 177);
  assert.match(body.error, /Source temporairement indisponible, reprise possible/);
  assert.match(body.error, /reprise page 177/);
  assert.ok(mock.nearPointCalls >= 1);

  resetZoneFluxCaches();
  resetZoneBusinessCaches();
  const tranche = await trancheZoneFluxAgregee({
    layer: 'entreprises', bbox: [1.5, 44.84, 1.5004, 44.8404], zoom: 500,
    startPage: 177, slicePages: 8, env: {}, options: { fetchImpl: mock.fetchImpl, clock: () => 1000 },
  });
  assert.equal(tranche.ok, false);
  assert.equal(tranche.code, 'SOURCE_TRANSITOIRE');
  assert.equal(tranche.type, 'transitoire');
  assert.equal(tranche.transitoire, true);
  assert.equal(tranche.saturated, false);
  assert.equal(tranche.resumePage, 177);
  assert.deepEqual(tranche.curseur, { startPage: 177 });
  assert.match(tranche.error, /Source temporairement indisponible/);
});

test('étape 48 — Worker wfs-zone : erreur réseau transitoire structurée avec curseur suivant', async () => {
  const request = new Request('https://sextant.test/api/atlas/wfs-zone?layer=roads&bbox=-1.4817,43.5003,0.0943,44.4876&zoom=134&startIndex=60000');
  const response = await wfsZoneRoute(request, {}, {
    fetchImpl: async () => { throw new Error('réseau coupé'); },
    clock: () => 1000,
  });
  assert.equal(response.status, 503);
  const body = await response.json();
  assert.equal(body.ok, false);
  assert.equal(body.code, 'SOURCE_TRANSITOIRE');
  assert.equal(body.type, 'transitoire');
  assert.equal(body.transitoire, true);
  assert.equal(body.saturated, false);
  assert.equal(body.objectsRead, 0);
  assert.equal(body.resumeIndex, 60000);
  assert.deepEqual(body.curseur, { startIndex: 60000 });
  assert.equal(body.blocked.transitoire, true);
  assert.equal(body.blocked.resumeIndex, 60000);
  assert.match(body.error, /Source temporairement indisponible, reprise possible/);
  assert.match(body.error, /reprise curseur 60000/);
});

function wfsSandbox(fetchImpl) {
  const sandbox = {
    window: {}, Response, URLSearchParams, Date,
    fetch: fetchImpl,
    performance: { now: () => 1 },
    setTimeout: (fn) => { fn(); return 1; },
    clearTimeout() {},
    console: { warn() {} },
  };
  vm.runInNewContext(readFileSync('public/atlas/wfs-flux.js', 'utf8'), sandbox);
  return sandbox.window.ATLAS_WFS_FLUX;
}

test('étape 48 — front WFS : erreur transitoire au milieu du curseur, reprise sans doublon', async () => {
  const feature = (i) => ({
    type: 'Feature', id: `route.${i}`,
    geometry: { type: 'LineString', coordinates: [[2.3 + i / 100, 48.85], [2.31 + i / 100, 48.86]] },
    properties: { cleabs: `route.${i}`, nom_officiel: `Route ${i}` },
  });
  let failOnce = true;
  const flux = wfsSandbox(async (url) => {
    const start = Number(new URL(String(url), 'https://atlas.local').searchParams.get('startIndex') || 0);
    if (start === 0) {
      return new Response(JSON.stringify({
        ok: true, chunked: true, geometryKind: 'line', matched: 5,
        features: [feature(0), feature(1)], pages: 1, bytes: 50, latencyMs: 5,
        done: false, nextStartIndex: 2,
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (start === 2 && failOnce) {
      failOnce = false;
      return new Response(JSON.stringify({
        ok: false, code: 'SOURCE_TRANSITOIRE', type: 'transitoire', transitoire: true,
        error: 'Source temporairement indisponible, reprise possible',
        blocked: { reason: 'GetFeature WFS en échec', responseStatus: 503, transitoire: true, retryAfterSeconds: 1, resumeIndex: 2, objectsRead: 2, matched: 5 },
        objectsRead: 2, matched: 5, resumeIndex: 2, curseur: { startIndex: 2 },
      }), { status: 503, headers: { 'Content-Type': 'application/json', 'Retry-After': '1' } });
    }
    return new Response(JSON.stringify({
      ok: true, chunked: true, geometryKind: 'line', matched: 5,
      features: [feature(2), feature(3), feature(4)], pages: 1, bytes: 60, latencyMs: 4,
      done: true, nextStartIndex: null,
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  });
  let firstError = null;
  try {
    await flux.read('lignes-france-roads', { zoom: 500 }, { filters: {} });
  } catch (error) {
    firstError = error;
  }
  assert.ok(firstError, 'la première lecture s’arrête sur l’erreur transitoire');
  assert.equal(firstError.transitoire, true);
  assert.equal(firstError.saturated, false);
  assert.equal(firstError.blocked.responseStatus, 503);
  assert.equal(firstError.blocked.transitoire, true);
  assert.equal(firstError.partial.startIndex, 2);
  assert.equal(firstError.partial.objectsRead, 2);
  const resumed = await flux.read('lignes-france-roads', { zoom: 500 }, {
    filters: {},
    startIndex: firstError.partial.startIndex,
    initialRecords: firstError.partial.records,
    initialObjectsRead: firstError.partial.objectsRead,
    initialMatched: firstError.partial.matched,
  });
  const ids = resumed.records.map((record) => record.title);
  assert.equal(resumed.count, 5);
  assert.equal(resumed.records.length, 5);
  assert.equal(new Set(ids).size, 5, 'aucun doublon après reprise');
  assert.equal(resumed.meta.objectsRead, 5);
  assert.equal(resumed.meta.matched, 5);
});

function liveSandbox(adapters) {
  const tray = { innerHTML: '', querySelectorAll: () => [] };
  const toastMessages = [];
  const timers = [];
  const document = {
    readyState: 'loading', addEventListener() {}, getElementById(id) { return id === 'liveTray' ? tray : null; },
    createElement: () => ({ width: 0, height: 0, getContext: () => ({}) }),
  };
  const window = {
    ATLAS_LIVE_CAMERA: () => ({ W: 1000, H: 800, CX: 500, CY: 400, lat: 44.84, lon: -0.5, zoom: 500, lens: 'Carte' }),
    ATLAS_REDRAW() {}, render() {},
    ...adapters,
  };
  vm.runInNewContext(readFileSync('public/atlas/live-layers.js', 'utf8'), {
    window, document,
    fetch: async () => ({ ok: false, status: 404, json: async () => null }),
    toast: (m) => toastMessages.push(m),
    performance: { now: () => 1 },
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimeout() {},
    requestAnimationFrame: () => 1,
    console: { warn() {} },
  });
  return { api: window.ATLAS_LIVE, tray, timers, toastMessages };
}

async function flushPromises(turns = 24) {
  for (let i = 0; i < turns; i += 1) await Promise.resolve();
}

test('étape 48 — live-layers : erreurs transitoires non saturées reprises seules jusqu’au bout sans doublon', async () => {
  let calls = 0;
  const resumes = [];
  let trayAfterFirst = '';
  let trayAfterSecond = '';
  const rec = (id) => ({ id, title: `Entreprise ${id}`, geometry: 'point', lat: 44.84, lon: -0.5 });
  const harness = liveSandbox({
    ATLAS_ZONE_FLUX: {
      has: (id) => id === 'fr-entreprises',
      use: () => true,
      viewKey: () => 'entreprises|key',
      read: async (id, cam, options) => {
        calls += 1;
        if (calls === 1) {
          options.onProgress?.({ kind: 'points', zoneFlux: true, records: [rec('a'), rec('b')], count: 2, objectsRead: 40, matched: 100, expected: 100, done: false, slices: 1, resumePage: 9 });
          const error = new Error('Source par zone en échec');
          error.transitoire = true;
          error.saturated = false;
          error.blocked = { responseStatus: 522, transitoire: true, retryAfterSeconds: 1, objectsRead: 40, matched: 100, resumePage: 9, reason: 'Source par zone en échec' };
          error.partial = { records: [rec('a'), rec('b')], objectsRead: 40, matched: 100, slices: 1, resumePage: 9 };
          throw error;
        }
        if (calls === 2) {
          resumes.push({ startPage: options.startPage, initial: (options.initialRecords || []).length, initialObjectsRead: options.initialObjectsRead });
          const error = new Error('Source temporairement indisponible');
          error.transitoire = true;
          error.saturated = false;
          error.blocked = { responseStatus: 503, transitoire: true, objectsRead: 70, matched: 100, resumePage: 17, reason: 'Source par zone en échec' };
          error.partial = { records: [rec('a'), rec('b'), rec('c')], objectsRead: 70, matched: 100, slices: 2, resumePage: 17 };
          throw error;
        }
        resumes.push({ startPage: options.startPage, initial: (options.initialRecords || []).length, initialObjectsRead: options.initialObjectsRead });
        const records = [rec('a'), rec('b'), rec('c'), rec('d')];
        options.onProgress?.({ kind: 'points', zoneFlux: true, records, count: 4, objectsRead: 100, matched: 100, expected: 100, done: true, slices: 3, resumePage: null, meta: { matched: 100, objectsRead: 100 } });
        return { kind: 'points', records, count: 4, meta: { matched: 100, objectsRead: 100 } };
      },
    },
  });
  await harness.api.toggle('fr-entreprises');
  trayAfterFirst = harness.tray.innerHTML;
  assert.match(trayAfterFirst, /reprise dans 1 s/);
  assert.match(trayAfterFirst, /40\s*\/\s*100 lus/);
  const entryDuring = harness.api.entry('fr-entreprises');
  assert.equal(entryDuring.status, 'chargée');
  assert.equal(entryDuring.streaming, true);
  assert.equal(entryDuring.transitoire, true);
  assert.equal(entryDuring.saturated, false);
  assert.equal(entryDuring.count, 2);
  assert.ok(harness.timers[0], 'première reprise programmée');
  assert.equal(harness.timers[0].ms, 1000);
  harness.timers[0].fn();
  await flushPromises();
  assert.equal(calls, 2);
  assert.equal(resumes[0].startPage, 9, 'reprise à la page en échec');
  assert.equal(resumes[0].initial, 2, 'objets déjà lus conservés');
  assert.equal(resumes[0].initialObjectsRead, 40);
  trayAfterSecond = harness.tray.innerHTML;
  assert.match(trayAfterSecond, /reprise dans 2 s/);
  assert.match(trayAfterSecond, /70\s*\/\s*100 lus/);
  assert.equal(harness.timers[1].ms, 2000, 'backoff exponentiel sans Retry-After');
  harness.timers[1].fn();
  await flushPromises();
  assert.equal(calls, 3);
  assert.equal(resumes[1].startPage, 17, 'deuxième reprise au curseur conservé');
  assert.equal(resumes[1].initial, 3);
  assert.equal(resumes[1].initialObjectsRead, 70);
  const entry = harness.api.entry('fr-entreprises');
  assert.equal(entry.status, 'chargée');
  assert.equal(entry.streaming, false);
  assert.equal(entry.transitoire, false);
  assert.equal(entry.saturated, false);
  assert.equal(entry.count, 4);
  assert.equal(entry.objectsRead, 100);
  assert.equal(entry.expected, 100);
  const ids = entry.records.map((record) => record.id);
  assert.deepEqual(ids, ['a', 'b', 'c', 'd']);
  assert.equal(new Set(ids).size, 4, 'aucun doublon après deux reprises');
  assert.ok(!/reprise dans/.test(harness.tray.innerHTML));
});

test('étape 48 — live-layers : plafond de tentatives respecté puis état final clair sans effacer les objets lus', async () => {
  let calls = 0;
  const rec = (id) => ({ id, title: `Entreprise ${id}`, geometry: 'point', lat: 44.84, lon: -0.5 });
  const harness = liveSandbox({
    ATLAS_ZONE_FLUX: {
      has: (id) => id === 'fr-entreprises',
      use: () => true,
      viewKey: () => 'entreprises|cap',
      read: async () => {
        calls += 1;
        const error = new Error('Source temporairement indisponible');
        error.transitoire = true;
        error.blocked = { responseStatus: 503, transitoire: true, objectsRead: 40, matched: 100, resumePage: 9, reason: 'Source par zone en échec' };
        error.partial = { records: [rec('a'), rec('b')], objectsRead: 40, matched: 100, resumePage: 9 };
        throw error;
      },
    },
  });
  await harness.api.toggle('fr-entreprises');
  for (let i = 0; i < 5; i += 1) {
    const timer = harness.timers.at(-1);
    assert.ok(timer, `reprise ${i + 1} programmée`);
    const before = harness.timers.length;
    timer.fn();
    await flushPromises();
    assert.equal(harness.timers.length, before + 1, 'une seule reprise programmée à la fois');
  }
  const last = harness.timers.at(-1);
  assert.ok(last, 'sixième reprise programmée');
  const before = harness.timers.length;
  last.fn();
  await flushPromises();
  assert.equal(harness.timers.length, before, 'aucune reprise au-delà du plafond');
  const entry = harness.api.entry('fr-entreprises');
  assert.equal(calls, 7, 'essai initial + six reprises');
  assert.equal(entry.status, 'chargée');
  assert.equal(entry.streaming, false);
  assert.equal(entry.transitoire, false);
  assert.equal(entry.count, 2, 'objets déjà lus conservés');
  assert.equal(entry.objectsRead, 40);
  assert.match(entry.error, /reprise arrêtée après 6 tentatives/);
  assert.match(harness.tray.innerHTML, /échec ·/);
});

test('étape 48 — live-layers : routes WFS reprises depuis le curseur atteint sans doublon', async () => {
  let calls = 0;
  let resume = null;
  const rec = (i) => ({ geometry: 'line', parts: [[[0, 0], [0.2, 0]]], title: `R${i}` });
  const harness = liveSandbox({
    ATLAS_WFS_FLUX: {
      has: (id) => id === 'lignes-france-roads',
      viewKey: () => 'roads|key',
      read: async (id, cam, options) => {
        calls += 1;
        if (calls === 1) {
          const records = [rec(0), rec(1)];
          options.onProgress?.({ kind: 'lines', records, count: 2, objectsRead: 2, matched: 5, expected: 5, done: false, pages: 1, chunks: 1, resumeIndex: 2 });
          const error = new Error('Source temporairement indisponible, reprise possible · objets lus 2/5');
          error.transitoire = true;
          error.saturated = false;
          error.blocked = { responseStatus: 503, transitoire: true, objectsRead: 2, matched: 5, resumeIndex: 2, curseur: { startIndex: 2 }, reason: 'GetFeature WFS en échec' };
          error.partial = { records, objectsRead: 2, matched: 5, chunks: 1, startIndex: 2, resumeIndex: 2 };
          throw error;
        }
        resume = { startIndex: options.startIndex, initial: (options.initialRecords || []).length, initialObjectsRead: options.initialObjectsRead, initialMatched: options.initialMatched };
        const records = [rec(0), rec(1), rec(2), rec(3), rec(4)];
        options.onProgress?.({ kind: 'lines', records, count: 5, objectsRead: 5, matched: 5, expected: 5, done: true, pages: 2, chunks: 2, resumeIndex: null });
        return { kind: 'lines', records, count: 5, meta: { matched: 5, objectsRead: 5, pages: 2, chunks: 2 } };
      },
    },
  });
  await harness.api.toggle('lignes-france-roads');
  assert.match(harness.tray.innerHTML, /reprise dans 1 s/);
  assert.match(harness.tray.innerHTML, /2\s*\/\s*5 lus/);
  const timer = harness.timers.find((t) => t.ms === 1000);
  assert.ok(timer, 'reprise WFS programmée');
  timer.fn();
  await flushPromises(40);
  assert.equal(calls, 2);
  assert.equal(resume.startIndex, 2, 'curseur WFS conservé');
  assert.equal(resume.initial, 2, 'objets déjà lus conservés');
  assert.equal(resume.initialObjectsRead, 2);
  assert.equal(resume.initialMatched, 5);
  const entry = harness.api.entry('lignes-france-roads');
  assert.equal(entry.status, 'chargée');
  assert.equal(entry.streaming, false);
  assert.equal(entry.transitoire, false);
  assert.equal(entry.count, 5);
  assert.equal(entry.objectsRead, 5);
  assert.equal(new Set(entry.records.map((r) => r.title)).size, 5);
});
