import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { primitiveSeuils, metriqueDeSeuil } from '../src/layers/atlas/simulationPrimitives.js';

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

test('étape 61 point 2 — bouton simulation : ferme le chat et les menus, puis ouvre et cadre', async () => {
  const aiw = await read('public/atlas/ai-workspace.js');
  const block = aiw.slice(aiw.indexOf("actionButton.dataset.cardAction === 'simulation'"), aiw.indexOf("/* ---------- Actions globe ---------- */"));
  assert.match(block, /setSidebar\(false\)/);
  assert.match(block, /document\.querySelectorAll\('\.edge\.open'\)/);
  assert.match(block, /setMode\('globe'\)/);
  assert.match(block, /window\.ATLAS_SIMULATION\.runCase\(casId\)/);
});

test('étape 61 point 2 — ATL-00310 : plus de conformité vide, loyer non comparé à un prix de vente', () => {
  const withSeuils = primitiveSeuils(
    [{ id: 'vide', metriques: { ventes: 13 } }, { id: 'mesure', metriques: { prix_m2: 614.26 } }],
    { loyer_m2_max: 15 },
  );
  // Aucune métrique de loyer mesurée : le seuil n'est pas applicable.
  assert.equal(withSeuils.resume.appliques, 0);
  assert.equal(withSeuils.resume.conformes, 0);
  assert.equal(withSeuils.items.find((row) => row.id === 'vide').conforme, false);
  assert.equal(withSeuils.items.find((row) => row.id === 'mesure').conforme, false);
  const withPrix = primitiveSeuils(
    [{ id: 'vide', metriques: { ventes: 13 } }, { id: 'conforme', metriques: { prix_m2: 1200 } }],
    { prix_m2_max: 1500 },
  );
  assert.equal(withPrix.resume.appliques, 1);
  assert.equal(withPrix.resume.conformes, 1, 'une maille sans mesure ne compte pas comme conforme');
  assert.equal(withPrix.items.find((row) => row.id === 'vide').conforme, false);
  assert.equal(metriqueDeSeuil('loyer_m2_max'), null);
  assert.equal(metriqueDeSeuil('prix_m2_max'), 'prix_m2');
});
