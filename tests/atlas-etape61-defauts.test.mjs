import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { primitiveSeuils, metriqueDeSeuil } from '../src/layers/atlas/simulationPrimitives.js';
import { resoudreZoneAffichage } from '../scripts/atlas-simulation.mjs';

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

test('étape 61 point 3 — département par code résolu directement et budget chat élargi', async () => {
  const worker = await read('scripts/site-worker.mjs');
  assert.match(worker, /const budgetReseau = \{ used: 2, max: 30 \}/);
  assert.match(worker, /balisageOutil/);
  const sim = await read('scripts/atlas-simulation.mjs');
  assert.ok(sim.includes('/departements/${encodeURIComponent(codeExplicite)}'));
  const seen = [];
  const fetchImpl = async (url) => {
    const u = String(url);
    seen.push(u);
    if (u.includes('/departements/57?')) return new Response(JSON.stringify({ nom: 'Moselle', code: '57', chefLieu: 'Metz' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (u.includes('/departements/57/communes?') || (u.includes('/communes?') && u.includes('codeDepartement=57'))) return new Response(JSON.stringify([
      { nom: 'Metz', code: '57463', centre: { type: 'Point', coordinates: [6.1757, 48.95] } },
      { nom: 'Bitche', code: '57089', centre: { type: 'Point', coordinates: [7.4267, 49.36] } },
    ]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    return new Response('{}', { status: 404 });
  };
  const zone = await resoudreZoneAffichage('département 57', { fetchImpl });
  assert.equal(zone.ok, true);
  assert.equal(zone.code, '57');
  assert.equal(zone.type, 'departement');
  assert.ok(zone.bbox[0] < 6.2 && zone.bbox[2] > 7.0);
  assert.ok(seen.some((u) => u.includes('/departements/57?')));
  assert.ok(seen.some((u) => u.includes('/communes?') && u.includes('codeDepartement=57')), 'communes lues par /communes?codeDepartement= (rapide)');
  assert.equal(seen.some((u) => u.includes('/departements/57/communes')), false, 'plus d’appel lourd /departements/{code}/communes');
  assert.equal(seen.some((u) => u.includes('/departements?nom=57')), false, 'pas de recherche par nom pour un code');
});

test('étape 61 point 5 — la couche chargée par l’IA épingle la même bbox que le chat', async () => {
  const live = await read('public/atlas/live-layers.js');
  const zf = await read('public/atlas/zone-flux.js');
  const wf = await read('public/atlas/wfs-flux.js');
  const aiw = await read('public/atlas/ai-workspace.js');
  assert.match(live, /fluxPins: new Map\(\)/);
  assert.match(live, /pinFluxBBox\(id, bbox\)/);
  assert.match(live, /flux\.viewKey\(id, cam, zoneFilters, pin\)/);
  assert.match(live, /\.\.\.\(pin \? \{ bbox: pin \} : \{\}\)/);
  assert.match(zf, /function viewKey\(id, cam, filters = \{\}, bboxOverride = null\)/);
  assert.match(wf, /function viewKey\(id, cam, filters = \{\}, bboxOverride = null\)/);
  assert.match(aiw, /ATLAS_LIVE\?\.pinFluxBBox\?\.\(layerId, zoneBBox\)/);
});
