import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

import { simulationRoute, SIMULATION_ROUTE } from '../scripts/atlas-simulation.mjs';
import { resetCaseCatalogueCache } from '../scripts/atlas-case-catalogue.mjs';
import worker from '../scripts/site-worker.mjs';
import { SIMULATION_TYPES } from '../src/layers/atlas/simulationEngine.js';
import { RENDER_MODES } from '../src/layers/atlas/simulationPrimitives.js';
import { BUILTIN_SKILLS } from '../scripts/atlas-ai-catalog.mjs';

const publicDir = new URL('../public/', import.meta.url);
const offlineOptions = { fetchImpl: async () => { throw new Error('offline'); }, clock: () => Date.UTC(2026, 11, 17, 9, 5) };

function mockEnv() {
  return {
    ASSETS: {
      fetch: async (request) => {
        let url;
        try { url = new URL(request.url); } catch { return new Response('bad', { status: 400 }); }
        if (url.pathname.startsWith('/atlas/catalogue-cas/') || url.pathname.startsWith('/data/layers/') || url.pathname.startsWith('/data/atlas-zones/')) {
          try {
            const text = await readFile(new URL(`.${url.pathname}`, publicDir), 'utf8');
            return new Response(text, { headers: { 'Content-Type': 'application/json' } });
          } catch {
            return new Response('missing', { status: 404 });
          }
        }
        return new Response('not found', { status: 404 });
      },
    },
  };
}

const route = (path, env = mockEnv(), init = {}, options = offlineOptions) => simulationRoute(new Request('https://sextant.test' + path, init), env, options);

