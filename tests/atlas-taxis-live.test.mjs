import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { once } from 'node:events';
import worker from '../scripts/site-worker.mjs';
import { atlasHttp } from '../scripts/atlas-http.mjs';

const catalog = JSON.parse(readFileSync('public/atlas/taxis/sources.json', 'utf8'));
const taxisScript = readFileSync('public/atlas/taxis-live.js', 'utf8');
const placeSheetScript = readFileSync('public/atlas/place-sheet.js', 'utf8');
const discoverScript = readFileSync('scripts/discover-taxis.mjs', 'utf8');

function localAsset(request) {
  const pathname = new URL(request.url).pathname;
  if (pathname !== '/atlas/taxis/sources.json') return new Response('absent', { status: 404 });
  return Response.json(catalog);
}
const env = { ASSETS: { fetch: localAsset } };

test('découverte taxis : 12 sources françaises, 4 étrangères, VTC bloqué à 0/0/71, aucun jeu ni ville en dur', () => {
  assert.equal(catalog.totals.sources, 16);
  assert.equal(catalog.totals.points, 4138);
  assert.equal(catalog.totals.taxis.sources, 16);
  assert.equal(catalog.totals.taxis.points, 4138);
  assert.equal(catalog.totals.foreign.sources, 4);
  assert.equal(catalog.totals.foreign.points, 709);
  const domesticSources = catalog.sources.filter(source => !source.foreign);
  assert.equal(domesticSources.length, 12);
  assert.equal(domesticSources.reduce((sum, source) => sum + source.pointsCount, 0), 3429);
  assert.equal(catalog.totals.derivedPoints, 34);
  assert.equal(catalog.totals.errors, 1);
  assert.equal(catalog.totals.resources.failed, 3);
  assert.equal(catalog.totals.resources.skipped, 3);
  assert.equal(catalog.vtc.sources, 0);
  assert.equal(catalog.vtc.points, 0);
  assert.equal(catalog.vtc.examinedDatasets, 71);
  assert.equal(catalog.vtc.blocker.detail, '0 source ouverte, 0 point, 71 jeux examinés');
  assert.ok(catalog.blockers.some(blocker => blocker.kind === 'vtc' && blocker.detail === '0 source ouverte, 0 point, 71 jeux examinés'));
  assert.ok(Array.isArray(catalog.blockedSources));
  assert.ok(catalog.blockedSources.some(entry => entry.id === 'overpass' && entry.lifted === true));
  assert.ok(catalog.blockedSources.some(entry => entry.id === 'le.taxi' && /ENOTFOUND/.test(entry.reason)));
  assert.ok(catalog.blockedSources.some(entry => entry.id === 'data.gov.il' && entry.status === 403));
  assert.equal(catalog.totals.liftedSources, 1);
  assert.ok(catalog.blockers.some(blocker => blocker.kind === 'errors' && blocker.count === 1));
  assert.equal(catalog.errors.length, 1);
  assert.equal(catalog.errors[0].name, "Stations de taxis sur la commune d'Anglet");
  assert.equal(catalog.errors[0].reason, 'HTTP 404');
  assert.equal(catalog.errors[0].attempts, 3);
  const byName = new Map(catalog.sources.map(source => [source.name, source]));
  assert.equal(byName.get('Stations de taxi OpenStreetMap (France)').pointsCount, 1626);
  assert.equal(byName.get('Stations de taxi en France').pointsCount, 914);
  assert.equal(byName.get('Stations de taxi en France').capacityCount, 741);
  assert.equal(byName.get('Stations de taxi').pointsCount, 420);
  assert.equal(byName.get('Stations Taxi de la Métropole de Lyon').pointsCount, 111);
  assert.equal(byName.get('Stations de taxi sur le territoire du SMMAG').pointsCount, 92);
  assert.equal(byName.get('Marseille - Localisation des stations de taxis').pointsCount, 82);
  assert.equal(byName.get('Stations de taxis Métropole Rouen Normandie').pointsCount, 49);
  assert.equal(byName.get('Emplacements taxis').pointsCount, 42);
  const nantes = byName.get('Emplacements de stationnement réservé Naolib de Nantes Métropole');
  assert.equal(nantes.pointsCount, 34);
  assert.equal(nantes.derivedCount, 34);
  assert.ok(nantes.points.every(point => point.derived && /Polygon/.test(point.derivedMethod)));
  assert.equal(nantes.evidence[0].field, 'typereservation');
  assert.equal(nantes.evidence[0].value, 'Taxi');
  const rennes = byName.get('Places de stationnement réservé sur Rennes Métropole');
  assert.equal(rennes.pointsCount, 27);
  assert.equal(rennes.evidence[0].field, 'categorie');
  assert.equal(rennes.points.every(point => point.derived === false), true);
  assert.equal(byName.get('Places de stationnement "Taxi"').pointsCount, 24);
  assert.equal(byName.get('Stations de taxi à Antibes Juan-les-Pins').pointsCount, 8);
  assert.equal(byName.get('Stations de taxi Suisse (GeoJSON) -- ALPHA').pointsCount, 415);
  assert.equal(byName.get('Taxi Rank Locations').pointsCount, 199);
  assert.equal(byName.get('Taxi Ranks').pointsCount, 77);
  assert.equal(byName.get('Taxi / Hackney Carriage Ranks').pointsCount, 18);
  for (const source of catalog.sources) {
    assert.equal(source.points.length, source.pointsCount, source.name);
    assert.ok(source.points.every(point => Number.isFinite(point.lat) && Number.isFinite(point.lon) && point.name), source.name);
    assert.equal(new Set(source.points.map(point => point.id)).size, source.points.length, `identifiants uniques : ${source.name}`);
  }
  for (const forbidden of ['opentaxidata', 'static.data.gouv.fr', 'stationstaxi-letaxi', 'paris', 'marseille', 'nantes', 'rennes', 'lyon', 'grenoble', 'toulouse', 'rouen', 'cannes', 'antibes', 'anglet']) {
    assert.doesNotMatch(discoverScript.toLowerCase(), new RegExp(forbidden.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), `aucun jeu ou ville en dur : ${forbidden}`);
  }
  assert.match(discoverScript, /package_search/);
  assert.match(discoverScript, /catalog\/datasets/);
  assert.match(discoverScript, /data\.gouv\.fr\/api\/1\/datasets/);
});

