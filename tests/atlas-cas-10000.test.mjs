import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

import {
  CASE_CATALOGUE_LIMIT,
  caseHaystack,
  normalizeText,
} from '../src/layers/atlas/caseCatalogue.js';
import {
  CASE_CATALOGUE_ROUTE,
  caseCatalogueRoute,
  resetCaseCatalogueCache,
} from '../scripts/atlas-case-catalogue.mjs';
import { verifyAtlasCases } from '../scripts/verify-atlas-cases.mjs';
import worker from '../scripts/site-worker.mjs';

const catalogueDir = new URL('../public/atlas/catalogue-cas/', import.meta.url);

function mockEnv({ failShard = null, failAll = false } = {}) {
  let reads = 0;
  const assets = {
    fetch: async (request) => {
      reads += 1;
      let url;
      try { url = new URL(request.url); } catch { return new Response('bad', { status: 400 }); }
      if (failAll) return new Response('assets hors ligne', { status: 503 });
      if (url.origin !== 'https://atlas.local' || !url.pathname.startsWith('/atlas/catalogue-cas/')) {
        return new Response('not found', { status: 404 });
      }
      const file = url.pathname.slice('/atlas/catalogue-cas/'.length);
      if (!/^[a-zA-Z0-9_.-]+\.json$/.test(file) || (failShard && file === failShard)) {
        return new Response('missing', { status: 404 });
      }
      try {
        const text = await readFile(new URL(file, catalogueDir), 'utf8');
        return new Response(text, { headers: { 'Content-Type': 'application/json' } });
      } catch {
        return new Response('missing', { status: 404 });
      }
    },
  };
  return { env: { ASSETS: assets }, reads: () => reads };
}

const route = (path, env, init) => caseCatalogueRoute(new Request('https://sextant.test' + path, init), env);

test('catalogue 10 000 cas : vérification complète, unicité et couverture', async () => {
  const report = await verifyAtlasCases();
  assert.equal(report.ok, true, report.errors.join('\n'));
  assert.equal(report.cases, CASE_CATALOGUE_LIMIT);
  assert.equal(report.uniqueIds, 10000);
  assert.equal(report.uniqueKeys, 10000);
  assert.equal(report.duplicateKeys, 0);
  assert.equal(report.duplicateIds, 0);
  assert.equal(report.families, 20);
  assert.equal(report.sectors, 80);
  assert.equal(report.simulationTypes, 42);
  assert.equal(report.simulationTypesCovered, 42);
  assert.equal(report.shards, 10);
  assert.equal(report.shardsDeclared, 10);
  assert.ok(report.sourcesUsed >= 50);
  assert.ok(report.sourcesMin >= 3);
  assert.ok(report.territoires.distincts === 205);
  assert.ok(report.territoires.casesParScope.metropole > 0);
  assert.ok(report.territoires.casesParScope.dom > 0);
  assert.ok(report.territoires.casesParScope.etranger > 0);
  for (const niveau of ['departement', 'commune', 'epci']) assert.ok(report.territoires.niveaux[niveau] > 0, niveau);
  assert.ok(report.territoires.pays >= 20);
});

