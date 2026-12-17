import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import worker from '../scripts/site-worker-starnet.mjs';
import { agentServicesProxy } from '../server/providers/agentServices.js';

const req = (path, options) => new Request('https://atlas.test' + path, options);

test('Worker public : sans ATLAS_SERVICE, StarNet répond 503 explicite', async () => {
  const response = await worker.fetch(req('/api/starnet/map'), {});
  assert.equal(response.status, 503);
  assert.match(response.headers.get('content-type') || '', /json/);
  const body = await response.json();
  assert.equal(body.code, 'STARNET_UNAVAILABLE');
  assert.equal(body.service, 'starnet');
  assert.match(body.error, /ATLAS_SERVICE/);
});

test('Worker public : les routes StarNet et agents sont relayées au service privé', async () => {
  const calls = [];
  const env = {
    ATLAS_SERVICE: {
      async fetch(request) {
        calls.push({
          path: new URL(request.url).pathname,
          search: new URL(request.url).search,
          method: request.method,
          accept: request.headers.get('accept'),
        });
        return Response.json({ relayed: new URL(request.url).pathname });
      },
    },
  };
  for (const path of [
    '/api/starnet/map',
    '/api/starnet/status',
    '/api/intel/summary',
    '/api/platform/summary',
    '/api/macro/world',
    '/api/businesses/status',
    '/api/admin/connections',
  ]) {
    const response = await worker.fetch(req(path, { headers: { Accept: 'application/json' } }), env);
    assert.equal(response.status, 200, path);
    assert.equal((await response.json()).relayed, path.split('?')[0]);
  }
  assert.equal(calls.length, 7);
  assert.ok(calls.every((call) => call.accept === 'application/json'));
  const withQuery = await worker.fetch(req('/api/starnet/map?zoom=3'), env);
  assert.equal(withQuery.status, 200);
  assert.equal(calls.at(-1).search, '?zoom=3');

  const mandate = await worker.fetch(
    req('/api/starnet/mandate', {
      method: 'POST',
      headers: { authorization: 'Bearer test', 'content-type': 'application/json' },
      body: '{}',
    }),
    env,
  );
  assert.equal(mandate.status, 200);
  assert.equal((await mandate.json()).relayed, '/api/starnet/mandate');

  const asset = await worker.fetch(req('/index.html'), {
    ASSETS: { fetch: async () => new Response('ok') },
  });
  assert.equal(await asset.text(), 'ok');
});

test('Worker public : le binding embarqué sert les lectures StarNet réelles', async () => {
  const requested = [];
  const assets = {
    '/data/starnet/map.json': { points: [{ entityId: 'AO-ENT-01' }], layer: { id: 'starnet' } },
    '/data/starnet/offices.json': { total: 6 },
    '/data/starnet/intel-summary.json': { book: { realRows: 0 }, reference: { cities: 33 } },
    '/data/starnet/platform-summary.json': { counts: [{ id: 'layer', count: 25 }] },
  };
  const env = {
    ASSETS: {
      async fetch(request) {
        const path = new URL(request.url).pathname;
        requested.push(path);
        return assets[path] ? Response.json(assets[path]) : new Response('missing', { status: 404 });
      },
    },
  };
  for (const path of [
    '/api/starnet/map',
    '/api/starnet/offices',
    '/api/starnet/api/intel/summary',
    '/api/starnet/api/platform/summary',
  ]) {
    const response = await worker.fetch(req(path), env);
    assert.equal(response.status, 200, path);
    await response.json();
  }
  assert.deepEqual(requested, [
    '/data/starnet/map.json',
    '/data/starnet/offices.json',
    '/data/starnet/intel-summary.json',
    '/data/starnet/platform-summary.json',
  ]);
  const missing = await worker.fetch(req('/api/starnet/unknown'), env);
  assert.equal(missing.status, 404);
});

test('site-deploy.json garde le Worker public qui relaie StarNet', () => {
  const deploy = JSON.parse(readFileSync(new URL('../site-deploy.json', import.meta.url), 'utf8'));
  assert.equal(deploy.entrypoint, 'scripts/site-worker-starnet.mjs');
  const paths = deploy.modules.map((mod) => mod.path);
  assert.ok(paths.includes('scripts/site-worker-starnet.mjs'));
  assert.ok(paths.includes('scripts/site-worker.mjs'));
  assert.ok(paths.includes('scripts/atlas-zones.mjs'));
  assert.ok(paths.includes('scripts/atlas-taxis.mjs'));
  assert.ok(paths.includes('scripts/atlas-service.mjs'));
  assert.ok(paths.includes('scripts/atlas-wfs-zone.mjs'));
  assert.ok(paths.includes('scripts/atlas-zone-flux.mjs'));
  assert.ok(paths.includes('src/layers/franceIgn/wfsFlux.js'));
  assert.ok(paths.includes('src/layers/franceIgn/zoneFlux.js'));
  assert.ok(paths.includes('src/layers/franceIgn/zoneDiscovery.js'));
  assert.ok(paths.includes('src/layers/franceIgn/zoneBusiness.js'));
});

test('proxy socle : /api/starnet/* et les préfixes agents atteignent StarNet, mandate reste à Atlas', async (t) => {
  const seen = [];
  const upstream = createServer((request, response) => {
    seen.push({
      url: request.url,
      origin: request.headers.origin,
      secFetchSite: request.headers['sec-fetch-site'],
    });
    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ upstream: request.url }));
  });
  upstream.listen(0, '127.0.0.1');
  await once(upstream, 'listening');
  t.after(() => upstream.close());
  const upstreamUrl = 'http://127.0.0.1:' + upstream.address().port;

  let middleware = null;
  const plugin = agentServicesProxy({ starnetUrl: upstreamUrl });
  plugin.configureServer({
    middlewares: {
      use(handler) {
        middleware = handler;
      },
    },
  });
  assert.equal(typeof middleware, 'function');
  const site = createServer((request, response) =>
    middleware(request, response, () => {
      response.writeHead(404, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ next: true }));
    }),
  );
  site.listen(0, '127.0.0.1');
  await once(site, 'listening');
  t.after(() => site.close());
  const base = 'http://127.0.0.1:' + site.address().port;

  for (const path of ['/api/starnet/map', '/api/intel/summary', '/api/platform/summary']) {
    const response = await fetch(base + path);
    assert.equal(response.status, 200, path);
    assert.equal((await response.json()).upstream, path);
  }
  assert.equal(seen.length, 3);
  assert.ok(seen.every((call) => call.origin === upstreamUrl));
  assert.ok(seen.every((call) => call.secFetchSite === 'same-origin'));

  const mandate = await fetch(base + '/api/starnet/mandate');
  assert.equal(mandate.status, 404);
  assert.equal((await mandate.json()).next, true);
  assert.equal(seen.length, 3);
});