test('route HTTP simulation : cas réel ATL-00051 sur zone DVF, chiffres attendus et exports', async () => {
  resetCaseCatalogueCache();
  const env = mockEnv();
  assert.equal(await simulationRoute(new Request('https://sextant.test/api/autre'), env, offlineOptions), null);

  const response = await route('/api/atlas/simulation?cas=ATL-00051&bbox=2.32,48.871,2.33,48.879&seuils=prix_m2_min:0,mutations_min:0', env);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('Content-Type'), /^application\/json; charset=utf-8$/);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.statut, 'resultat');
  assert.equal(body.cas.id, 'ATL-00051');
  assert.equal(body.type, 'dynamique_prix');
  assert.equal(body.rendu.mode, 'tableau_classe');
  assert.equal(body.score.global, 100);
  assert.equal(body.score.mailles, 1);
  assert.equal(body.tableau.lignes.length, 1);
  assert.equal(body.tableau.lignes[0].metriques.ventes, 123102);
  assert.equal(body.tableau.lignes[0].metriques.prix_m2, 78327.77);
  assert.equal(body.sources.length, 1);
  assert.equal(body.sources[0].couche, 'dvf');
  assert.equal(body.sources[0].objetsLus, 1);
  assert.equal(body.sources[0].fallback, true);
  assert.equal(body.sources[0].endpoint, '/data/layers/fr-dvf-sales.json');
  assert.equal(body.catalogue.total, 10000);
  assert.ok(body.parametres.sources.includes('Foncier local'));
  assert.ok(body.parametres.sources.includes('Registres monde'));
  assert.ok(body.totaux.seuils.non_applicables.some((entry) => entry.cle === 'evolution_max_pct'));
  assert.equal(body.exports.csv, '/api/atlas/simulation?cas=ATL-00051&bbox=2.32%2C48.871%2C2.33%2C48.879&seuils=prix_m2_min%3A0%2Cmutations_min%3A0&format=csv');
  assert.match(body.exports.texte, /format=texte$/);
  assert.match(body.exports.geojson, /format=geojson$/);
  assert.match(body.exports.pdf, /format=pdf$/);

  const csvResponse = await route('/api/atlas/simulation?cas=ATL-00051&bbox=2.32,48.871,2.33,48.879&seuils=prix_m2_min:0,mutations_min:0&format=csv', env);
  assert.equal(csvResponse.status, 200);
  assert.match(csvResponse.headers.get('Content-Type'), /^text\/csv; charset=utf-8$/);
  assert.match(csvResponse.headers.get('Content-Disposition'), /^attachment; filename="atlas-simulation-atl-00051-\d{8}-\d{4}\.csv"$/);
  assert.equal(csvResponse.headers.get('X-Atlas-Simulation-Status'), 'resultat');
  const csvBytes = new Uint8Array(await csvResponse.arrayBuffer());
  assert.deepEqual([...csvBytes.slice(0, 3)], [0xef, 0xbb, 0xbf], 'BOM UTF-8');
  const csv = new TextDecoder('utf-8', { ignoreBOM: true }).decode(csvBytes);
  assert.ok(csv.startsWith('\uFEFFsection,cas,type,rendu,'));
  assert.ok(csv.includes('resultat,ATL-00051,dynamique_prix,tableau_classe,1,'));
  assert.ok(csv.includes('""ventes"":123102,""prix_m2"":78327.77'));

  const textResponse = await route('/api/atlas/simulation?cas=ATL-00051&bbox=2.32,48.871,2.33,48.879&seuils=prix_m2_min:0,mutations_min:0&format=texte', env);
  assert.equal(textResponse.status, 200);
  assert.match(textResponse.headers.get('Content-Disposition'), /^attachment; filename="atlas-simulation-atl-00051-\d{8}-\d{4}\.txt"$/);
  const text = await textResponse.text();
  assert.ok(text.includes('Cas : ATL-00051'));
  assert.ok(text.includes('Score global : 100 / 100'));
  assert.ok(text.includes('Classement des mailles'));
  assert.ok(text.includes('123 102') || text.includes('123102'));
  assert.ok(text.includes('Aucun chiffre inventé'));

  const geoResponse = await route('/api/atlas/simulation?cas=ATL-00051&bbox=2.32,48.871,2.33,48.879&seuils=prix_m2_min:0,mutations_min:0&format=geojson', env);
  assert.equal(geoResponse.status, 200);
  assert.match(geoResponse.headers.get('Content-Type'), /^application\/geo\+json; charset=utf-8$/);
  assert.match(geoResponse.headers.get('Content-Disposition'), /^attachment; filename="atlas-simulation-atl-00051-\d{8}-\d{4}\.geojson"$/);
  const geojson = await geoResponse.json();
  assert.equal(geojson.type, 'FeatureCollection');
  assert.equal(geojson.features.length, 1);
  assert.equal(geojson.features[0].geometry.type, 'Point');
  assert.equal(geojson.features[0].properties.metriques.ventes, 123102);
  assert.equal(geojson.atlas.cas, 'ATL-00051');
  assert.equal(geojson.atlas.statut, 'resultat');

  const pdfResponse = await route('/api/atlas/simulation?cas=ATL-00051&bbox=2.32,48.871,2.33,48.879&seuils=prix_m2_min:0,mutations_min:0&format=pdf', env);
  assert.equal(pdfResponse.status, 200);
  assert.match(pdfResponse.headers.get('Content-Type'), /^application\/pdf$/);
  assert.match(pdfResponse.headers.get('Content-Disposition'), /^attachment; filename="atlas-simulation-atl-00051-\d{8}-\d{4}\.pdf"$/);
  const pdfBytes = new Uint8Array(await pdfResponse.arrayBuffer());
  const pdfText = new TextDecoder('latin1').decode(pdfBytes);
  assert.ok(pdfText.startsWith('%PDF-1.4'));
  assert.ok(pdfText.includes('ATL-00051'));
  assert.ok(pdfText.includes('Score global'));
  assert.ok(pdfText.includes('123102') || pdfText.includes('123 102'));
  assert.ok(pdfText.includes('Sources'));
  assert.ok(pdfText.trimEnd().endsWith('%%EOF'));

  const head = await route('/api/atlas/simulation?cas=ATL-00051&bbox=2.32,48.871,2.33,48.879', env, { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
});

