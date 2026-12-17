import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

import { simulationRoute } from '../scripts/atlas-simulation.mjs';
import { resetCaseCatalogueCache } from '../scripts/atlas-case-catalogue.mjs';
import { queryZoneFlux, resetZoneFluxCaches } from '../src/layers/franceIgn/zoneFlux.js';
import { resetZoneBusinessCaches } from '../src/layers/franceIgn/zoneBusiness.js';

const jsonRes = (value, status = 200) => new Response(JSON.stringify(value), {
  status,
  headers: { 'Content-Type': 'application/json' },
});
const xmlRes = (value, status = 200) => new Response(String(value), {
  status,
  headers: { 'Content-Type': 'application/xml' },
});

function capsXml({ countDefault = 2, href = 'https://data.geopf.fr/wfs' } = {}) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<wfs:WFS_Capabilities version="2.0.0" xmlns:wfs="http://www.opengis.net/wfs/2.0" xmlns:ows="http://www.opengis.net/ows/1.1" xmlns:xlink="http://www.w3.org/1999/xlink">
  <ows:OperationsMetadata>
    <ows:Operation name="GetFeature">
      <ows:DCP><ows:HTTP><ows:Get xlink:href="${href}"/></ows:HTTP></ows:DCP>
      <ows:Parameter name="outputFormat"><ows:AllowedValues><ows:Value>application/json</ows:Value></ows:AllowedValues></ows:Parameter>
      <ows:Constraint name="CountDefault"><ows:DefaultValue>${countDefault}</ows:DefaultValue></ows:Constraint>
    </ows:Operation>
  </ows:OperationsMetadata>
  <FeatureType><Name>SERVICE_TEST:adresses</Name><Title>Données Base Adresse Nationale</Title><Abstract>BAN test</Abstract>
    <DefaultCRS>urn:ogc:def:crs:EPSG::4326</DefaultCRS></FeatureType>
