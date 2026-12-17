import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import worker from '../scripts/site-worker.mjs';
import { zonesRoute } from '../scripts/atlas-zones.mjs';
import { verifyAtlasCases } from '../scripts/verify-atlas-cases.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = path.join(ROOT, 'public');

function makeEnv() {
  return {
    ASSETS: {
      async fetch(request) {
        const url = new URL(request.url);
        if (url.origin !== 'https://atlas.local') return new Response('origine refusée', { status: 404 });
        const rel = decodeURIComponent(url.pathname).replace(/^\/+/, '');
        const file = path.resolve(PUBLIC_DIR, rel);
        if (!file.startsWith(PUBLIC_DIR + path.sep)) return new Response('chemin refusé', { status: 400 });
        try {
          const text = await readFile(file, 'utf8');
          return new Response(text, { status: 200, headers: { 'Content-Type': 'application/json' } });
        } catch {
          // Le site publié a un repli SPA : un asset absent rend index.html en 200.
          return new Response('<!doctype html><html><body>repli SPA</body></html>', { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
        }
      },
    },
  };
}

async function startServer(env) {
  const server = createServer(async (req, res) => {
    try {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers)) {
        if (Array.isArray(value)) for (const item of value) headers.append(key, item);
        else if (value != null) headers.set(key, value);
      }
      const method = req.method || 'GET';
      const request = new Request(`http://127.0.0.1${req.url || '/'}`, {
        method,
        headers,
        body: ['GET', 'HEAD'].includes(method) ? undefined : Buffer.concat(chunks),
      });
      const response = await worker.fetch(request, env);
      const outHeaders = {};
      response.headers.forEach((value, key) => { outHeaders[key] = value; });
      res.writeHead(response.status, outHeaders);
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: String(error?.message || error) }));
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  return { server, base: `http://127.0.0.1:${address.port}` };
}

async function closeServer(server) {
  await new Promise((resolve) => server.close(resolve));
}