test('route HTTP simulation : blocage numéroté 503, CSV/texte bloqués et paramètres invalides', async () => {
  const env = mockEnv();
  const blockedResponse = await route('/api/atlas/simulation?cas=ATL-00001&bbox=6.8,45.8,7.2,46.3', env);
  assert.equal(blockedResponse.status, 503);
  const blocked = await blockedResponse.json();
  assert.equal(blocked.ok, false);
  assert.equal(blocked.statut, 'bloque');
  assert.equal(blocked.cas.id, 'ATL-00001');
  assert.equal(blocked.type, 'prospection_entreprises');
  assert.equal(blocked.score, null);
  assert.ok(blocked.blocages.length >= 1);
  assert.deepEqual(blocked.blocages.map((entry) => entry.rang), blocked.blocages.map((_, index) => index + 1));
  for (const entry of blocked.blocages) {
    assert.ok(entry.code && entry.source && entry.raison);
    assert.ok(entry.chiffres && typeof entry.chiffres === 'object');
    assert.ok(Object.keys(entry.chiffres).length > 0);
    assert.ok(Object.values(entry.chiffres).every((value) => value === null || typeof value === 'number' || typeof value === 'boolean'));
  }
  assert.ok(blocked.blocages.some((entry) => entry.source === 'zone-flux:entreprises' && 'sourcesManquantes' in entry.chiffres));
  assert.ok(blocked.blocages.some((entry) => entry.source === 'zone-referentials:naf'));
  assert.ok(blocked.exports.csv.includes('format=csv'));
  assert.ok(!('tableau' in blocked) || !blocked.tableau, 'aucun tableau inventé quand la source manque');

  // Sans index ni couche publiés, la veille est bloquée avec un motif nommé et chiffré.
  // (Premier appel de la route zones dans ce test : le cache d'assets est encore vide.)
  const envSansCouche = { ASSETS: { fetch: async () => new Response('missing', { status: 404 }) } };
  const veilleBloquee = await route('/api/atlas/simulation?type=veille_marches&bbox=2.2,48.8,2.5,48.95', envSansCouche);
  assert.equal(veilleBloquee.status, 503);
  const veilleBloqueeBody = await veilleBloquee.json();
  assert.equal(veilleBloqueeBody.blocages[0].rang, 1);
  assert.equal(veilleBloqueeBody.blocages[0].code, 'source_bloquee');
  assert.equal(veilleBloqueeBody.blocages[0].source, 'zones:marches-publics-boamp');
  assert.equal(veilleBloqueeBody.blocages[0].chiffres.sourcesManquantes, 1);

  const blockedCsv = await route('/api/atlas/simulation?type=veille_marches&bbox=2.2,48.8,2.5,48.95&format=csv', envSansCouche);
  assert.equal(blockedCsv.status, 200);
  assert.equal(blockedCsv.headers.get('X-Atlas-Simulation-Status'), 'bloque');
  const csvBytes = new Uint8Array(await blockedCsv.arrayBuffer());
  assert.deepEqual([...csvBytes.slice(0, 3)], [0xef, 0xbb, 0xbf], 'BOM UTF-8');
  const csvText = new TextDecoder('utf-8', { ignoreBOM: true }).decode(csvBytes);
  assert.ok(csvText.startsWith('\uFEFFsection,cas,type,rendu,'));
  assert.ok(csvText.includes('blocage,,veille_marches,tableau_classe,,source_bloquee,zones:marches-publics-boamp,'));

  const blockedTxt = await route('/api/atlas/simulation?type=veille_marches&bbox=2.2,48.8,2.5,48.95&format=texte', envSansCouche);
  assert.equal(blockedTxt.status, 200);
  assert.equal(blockedTxt.headers.get('X-Atlas-Simulation-Status'), 'bloque');
  const txt = await blockedTxt.text();
  assert.ok(txt.includes('Blocages chiffrés et nommés'));
  assert.ok(txt.includes('1. [source_bloquee] zones:marches-publics-boamp'));

  const blockedGeo = await route('/api/atlas/simulation?type=veille_marches&bbox=2.2,48.8,2.5,48.95&format=geojson', envSansCouche);
  assert.equal(blockedGeo.status, 200);
  const blockedGeoJson = await blockedGeo.json();
  assert.equal(blockedGeoJson.type, 'FeatureCollection');
  assert.deepEqual(blockedGeoJson.features, []);
  assert.equal(blockedGeoJson.atlas.statut, 'bloque');
  assert.ok(blockedGeoJson.atlas.blocages.length >= 1);

  const blockedPdf = await route('/api/atlas/simulation?type=veille_marches&bbox=2.2,48.8,2.5,48.95&format=pdf', envSansCouche);
  assert.equal(blockedPdf.status, 200);
  assert.match(blockedPdf.headers.get('Content-Type'), /^application\/pdf$/);
  const blockedPdfText = new TextDecoder('latin1').decode(new Uint8Array(await blockedPdf.arrayBuffer()));
  assert.ok(blockedPdfText.includes('source_bloquee'));
  assert.ok(blockedPdfText.includes('zones:marches-publics-boamp'));
  assert.ok(blockedPdfText.trimEnd().endsWith('%%EOF'));

  // veille_marches : vrai résultat sur la couche publiée marches-publics-boamp.
  const veille = await route('/api/atlas/simulation?type=veille_marches&bbox=2.2,48.8,2.5,48.95', env);
  assert.equal(veille.status, 200);
  const veilleBody = await veille.json();
  assert.equal(veilleBody.ok, true);
  assert.equal(veilleBody.statut, 'resultat');
  assert.equal(veilleBody.rendu.mode, 'tableau_classe');
  assert.equal(veilleBody.totaux.metriques.marches.total, 40);
  assert.equal(veilleBody.sources.length, 1);
  assert.equal(veilleBody.sources[0].type, 'zones');
  assert.equal(veilleBody.sources[0].couche, 'marches-publics-boamp');
  assert.ok(veilleBody.tableau.lignes.length >= 1);
  assert.ok(veilleBody.blocages.length === 0);

  const unknownCase = await route('/api/atlas/simulation?cas=ATL-99999&bbox=2.32,48.871,2.33,48.879', env);
  assert.equal(unknownCase.status, 404);
  assert.equal((await unknownCase.json()).blocked.code, 'cas_inconnu');

  const unknownType = await route('/api/atlas/simulation?type=inconnu&bbox=2.32,48.871,2.33,48.879', env);
  assert.equal(unknownType.status, 400);
  assert.equal((await unknownType.json()).blocked.code, 'type_inconnu');

  const missing = await route('/api/atlas/simulation?bbox=2.32,48.871,2.33,48.879', env);
  assert.equal(missing.status, 400);
  assert.equal((await missing.json()).blocked.code, 'parametre_manquant');

  const badRendu = await route('/api/atlas/simulation?type=dynamique_prix&bbox=2.32,48.871,2.33,48.879&rendu=camembert', env);
  assert.equal(badRendu.status, 400);
  assert.equal((await badRendu.json()).blocked.code, 'rendu_inconnu');

  const badFormat = await route('/api/atlas/simulation?type=dynamique_prix&bbox=2.32,48.871,2.33,48.879&format=xml', env);
  assert.equal(badFormat.status, 400);
  const badBbox = await route('/api/atlas/simulation?type=dynamique_prix&bbox=1,2', env);
  assert.equal(badBbox.status, 400);
  assert.equal((await badBbox.json()).blocked.code, 'bbox_invalide');
  const post = await route('/api/atlas/simulation?type=dynamique_prix&bbox=2.32,48.871,2.33,48.879', env, { method: 'POST' });
  assert.equal(post.status, 405);
});

