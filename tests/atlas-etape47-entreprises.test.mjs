import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

import { requestText, resetZoneFluxCaches } from '../src/layers/franceIgn/zoneFlux.js';
import { resetZoneBusinessCaches } from '../src/layers/franceIgn/zoneBusiness.js';
import { zoneFluxRoute } from '../scripts/atlas-zone-flux.mjs';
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

function entreprisesSaturatedMock() {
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
      return new Response('trop de requêtes', { status: 429, headers: { 'Retry-After': '9' } });
    }
    return new Response('not found', { status: 404 });
  };
  return { fetchImpl, get nearPointCalls() { return nearPointCalls; } };
}

test('étape 47 — requête amont : Retry-After long non bloquant, backoff court respecté', async () => {
  let calls = 0;
  const longWait = await requestText(
    'https://entreprises.exemple.test/near_point?page=1',
    async () => {
      calls += 1;
      return new Response('rate', { status: 429, headers: { 'Retry-After': '9' } });
    },
    () => 1000,
    { retry: 3, retryBaseMs: 0 },
  );
  assert.equal(calls, 1, 'un Retry-After de 9 s rend la main tout de suite');
  assert.equal(longWait.ok, false);
  assert.equal(longWait.status, 429);
  assert.equal(longWait.saturated, true);
  assert.equal(longWait.retryAfterSeconds, 9);

  let transientCalls = 0;
  const recovered = await requestText(
    'https://entreprises.exemple.test/near_point?page=2',
    async () => {
      transientCalls += 1;
      if (transientCalls === 1) return new Response('rate', { status: 429 });
      return new Response('{"results":[]}', { status: 200 });
    },
    () => 1000,
    { retry: 2, retryBaseMs: 0 },
  );
  assert.equal(transientCalls, 2, 'tentative après backoff court');
  assert.equal(recovered.ok, true);
  assert.equal(recovered.attempts, 2);
});

test('étape 47 — entreprises saturées : la route renvoie un état clair avec Retry-After et objets lus', async () => {
  resetZoneFluxCaches();
  resetZoneBusinessCaches();
  const mock = entreprisesSaturatedMock();
  const request = new Request('https://sextant.test/api/atlas/zone-flux?layer=entreprises&bbox=1.5,44.84,1.5004,44.8404&zoom=500&slicePages=4&startPage=1');
  const response = await zoneFluxRoute(request, {}, { fetchImpl: mock.fetchImpl, clock: () => 1000 });
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('Retry-After'), '9');
  const body = await response.json();
  assert.equal(body.ok, false);
  assert.equal(body.saturated, true);
  assert.equal(body.retryAfterSeconds, 9);
  assert.equal(body.objectsRead, 0);
  assert.match(body.error, /Source saturée, réessai dans 9 s/);
  assert.match(body.error, /objets déjà lus 0/);
  assert.equal(body.blocked.saturated, true);
  assert.equal(body.blocked.retryAfterSeconds, 9);
  assert.equal(body.layer, 'entreprises');
  assert.equal(mock.nearPointCalls, 1, 'Retry-After long respecté sans rafale');

  resetZoneFluxCaches();
  resetZoneBusinessCaches();
  const tranche = await trancheZoneFluxAgregee({
    layer: 'entreprises', bbox: [1.5, 44.84, 1.5004, 44.8404], zoom: 500,
    startPage: 1, slicePages: 4, env: {}, options: { fetchImpl: mock.fetchImpl, clock: () => 1000 },
  });
  assert.equal(tranche.ok, false);
  assert.equal(tranche.saturated, true);
  assert.equal(tranche.code, 'SOURCE_SATUREE');
  assert.equal(tranche.retryAfterSeconds, 9);
  assert.equal(tranche.objectsRead, 0);
  assert.match(tranche.error, /Source saturée, réessai dans 9 s/);
});