</wfs:WFS_Capabilities>`;
}

function banFixture({ matched = 5, pageSize = 2 } = {}) {
  const rows = Array.from({ length: matched }, (_, i) => ({
    type: 'Feature',
    id: `ban.${i}`,
    geometry: { type: 'Point', coordinates: [0.2 + i * 0.3, 0.5 + (i % 2) * 0.4] },
    properties: { id: `adresse-${i}`, numero: String(i + 1), nom_voie: `Rue ${i + 1}`, code_postal: '00000', nom_commune: 'Test' },
  }));
  const calls = [];
  const fetchImpl = async (url) => {
    const parsed = new URL(String(url));
    calls.push(parsed.href);
    if (parsed.searchParams.get('request') === 'GetCapabilities') return xmlRes(capsXml({ countDefault: pageSize }));
    if (parsed.searchParams.get('request') === 'GetFeature') {
      const start = Number(parsed.searchParams.get('startIndex') || 0);
      const count = Number(parsed.searchParams.get('count') || pageSize);
      const slice = rows.slice(start, start + count);
      return jsonRes({ type: 'FeatureCollection', numberMatched: matched, numberReturned: slice.length, features: slice });
    }
    return new Response('not found', { status: 404 });
  };
  return { calls, fetchImpl, rows };
}

function entreprisesFixture() {
  const categories = [
    { code: '99.99Z', libelle: 'Activité test' },
    { code: '88.88Z', libelle: 'Autre activité' },
  ];
  for (let i = categories.length; i < 732; i += 1) categories.push({ code: `X${String(i).padStart(3, '0')}`, libelle: `Activité test ${i}` });
  const openapi = {
    servers: [{ url: 'https://entreprises.exemple.test' }],
    paths: {
      '/near_point': {
        get: {
          parameters: [
            { name: 'lat', in: 'query', description: 'latitude', schema: { type: 'number' } },
            { name: 'long', in: 'query', description: 'longitude', schema: { type: 'number' } },
            { name: 'radius', in: 'query', description: 'Rayon de recherche en km entre 0.001 et 50 km', schema: { type: 'number' } },
            { name: 'activite_principale', in: 'query', description: 'Code NAF ou APE', schema: { type: 'string' } },
            { name: 'limite_matching_etablissements', in: 'query', description: 'Nombre maximum entre 1 et 100', schema: { type: 'integer' } },
            { name: 'page', in: 'query', description: 'Page demandée', schema: { type: 'integer' } },
            { name: 'per_page', in: 'query', description: 'Résultats par page, limité à 25', schema: { type: 'integer' } },
          ],
        },
      },
    },
  };
  const calls = [];
  const fetchImpl = async (url) => {
    const parsed = new URL(String(url));
    calls.push(parsed.href);
    if (parsed.hostname === 'www.data.gouv.fr' && parsed.pathname === '/api/1/dataservices/') {
      return jsonRes({ data: [{ title: 'API Recherche d’Entreprises', base_api_url: 'https://entreprises.exemple.test' }] });
    }
    if (parsed.hostname === 'www.data.gouv.fr' && parsed.pathname === '/api/1/datasets/') {
      return jsonRes({ data: [{ title: 'Codes NAF INSEE', slug: 'codes-naf-insee', resources: [{ format: 'json', title: 'Référentiel NAF JSON', url: 'https://ref.exemple.test/naf.json' }] }] });
    }
    if (parsed.hostname === 'ref.exemple.test' && parsed.pathname === '/naf.json') return jsonRes({ values: categories });
    if (parsed.hostname === 'entreprises.exemple.test' && parsed.pathname === '/openapi.json') return jsonRes(openapi);
    if (parsed.hostname === 'entreprises.exemple.test' && parsed.pathname === '/near_point') {
      const page = Number(parsed.searchParams.get('page') || 1);
      const perPage = Number(parsed.searchParams.get('per_page') || 25);
      const total = 60;
      const start = (page - 1) * perPage;
      const count = Math.max(0, Math.min(perPage, total - start));
      const results = Array.from({ length: count }, (_, i) => ({
        nom_complet: `Entreprise ${start + i}`,
        siren: String(100000000 + start + i),
        activite_principale: '99.99Z',
        matching_etablissements: [{
          siret: String(10000000000000 + start + i),
          etat_administratif: 'A',
          activite_principale: '99.99Z',
          latitude: 44.8402,
          longitude: 1.5002,
          adresse: `${start + i + 1} rue Test`,
        }],
      }));
      return jsonRes({ results, total_results: total, total_pages: Math.ceil(total / perPage), page, per_page: perPage });
    }
    return new Response('not found', { status: 404 });
  };
  return { calls, fetchImpl };
}

test('étape 43 — BAN : pagination par startIndex bornée en sous-requêtes et curseur progressif', async () => {
  resetZoneFluxCaches();
  const fixture = banFixture({ matched: 5, pageSize: 2 });
  const bbox = [0, 0, 2, 2];
  const first = await queryZoneFlux({
    layerId: 'ban',
    bbox,
    zoom: 500,
    fetchImpl: fixture.fetchImpl,
    clock: () => 1000,
    cache: null,
    startIndex: 0,
    slicePages: 2,
  });
  assert.equal(first.chunked, true);
  assert.equal(first.startIndex, 0);
  assert.equal(first.done, false);
  assert.equal(first.nextStartIndex, 4);
  assert.equal(first.objectsRead, 4);
  assert.equal(first.matched, 5);
  assert.equal(first.complete, false);
  assert.equal(fixture.calls.length, 3, '1 GetCapabilities + 2 pages GetFeature au plus');
  assert.ok(fixture.calls.length <= 50);

  resetZoneFluxCaches();
  const second = await queryZoneFlux({
    layerId: 'ban',
    bbox,
    zoom: 500,
    fetchImpl: fixture.fetchImpl,
    clock: () => 1000,
    cache: null,
    startIndex: 4,
    slicePages: 2,
  });
  assert.equal(second.done, true);
  assert.equal(second.nextStartIndex, null);
  assert.equal(second.objectsRead, 1);
  assert.equal(second.complete, true);
  assert.equal(fixture.calls.length, 6);

  await assert.rejects(
    () => queryZoneFlux({ layerId: 'ban', bbox, fetchImpl: fixture.fetchImpl, cache: null, startIndex: 1, slicePages: 2 }),
    /Curseur WFS invalide/,
  );
});

test('étape 43 — unité zone-flux BAN : réponse compacte agrégée, sans features brutes, curseur et done', async () => {
  resetZoneFluxCaches();
  const fixture = banFixture({ matched: 5, pageSize: 2 });
  const runUnit = async (curseur) => simulationRoute(
    new Request(`https://sextant.test/api/atlas/simulation?type=charge_voirie&unite=zone-flux&couche=ban&bbox=0,0,2,2&grille=2&curseur=${curseur}&slicePages=2`),
    {},
    { fetchImpl: fixture.fetchImpl, clock: () => 1000 },
  );
  const firstRes = await runUnit(0);
  assert.equal(firstRes.status, 200);
  const first = await firstRes.json();
  assert.equal(first.ok, true);
  assert.equal(first.unite, 'zone-flux');
  assert.equal(first.couche, 'ban');
  assert.equal(first.agregat, true);
  assert.ok(Array.isArray(first.cellules));
  assert.equal('features' in first, false, 'aucune feature brute renvoyée');
  assert.equal(first.done, false);
  assert.equal(first.nextCurseur, 4);
  assert.equal(first.curseur.suivant, 4);
  assert.equal(first.compteurs.objetsLus, 4);
  assert.equal(first.compteurs.matched, 5);
  assert.ok(fixture.calls.length <= 50);

  resetZoneFluxCaches();
  const second = await (await runUnit(4)).json();
  assert.equal(second.done, true);
  assert.equal(second.nextCurseur, null);
  assert.equal(second.compteurs.objetsLus, 1);
  const totalCellules = second.cellules.reduce((sum, cell) => sum + cell.compte, 0);
  assert.equal(totalCellules, 1);
});