test('Worker, middleware HTTP et catalogue IA : route simulation branchée et outil/skill déclarés', async () => {
  const response = await worker.fetch(new Request('https://sextant.test/api/atlas/simulation?type=veille_marches&bbox=2.2,48.8,2.5,48.95'), mockEnv());
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.statut, 'resultat');
  assert.equal(body.sources[0].couche, 'marches-publics-boamp');

  const httpSource = await readFile(new URL('../scripts/atlas-http.mjs', import.meta.url), 'utf8');
  assert.ok(httpSource.includes("'/api/atlas/simulation'"));
  assert.ok((httpSource.match(/\/api\/atlas\/simulation/g) || []).length >= 2);
  assert.ok(httpSource.includes("'/api/atlas/simulation-qualite'"));
  const workerSource = await readFile(new URL('../scripts/site-worker.mjs', import.meta.url), 'utf8');
  assert.ok(workerSource.includes('SIMULATION_ROUTE'));
  assert.ok(workerSource.includes('QUALITE_ROUTE'));
  assert.ok(workerSource.includes('simulationQualiteRoute'));
  assert.ok(workerSource.includes("name: 'atlas_simulation'"));
  assert.ok(workerSource.includes("id: 'atlas_simulation'"));
  assert.ok(workerSource.includes("'atlas:simulation'"));
  assert.ok(BUILTIN_SKILLS.some((skill) => skill.id === 'atlas:simulation' && skill.tool === 'atlas_simulation'));
  const tool = BUILTIN_SKILLS.find((skill) => skill.id === 'atlas:simulation');
  assert.match(tool.procedure, /blocage/i);
  assert.ok(Object.keys(SIMULATION_TYPES).length === 42);

  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /<script type="text\/plain" src="\/atlas\/simulation\.js\?v=[^"]+"><\/script>/);
  assert.match(html, /<link rel="atlas-stylesheet" href="\/atlas\/simulation\.css\?v=[^"]+">/);
  assert.match(html, /\/atlas\/catalogue-cas\.js\?v=/);
  const appSource = await readFile(new URL('../public/atlas/app.js', import.meta.url), 'utf8');
  assert.ok(appSource.includes('window.ATLAS_SIMULATION?.draw(ctx)'));
  const css = await readFile(new URL('../public/atlas/simulation.css', import.meta.url), 'utf8');
  assert.ok(css.includes('.sim-root'));
  assert.ok(css.includes('@media(max-width:600px)'));
  assert.ok(css.includes('@media(prefers-reduced-transparency:reduce)'));
  assert.ok(css.includes('@media(forced-colors:active)'));
  const catalogueSource = await readFile(new URL('../public/atlas/catalogue-cas.js', import.meta.url), 'utf8');
  assert.ok(catalogueSource.includes('Lancer la simulation'));
  assert.ok(catalogueSource.includes('data-cc-run'));
  const catalogueCss = await readFile(new URL('../public/atlas/catalogue-cas.css', import.meta.url), 'utf8');
  assert.ok(catalogueCss.includes('.cc-run'));
});