function zoneFluxSandbox(handler) {
  const sandbox = {
    window: {}, URLSearchParams,
    fetch: async (url, init) => handler(String(url), init),
    Date, Math, Number, Array, Object, Error, String, RegExp, JSON, Promise, console,
    setTimeout: (fn) => { fn(); return 1; },
    clearTimeout() {},
  };
  sandbox.window = sandbox;
  vm.runInNewContext(readFileSync('public/atlas/zone-flux.js', 'utf8'), sandbox);
  return sandbox.ATLAS_ZONE_FLUX;
}

test('étape 47 — front entreprises : curseur slicePages/startPage, progression lus/attendus et réessai après saturation', async () => {
  const urls = [];
  let pageOneCalls = 0;
  const point = (id, lat = 44.84, lon = -0.5) => ({ id, title: `Entreprise ${id}`, geometry: 'point', lat, lon });
  const fetchMock = async (url) => {
    urls.push(url);
    const parsed = new URL(url, 'https://atlas.local');
    const startPage = Number(parsed.searchParams.get('startPage'));
    assert.equal(parsed.searchParams.get('slicePages'), '8');
    if (startPage === 1) {
      pageOneCalls += 1;
      if (pageOneCalls === 1) {
        return { ok: false, status: 503, json: async () => ({
          ok: false, saturated: true, retryAfterSeconds: 1, objectsRead: 0,
          error: 'Source saturée, réessai dans 1 s · objets déjà lus 0',
          blocked: { saturated: true, retryAfterSeconds: 1, objectsRead: 0, matched: null },
        }) };
      }
      return { ok: true, status: 200, json: async () => ({
        ok: true, geometryKind: 'point', features: [point('a'), point('b')],
        objects: 2, objectsRead: 4, matched: 10, pages: 4, bytes: 100, latencyMs: 10,
        chunked: true, startPage: 1, nextPage: 9, done: false,
        fetchedAt: '2026-12-18T10:00:00.000Z', source: { name: 'API Recherche d’Entreprises' },
      }) };
    }
    if (startPage === 9) {
      return { ok: true, status: 200, json: async () => ({
        ok: true, geometryKind: 'point', features: [point('c'), point('d'), point('e')],
        objects: 3, objectsRead: 6, matched: 10, pages: 2, bytes: 80, latencyMs: 8,
        chunked: true, startPage: 9, nextPage: null, done: true,
        fetchedAt: '2026-12-18T10:00:00.000Z', source: { name: 'API Recherche d’Entreprises' },
      }) };
    }
    throw new Error(`page inattendue ${startPage}`);
  };
  const flux = zoneFluxSandbox(fetchMock);
  assert.equal(flux.use('fr-entreprises', { zoom: 134 }), true, 'le cadrage départemental du chat (zoom 134) utilise le flux par zone');
  const sandbox = flux;
  const cam = { lat: 44.84, lon: -0.5, zoom: 500, lens: 'Carte', CX: 500, CY: 400, W: 1000, H: 800 };
  const progress = [];
  const snapshot = await sandbox.read('fr-entreprises', cam, {
    bbox: [-0.8, 44.5, -0.2, 45.1],
    onProgress: (p) => progress.push({ ...p, count: p.count }),
  });
  assert.equal(urls.length, 3, 'échec saturé puis nouvelle tentative de la même page, puis page 9');
  assert.match(urls[0], /layer=entreprises/);
  assert.match(urls[0], /slicePages=8/);
  assert.match(urls[0], /startPage=1/);
  assert.match(urls[1], /startPage=1/);
  assert.match(urls[2], /startPage=9/);
  assert.ok(progress.some((p) => p.saturated && /source saturée, réessai dans 1 s/.test(p.message || '')), 'état saturé affiché pendant le réessai');
  const stream = progress.find((p) => p.done === false && p.slices === 1);
  assert.ok(stream, 'progression intermédiaire publiée');
  assert.equal(stream.count, 2);
  assert.equal(stream.objectsRead, 4);
  assert.equal(stream.expected, 10);
  assert.equal(progress.at(-1).done, true);
  assert.equal(progress.at(-1).objectsRead, 10);
  assert.equal(snapshot.records.length, 5);
  assert.equal(snapshot.count, 5);
  assert.equal(snapshot.meta.matched, 10);
  assert.equal(snapshot.meta.objectsRead, 10);
  assert.equal(snapshot.meta.slices, 2);
  assert.equal(snapshot.meta.complete, true);
});