test('route GET /api/atlas/catalogue-cas : pagination, filtres, recherche et cache par ASSETS', async () => {
  resetCaseCatalogueCache();
  const { env, reads } = mockEnv();
  assert.equal(await route('/api/autre', env), null);

  let response = await route(CASE_CATALOGUE_ROUTE, env);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.total, 10000);
  assert.equal(body.filtered, 10000);
  assert.equal(body.page, 1);
  assert.equal(body.limit, 40);
  assert.equal(body.pages, 250);
  assert.equal(body.cases.length, 40);
  assert.equal(body.facets.families.length, 20);
  assert.equal(body.facets.simulationTypes.length, 42);
  assert.equal(body.facets.sources.length, 52);
  assert.equal(body.meta.shardsRead, 10);
  assert.equal(reads(), 11, 'index + 10 shards lus une fois');
  assert.equal(body.cases[0].id, 'ATL-00001');
  assert.equal(body.cases[0].simulation.parametres.zone, body.cases[0].territoire);

  response = await route(CASE_CATALOGUE_ROUTE + '?page=2&limit=5', env);
  const page2 = await response.json();
  assert.equal(page2.page, 2);
  assert.equal(page2.limit, 5);
  assert.equal(page2.cases.length, 5);
  assert.notEqual(page2.cases[0].id, body.cases[0].id);
  assert.equal(reads(), 11, 'cache : aucun nouvel asset lu');

  const expectedIso = body.facets.simulationTypes.find((t) => t.id === 'isochrones_acces').count;
  response = await route(CASE_CATALOGUE_ROUTE + '?type=isochrones_acces&limit=999', env);
  const iso = await response.json();
  assert.equal(iso.filtered, expectedIso);
  assert.equal(iso.limit, 200);
  assert.equal(iso.pages, Math.ceil(expectedIso / 200));
  assert.ok(iso.cases.every((c) => c.simulation.type === 'isochrones_acces'));

  response = await route(CASE_CATALOGUE_ROUTE + '?famille=Commerce%20et%20distribution&source=DVF&page=999', env);
  const combo = await response.json();
  assert.ok(combo.filtered > 0);
  assert.equal(combo.page, combo.pages);
  assert.ok(combo.cases.every((c) => c.famille === 'Commerce et distribution' && c.sources.includes('DVF')));

  response = await route(CASE_CATALOGUE_ROUTE + '?q=boulangerie%20patisserie', env);
  const text = await response.json();
  assert.ok(text.filtered > 0);
  const loose = (value) => value.replace(/[^a-z0-9]+/g, ' ').trim();
  assert.ok(text.cases.every((c) => loose(caseHaystack(c)).includes(loose(normalizeText('boulangerie-pâtisserie')))));

  response = await route(CASE_CATALOGUE_ROUTE + '?q=aucun-cas-correspondant-xyz', env);
  const empty = await response.json();
  assert.equal(empty.filtered, 0);
  assert.equal(empty.cases.length, 0);
  assert.equal(empty.pages, 1);

  response = await route(CASE_CATALOGUE_ROUTE, env, { method: 'HEAD' });
  assert.equal(response.status, 200);
  assert.equal(await response.text(), '');

  response = await route(CASE_CATALOGUE_ROUTE, env, { method: 'POST' });
  assert.equal(response.status, 405);
  response = await route(CASE_CATALOGUE_ROUTE + '?format=xml', env);
  assert.equal(response.status, 400);
});

test('route CSV : export filtré complet, BOM, en-têtes et nom de fichier daté', async () => {
  resetCaseCatalogueCache();
  const { env } = mockEnv();
  const response = await route(CASE_CATALOGUE_ROUTE + '?famille=Commerce%20et%20distribution&format=csv', env);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('Content-Type'), /^text\/csv; charset=utf-8$/);
  assert.match(response.headers.get('Content-Disposition'), /^attachment; filename="atlas-cas-10000-\d{8}-\d{4}\.csv"$/);
  assert.equal(response.headers.get('X-Atlas-Total'), '10000');
  assert.equal(response.headers.get('X-Atlas-Filtered'), '500');
  const bytes = new Uint8Array(await response.arrayBuffer());
  assert.deepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf], 'BOM UTF-8');
  const csv = new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);
  assert.ok(csv.startsWith('\uFEFF'));
  const lines = csv.slice(1).split('\r\n');
  assert.equal(lines.length, 502, 'en-tête + 500 lignes + fin');
  assert.equal(lines[0].split(',').length, 21);
  assert.match(lines[0], /^id,famille,secteur,client,decision/);
  assert.match(lines[1], /^ATL-/);
  assert.match(lines[1], /,Commerce et distribution,/);

  const small = await route(CASE_CATALOGUE_ROUTE + '?q=ATL-00001&format=csv', env);
  const smallCsv = await small.text();
  assert.equal(smallCsv.slice(1).split('\r\n').length, 3);
  assert.equal(small.headers.get('X-Atlas-Filtered'), '1');

  const head = await route(CASE_CATALOGUE_ROUTE + '?format=csv', env, { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  assert.match(head.headers.get('Content-Disposition'), /atlas-cas-10000-/);
});