async function post(base, route, body, extraHeaders = {}) {
  const response = await fetch(base + route, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...extraHeaders },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

function expectedCounts(points, origin, limits) {
  const counts = [0, 0, 0, 0, 0];
  const rad = Math.PI / 180;
  const cos = Math.cos(origin.lat * rad);
  for (const point of points) {
    const lat = Number(point.lat);
    const lon = Number(point.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) { counts[4] += 1; continue; }
    const h = Math.sin((lat - origin.lat) * rad / 2) ** 2
      + cos * Math.cos(lat * rad) * Math.sin((lon - origin.lon) * rad / 2) ** 2;
    const km = 12742 * Math.asin(Math.sqrt(Math.min(1, h)));
    counts[km <= limits[0] ? 0 : km <= limits[1] ? 1 : km <= limits[2] ? 2 : 3] += 1;
  }
  return counts;
}

const postDirect = (route, body) => new Request(`https://atlas.test${route}`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

test('étape 17 · HTTP réel : plans, shards, market et collab servent des calculs réels sans 503', async (t) => {
  const env = makeEnv();
  const { server, base } = await startServer(env);
  t.after(() => closeServer(server));

  const missionId = randomUUID();
  const mission = {
    id: missionId, owner: 'public', title: 'Mission étape 17', budget: 1000, pax: 2,
    start: '2098-05-07T01:00:00Z', end: '2098-05-07T04:00:00Z',
    items: [{ id: 'v1', cost: 100, providerId: 'public-provider' }],
    tasks: [{ id: 't1' }, { id: 't2' }],
  };
  const steps = [
    { id: 't1', agent: 'agent-a', priority: 1, cost: 200, deps: [] },
    { id: 't2', agent: 'agent-b', priority: 2, cost: 300, deps: ['t1'] },
  ];

  // 1. Plans : version 0, sauvegarde version 1 avec 2 étapes, conflit 409.
  let res = await post(base, '/api/atlas/plans', { action: 'get', missionId, mission });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.plan.version, 0);
  assert.equal(res.body.plan.steps.length, 0);
  res = await post(base, '/api/atlas/plans', { action: 'save', missionId, version: 0, steps, mission });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.plan.version, 1);
  assert.equal(res.body.plan.steps.length, 2);
  assert.equal(res.body.plan.steps[1].cost, 300);
  res = await post(base, '/api/atlas/plans', { action: 'save', missionId, version: 0, steps });
  assert.equal(res.status, 409);
  res = await post(base, '/api/atlas/plans', { action: 'get', missionId });
  assert.equal(res.status, 200);
  assert.equal(res.body.plan.version, 1);
  assert.equal(res.body.plan.steps.length, 2);

  // 2. Shards : comptage réel de la couche DPE publiée (447 points).
  const layerIndex = JSON.parse(await readFile(path.join(PUBLIC_DIR, 'data/layers/index.json'), 'utf8'));
  const dpeEntry = layerIndex.layers.find((entry) => entry.id === 'dpe-ademe');
  const dpe = JSON.parse(await readFile(path.join(PUBLIC_DIR, 'data/layers/dpe-ademe.json'), 'utf8'));
  const origin = { lat: 43.216, lon: 2.359 };
  const limits = [1, 5, 20];
  const expectedShardCounts = expectedCounts(dpe.points, origin, limits);
  res = await post(base, '/api/atlas/shards', { id: 'dpe-ademe', origin, limits, readAt: dpeEntry.readAt });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.total, 447);
  assert.deepEqual(res.body.counts, expectedShardCounts);
  assert.equal(res.body.counts.reduce((sum, value) => sum + value, 0), 447);
  assert.equal(res.body.mode, 'local');

  // 3. Market : deux offres publiées par un fournisseur, recherche et composition exacte.
  const providerHeaders = { 'x-atlas-role': 'provider', 'x-atlas-id': 'public-provider' };
  const vessel = await post(base, '/api/atlas/market', {
    action: 'publish',
    offer: {
      name: 'Navire test', kind: 'vessel', provider: 'Fournisseur test', assetId: 'navire-1',
      cost: 1000, capacity: 10, source: 'https://example.test/offre-navire', zone: 'Loire',
      start: '2098-05-07T00:00:00Z', end: '2098-05-07T23:00:00Z',
    },
  }, providerHeaders);
  assert.equal(vessel.status, 200, JSON.stringify(vessel.body));
  assert.equal(vessel.body.offer.cost, 1000);
  const crew = await post(base, '/api/atlas/market', {
    action: 'publish',
    offer: {
      name: 'Équipage test', kind: 'crew', provider: 'Fournisseur test', assetId: 'equipage-1',
      cost: 500, capacity: 0, source: 'https://example.test/offre-equipage', zone: 'Loire',
      start: '2098-05-07T00:00:00Z', end: '2098-05-07T23:00:00Z',
    },
  }, providerHeaders);
  assert.equal(crew.status, 200, JSON.stringify(crew.body));
  res = await post(base, '/api/atlas/market', { action: 'search', zone: 'loire' });
  assert.equal(res.status, 200);
  assert.equal(res.body.total, 2);
  const draft = {
    id: randomUUID(), start: '2098-05-07T01:00:00Z', end: '2098-05-07T04:00:00Z',
    pax: 10, budget: 5000, items: [],
  };
  res = await post(base, '/api/atlas/market', { action: 'compose', zone: 'Loire', mission: draft });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.bundles.length, 1);
  assert.equal(res.body.bundles[0].cost, 1500);
  assert.equal(res.body.bundles[0].remaining, 3500);
  assert.equal(res.body.bundles[0].seats, 10);
  assert.equal(res.body.bundles[0].offers.length, 2);

  // 4. Collab : commentaire version 1, opinion version 2, conflit 409, lecture 2 entrées.
  res = await post(base, '/api/atlas/collab', { action: 'comment', id: missionId, version: 0, text: 'Premier commentaire' });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.version, 1);
  assert.equal(res.body.entries.length, 1);
  res = await post(base, '/api/atlas/collab', { action: 'opinion', id: missionId, version: 1, verdict: 'yes', text: 'Avis favorable' });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.version, 2);
  assert.equal(res.body.entries.length, 2);
  assert.equal(res.body.entries[0].verdict, 'yes');
  res = await post(base, '/api/atlas/collab', { action: 'comment', id: missionId, version: 1, text: 'Version périmée' });
  assert.equal(res.status, 409);
  res = await post(base, '/api/atlas/collab', { action: 'get', id: missionId });
  assert.equal(res.status, 200);
  assert.equal(res.body.version, 2);
  assert.equal(res.body.entries.length, 2);
});

