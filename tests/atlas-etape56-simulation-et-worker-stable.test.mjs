import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { loadCaseById, resetCaseCatalogueCache } from '../scripts/atlas-case-catalogue.mjs';
import { simulationRoute } from '../scripts/atlas-simulation.mjs';

const publicDir = new URL('../public/', import.meta.url);

function mockEnv(compteur) {
  return {
    ASSETS: {
      fetch: async (request) => {
        compteur.n += 1;
        const url = new URL(request.url);
        try {
          const text = await readFile(new URL(`.${url.pathname}`, publicDir), 'utf8');
          return new Response(text, { headers: { 'Content-Type': 'application/json' } });
        } catch {
          return new Response('missing', { status: 404 });
        }
      },
    },
  };
}

test('étape 56 — cas par identifiant : 2 assets lus au froid, jamais les 10 shards', async () => {
  resetCaseCatalogueCache();
  const compteur = { n: 0 };
  const env = mockEnv(compteur);
  const premier = await loadCaseById(env, 'ATL-00310');
  assert.equal(premier.found?.id, 'ATL-00310');
  assert.equal(premier.total, 10000);
  assert.equal(premier.shardsRead, 1);
  assert.equal(compteur.n, 2, 'index + shard ciblé seulement');

  const second = await loadCaseById(env, 'ATL-00310');
  assert.equal(second.found?.id, 'ATL-00310');
  assert.equal(compteur.n, 2, 'les données résolues sont réutilisées');

  const autre = await loadCaseById(env, 'ATL-09178');
  assert.equal(autre.found?.id, 'ATL-09178');
  assert.equal(compteur.n, 3, 'seul le nouveau shard est lu');
});

test('étape 56 — simulation : les couches zone-flux passent par le binding de service, pas par fetch direct', async () => {
  resetCaseCatalogueCache();
  const compteur = { n: 0 };
  const env = mockEnv(compteur);
  const appels = [];
  const binding = {
    fetch: async (request) => {
      const url = new URL(request.url);
      appels.push(`${url.pathname}?${url.searchParams.toString()}`);
      return Response.json({
        ok: true,
        layer: url.searchParams.get('layer'),
        features: [],
        objects: 0,
        objectsRead: 0,
        matched: 0,
        pages: 1,
        bytes: 0,
        latencyMs: 0,
        source: { name: 'test' },
        bbox: [4.18837, 49.4302, 5.27243, 50.1302],
      });
    },
  };
  const response = await simulationRoute(
    new Request('https://sextant.test/api/atlas/simulation?cas=ATL-00310&bbox=4.18837,49.4302,5.27243,50.1302'),
    env,
    {
      workerContext: { exports: { AtlasSiteLoopback: binding } },
      fetchImpl: async () => { throw new Error('fetch direct interdit'); },
    },
  );
  const body = await response.json();
  assert.equal(appels.length, 2, 'une invocation liée par couche');
  assert.match(appels[0], /\/api\/atlas\/zone-flux\?layer=/);
  assert.ok(appels.some((entry) => /layer=dvf/.test(entry)));
  assert.ok(appels.some((entry) => /layer=population/.test(entry)));
  assert.ok(!String(body.error || '').includes('fetch direct interdit'));
  assert.equal(body.blocages?.[0]?.source, 'zone-flux', 'le moteur voit les couches liées et conclut sans invention');
});

test('étape 56 — erreurs internes : JSON 503 au lieu d’un 502 nu', async () => {
  const simulationSource = readFileSync(new URL('../scripts/atlas-simulation.mjs', import.meta.url), 'utf8');
  assert.match(simulationSource, /async function simulationRouteInterne/);
  assert.match(simulationSource, /export async function simulationRoute\(request, env, options = \{\}\) \{\n  try \{\n    return await simulationRouteInterne/);
  assert.match(simulationSource, /simulation_erreur_interne/);

  const starnetSource = readFileSync(new URL('../scripts/site-worker-starnet.mjs', import.meta.url), 'utf8');
  assert.match(starnetSource, /async function executerRequete/);
  assert.match(starnetSource, /async function handleRequest\(request, env, ctx\) \{\n  try \{\n    return await executerRequete/);
  assert.match(starnetSource, /WORKER_ERROR/);
});