function fixtureRendu(mode) {
  const cells = [{ id: 'maille:0:0', libelle: 'Maille 1-1', rang: 1, bbox: [2.32, 48.871, 2.33, 48.879], lat: 48.875, lon: 2.325, valeur: 78327.77, score: 100, classe: 0, couleur: '#2c7bb6', intensite: 1, rayon_relatif: 1, conforme: true, metriques: { ventes: 123102, prix_m2: 78327.77 } }];
  const base = {
    mode,
    legende: { titre: 'Prix au m²', min: 100, max: 78327.77, unite: '€/m²', classes: [{ libelle: 'Classe 1', couleur: '#2c7bb6', borne_min: 100, borne_max: 78327.77, nombre: 1 }] },
    cellules: cells,
    cercles: [],
    isochrones: null,
    reseau: null,
    tournee: null,
  };
  if (mode === 'cercles') base.cercles = cells.map((cell) => ({ ...cell, rayon_relatif: 0.8 }));
  if (mode === 'isochrones') base.isochrones = { centre: { lat: 48.875, lon: 2.325 }, anneaux: [{ minutes: 10, rayon_km: 2, nombre: 1, points: ['p1'] }], points: [{ id: 'p1', lat: 48.88, lon: 2.33, anneau: 10, minutes: 5, distance_km: 1.2 }] };
  if (mode === 'reseau') base.reseau = { noeuds: [{ id: 'n1', lat: 48.87, lon: 2.32, centralite: 1 }, { id: 'n2', lat: 48.88, lon: 2.33, centralite: 0.5 }], arcs: [{ de: 'n1', vers: 'n2', distance_km: 1.5 }], composantes: [{ taille: 2 }], densite: 1 };
  if (mode === 'tournee') base.tournee = { arrets: [{ id: 'a', ordre: 1, lat: 48.87, lon: 2.32 }, { id: 'b', ordre: 2, lat: 48.88, lon: 2.33 }], distance_km: 1.2, duree_min: 2.5 };
  return base;
}

function fixtureResult(overrides = {}) {
  const rendu = fixtureRendu('tableau_classe');
  return {
    ok: true,
    statut: 'resultat',
    cas: { id: 'ATL-00051', decision: 'Quels niveaux de prix retenir ?', territoire: 'Allemagne (Bade-Wurtemberg)' },
    type: 'dynamique_prix',
    libelle: 'Dynamique des prix immobiliers',
    bbox: [2.32, 48.871, 2.33, 48.879],
    parametres: { zone: 'Test Paris', niveau: 'commune', rendu: 'tableau_classe', seuils: { prix_m2_min: 0, mutations_min: 0 }, filtres: { maille: 'commune' } },
    score: { global: 100, max: 100, min: 100, mailles: 1, conformes: 1, methode: 'moyenne des scores multi-critères normalisés min-max' },
    rendu,
    tableau: { colonnes: ['rang', 'libelle', 'score', 'seuils'], lignes: [{ rang: 1, id: 'maille:0:0', libelle: 'Maille 1-1', score: 100, conforme: true, metriques: { ventes: 123102, prix_m2: 78327.77 } }] },
    totaux: { objetsLus: 1, maillesOccupees: 1, maillesRetenues: 1, seuils: { testes: 2, appliques: 2, conformes: 1, jauge: 1, non_applicables: [] } },
    sources: [{ couche: 'dvf', type: 'zone-flux', ok: true, objets: 1, objetsLus: 1, source: 'Repli local existant (fr-dvf-sales)', fallback: true }],
    blocages: [],
    exports: { csv: '/api/atlas/simulation?cas=ATL-00051&format=csv', texte: '/api/atlas/simulation?cas=ATL-00051&format=texte', geojson: '/api/atlas/simulation?cas=ATL-00051&format=geojson', pdf: '/api/atlas/simulation?cas=ATL-00051&format=pdf' },
    ...overrides,
  };
}

async function loadSimulationModule({ fetchImpl, initialPanel = null } = {}) {
  const source = await readFile(new URL('../public/atlas/simulation.js', import.meta.url), 'utf8');
  const anchors = [];
  const toasts = [];
  let captured = null;
  let panelCreated = false;
  const panelEl = { querySelector: () => null, querySelectorAll: () => [] };
  const documentStub = {
    getElementById: (id) => (id === 'panel-simulation' && panelCreated ? panelEl : null),
    createElement: (tag) => {
      const anchor = { tag, href: '', download: '', clicked: false, removed: false, click() { this.clicked = true; }, remove() { this.removed = true; } };
      anchors.push(anchor);
      return anchor;
    },
  };
  const windowObj = {
    document: documentStub,
    panel(key, title, html) {
      captured = { key, title, html };
      panelCreated = true;
      return panelEl;
    },
    fetch: fetchImpl,
    toast(message) { toasts.push(message); },
    URL: { createObjectURL: () => 'blob:simulation' },
    Blob,
  };
  const sandbox = {
    window: windowObj, document: documentStub, fetch: fetchImpl, URL, URLSearchParams, Blob, Intl,
    setTimeout, clearTimeout, console, Math, Number, String, Array, Object, Map, Set, Promise, RegExp, JSON,
  };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: 'simulation.js' });
  return { api: windowObj.ATLAS_SIMULATION, windowObj, getCaptured: () => captured, anchors, toasts };
}