test('route : blocages chiffrés 503 quand les assets manquent ou sont incomplets', async () => {
  resetCaseCatalogueCache();
  let response = await route(CASE_CATALOGUE_ROUTE, {});
  assert.equal(response.status, 503);
  let body = await response.json();
  assert.equal(body.ok, false);
  assert.equal(body.blocked.reason, 'assets_non_relies');
  assert.equal(body.blocked.shardsRead, 0);
  assert.equal(body.blocked.shardsTotal, 0);

  resetCaseCatalogueCache();
  response = await route(CASE_CATALOGUE_ROUTE, mockEnv({ failShard: 'index.json' }).env);
  assert.equal(response.status, 503);
  body = await response.json();
  assert.equal(body.blocked.reason, 'asset_introuvable');
  assert.equal(body.blocked.shardsTotal, 0);
  assert.match(body.blocked.erreur, /index\.json/);

  resetCaseCatalogueCache();
  response = await route(CASE_CATALOGUE_ROUTE, mockEnv({ failShard: 'cases-08.json' }).env);
  assert.equal(response.status, 503);
  body = await response.json();
  assert.equal(body.blocked.reason, 'asset_introuvable');
  assert.equal(body.blocked.shardsRead, 7);
  assert.equal(body.blocked.shardsTotal, 10);
  assert.ok(body.blocked.bytes > 0);
  assert.match(body.blocked.chemin, /cases-08\.json$/);

  resetCaseCatalogueCache();
  response = await route(CASE_CATALOGUE_ROUTE, mockEnv({ failAll: true }).env);
  assert.equal(response.status, 503);
  body = await response.json();
  assert.equal(body.blocked.reason, 'asset_introuvable');
});

test('Worker et middleware HTTP : route catalogue branchée sans toucher aux assets statiques', async () => {
  resetCaseCatalogueCache();
  const { env } = mockEnv();
  const response = await worker.fetch(new Request('https://sextant.test/api/atlas/catalogue-cas?limit=1&source=DVF'), env);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.total, 10000);
  assert.equal(body.limit, 1);
  assert.equal(body.cases.length, 1);
  assert.ok(body.cases[0].sources.includes('DVF'));

  const httpSource = await readFile(new URL('../scripts/atlas-http.mjs', import.meta.url), 'utf8');
  assert.ok(httpSource.includes("'/api/atlas/catalogue-cas'"));
  assert.match(httpSource, /atlas\\\/catalogue-cas/);
  const workerSource = await readFile(new URL('../scripts/site-worker.mjs', import.meta.url), 'utf8');
  assert.ok(workerSource.includes('CASE_CATALOGUE_ROUTE'));
});