test('étape 43 — unité zone-flux entreprises : pagination par startPage et agrégat compact', async () => {
  resetZoneFluxCaches();
  resetZoneBusinessCaches();
  const fixture = entreprisesFixture();
  const bbox = [1.5, 44.84, 1.5004, 44.8404];
  const url = (startPage) => `https://sextant.test/api/atlas/simulation?type=charge_voirie&unite=zone-flux&couche=entreprises&bbox=${bbox.join(',')}&grille=2&nafCode=99.99Z&curseur=${startPage}&slicePages=2`;
  const firstRes = await simulationRoute(new Request(url(1)), {}, { fetchImpl: fixture.fetchImpl, clock: () => 1000 });
  assert.equal(firstRes.status, 200);
  const first = await firstRes.json();
  assert.equal(first.ok, true);
  assert.equal(first.unite, 'zone-flux');
  assert.equal(first.agregat, true);
  assert.equal(first.done, false);
  assert.equal(first.nextCurseur, 3);
  assert.equal(first.nextPage, 3);
  assert.equal(first.compteurs.objetsLus, 50, '50 unités légales lues sur 2 pages de 25');
  assert.equal(first.compteurs.matched, 60);
  assert.ok(first.cellules.length >= 1);
  assert.equal('features' in first, false);
  assert.ok(fixture.calls.filter((u) => u.includes('/near_point')).length === 2);
  assert.ok(fixture.calls.length <= 50, `sous-requêtes unité entreprises = ${fixture.calls.length}`);

  resetZoneFluxCaches();
  resetZoneBusinessCaches();
  const before = fixture.calls.length;
  const second = await (await simulationRoute(new Request(url(3)), {}, { fetchImpl: fixture.fetchImpl, clock: () => 1000 })).json();
  assert.equal(second.done, true);
  assert.equal(second.nextCurseur, null);
  assert.equal(second.compteurs.objetsLus, 10);
  assert.ok(fixture.calls.slice(before).length <= 50, `sous-requêtes 2e unité = ${fixture.calls.length - before}`);
  assert.equal(fixture.calls.slice(before).filter((u) => u.includes('/near_point')).length, 1);
});