test('panneau VM simulation : résultat réel, score, tableau, export CSV et blocage numéroté', async () => {
  const payload = fixtureResult();
  let mode = 'ok';
  const calls = [];
  const exportsFetched = [];
  const fetchStub = async (url, init) => {
    calls.push(String(url));
    if (String(url).includes('format=csv') || String(url).includes('format=geojson') || String(url).includes('format=pdf')) {
      exportsFetched.push(String(url));
      if (String(url).includes('format=geojson')) {
        return {
          ok: true, status: 200,
          headers: { get: () => 'attachment; filename="atlas-simulation-atl-00051-20261217-0905.geojson"' },
          text: async () => '{"type":"FeatureCollection","features":[]}',
        };
      }
      if (String(url).includes('format=pdf')) {
        return {
          ok: true, status: 200,
          headers: { get: () => 'attachment; filename="atlas-simulation-atl-00051-20261217-0905.pdf"' },
          arrayBuffer: async () => new TextEncoder().encode('%PDF-1.4\n').buffer,
        };
      }
      return {
        ok: true, status: 200,
        headers: { get: () => 'attachment; filename="atlas-simulation-atl-00051-20261217-0905.csv"' },
        text: async () => '\uFEFFsection,cas\r\n',
      };
    }
    if (mode === 'blocked') {
      return {
        ok: false, status: 503,
        json: async () => ({
          ok: false, statut: 'bloque', cas: { id: 'ATL-00001' }, type: 'prospection_entreprises',
          libelle: 'Prospection d’entreprises ciblées', rendu: { mode: 'cercles' }, score: null,
          blocages: [{ rang: 1, code: 'source_bloquee', source: 'zone-flux:entreprises', raison: 'Annuaire des services en échec', chiffres: { sourcesManquantes: 1, objetsLus: 0, responseStatus: 502 } }],
          exports: { csv: '/api/atlas/simulation?cas=ATL-00001&format=csv', texte: '/api/atlas/simulation?cas=ATL-00001&format=texte' },
        }),
      };
    }
    return { ok: true, status: 200, json: async () => payload };
  };
  const app = await loadSimulationModule({ fetchImpl: fetchStub });
  const { api, windowObj } = app;
  assert.ok(api);
  assert.equal(api.ROUTE, '/api/atlas/simulation');
  assert.deepEqual([...api.RENDER_MODES], [...RENDER_MODES]);
  const focusCalls = [];
  windowObj.ATLAS_EXPERIENCE = { focusZone: (target) => { focusCalls.push(target); return true; } };

  const result = await api.runCase('ATL-00051', { id: 'ATL-00051' });
  assert.equal(result.cas.id, 'ATL-00051');
  assert.equal(calls[0], '/api/atlas/simulation?cas=ATL-00051');
  const html = app.getCaptured().html;
  assert.equal(app.getCaptured().key, 'simulation');
  assert.equal(app.getCaptured().title, 'Simulation ATLAS');
  assert.ok(html.includes('ATL-00051'));
  assert.ok(html.includes('Dynamique des prix immobiliers'));
  assert.ok(html.includes('sim-score'));
  assert.ok(html.includes('100'));
  assert.ok(html.includes('Résultat réel'));
  assert.ok(html.includes('sim-preview'));
  assert.ok(html.includes('<svg viewBox="0 0 300 180"'));
  assert.ok(html.includes('sim-legend'));
  assert.ok(html.includes('Legende') || html.includes('Légende'));
  assert.ok(html.includes('sim-table'));
  assert.ok(html.includes('Maille 1-1'));
  assert.ok(html.includes('Sources réelles'));
  assert.ok(html.includes('dvf'));
  assert.ok(html.includes('Envoyer sur le globe'));
  assert.ok(html.includes('Exporter CSV'));
  assert.ok(html.includes('Exporter GeoJSON'));
  assert.ok(html.includes('Exporter PDF'));
  assert.ok(html.includes('Exporter le livrable (texte)'));
  assert.equal(api.state.globeActive, true);
  assert.equal(focusCalls.length, 1);
  assert.equal(focusCalls[0].lat, 48.875);
  assert.equal(focusCalls[0].lon, 2.325);
  assert.equal(focusCalls[0].label, 'ATL-00051');

  const exported = await api.exportCsv();
  assert.equal(exported.filename, 'atlas-simulation-atl-00051-20261217-0905.csv');
  assert.ok(exportsFetched[0].includes('format=csv'));
  assert.equal(app.anchors.length, 1);
  assert.equal(app.anchors[0].download, 'atlas-simulation-atl-00051-20261217-0905.csv');
  assert.equal(app.anchors[0].clicked, true);
  assert.ok(app.toasts.some((message) => message.includes('Export CSV')));

  const exportedGeo = await api.exportGeoJson();
  assert.equal(exportedGeo.filename, 'atlas-simulation-atl-00051-20261217-0905.geojson');
  assert.ok(exportedGeo.text.includes('FeatureCollection'));
  assert.ok(exportsFetched.some((url) => url.includes('format=geojson')));
  assert.equal(app.anchors[1].download, 'atlas-simulation-atl-00051-20261217-0905.geojson');
  assert.ok(app.toasts.some((message) => message.includes('Export GeoJSON')));

  const exportedPdf = await api.exportPdf();
  assert.equal(exportedPdf.filename, 'atlas-simulation-atl-00051-20261217-0905.pdf');
  assert.equal(exportedPdf.bytes, 9);
  assert.ok(exportsFetched.some((url) => url.includes('format=pdf')));
  assert.equal(app.anchors[2].download, 'atlas-simulation-atl-00051-20261217-0905.pdf');
  assert.ok(app.toasts.some((message) => message.includes('Export PDF')));

  mode = 'blocked';
  const blocked = await api.runCase('ATL-00001');
  assert.equal(blocked.ok, false);
  const blockedHtml = app.getCaptured().html;
  assert.ok(blockedHtml.includes('ATL-00001'));
  assert.ok(blockedHtml.includes('Simulation bloquée'));
  assert.ok(blockedHtml.includes('sim-blockages'));
  assert.ok(blockedHtml.includes('<ol>'));
  assert.ok(blockedHtml.includes('source_bloquee'));
  assert.ok(blockedHtml.includes('zone-flux:entreprises'));
  assert.ok(blockedHtml.includes('sourcesManquantes'));
  assert.ok(blockedHtml.includes('Aucun chiffre inventé'));
  assert.equal(blockedHtml.includes('Envoyer sur le globe'), false);
  assert.equal(api.state.globeActive, false);
  assert.ok(api.blocagesHtml(blocked).includes('Blocage') || api.blocagesHtml(blocked).includes('blocage'));
});