test('couche carte : compteur réel dans le tiroir, stations posées en orange via ATLAS_LIVE.setExternal', async () => {
  const elements = new Map();
  const tray = { children: [], append(element) { this.children.push(element); } };
  const makeElement = (id, innerHTML = '') => {
    const element = { id, innerHTML, textContent: '', onchange: null, checked: false };
    element._setHtml = function (html) {
      this.innerHTML = html;
      if (html.includes('id="taxiList"')) {
        elements.set('taxiStats', makeElement('taxiStats'));
        elements.set('taxiList', makeElement('taxiList'));
      }
      if (html.includes('id="taxiStats"') && !elements.has('taxiStats')) elements.set('taxiStats', makeElement('taxiStats'));
      if (html.includes('id="taxiStats"') && elements.has('taxiStats')) elements.get('taxiStats').innerHTML = html;
    };
    delete element.innerHTML;
    Object.defineProperty(element, 'innerHTML', {
      get() { return this._html || ''; },
      set(value) {
        this._html = value;
        if (value.includes('<h3') && value.includes('taxiStats')) {
          elements.set('taxiStats', makeElement('taxiStats'));
          elements.set('taxiList', makeElement('taxiList'));
        }
        if (value.includes('id="taxiStats"')) elements.set('taxiStats', elements.get('taxiStats') || makeElement('taxiStats'));
      },
    });
    if (innerHTML) element.innerHTML = innerHTML;
    return element;
  };
  const document = {
    readyState: 'complete',
    visibilityState: 'visible',
    addEventListener() {},
    getElementById(id) {
      if (id === 'taxisLiveToggle') return makeElement('taxisLiveToggle');
      return elements.get(id) || null;
    },
    querySelector(sel) { return sel === '#edgeLayers .tray' ? tray : null; },
    createElement() {
      const element = makeElement('block');
      elements.set('block', element);
      return element;
    },
  };
  const fetched = [];
  const mock = {
    ok: true,
    totals: {
      sources: 2, points: 3, catalogSources: 2, catalogPoints: 3,
      taxis: { sources: 2, points: 3, catalogSources: 2, catalogPoints: 3 },
      vtc: { sources: 0, points: 0, examinedDatasets: 71 },
      foreign: { sources: 0, points: 0 }, derived: 1, errors: 1,
    },
    sources: [
      { id: 'src-a', name: 'Stations de taxi', category: 'taxi', inZone: 2, pointsCount: 2, portal: { id: 'data-gouv', label: 'data.gouv.fr' } },
      { id: 'src-b', name: 'Stations de taxi', category: 'taxi', inZone: 1, pointsCount: 1, portal: { id: 'data-gouv', label: 'data.gouv.fr' } },
    ],
    taxis: {
      sources: [{ id: 'src-a' }, { id: 'src-b' }],
      total: 3,
      catalogPoints: 3,
      points: [
        { id: 'a', lat: 48.8566, lon: 2.3522, name: 'Station A', category: 'taxi', sourceId: 'src-a', foreign: false },
        { id: 'b', lat: 48.85, lon: 2.35, name: 'Station B', category: 'taxi', sourceId: 'src-a', foreign: false },
        { id: 'c', lat: 45.76, lon: 4.85, name: 'Station C', category: 'taxi', sourceId: 'src-b', foreign: false },
      ],
    },
    vtc: {
      sources: [], points: [], total: 0, examinedDatasets: 71,
      blocker: { detail: '0 source ouverte, 0 point, 71 jeux examinés' },
    },
    errors: [{ name: "Stations de taxis sur la commune d'Anglet", reason: 'HTTP 404', attempts: 3 }],
    blockers: [],
  };
  const placed = [];
  const toasts = [];
  const window = {
    fetch: async (url) => { fetched.push(String(url)); return Response.json(mock); },
    ATLAS_LIVE: {
      setExternal(id, points, options = {}) {
        placed.push({ id, points, options });
        return points.length;
      },
    },
    ATLAS_LAYERS_SEARCH: { apply() {} },
    toast: (message) => toasts.push(message),
    render() {},
  };
  vm.runInNewContext(taxisScript, {
    window, document, fetch: window.fetch, console, Intl, URL, Response,
    setTimeout, clearTimeout, setInterval, clearInterval, AbortController,
  });
  const api = window.ATLAS_TAXIS_LIVE;
  assert.ok(api);
  await api.load();
  assert.deepEqual(fetched, ['/api/atlas/taxis']);
  const statsHost = elements.get('taxiStats');
  const listHost = elements.get('taxiList');
  assert.ok(statsHost && listHost);
  assert.match(statsHost.textContent, /3 stations de taxi/);
  assert.match(statsHost.textContent, /2 sources \(2 France, 0 étranger\)/);
  assert.match(statsHost.textContent, /VTC : 0 source ouverte, 0 point, 71 jeux examinés/);
  assert.match(listHost.innerHTML, /Stations de taxi/);
  assert.match(listHost.innerHTML, /3 pts/);
  assert.match(listHost.innerHTML, /VTC/);
  assert.match(listHost.innerHTML, /0 pt · 71 jeux examinés/);
  assert.equal(tray.children.length, 1);
  const activated = await api.toggle(true);
  assert.equal(activated.points, 3);
  assert.equal(api.isOn(), true);
  const last = placed.at(-1);
  assert.equal(last.id, 'taxis-live');
  assert.equal(last.options.color, '#ff9f1c');
  assert.equal(last.points.length, 3);
  assert.equal(last.points[0].lat, 48.8566);
  assert.equal(last.points[0].lon, 2.3522);
  assert.match(last.options.label, /Stations de taxi — 3 points/);
  assert.ok(toasts.some(message => /VTC 0 point/.test(message)));
  await api.toggle(false);
  assert.equal(api.isOn(), false);
  assert.equal(placed.at(-1).points.length, 0);
  assert.equal(api.stats().vtcPoints, 0);
  assert.equal(api.stats().errors.length, 1);
});