test('étape 43 — plan d’orchestration : couches, WFS, grille et curseurs initiaux sans appel externe', async () => {
  resetCaseCatalogueCache();
  let calls = 0;
  const res = await simulationRoute(
    new Request('https://sextant.test/api/atlas/simulation?type=charge_voirie&bbox=0,0,2,2&unite=plan'),
    {},
    { fetchImpl: async () => { calls += 1; throw new Error('aucun appel externe attendu'); } },
  );
  assert.equal(res.status, 200);
  const plan = await res.json();
  assert.equal(calls, 0);
  assert.equal(plan.ok, true);
  assert.equal(plan.unite, 'plan');
  assert.equal(plan.orchestre, true);
  assert.deepEqual(plan.couches, [
    { couche: 'entreprises', curseurInitial: 1 },
    { couche: 'ban', curseurInitial: 0 },
  ]);
  assert.deepEqual(plan.wfs, [{ couche: 'roads', curseurInitial: 0 }]);
  assert.equal(plan.grille, 5);
  assert.deepEqual(plan.bbox, [0, 0, 2, 2]);
});

test('étape 43 — assemblage POST : reconstruit le résultat moteur depuis les cellules fusionnées, sans source externe', async () => {
  let calls = 0;
  const corps = {
    cas: null,
    type: 'charge_voirie',
    zone: 'Zone test',
    niveau: 'commune',
    seuils: {},
    filtres: { maille: 'commune' },
    rendu: 'tableau_classe',
    bbox: [0, 0, 2, 2],
    origine: { label: 'Test', source: 'test' },
    nafInfo: null,
    agregats: {
      couches: {
        entreprises: {
          ok: true,
          cellules: [{ row: 0, col: 0, compte: 2, metriques: { etablissements: 2 }, sommes: {}, moyennes: {}, exemples: ['A', 'B'] }],
          horsBbox: 0,
          compteurs: { objets: 2, objetsLus: 4, matched: 4, pages: 2, bytes: 100, latencyMs: 10 },
          source: { name: 'Source entreprises', endpoint: 'https://x.test/e', license: 'LO' },
        },
        ban: {
          ok: true,
          cellules: [{ row: 0, col: 0, compte: 3, metriques: { adresses: 3 }, sommes: {}, moyennes: {}, exemples: ['1 Rue A'] }],
          horsBbox: 0,
          compteurs: { objets: 3, objetsLus: 3, matched: 3, pages: 1, bytes: 50, latencyMs: 5 },
          source: { name: 'Source BAN', endpoint: 'https://x.test/b', license: 'LO' },
        },
      },
      wfs: {
        roads: {
          ok: true,
          cellules: [{ row: 0, col: 0, compte: 5, metriques: { routes: 5 }, sommes: {}, moyennes: {}, exemples: ['Route 1'] }],
          horsBbox: 0,
          compteurs: { objets: 5, objetsLus: 5, matched: 5, pages: 1, bytes: 80, latencyMs: 8 },
          source: { name: 'Source routes', endpoint: 'https://x.test/r', license: 'LO' },
        },
      },
    },
  };
  const res = await simulationRoute(
    new Request('https://sextant.test/api/atlas/simulation?unite=assemblage&format=json', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(corps),
    }),
    {},
    { fetchImpl: async () => { calls += 1; throw new Error('aucun appel externe attendu'); } },
  );
  assert.equal(calls, 0);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.statut, 'resultat');
  assert.equal(body.type, 'charge_voirie');
  assert.equal(body.totaux.objetsLus, 5, '2 établissements + 3 adresses : même clé de couche que le moteur direct');
  assert.equal(body.tableau.lignes.length, 1);
  assert.equal(body.tableau.lignes[0].metriques.etablissements, 2);
  assert.equal(body.tableau.lignes[0].metriques.adresses, 3);
  assert.equal(body.sources.find((s) => s.couche === 'wfs:roads').objets, 5);
  const sources = new Map(body.sources.map((s) => [s.couche, s]));
  assert.equal(sources.get('entreprises').objetsLus, 4, 'compteur source = lignes lues, comme en direct');
  assert.equal(sources.get('entreprises').objets, 2, 'objets retenus = établissements agrégés');
  assert.equal(sources.get('ban').source, 'Source BAN');
  assert.equal(sources.get('wfs:roads').objets, 5);

  const csvRes = await simulationRoute(
    new Request('https://sextant.test/api/atlas/simulation?unite=assemblage&format=csv', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(corps),
    }),
    {},
    { fetchImpl: async () => { calls += 1; throw new Error('aucun appel externe attendu'); } },
  );
  assert.equal(csvRes.status, 200);
  assert.match(csvRes.headers.get('Content-Type'), /^text\/csv/);
  assert.match(await csvRes.text(), /charge_voirie/);
});