function recordingCtx() {
  const ops = [];
  const ctx = {
    fillStyle: '', strokeStyle: '', lineWidth: 1, globalAlpha: 1,
    beginPath() { ops.push({ op: 'beginPath' }); },
    closePath() { ops.push({ op: 'closePath' }); },
    moveTo(x, y) { ops.push({ op: 'moveTo', x, y }); },
    lineTo(x, y) { ops.push({ op: 'lineTo', x, y }); },
    arc(x, y, r) { ops.push({ op: 'arc', x, y, r }); },
    fill() { ops.push({ op: 'fill', color: this.fillStyle, alpha: this.globalAlpha }); },
    stroke() { ops.push({ op: 'stroke', color: this.strokeStyle }); },
    fillText(text, x, y) { ops.push({ op: 'text', text, x, y }); },
    fillRect(x, y, w, h) { ops.push({ op: 'rect', x, y, w, h, color: this.fillStyle }); },
  };
  return { ctx, ops };
}

test('rendu globe VM : les 7 modes dessinent sur desktop 1440×900 et mobile 390 px sans erreur', async () => {
  const app = await loadSimulationModule({ fetchImpl: async () => ({ ok: true, status: 200, json: async () => fixtureResult() }) });
  const { api } = app;
  const desktop = { W: 1440, H: 900, CX: 720, CY: 441, lat: 48.875, lon: 2.325, zoom: 60, lens: 'Carte' };
  const mobile = { W: 390, H: 844, CX: 195, CY: 414, lat: 48.875, lon: 2.325, zoom: 40, lens: 'Carte' };
  const result = fixtureResult();
  for (const cam of [desktop, mobile]) {
    for (const mode of RENDER_MODES) {
      const rendu = fixtureRendu(mode);
      const { ctx, ops } = recordingCtx();
      const drawn = api.drawRendu(ctx, cam, rendu, result);
      assert.equal(drawn, true, `${mode} dessiné (${cam.W}px)`);
      const fills = ops.filter((op) => op.op === 'fill').length;
      const strokes = ops.filter((op) => op.op === 'stroke').length;
      if (mode === 'carte_choroplethe' || mode === 'heatmap') {
        assert.equal(fills, 1, mode);
        assert.ok(strokes >= 1, mode);
        if (mode === 'heatmap') assert.ok(ops.find((op) => op.op === 'fill').alpha <= 0.85);
      }
      if (mode === 'cercles') {
        assert.equal(fills, 1);
        assert.ok(ops.some((op) => op.op === 'arc' && op.r > 4));
      }
      if (mode === 'isochrones') {
        assert.ok(ops.some((op) => op.op === 'arc' && op.r > 0 && op.r < 500), 'rayon isochrone en pixels cohérent');
        assert.ok(ops.some((op) => op.op === 'stroke'));
        assert.ok(fills >= 2);
      }
      if (mode === 'reseau') {
        assert.ok(ops.some((op) => op.op === 'moveTo') && ops.some((op) => op.op === 'lineTo'));
        assert.ok(ops.some((op) => op.op === 'arc'));
      }
      if (mode === 'tournee') {
        assert.ok(ops.some((op) => op.op === 'lineTo'));
        assert.equal(ops.filter((op) => op.op === 'arc').length, 2);
        assert.deepEqual(ops.filter((op) => op.op === 'text').map((op) => op.text), ['1', '2']);
      }
      if (mode === 'tableau_classe') {
        assert.equal(fills, 1);
        assert.ok(ops.some((op) => op.op === 'text' && op.text === '1'));
      }
    }
  }
  const { ctx } = recordingCtx();
  assert.equal(api.drawRendu(ctx, desktop, fixtureRendu('inconnu'), result), false);
  assert.equal(api.draw(ctx, desktop), false, 'aucun rendu sur le globe sans résultat actif');
});