test('étape 17 · /api/atlas/zones : réponse réelle sans 404 sec (couche publiée + flux par zone)', async (t) => {
  const env = makeEnv();
  const { server, base } = await startServer(env);
  t.after(() => closeServer(server));

  const schools = JSON.parse(await readFile(path.join(PUBLIC_DIR, 'data/layers/fr-paris-schools.json'), 'utf8'));
  const bbox = [2.25, 48.80, 2.45, 48.90];
  const expectedPoints = schools.points.filter((point) => point.lon >= bbox[0] && point.lon <= bbox[2] && point.lat >= bbox[1] && point.lat <= bbox[3]).length;
  assert.ok(expectedPoints > 100, `points Paris attendus : ${expectedPoints}`);
  const response = await fetch(`${base}/api/atlas/zones?layer=fr-paris-schools&zoom=10&bbox=${bbox.join(',')}`);
  assert.notEqual(response.status, 404);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.layer, 'fr-paris-schools');
  assert.equal(body.fallback, 'layer-dynamic');
  assert.equal(body.mode, 'heatmap');
  assert.equal(body.nbvalTotal, expectedPoints);
  assert.equal(body.zones.reduce((sum, zone) => sum + zone.nbval, 0), expectedPoints);
  assert.equal(body.pointsInBounds, expectedPoints);

  // Couche sans index de zones mais flux par zone disponible : délégation sans 404 sec.
  t.mock.method(globalThis, 'fetch', async () => new Response('amont indisponible', { status: 503 }));
  const flux = await zonesRoute(
    new Request('https://atlas.test/api/atlas/zones?layer=fr-population-communes&bbox=-5,42,-4,43&zoom=100'),
    env,
  );
  assert.notEqual(flux.status, 404);
  const fluxBody = await flux.json();
  assert.equal(fluxBody.layer, 'fr-population-communes');
  assert.equal(fluxBody.mode, 'zone-flux');
  assert.equal(fluxBody.fallback, 'zone-flux');
  assert.ok(['ok', 'error', 'blocked'].some((key) => key in fluxBody));
});

