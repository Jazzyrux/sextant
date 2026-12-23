import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('étape 61 point 1 — trajet : géométrie complète au globe, libellés et tracé dessiné', async () => {
  const worker = await read('scripts/site-worker.mjs');
  assert.match(worker, /function aiGlobeTrajet\(payload\)/);
  assert.match(worker, /geometry: payload\.geometry \|\| null,\s*\n\s*globe: aiGlobeTrajet\(payload\)/);
  assert.match(worker, /wireResult = \{ \.\.\.toolResult, geometry,/);
  const aiw = await read('public/atlas/ai-workspace.js');
  assert.match(aiw, /function routeGlobe\(payload, label\)/);
  assert.match(aiw, /function fitRouteZoom\(bbox\)/);
  assert.match(aiw, /window\.ATLAS_EXPERIENCE\?\.showRoute\?\.\(/);
  assert.match(aiw, /const globe = routeGlobe\(payload, `\$\{from\} → \$\{to\}`\);/);
  assert.match(aiw, /function sanitizePersisted\(value\)/);
  const exp = await read('public/atlas/experience-integration.js');
  assert.match(exp, /function showRoute\(input\)/);
  assert.match(exp, /function drawRoute\(context2d\)/);
  assert.match(exp, /draw\(context2d\)\{drawThemeSymbols\(context2d\);drawRoute\(context2d\)/);
  assert.match(exp, /showRoute,clearRoute/);
});
