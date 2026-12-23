import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import worker from '../scripts/site-worker.mjs';
import { resolveCommunes } from '../src/layers/franceIgn/zoneFlux.js';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const jsonRes = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json', ...headers },
});

test('étape 58 — permis 57 : geo.api.gouv.fr prioritaire, aucun appel WFS data.geopf.fr', async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    const u = String(url);
    calls.push(u);
    if (u.includes('data.geopf.fr')) {
      return jsonRes({ message: 'Unauthorized' }, 401);
    }
    if (u.startsWith('https://geo.api.gouv.fr/communes?lat=')) {
      return jsonRes([{ codeDepartement: '57', codeRegion: '44' }]);
    }
    if (u.includes('codeRegion=44')) {
      return jsonRes([
        { code: '57001', nom: 'Aboncourt', centre: { coordinates: [6.35, 49.25] }, codeDepartement: '57' },
        { code: '57999', nom: 'Hors zone', centre: { coordinates: [4.0, 45.0] }, codeDepartement: '57' },
      ]);
    }
    return jsonRes([]);
  };
  const resolved = await resolveCommunes({
    bbox: [5.9182, 48.5686, 7.5961, 49.504],
    fetchImpl,
    clock: () => 1_700_000_000_000,
    maxCommunes: 100,
    preferGeoApi: true,
  });
  assert.equal(resolved.communes.length, 1);
  assert.equal(resolved.communes[0].code, '57001');
  assert.equal(calls.some((u) => u.includes('data.geopf.fr')), false, 'le WFS 15 Mo ne doit pas être appelé');
  assert.ok(calls.some((u) => u.includes('geo.api.gouv.fr')));
  const business = await read('src/layers/franceIgn/zoneBusiness.js');
  const permisStart = business.indexOf('async function queryPermis(');
  assert.ok(permisStart > 0);
  const permisBlock = business.slice(permisStart, business.indexOf('async function queryDvf(', permisStart) > permisStart ? business.indexOf('async function queryDvf(', permisStart) : permisStart + 20000);
  assert.match(permisBlock, /const preferGeoApi = \(bbox\[2\] - bbox\[0\]\) \* \(bbox\[3\] - bbox\[1\]\) > 0\.02/);
  assert.match(permisBlock, /resolveCommunes\(\{[\s\S]*?preferGeoApi,/);
  const flux = await read('src/layers/franceIgn/zoneFlux.js');
  assert.match(flux, /const regionRows = await Promise\.all\(regions\.map/);
  assert.match(flux, /\[midX, south\], \[west, midY\], \[east, midY\]/);
  assert.match(business, /keepPageRow\(/);
  assert.match(business, /if \(!forceRefresh && rowsMatched <= chunkPageSize\) cacheSet/);
});

test('étape 58 — chat IA : simulation exécutée via le binding de service, sans appel HTTP public', async (t) => {
  const loopbackCalls = [];
  const loopback = {
    async fetch(request) {
      const url = new URL(request.url);
      loopbackCalls.push(url.pathname + url.search);
      return jsonRes({
        ok: true, cas: { id: 'ATL-00310' }, type: 'simulation', libelle: 'Test simulation',
        statut: 'ok', bbox: [4.18, 49.43, 5.27, 50.13],
        rendu: { mode: 'carte_choroplethe', cellules: [{ maille: 'A', valeur: 0 }] },
        score: { global: 0 }, blocages: [], tableau: { colonnes: [], lignes: [] }, sources: [],
      });
    },
  };
  const assets = {
    async fetch(request) {
      const path = new URL(request.url).pathname;
      try {
        const text = await readFile(new URL('../public/' + (path.startsWith('/') ? path.slice(1) : path), import.meta.url), 'utf8');
        return new Response(text, { status: 200, headers: { 'Content-Type': 'application/json' } });
      } catch {
        return new Response('{}', { status: 404, headers: { 'Content-Type': 'application/json' } });
      }
    },
  };
  let turn = 0;
  const providerCalls = [];
  t.mock.method(globalThis, 'fetch', async (url, options = {}) => {
    const target = String(url);
    providerCalls.push(target);
    if (/\/chat\/completions/.test(target)) {
      turn += 1;
      const message = turn === 1
        ? { role: 'assistant', content: null, tool_calls: [{ id: 's1', type: 'function', function: { name: 'atlas_simulation', arguments: JSON.stringify({ cas: 'ATL-00310' }) } }] }
        : { role: 'assistant', content: 'Simulation ATL-00310 terminée : score 0.' };
      return jsonRes({ model: 'deepseek-chat', choices: [{ message }] });
    }
    if (target.includes('/models')) return jsonRes({ data: [{ id: 'deepseek-chat' }] });
    return jsonRes({ ok: false, error: 'service de test indisponible' }, 503);
  });
  const response = await worker.fetch(new Request('https://atlas.test/api/ai/chat', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'Lance la simulation ATL-00310' }], context: {}, enabledTools: ['atlas_simulation'] }),
  }), { ASSETS: assets, DEEPSEEK_API_KEY: 'test-key' }, { exports: { AtlasSiteLoopback: loopback } });
  assert.equal(response.status, 200);
  const text = await response.text();
  assert.equal(/Too many subrequests/i.test(text), false);
  assert.equal(loopbackCalls.length, 1, 'simulation exécutée dans une invocation distincte via le binding de service');
  assert.match(loopbackCalls[0], /^\/api\/atlas\/simulation/);
  assert.equal(providerCalls.some((u) => u.includes('/api/atlas/simulation')), false, 'aucun appel HTTP public vers la route simulation');
  const toolBlock = text.split('\n\n').find((block) => block.startsWith('event: tool\n'));
  assert.ok(toolBlock, 'outil atlas_simulation exécuté');
  const tool = JSON.parse(toolBlock.split('\n').find((line) => line.startsWith('data:')).slice(5));
  assert.equal(tool.result.route, '/api/atlas/simulation');
  const callBlock = text.split('\n\n').find((block) => block.startsWith('event: tool_call\n'));
  const call = JSON.parse(callBlock.split('\n').find((line) => line.startsWith('data:')).slice(5));
  assert.equal(call.name, 'atlas_simulation');
  assert.equal(call.args.cas, 'ATL-00310');
});