test('panneau catalogue VM : le bouton « Lancer la simulation » lance le cas réel', async () => {
  const source = await readFile(new URL('../public/atlas/catalogue-cas.js', import.meta.url), 'utf8');
  const sample = {
    id: 'ATL-00001', famille: 'Commerce et distribution', secteur: 'Boulangerie-pâtisserie',
    client: 'Coopérative', decision: 'Quelles zones cibler ?', sortie: 'palmarès', sources: ['DVF', 'BAN'],
    pourquoi_pas_maps: '—', livrable: 'Note', prix_indicatif: '2 100 € HT', territoire: "Ain (01)",
    methode: 'Isochrones', simulation: { type: 'isochrones_acces', parametres: { zone: "Ain (01)", niveau: 'departement', seuils: { rayon_km: 12 }, filtres: {}, rendu: 'isochrones' } },
  };
  const payload = {
    ok: true, total: 10000, filtered: 1, page: 1, limit: 20, pages: 1, cases: [sample],
    filters: { q: '', famille: '', secteur: '', type: '', source: '' },
    facets: { families: [], sectors: [], simulationTypes: [], sources: [] },
  };
  let captured = null;
  const runButtons = [];
  const panelEl = {
    querySelector: () => null,
    querySelectorAll: (selector) => {
      if (selector === '[data-cc-run]') return runButtons;
      return [];
    },
  };
  const runButton = {
    dataset: { ccRun: 'ATL-00001' },
    handler: null,
    addEventListener(event, handler) { if (event === 'click') this.handler = handler; },
  };
  runButtons.push(runButton);
  let panelCreated = false;
  const documentStub = { getElementById: (id) => (id === 'panel-catalogue-cas' && panelCreated ? panelEl : null) };
  const runCalls = [];
  const windowObj = {
    document: documentStub,
    panel(key, title, html) { captured = { key, title, html }; panelCreated = true; return panelEl; },
    ATLAS_SIMULATION: { runCase: async (id, item) => { runCalls.push({ id, item }); return null; } },
  };
  const context = vm.createContext({
    window: windowObj, document: documentStub,
    fetch: async () => ({ ok: true, status: 200, json: async () => payload }),
    URLSearchParams, Intl, setTimeout, clearTimeout, console,
  });
  vm.runInContext(source, context, { filename: 'catalogue-cas.js' });
  const api = windowObj.ATLAS_CASE_CATALOGUE;
  api.open();
  await api.load();
  assert.ok(captured.html.includes('Lancer la simulation'));
  assert.ok(captured.html.includes('data-cc-run="ATL-00001"'));
  assert.ok(runButton.handler, 'écouteur du bouton de lancement posé');
  runButton.handler();
  await Promise.resolve();
  assert.equal(runCalls.length, 1);
  assert.equal(runCalls[0].id, 'ATL-00001');
  assert.equal(runCalls[0].item.id, 'ATL-00001');
});