test('étape 43 — orchestrateur client : plan, unités avec reprise, fusion des cellules et assemblage', async () => {
  const code = readFileSync(new URL('../public/atlas/simulation-orchestre.js', import.meta.url), 'utf8');
  const requests = [];
  let banAttempts = 0;
  const fakeFetch = async (url, init = {}) => {
    const parsed = new URL(String(url), 'https://atlas.test');
    requests.push({ path: `${parsed.pathname}${parsed.search}`, method: init.method || 'GET' });
    const unite = parsed.searchParams.get('unite');
    if (unite === 'plan') {
      return jsonRes({
        ok: true,
        unite: 'plan',
        orchestre: true,
        cas: 'ATL-TEST',
        type: 'charge_voirie',
        libelle: 'Charge de voirie',
        bbox: [0, 0, 2, 2],
        origine: { label: 'Test', source: 'test' },
        grille: 2,
        params: { zone: 'Zone test', niveau: 'commune', seuils: {}, filtres: { maille: 'commune' }, rendu: 'reseau', critere_score: null, sources: ['Test'] },
        couches: [
          { couche: 'entreprises', curseurInitial: 1 },
          { couche: 'ban', curseurInitial: 0 },
        ],
        wfs: [{ couche: 'roads', curseurInitial: 0 }],
        nafInfo: { code: '99.99Z', label: 'Activité test', categoriesLues: 732 },
        naf: { code: '99.99Z', label: 'Activité test' },
      });
    }
    if (unite === 'zone-flux') {
      const couche = parsed.searchParams.get('couche');
      const curseur = Number(parsed.searchParams.get('curseur'));
      if (couche === 'entreprises') {
        const count = curseur === 1 ? 2 : 1;
        const done = curseur !== 1;
        return jsonRes({
          ok: true,
          unite: 'zone-flux',
          couche,
          agregat: true,
          cellules: [{ row: 0, col: 0, compte: count, metriques: { etablissements: count }, sommes: {}, moyennes: {}, exemples: [] }],
          horsBbox: 0,
          nextCurseur: done ? null : 2,
          done,
          compteurs: { objets: count, objetsLus: count, matched: 3, pages: 1, bytes: 10, latencyMs: 1 },
          source: { name: 'Source entreprises', endpoint: 'e', license: 'LO' },
        });
      }
      banAttempts += 1;
      if (banAttempts === 1) return new Response('panne', { status: 522 });
      const done = curseur === 4;
      return jsonRes({
        ok: true,
        unite: 'zone-flux',
        couche,
        agregat: true,
        cellules: [{ row: 0, col: 0, compte: done ? 1 : 2, metriques: { adresses: done ? 1 : 2 }, sommes: {}, moyennes: {}, exemples: [] }],
        horsBbox: 1,
        nextCurseur: done ? null : 4,
        done,
        compteurs: { objets: done ? 1 : 2, objetsLus: done ? 1 : 2, matched: 3, pages: 1, bytes: 10, latencyMs: 1 },
        source: { name: 'Source BAN', endpoint: 'b', license: 'LO' },
      });
    }
    if (unite === 'wfs') {
      return jsonRes({
        ok: true,
        unite: 'wfs',
        couche: 'roads',
        agregat: true,
        cellules: [{ row: 0, col: 0, compte: 4, metriques: { routes: 4 }, sommes: {}, moyennes: {}, exemples: [] }],
        horsBbox: 0,
        nextCurseur: null,
        nextStartIndex: null,
        done: true,
        objects: 4,
        objectsRead: 4,
        matched: 4,
        pages: 1,
        bytes: 10,
        latencyMs: 1,
        source: { name: 'Source routes', endpoint: 'r', license: 'LO' },
      });
    }
    if (unite === 'assemblage') {
      const body = JSON.parse(init.body || '{}');
      assert.equal(body.type, 'charge_voirie');
      assert.equal(body.cas, 'ATL-TEST');
      assert.equal(body.agregats.couches.entreprises.cellules[0].compte, 3);
      assert.equal(body.agregats.couches.ban.cellules[0].compte, 3);
      assert.equal(body.agregats.couches.ban.horsBbox, 2);
      assert.equal(body.agregats.wfs.roads.cellules[0].compte, 4);
      const format = parsed.searchParams.get('format');
      if (format === 'csv') return new Response('csv-test', { status: 200, headers: { 'Content-Type': 'text/csv', 'Content-Disposition': 'attachment; filename="test.csv"' } });
      return jsonRes({ ok: true, statut: 'resultat', type: 'charge_voirie', cas: { id: 'ATL-TEST' }, totaux: { objetsLus: 10 }, sources: [] });
    }
    return new Response('not found', { status: 404 });
  };
  const sandbox = { window: null, URL, URLSearchParams, setTimeout, console };
  sandbox.window = {
    location: { href: 'https://sextant.test/atlas/' },
    fetch: fakeFetch,
  };
  sandbox.globalThis = sandbox.window;
  vm.runInNewContext(code, sandbox);
  const api = sandbox.window.ATLAS_SIMULATION_ORCHESTRE;
  assert.equal(typeof api.orchestrer, 'function');
  assert.equal(api.doitOrchestrer('/api/atlas/simulation?cas=ATL-TEST'), true);
  assert.equal(api.doitOrchestrer('/api/atlas/simulation?cas=ATL-TEST&format=csv'), false);
  assert.equal(api.doitOrchestrer('/api/atlas/simulation?cas=ATL-TEST&unite=plan'), false);
  assert.equal(api.doitOrchestrer('/api/autre'), false);

  const out = await api.orchestrer('/api/atlas/simulation?cas=ATL-TEST', {
    fetcher: fakeFetch,
    parallellisme: 2,
    tentatives: 3,
  });
  assert.equal(out.orchestre, true);
  assert.equal(out.result.ok, true);
  assert.equal(out.unites, 5, '2 entreprises + 2 BAN + 1 WFS (la reprise n’ajoute pas d’unité)');
  assert.equal(banAttempts, 3, 'BAN rejoué après la panne 522 puis terminé');
  assert.equal(requests.filter((r) => r.path.includes('unite=plan')).length, 1);
  assert.equal(requests.filter((r) => r.path.includes('unite=assemblage') && r.method === 'POST').length, 1);
  assert.ok(requests.filter((r) => r.path.includes('unite=zone-flux')).length >= 5);

  const csv = await api.exporter('csv');
  assert.ok(csv);
  assert.equal(csv.status, 200);
  assert.equal(await csv.text(), 'csv-test');
  assert.ok(requests.some((r) => r.path.includes('unite=assemblage') && r.path.includes('format=csv') && r.method === 'POST'));
});

test('étape 43 — front : simulation.js utilise l’orchestrateur, sans toucher index.html ni ai-workspace.js', () => {
  const sim = readFileSync(new URL('../public/atlas/simulation.js', import.meta.url), 'utf8');
  const boot = readFileSync(new URL('../public/atlas/boot-deferred.js', import.meta.url), 'utf8');
  const orch = readFileSync(new URL('../public/atlas/simulation-orchestre.js', import.meta.url), 'utf8');
  assert.match(sim, /ATLAS_SIMULATION_ORCHESTRE/);
  assert.match(sim, /orchestrateur\.orchestrer/);
  assert.match(sim, /orchestrateur\.exporter/);
  assert.match(boot, /simulation-orchestre\.js/);
  assert.match(orch, /unite=assemblage/);
  assert.match(orch, /unite', 'plan'/);
  assert.doesNotMatch(orch, /ai-workspace/);
});