test('panneau ATLAS : ouverture depuis le hub, recherche, filtres, export CSV et erreur chiffrée', async () => {
  const source = await readFile(new URL('../public/atlas/catalogue-cas.js', import.meta.url), 'utf8');
  const sample = {
    id: 'ATL-00001',
    famille: 'Commerce et distribution',
    secteur: 'Boulangerie-pâtisserie',
    client: 'Président d’une coopérative de boulangers',
    decision: "Quelles zones cibler dans le département de l'Ain (01) ?",
    sortie: 'palmarès de communes (carte choroplèthe).',
    sources: ['DVF', 'BAN', 'SIRENE'],
    pourquoi_pas_maps: 'Google Maps affiche des lieux, mais ne croise pas DVF, BAN et SIRENE.',
    livrable: 'Note de ciblage.',
    prix_indicatif: '2 100 € HT',
    territoire: "Département de l'Ain (01)",
    territoire_code: 'FR-DEP-01',
    methode: "Isochrones d'accessibilité",
    simulation: {
      type: 'isochrones_acces',
      parametres: {
        zone: "Département de l'Ain (01)",
        niveau: 'departement',
        critere_score: 'score d’accessibilité',
        seuils: { rayon_km: 12 },
        filtres: { activite: 'boulangerie-pâtisserie', taille: 'TPE', maille: 'commune', periode: '2021-2026' },
        rendu: 'isochrones',
      },
    },
  };
  const payload = {
    ok: true,
    total: 10000,
    filtered: 1,
    page: 1,
    limit: 20,
    pages: 1,
    cases: [sample],
    filters: { q: '', famille: '', secteur: '', type: '', source: '' },
    facets: {
      families: [{ id: 'commerce', label: 'Commerce et distribution', count: 500 }],
      sectors: [{ label: 'Boulangerie-pâtisserie', famille: 'Commerce et distribution', count: 125 }],
      simulationTypes: [{ id: 'isochrones_acces', label: "Isochrones d'accessibilité", rendus: ['isochrones'], count: 250 }],
      sources: [{ id: 'dvf', nom: 'DVF', libelle: 'Demandes de valeurs foncières', statut: 'présent', portee: 'France', count: 6301 }],
    },
  };
  let panelCreated = false;
  let captured = null;
  const panelEl = {
    querySelector: () => null,
    querySelectorAll: () => [],
  };
  const documentStub = {
    getElementById: (id) => (id === 'panel-catalogue-cas' && panelCreated ? panelEl : null),
  };
  const windowObj = {
    document: documentStub,
    panel(key, title, html) {
      captured = { key, title, html };
      panelCreated = true;
      return panelEl;
    },
  };
  const calls = [];
  let mode = 'ok';
  const fetchStub = async (url) => {
    calls.push(String(url));
    if (mode === 'error') {
      return {
        ok: false,
        status: 503,
        json: async () => ({
          ok: false,
          error: 'Catalogue des cas indisponible',
          blocked: { reason: 'asset_introuvable', shardsRead: 0, shardsTotal: 10, bytes: 0 },
        }),
      };
    }
    return { ok: true, status: 200, json: async () => payload };
  };
  const context = vm.createContext({
    window: windowObj,
    document: documentStub,
    fetch: fetchStub,
    URLSearchParams,
    Intl,
    setTimeout,
    clearTimeout,
    console,
  });
  vm.runInContext(source, context, { filename: 'catalogue-cas.js' });

  const api = windowObj.ATLAS_CASE_CATALOGUE;
  assert.ok(api);
  assert.equal(windowObj.atlasCatalogueCas, api.open);
  assert.equal(api.ROUTE, '/api/atlas/catalogue-cas');
  assert.equal(api.PAGE_SIZE, 20);
  assert.equal(api.exportUrl(), '/api/atlas/catalogue-cas?format=csv');

  api.open();
  await api.load();
  assert.equal(calls[0], '/api/atlas/catalogue-cas?page=1&limit=20');
  assert.equal(captured.key, 'catalogue-cas');
  assert.equal(captured.title, 'Catalogue des cas B2B');
  assert.ok(captured.html.includes('10 000 cas'));
  assert.ok(captured.html.includes('ATL-00001'));
  assert.ok(captured.html.includes('Boulangerie-pâtisserie'));
  assert.ok(captured.html.includes('Ain (01)'));
  assert.ok(captured.html.includes('href="/api/atlas/catalogue-cas?format=csv"'));
  assert.ok(captured.html.includes('Exporter CSV'));
  assert.equal(api.state.data.total, 10000);
  assert.equal(api.state.error, null);

  await api.setFilters({ q: 'isochrones', type: 'isochrones_acces', source: 'DVF' });
  const lastCall = calls[calls.length - 1];
  assert.match(lastCall, /q=isochrones/);
  assert.match(lastCall, /type=isochrones_acces/);
  assert.match(lastCall, /source=DVF/);
  assert.match(lastCall, /page=1/);
  assert.match(api.exportUrl(), /format=csv/);
  assert.match(api.exportUrl(), /q=isochrones/);

  mode = 'error';
  await api.load();
  assert.match(api.state.error, /asset_introuvable/);
  assert.match(api.state.error, /0\/10 shards/);
  assert.ok(captured.html.includes('cc-error'));
  assert.ok(captured.html.includes('Catalogue des cas indisponible'));
});

test('front : le script, le style et l’entrée hub sont présents dans index.html', async () => {
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /<script type="text\/plain" src="\/atlas\/catalogue-cas\.js\?v=[^"]+"><\/script>/);
  assert.match(html, /<link rel="atlas-stylesheet" href="\/atlas\/catalogue-cas\.css\?v=[^"]+">/);
  const hub = await readFile(new URL('../public/atlas/hub.js', import.meta.url), 'utf8');
  assert.ok(hub.includes('ATLAS_CASE_CATALOGUE'));
  assert.ok(hub.includes("'Catalogue des cas B2B'"));
  const css = await readFile(new URL('../public/atlas/catalogue-cas.css', import.meta.url), 'utf8');
  assert.ok(css.includes('.cc-root'));
  assert.ok(css.includes('@media(max-width:600px)'));
});