function loadSheet(fetchImpl) {
  const context = {
    window: null,
    fetch: fetchImpl,
    URL, AbortController, TextDecoder, TextEncoder, Uint8Array, ArrayBuffer, Intl, console,
    setTimeout, clearTimeout, Response, DecompressionStream, DataView, Blob,
    navigator: { languages: ['fr-FR', 'en'] },
    document: { documentElement: { lang: 'fr' } },
    zoom: 8,
  };
  context.window = context;
  vm.runInNewContext(placeSheetScript, context);
  return context;
}
function jsonResponse(body) {
  return { ok: true, status: 200, text: async () => JSON.stringify(body), json: async () => body };
}

test('fiche de lieu : fournisseur taxis-live, blocs taxis et VTC distincts, sources détaillées, point dérivé dit et zone vide chiffrée', async () => {
  const full = {
    ok: true, fetchedAt: new Date().toISOString(), radiusKm: 30, center: { lat: 48.8566, lon: 2.3522 },
    totals: { sources: 2, points: 2, catalogSources: 2, catalogPoints: 253, taxis: { sources: 2, points: 2, catalogSources: 2, catalogPoints: 253 }, vtc: { sources: 0, points: 0, examinedDatasets: 71 }, foreign: { sources: 0, points: 0 }, derived: 1, errors: 1 },
    sources: [
      { id: 'dg:paris', name: 'Stations de taxi', category: 'taxi', inZone: 1, pointsCount: 252, derivedCount: 0, derivedInZone: 0, derivedMethod: '', capacityCount: 252, organization: 'Ville de Paris', license: 'odc-odbl', licenseUrl: 'https://license.example/paris', pageUrl: 'https://www.data.gouv.fr/fr/datasets/bornes-dappel-taxi/', resourceUrl: 'https://opendata.paris.fr/geojson', evidence: [{ field: 'titre', value: 'Stations de taxi' }] },
      { id: 'dg:nantes', name: 'Emplacements de stationnement réservé Naolib de Nantes Métropole', category: 'taxi', inZone: 1, pointsCount: 34, derivedCount: 34, derivedInZone: 1, derivedMethod: 'centre de la géométrie Polygon', capacityCount: 22, organization: 'Nantes Métropole', license: 'lov2', licenseUrl: '', pageUrl: 'https://www.data.gouv.fr/fr/datasets/emplacements-de-stationnement-reserve-naolib-de-nantes-metropole/', resourceUrl: 'https://data.nantesmetropole.fr/geojson', evidence: [{ field: 'typereservation', value: 'Taxi' }] },
    ],
    taxis: {
      sources: [
        { id: 'dg:paris', name: 'Stations de taxi', category: 'taxi', inZone: 1, pointsCount: 252, derivedCount: 0, derivedInZone: 0, derivedMethod: '', capacityCount: 252, organization: 'Ville de Paris', license: 'odc-odbl', licenseUrl: 'https://license.example/paris', pageUrl: 'https://www.data.gouv.fr/fr/datasets/bornes-dappel-taxi/', resourceUrl: 'https://opendata.paris.fr/geojson', evidence: [{ field: 'titre', value: 'Stations de taxi' }] },
        { id: 'dg:nantes', name: 'Emplacements de stationnement réservé Naolib de Nantes Métropole', category: 'taxi', inZone: 1, pointsCount: 34, derivedCount: 34, derivedInZone: 1, derivedMethod: 'centre de la géométrie Polygon', capacityCount: 22, organization: 'Nantes Métropole', license: 'lov2', licenseUrl: '', pageUrl: 'https://www.data.gouv.fr/fr/datasets/emplacements-de-stationnement-reserve-naolib-de-nantes-metropole/', resourceUrl: 'https://data.nantesmetropole.fr/geojson', evidence: [{ field: 'typereservation', value: 'Taxi' }] },
      ],
      total: 2, catalogPoints: 253,
      points: [
        { id: 'paris-1', lat: 48.877, lon: 2.357, name: 'Alsace', address: "21 RUE D'ALSACE", capacity: 5, derived: false, derivedMethod: '', category: 'taxi', sourceId: 'dg:paris', sourceName: 'Stations de taxi', portal: 'data-gouv', foreign: false, distanceKm: 2.3 },
        { id: 'nantes-1', lat: 47.205, lon: -1.561, name: 'Foch', address: 'Rue Foch', capacity: 2, derived: true, derivedMethod: 'centre de la géométrie Polygon', category: 'taxi', sourceId: 'dg:nantes', sourceName: 'Emplacements de stationnement réservé Naolib de Nantes Métropole', portal: 'data-gouv', foreign: false, distanceKm: 18.2 },
      ],
    },
    vtc: {
      sources: [], points: [], total: 0, examinedDatasets: 71,
      blocker: { kind: 'vtc', label: 'VTC — sources ouvertes', count: 0, sources: 0, points: 0, examinedDatasets: 71, detail: '0 source ouverte, 0 point, 71 jeux examinés', sourceUrl: 'https://www.data.gouv.fr/api/1/datasets/' },
    },
    errors: [{ id: 'data-gouv:anglet', name: "Stations de taxis sur la commune d'Anglet", url: 'https://www.data.gouv.fr/datasets/stations-de-taxis-sur-la-commune-danglet', reason: 'HTTP 404', attempts: 3 }],
    blockers: [
      { kind: 'vtc', label: 'VTC — sources ouvertes', count: 0, sources: 0, points: 0, examinedDatasets: 71, detail: '0 source ouverte, 0 point, 71 jeux examinés', sourceUrl: 'https://www.data.gouv.fr/api/1/datasets/' },
      { kind: 'errors', label: 'Taxis — sources en erreur', count: 1, detail: "1 source(s) en erreur : Stations de taxis sur la commune d'Anglet (HTTP 404, 3 ressource(s))", sourceUrl: 'https://www.data.gouv.fr/datasets/stations-de-taxis-sur-la-commune-danglet' },
    ],
  };
  const fetchImpl = async (url) => {
    const href = String(url);
    if (href.startsWith('/api/atlas/taxis?')) return jsonResponse(full);
    throw new Error('URL inattendue : ' + href);
  };
  const context = loadSheet(fetchImpl);
  const drawn = [];
  context.ATLAS_LIVE = { setExternal: (id, points, options) => { drawn.push({ id, points, options }); return points.length; } };
  const S = context.ATLAS_PLACE_SHEET;
  const T = S.__test;
  assert.equal(typeof T.parseTaxiGeoJson, 'undefined');
  assert.equal(typeof T.discoverWaze, 'function');
  assert.equal(typeof T.renderTaxisLive, 'function');
  const provider = S.providers().find(item => item.id === 'taxis-live');
  assert.ok(provider, 'fournisseur taxis-live enregistré via registerProvider');
  assert.equal(S.providers().filter(item => item.id === 'taxis-live').length, 1);
  const result = await provider.load({ ctx: { name: 'Paris', lat: 48.8566, lon: 2.3522 } });
  assert.match(result.liveHtml, /data-ps-taxis/);
  assert.match(result.liveHtml, /data-ps-vtc/);
  assert.match(result.liveHtml, /Taxis — stations ouvertes \(30 km\)/);
  assert.match(result.liveHtml, /VTC — sources ouvertes \(30 km\)/);
  assert.match(result.liveHtml, /2 station\(s\) dans 30 km · 2 source\(s\) ouverte\(s\) · 253 point\(s\) au catalogue/);
  assert.match(result.liveHtml, /Alsace/);
  assert.match(result.liveHtml, /21 RUE D&#39;ALSACE|21 RUE D'ALSACE/);
  assert.match(result.liveHtml, /5 place\(s\)/);
  assert.match(result.liveHtml, /point dérivé \(centre de la géométrie Polygon\)/);
  assert.match(result.liveHtml, /34 point\(s\) dérivé\(s\) — centre de la géométrie Polygon/);
  assert.match(result.liveHtml, /Détail des sources \(2\)/);
  assert.match(result.liveHtml, /classement : typereservation : Taxi/);
  assert.match(result.liveHtml, /https:\/\/license\.example\/paris/);
  assert.match(result.liveHtml, /0 source ouverte, 0 point, 71 jeux examinés/);
  assert.match(result.liveHtml, /Aucun véhicule simulé/);
  assert.match(result.liveHtml, /(?:1 source\(s\) en erreur|HTTP 404)/);
  assert.equal(context.ATLAS_PLACE_SHEET.sources().some(source => source.id === 'taxis-live' && source.status === 'branché' && source.count === 2), true);
  assert.ok(drawn.some(item => item.id === 'place-sheet-taxis' && item.points.length === 2 && item.options.color === '#ff9f1c'));

  // Zone vide : les deux blocs restent distincts et le blocage taxis est chiffré.
  const emptyPayload = {
    ...full,
    totals: { ...full.totals, points: 0, derived: 0, errors: 1, taxis: { sources: 15, points: 0, catalogSources: 15, catalogPoints: 2512 }, vtc: { sources: 0, points: 0, examinedDatasets: 71 } },
    sources: full.sources.map(source => ({ ...source, inZone: 0 })),
    taxis: { ...full.taxis, points: [], total: 0, sources: full.taxis.sources.map(source => ({ ...source, inZone: 0 })) },
    blockers: [
      full.blockers[0],
      { kind: 'taxis', label: 'Taxis — stations dans 30 km', count: 0, detail: '0 station dans 30 km · 2 512 point(s) sur 15 source(s) ouvertes · aucune position simulée', sourceUrl: 'https://www.data.gouv.fr/api/1/datasets/' },
      full.blockers[1],
    ],
  };
  const emptyContext = loadSheet(async (url) => {
    if (String(url).startsWith('/api/atlas/taxis?')) return jsonResponse(emptyPayload);
    throw new Error('URL inattendue : ' + url);
  });
  const emptyS = emptyContext.ATLAS_PLACE_SHEET;
  const emptyProvider = emptyS.providers().find(item => item.id === 'taxis-live');
  const emptyResult = await emptyProvider.load({ ctx: { name: 'Océan', lat: 0, lon: -30 } });
  assert.match(emptyResult.liveHtml, /data-ps-taxis-status="empty"/);
  assert.match(emptyResult.liveHtml, /data-ps-vtc-status="empty"/);
  assert.match(emptyResult.liveHtml, /0 station dans 30 km · 2 512 point\(s\) sur 15 source\(s\) ouvertes/);
  assert.match(emptyResult.liveHtml, /0 source ouverte, 0 point, 71 jeux examinés/);
  assert.equal(emptyS.sources().some(source => source.id === 'taxis-live' && source.status === 'vide' && source.count === 0), true);
});

test('nbval taxis : nouveaux flux mesurés 100/100 et ancien flux Open Taxi Data retiré', () => {
  const state = JSON.parse(readFileSync('public/atlas/place-nbval-state.json', 'utf8'));
  assert.equal(state.checks['taxis-opentaxi'], undefined);
  for (const id of ['taxis-stations', 'taxis-vtc']) {
    const check = state.checks[id];
    assert.ok(check, id);
    assert.equal(check.draws, 100, id);
    assert.equal(check.valid, 100, id);
    assert.deepEqual(check.failures, [], id);
  }
  assert.equal(state.checks['taxis-stations'].population, 2512);
  assert.equal(state.checks['taxis-stations'].sources, 15);
  assert.equal(state.checks['taxis-stations'].foreignPoints, 709);
  assert.equal(state.checks['taxis-stations'].derivedPoints, 34);
  assert.equal(state.checks['taxis-stations'].errors, 1);
  assert.equal(state.checks['taxis-vtc'].examinedDatasets, 71);
  assert.equal(state.checks['taxis-vtc'].vtcSources, 0);
  assert.equal(state.checks['taxis-vtc'].vtcPoints, 0);
  assert.equal(state.checks['taxis-vtc'].errors, 1);
  assert.match(state.checks['taxis-vtc'].label, /0 source ouverte, 0 point, 71 jeux examinés/);
});

test('route /api/atlas/taxis servie par le Worker et relayée par atlas-http en développement', async (t) => {
  const direct = await worker.fetch(new Request('https://atlas.test/api/atlas/taxis?lat=48.8566&lon=2.3522&radiusKm=30'), env);
  assert.equal(direct.status, 200);
  const directBody = await direct.json();
  assert.equal(directBody.ok, true);
  assert.equal(directBody.vtc.blocker.detail, '0 source ouverte, 0 point, 71 jeux examinés');
  const head = await worker.fetch(new Request('https://atlas.test/api/atlas/taxis', { method: 'HEAD' }), env);
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  const server = createServer((request, response) => atlasHttp(request, response, () => { response.writeHead(404); response.end(); }));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  // Le relais lit public/atlas/taxis/sources.json via l'asset autorisé du Worker.
  const relayed = await fetch(base + '/api/atlas/taxis?lat=48.8566&lon=2.3522&radiusKm=30');
  assert.equal(relayed.status, 200);
  const relayedBody = await relayed.json();
  assert.equal(relayedBody.ok, true);
  assert.ok(relayedBody.taxis.total > 0);
  assert.equal(relayedBody.vtc.total, 0);
  assert.equal(relayedBody.totals.errors, 1);
  assert.equal(relayedBody.vtc.blocker.detail, '0 source ouverte, 0 point, 71 jeux examinés');
  const post = await fetch(base + '/api/atlas/taxis', { method: 'POST' });
  assert.equal(post.status, 405);
  const deploy = JSON.parse(readFileSync('site-deploy.json', 'utf8'));
  assert.ok(deploy.modules.some(module => module.path === 'scripts/atlas-taxis.mjs'));
});
