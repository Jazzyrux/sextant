import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import worker from '../scripts/site-worker.mjs';
import { resolveCommunes, resetZoneFluxCaches } from '../src/layers/franceIgn/zoneFlux.js';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const jsonRes = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json' },
});

test('étape 59 — déduplication en vol des capacités et communes WFS identiques', async () => {
  const flux = await read('src/layers/franceIgn/zoneFlux.js');
  assert.match(flux, /CAPS_INFLIGHT/);
  assert.match(flux, /COMMUNES_INFLIGHT/);
  assert.match(flux, /const pending = CAPS_INFLIGHT\.get\(endpoint\)/);
  assert.match(flux, /const pending = COMMUNES_INFLIGHT\.get\(key\)/);
  resetZoneFluxCaches();
  let calls = 0;
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const fetchImpl = async (url) => {
    const u = String(url);
    calls += 1;
    await gate;
    if (u.includes('data.geopf.fr') && u.includes('GetCapabilities')) {
      return new Response('<WFS_Capabilities/>', { status: 200 });
    }
    if (u.startsWith('https://geo.api.gouv.fr/communes?lat=')) return jsonRes([{ codeDepartement: '57', codeRegion: '44' }]);
    if (u.includes('codeRegion=44')) return jsonRes([{ code: '57001', nom: 'Test', centre: { coordinates: [6.35, 49.25] }, codeDepartement: '57' }]);
    return jsonRes([]);
  };
  const args = { bbox: [5.9182, 48.5686, 7.5961, 49.504], fetchImpl, clock: () => 1_700_000_000_000, maxCommunes: 100, preferGeoApi: true };
  const [a, b] = [resolveCommunes(args), resolveCommunes(args)];
  release();
  const [ra, rb] = await Promise.all([a, b]);
  assert.equal(ra.communes.length, 1);
  assert.equal(rb.communes.length, 1);
  const geoReverses = calls; // une seule résolution réseau pour les deux appels simultanés
  assert.ok(geoReverses < 10, `résolution mutualisée (${geoReverses} appels)`);
});

test('étape 59 — chat IA : identifiant id accepté, budget resserré, simulation via binding', async (t) => {
  const workerSource = await read('scripts/site-worker.mjs');
  assert.match(workerSource, /const budgetReseau = \{ used: 2, max: 30 \}/);
  assert.match(workerSource, /'cas', 'case', 'id'/);
  const loopbackCalls = [];
  const loopback = {
    async fetch(request) {
      const url = new URL(request.url);
      loopbackCalls.push(url.pathname + url.search);
      return jsonRes({
        ok: true, cas: { id: 'ATL-00310' }, type: 'simulation', libelle: 'Test simulation',
        rendu: { mode: 'carte_choroplethe', cellules: [] }, score: { global: 0 }, blocages: [],
        tableau: { colonnes: [], lignes: [] }, sources: [],
      });
    },
  };
  const assets = {
    async fetch(request) {
      const path = new URL(request.url).pathname;
      try {
        const text = await readFile(new URL('../public/' + path.slice(1), import.meta.url), 'utf8');
        return new Response(text, { status: 200, headers: { 'Content-Type': 'application/json' } });
      } catch {
        return new Response('{}', { status: 404 });
      }
    },
  };
  let turn = 0;
  const providerCalls = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    const target = String(url);
    providerCalls.push(target);
    if (/\/chat\/completions/.test(target)) {
      turn += 1;
      const message = turn === 1
        ? { role: 'assistant', content: null, tool_calls: [{ id: 's1', type: 'function', function: { name: 'atlas_simulation', arguments: JSON.stringify({ id: 'ATL-00310' }) } }] }
        : { role: 'assistant', content: 'Simulation ATL-00310 terminée.' };
      return jsonRes({ model: 'deepseek-chat', choices: [{ message }] });
    }
    if (target.includes('/models')) return jsonRes({ data: [{ id: 'deepseek-chat' }] });
    return jsonRes({ ok: false }, 503);
  });
  const response = await worker.fetch(new Request('https://atlas.test/api/ai/chat', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'Lance la simulation ATL-00310' }], context: {}, enabledTools: ['atlas_simulation'] }),
  }), { ASSETS: assets, DEEPSEEK_API_KEY: 'test-key' }, { exports: { AtlasSiteLoopback: loopback } });
  assert.equal(response.status, 200);
  const text = await response.text();
  assert.equal(/Too many subrequests/i.test(text), false);
  assert.equal(loopbackCalls.length, 1, 'simulation isolée dans une invocation distincte via le binding de service');
  assert.match(loopbackCalls[0], /^\/api\/atlas\/simulation/);
  assert.equal(providerCalls.some((u) => u.includes('/api/atlas/simulation')), false, 'pas d’appel HTTP public');
  const toolBlock = text.split('\n\n').find((block) => block.startsWith('event: tool\n'));
  const tool = JSON.parse(toolBlock.split('\n').find((line) => line.startsWith('data:')).slice(5));
  assert.equal(tool.result.route, '/api/atlas/simulation');
});