function wfsSandbox(payloadFor) {
  const sandbox = {
    window: {}, Response, URLSearchParams, Date,
    fetch: async (url) => new Response(JSON.stringify(payloadFor(new URL(String(url), 'https://atlas.local'))), { status: 200, headers: { 'Content-Type': 'application/json' } }),
    performance: { now: () => 1 },
    setTimeout: (fn) => { fn(); return 1; },
    clearTimeout() {},
    console: { warn() {} },
  };
  vm.runInNewContext(readFileSync('public/atlas/wfs-flux.js', 'utf8'), sandbox);
  return sandbox.window.ATLAS_WFS_FLUX;
}

test('étape 47 — routes : progression lus/attendus à chaque tranche et total à la fin', async () => {
  const feature = (i) => ({
    type: 'Feature', id: `route.${i}`,
    geometry: { type: 'LineString', coordinates: [[2.3 + i / 100, 48.85], [2.31 + i / 100, 48.86]] },
    properties: { cleabs: `route.${i}`, nom_officiel: `Route ${i}` },
  });
  const flux = wfsSandbox((url) => {
    const start = Number(url.searchParams.get('startIndex') || 0);
    if (start === 0) return {
      ok: true, chunked: true, geometryKind: 'line', matched: 5,
      features: [feature(0), feature(1)], pages: 1, bytes: 50, latencyMs: 5,
      done: false, nextStartIndex: 2,
    };
    return {
      ok: true, chunked: true, geometryKind: 'line', matched: 5,
      features: [feature(2), feature(3), feature(4)], pages: 1, bytes: 60, latencyMs: 4,
      done: true, nextStartIndex: null,
    };
  });
  const progress = [];
  const snapshot = await flux.read('lignes-france-roads', { zoom: 500 }, { filters: {}, onProgress: (p) => progress.push({ ...p, count: p.count }) });
  assert.ok(progress.length >= 3, 'progression initiale + une par tranche');
  assert.equal(progress[0].objectsRead, 0);
  const first = progress.find((p) => p.objectsRead === 2);
  assert.equal(first.matched, 5);
  assert.equal(first.done, false);
  const last = progress.at(-1);
  assert.equal(last.done, true);
  assert.equal(last.objectsRead, 5);
  assert.equal(last.matched, 5);
  assert.equal(snapshot.count, 5);
  assert.equal(snapshot.records.length, 5);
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

test('étape 47 — live-layers : compteur X / Y lus pendant le flux et total à la fin', async () => {
  let seenDuring = '';
  let seenInitial = '';
  const records = Array.from({ length: 5 }, (_, i) => ({ geometry: 'line', parts: [[[0, 0], [0.2, 0]]], title: `R${i}` }));
  const harness = liveSandbox({
    ATLAS_WFS_FLUX: {
      has: (id) => id === 'lignes-france-roads',
      viewKey: () => 'roads|key',
      read: async (id, cam, options) => {
        options.onProgress?.({ kind: 'lines', records: [], count: 0, objectsRead: 0, matched: null, expected: null, done: false, pages: 0, chunks: 0 });
        seenInitial = harness.tray.innerHTML;
        options.onProgress?.({ kind: 'lines', records, count: 5, objectsRead: 30000, matched: 440703, expected: 440703, done: false, pages: 2, chunks: 2 });
        seenDuring = harness.tray.innerHTML;
        options.onProgress?.({ kind: 'lines', records, count: 440703, objectsRead: 440703, matched: 440703, expected: 440703, done: true, pages: 15, chunks: 15 });
        return { kind: 'lines', records, count: 440703, meta: { matched: 440703, objectsRead: 440703, pages: 15 } };
      },
    },
  });
  await harness.api.toggle('lignes-france-roads');
  assert.match(seenInitial, /chargement… 0 lus/);
  assert.match(seenDuring, /30\s000\s\/\s440\s703 lus/);
  const finalTray = harness.tray.innerHTML;
  assert.ok(!/\/\s440/.test(finalTray), 'le compteur final montre le total sans fraction');
  assert.match(finalTray, /440\s703/);
  const entry = harness.api.entry('lignes-france-roads');
  assert.equal(entry.count, 440703);
  assert.equal(entry.streaming, false);
});

test('étape 47 — live-layers : source entreprises saturée affichée puis réessai automatique au curseur', async () => {
  let calls = 0;
  let resume = null;
  let seenSaturated = '';
  const rec = (id) => ({ id, title: `Entreprise ${id}`, geometry: 'point', lat: 44.84, lon: -0.5 });
  const harness = liveSandbox({
    ATLAS_ZONE_FLUX: {
      has: (id) => id === 'fr-entreprises',
      use: () => true,
      viewKey: () => 'entreprises|key',
      read: async (id, cam, options) => {
        calls += 1;
        if (calls === 1) {
          options.onProgress?.({ kind: 'points', zoneFlux: true, records: [rec('a')], count: 1, objectsRead: 25, matched: 100, expected: 100, done: false, resumePage: 9 });
          const error = new Error('Source saturée, réessai dans 1 s · objets déjà lus 25/100');
          error.saturated = true;
          error.blocked = { saturated: true, retryAfterSeconds: 1, objectsRead: 25, matched: 100, resumePage: 9, reason: 'Source saturée, réessai dans 1 s' };
          error.partial = { records: [rec('a')], objectsRead: 25, matched: 100, resumePage: 9 };
          throw error;
        }
        resume = { startPage: options.startPage, initial: (options.initialRecords || []).length, initialObjectsRead: options.initialObjectsRead };
        const records = [rec('a'), rec('b'), rec('c'), rec('d')];
        options.onProgress?.({ kind: 'points', zoneFlux: true, records, count: 4, objectsRead: 100, matched: 100, expected: 100, done: true, meta: { matched: 100, objectsRead: 100 } });
        return { kind: 'points', records, count: 4, meta: { matched: 100, objectsRead: 100 } };
      },
    },
  });
  await harness.api.toggle('fr-entreprises');
  seenSaturated = harness.tray.innerHTML;
  assert.match(seenSaturated, /source saturée, réessai dans 1 s/);
  assert.match(seenSaturated, /25 lus/);
  const retry = harness.timers.find((t) => t.ms === 1000);
  assert.ok(retry, 'réessai programmé dans 1 s');
  retry.fn();
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
  assert.equal(calls, 2, 'le front a relancé la lecture automatiquement');
  assert.equal(resume.startPage, 9, 'reprise à la page en échec');
  assert.equal(resume.initial, 1, 'objets déjà lus conservés');
  assert.equal(resume.initialObjectsRead, 25);
  const entry = harness.api.entry('fr-entreprises');
  assert.equal(entry.status, 'chargée');
  assert.equal(entry.saturated, false);
  assert.equal(entry.streaming, false);
  assert.equal(entry.count, 4);
});

test('étape 47 — aucune promesse module-level partagée entre requêtes Worker pour ADS-B et Nominatim', () => {
  const worker = readFileSync('scripts/site-worker.mjs', 'utf8');
  assert.equal(worker.includes('adsbInflight'), false, 'adsbInflight supprimé');
  const geocodage = readFileSync('src/layers/atlas/geocodageMonde.js', 'utf8');
  assert.equal(geocodage.includes('nominatimChaine'), false, 'nominatimChaine supprimé');
  assert.ok(geocodage.includes('nominatimProchainCreneau'), 'créneaux réservés sans chaîne de promesses');
  const live = readFileSync('public/atlas/live-layers.js', 'utf8');
  assert.ok(live.includes('lus'), 'compteur lus / attendus dans le tray');
  assert.ok(live.includes('scheduleFluxRetry'), 'réessai automatique du front après saturation');
});
