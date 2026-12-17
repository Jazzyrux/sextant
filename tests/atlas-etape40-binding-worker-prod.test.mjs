import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import worker, { AtlasSiteLoopback } from '../scripts/site-worker-starnet.mjs';

const entrySource = readFileSync(new URL('../scripts/site-worker-starnet.mjs', import.meta.url), 'utf8');
const baseSource = readFileSync(new URL('../scripts/site-worker.mjs', import.meta.url), 'utf8');
const deploy = JSON.parse(readFileSync(new URL('../site-deploy.json', import.meta.url), 'utf8'));

test('étape 40 — le Worker public expose une entrée nommée pour le binding de service', async () => {
  assert.equal(typeof AtlasSiteLoopback, 'object');
  assert.equal(typeof AtlasSiteLoopback.fetch, 'function');
  assert.equal(typeof worker.fetch, 'function');
  const res = await AtlasSiteLoopback.fetch(new Request('https://atlas.test/api/starnet/map'), {});
  assert.equal(res.status, 503);
  const body = await res.json();
  assert.equal(body.code, 'STARNET_UNAVAILABLE');
});

test('étape 40 — le routeur transmet l’entrée nommée comme binding par défaut à la simulation', () => {
  assert.match(entrySource, /export const AtlasSiteLoopback = \{/);
  assert.match(entrySource, /return handleRequest\(request, env, ctx\)/);
  assert.match(baseSource, /ctx\?\.exports\?\.default \|\| ctx\?\.exports\?\.AtlasSiteLoopback/);
  assert.match(baseSource, /const workerContext = selfBinding \? \{ exports: \{ default: selfBinding \} \} : ctx/);
  assert.match(baseSource, /simulationRoute\(request, env, \{ workerContext \}\)/);
});

test('étape 40 — le manifeste garde la date de compatibilité qui active ctx.exports', () => {
  assert.equal(deploy.entrypoint, 'scripts/site-worker-starnet.mjs');
  assert.ok(deploy.compatibilityDate >= '2025-11-17');
  const paths = deploy.modules.map((mod) => mod.path);
  assert.ok(paths.includes('scripts/site-worker-starnet.mjs'));
  assert.ok(paths.includes('scripts/site-worker.mjs'));
  assert.ok(paths.includes('scripts/atlas-simulation.mjs'));
});