test('étape 17 · sources branchées : 51 présentes, 1 non branchable chiffrée, 16 couches, 100 nbval tirés par couche', async () => {
  const report = await verifyAtlasCases();
  assert.equal(report.ok, true, report.errors.join('\n'));
  assert.equal(report.branches.ok, true, report.branches.errors.join('\n'));
  assert.equal(report.branches.sourceTotal, 52);
  assert.equal(report.branches.presentes, 51);
  assert.equal(report.branches.nonBranchables, 1);
  assert.equal(report.branches.aBrancher, 0);
  assert.equal(report.branches.newlyBranched, 16);
  assert.equal(report.branches.layersPublished, 16);
  assert.equal(report.branches.sampledValues, 1600);
  assert.equal(report.branches.nonBranchableList.length, 1);
  assert.equal(report.branches.nonBranchableList[0].nom, 'Enquête terrain');
  assert.match(report.branches.nonBranchableList[0].raison, /0 API publique/);
  assert.match(report.branches.nonBranchableList[0].raison, /0 jeu de données ouvert/);
  for (const sample of report.branches.samples) {
    assert.equal(sample.sample, 100, sample.layerId);
    assert.ok(sample.rows >= 100, `${sample.layerId} : ${sample.rows} valeurs publiées`);
    assert.equal(sample.sample, 100);
    assert.ok(Number.isFinite(sample.min) && Number.isFinite(sample.max), sample.layerId);
    assert.ok(sample.distinct >= 1, sample.layerId);
  }
  const layerIndex = JSON.parse(await readFile(path.join(PUBLIC_DIR, 'data/layers/index.json'), 'utf8'));
  const catalogue = JSON.parse(await readFile(path.join(PUBLIC_DIR, 'atlas/catalogue-cas/index.json'), 'utf8'));
  const branched = catalogue.sources.filter((source) => source.layerId);
  assert.equal(branched.length, 16);
  for (const source of branched) {
    assert.equal(source.statut, 'présente');
    assert.ok(layerIndex.layers.some((entry) => entry.id === source.layerId), source.layerId);
  }
  const branchReport = JSON.parse(await readFile(path.join(PUBLIC_DIR, 'data/atlas-sources-branch.json'), 'utf8'));
  assert.equal(branchReport.branched, 16);
  assert.equal(branchReport.blocked, 1);
  assert.equal(branchReport.sources.filter((entry) => entry.status === 'bloqué').length, 0);
  assert.equal(branchReport.sources.filter((entry) => entry.blocked && entry.status === 'branché').length, 0);
});

test('étape 17 · outil atlas_compute sans 503 ATLAS_SERVICE_UNAVAILABLE et routes missions inchangées', async (t) => {
  const env = makeEnv();
  const missionId = randomUUID();
  const mission = {
    id: missionId, owner: 'public', title: 'Calcul IA', budget: 500,
    items: [], tasks: [{ id: 't1' }],
  };
  const missing = await worker.fetch(postDirect('/api/atlas/shards', {
    id: 'dpe-ademe', origin: { lat: 43.216, lon: 2.359 }, limits: [1, 5, 20], readAt: 1,
  }), {});
  assert.equal(missing.status, 503, 'sans dépôt de couches, la route shards reste une erreur franche, pas un faux succès');
  const missingBody = await missing.json();
  assert.match(missingBody.error, /Dépôt des couches indisponible/);
  const legacy = await worker.fetch(new Request('https://atlas.test/api/atlas/missions'), {});
  assert.equal(legacy.status, 503, 'les routes missions/studies/mandate gardent leur relais inchangé');
  assert.match((await legacy.json()).error, /Service ATLAS non relié/);

  const seen = [];
  let step = 0;
  t.mock.method(globalThis, 'fetch', async (url, options = {}) => {
    const body = options.body ? JSON.parse(options.body) : null;
    seen.push({ url: String(url), body });
    step += 1;
    if (step === 1) {
      return new Response(JSON.stringify({ model: 'test-model', choices: [{ message: { role: 'assistant', content: null, tool_calls: [
        { id: 'call-1', type: 'function', function: { name: 'atlas_compute', arguments: JSON.stringify({ path: '/api/atlas/plans', body: { action: 'get', missionId, mission } }) } },
      ] } }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response(JSON.stringify({ model: 'test-model', choices: [{ message: { role: 'assistant', content: 'Plan lu.' } }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  });
  const response = await worker.fetch(postDirect('/api/ai/chat', {
    messages: [{ role: 'user', content: 'Lis le plan' }], context: {}, enabledTools: ['atlas_compute'],
  }), env);
  assert.equal(response.status, 200);
  const text = await response.text();
  assert.match(text, /event: tool/);
  assert.match(text, /"name":"atlas_compute"/);
  const toolWire = seen[1]?.body?.messages?.find((message) => message.role === 'tool')?.content || '';
  assert.match(toolWire, /"ok":true/);
  assert.match(toolWire, /"status":200/);
  assert.equal(toolWire.includes('ATLAS_SERVICE_UNAVAILABLE'), false);
  assert.match(text, /Plan lu\./);
});
