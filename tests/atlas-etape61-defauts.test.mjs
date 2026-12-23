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
  // Aucune métrique de loyer mesurée : le seuil n'est pas applicable et la
  // conformité est null (non mesurée), jamais un faux 0 conforme.
  assert.equal(withSeuils.resume.appliques, 0);
  assert.equal(withSeuils.resume.conformes, null);
  assert.equal(withSeuils.resume.statut, 'non_mesuree');
  assert.equal(withSeuils.items.find((row) => row.id === 'vide').conforme, null);
  assert.equal(withSeuils.items.find((row) => row.id === 'mesure').conforme, null);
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
  assert.match(worker, /const AI_TOOLS_LOURDS = new Set\(\['atlas_wfs_zone', 'atlas_zone_flux', 'atlas_zone_travel'/);
  assert.match(worker, /AI_TOOLS_LOURDS\.has\(name\) \? AI_TOOL_TIMEOUT_LOURD_MS/);
  assert.match(worker, /const AI_TOOL_TIMEOUT_LOURD_MS = 60000;/);
  const aiwSrc = await read('public/atlas/ai-workspace.js');
  assert.match(aiwSrc, /const replay = await fetcher\('\/api\/ai\/chat'/);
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

test('étape 61 point 6 — reprise partagée : 502 nu rejoué, 503 JSON explicite non rejoué, 502 converti', async () => {
  const src = await read('public/atlas/resilience.js');
  const sandbox = { window: {} };
  let calls = 0;
  const scenarios = { seq: '502' };
  const fakeFetch = async () => {
    calls += 1;
    if (scenarios.seq === '502-then-ok' && calls === 1) return new Response('', { status: 502 });
    if (scenarios.seq === '502-html') return new Response('<html><title>502 Bad Gateway</title></html>', { status: 502, headers: { 'Content-Type': 'text/html' } });
    if (scenarios.seq === '503-json') return new Response(JSON.stringify({ ok: false, code: 'SOURCE_SATUREE', error: 'Source saturée' }), { status: 503, headers: { 'Content-Type': 'application/json' } });
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  new Function('window', 'fetch', src)(sandbox.window, fakeFetch);
  const R = sandbox.window.ATLAS_RESILIENCE;
  assert.ok(R);
  scenarios.seq = '502-then-ok'; calls = 0;
  const ok = await R.fetchResilient('/x', {}, { tries: 2, delayMs: 1 });
  assert.equal(ok.status, 200);
  assert.equal(calls, 2, 'un 502 nu est retenté une fois');
  scenarios.seq = '502-html'; calls = 0;
  const final = await R.fetchResilient('/x', {}, { tries: 2, delayMs: 1 });
  assert.equal(final.status, 503, 'un 502 nu persistant devient un 503 lisible');
  const body = await final.json();
  assert.equal(body.transitoire, true);
  assert.match(body.error, /reprise possible/);
  assert.equal(calls, 2, 'deux essais bornés');
  scenarios.seq = '503-json'; calls = 0;
  const sat = await R.fetchResilient('/x', {}, { tries: 2, delayMs: 1 });
  assert.equal(sat.status, 503);
  assert.equal(calls, 1, 'un 503 JSON explicite n’est pas rejoué');
  const zf = await read('public/atlas/zone-flux.js');
  const wf = await read('public/atlas/wfs-flux.js');
  const lw = await read('public/atlas/live-world.js');
  const sim = await read('public/atlas/simulation.js');
  const aiw = await read('public/atlas/ai-workspace.js');
  const worker = await read('scripts/site-worker.mjs');
  const html = await read('index.html');
  for (const [name, text] of [['zone-flux', zf], ['wfs-flux', wf], ['live-world', lw], ['simulation', sim], ['ai-workspace', aiw]]) {
    assert.match(text, /ATLAS_RESILIENCE\?\.fetchResilient/, `${name} utilise la reprise partagée`);
  }
  assert.match(worker, /async function reessayer502Nu\(appeler\)/);
  assert.match(worker, /reessayer502Nu\(\(\) => wfsZoneRoute/);
  assert.match(worker, /reessayer502Nu\(\(\) => zoneFluxRoute/);
  assert.match(html, /\/atlas\/resilience\.js\?v=/);
});
