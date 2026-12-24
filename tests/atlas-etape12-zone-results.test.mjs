import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { Script } from 'node:vm';

import {
  queryZoneFlux,
  resetZoneFluxCaches,
  ZoneFluxError,
} from '../src/layers/franceIgn/zoneFlux.js';
import {
  geocodeQuery,
  loadEffectifReferential,
} from '../src/layers/franceIgn/zoneBusiness.js';
import {
  zoneReferentialsRoute,
} from '../scripts/atlas-zone-flux.mjs';

const jsonRes = (value, status = 200) => new Response(JSON.stringify(value), {
  status,
  headers: { 'Content-Type': 'application/json' },
});

function makeClock() {
  const state = { now: 1_000_000 };
  return { state, clock: () => state.now, tick: (ms = 5) => { state.now += ms; } };
}

function capsXml(featureTypes, { countDefault = 7, href = 'https://geo.exemple.test/wfs' } = {}) {
  const types = featureTypes.map((ft) => `<FeatureType>
    <Name>${ft.name}</Name>
    <Title>${ft.title}</Title>
    <Abstract>${ft.abstract || ''}</Abstract>
    <DefaultCRS>urn:ogc:def:crs:EPSG::4326</DefaultCRS>
  </FeatureType>`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?>
<wfs:WFS_Capabilities version="2.0.0" xmlns:wfs="http://www.opengis.net/wfs/2.0" xmlns:ows="http://www.opengis.net/ows/1.1" xmlns:xlink="http://www.w3.org/1999/xlink">
  <ows:OperationsMetadata>
    <ows:Operation name="GetFeature">
      <ows:DCP><ows:HTTP><ows:Get xlink:href="${href}"/></ows:HTTP></ows:DCP>
      <ows:Parameter name="outputFormat"><ows:AllowedValues><ows:Value>application/json</ows:Value></ows:AllowedValues></ows:Parameter>
      <ows:Constraint name="CountDefault"><ows:DefaultValue>${countDefault}</ows:DefaultValue></ows:Constraint>
    </ows:Operation>
  </ows:OperationsMetadata>
  ${types}
</wfs:WFS_Capabilities>`;
}

function communeFeature({ code = '99999', name = 'Commune test', bounds = [0, 0, 3, 3], department = '99' } = {}) {
  const [w, s, e, n] = bounds;
  return {
    type: 'Feature',
    id: `commune.${code}`,
    geometry: { type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] },
    properties: { code_insee: code, nom_officiel: name, code_insee_du_departement: department },
  };
}

/* ---------- 1. Référentiel des tranches d'effectif, découvert dans OpenAPI ---------- */
function effectifMock({ fail = false, withUrl = true } = {}) {
  const { clock, tick } = makeClock();
  const requests = [];
  const openapi = {
    servers: [{ url: 'https://entreprises.exemple.test' }],
    paths: {
      '/near_point': {
        get: {
          parameters: [
            { name: 'lat', description: 'latitude' },
            { name: 'long', description: 'longitude' },
            { name: 'radius', description: 'rayon max 50 km' },
            { name: 'activite_principale', description: 'code NAF' },
            {
              name: 'tranche_effectif_salarie',
              description: withUrl
                ? "<a href=https://github.com/exemple/search-api/blob/main/app/labels/tranches.json>Tranches d'effectif</a>"
                : 'Tranches d’effectif sans lien',
            },
          ],
        },
      },
    },
  };
  const fetchImpl = async (url) => {
    tick();
    const parsed = new URL(String(url));
    requests.push(parsed.href);
    if (parsed.hostname === 'www.data.gouv.fr' && parsed.pathname === '/api/1/dataservices/') {
      return jsonRes({ data: [{ title: 'API Recherche d’Entreprises', base_api_url: 'https://entreprises.exemple.test' }] });
    }
    if (parsed.hostname === 'entreprises.exemple.test' && parsed.pathname === '/openapi.json') {
      return jsonRes(openapi);
    }
    if (parsed.hostname === 'raw.githubusercontent.com' && parsed.pathname === '/exemple/search-api/main/app/labels/tranches.json') {
      if (fail) return new Response('Référentiel coupé', { status: 503 });
      return jsonRes({ '11': '10 à 19 salariés', NN: 'Unité non employeuse', '03': '6 à 9 salariés' });
    }
    return new Response('not found', { status: 404 });
  };
  return { fetchImpl, clock, requests };
}

test('étape 12 — référentiel des effectifs : URL lue dans OpenAPI (GitHub blob → raw), catégories/labels sources, route name=effectif, cache et panne chiffrée', async () => {
  resetZoneFluxCaches();
  const mock = effectifMock();
  const ref = await loadEffectifReferential({ fetchImpl: mock.fetchImpl, clock: mock.clock });
  assert.equal(ref.count, 3);
  assert.deepEqual(ref.categories.map((c) => c.code), ['11', 'NN', '03']);
  assert.equal(ref.byCode.get('11'), '10 à 19 salariés');
  assert.match(ref.request, /^https:\/\/raw\.githubusercontent\.com\/exemple\/search-api\/main\/app\/labels\/tranches\.json$/);
  assert.ok(!mock.requests.some((u) => /github\.com\/exemple/.test(u)), 'la page blob HTML n’est pas téléchargée');
  assert.ok(ref.bytes > 0 && ref.latencyMs > 0);
  assert.match(ref.source.name, /tranches d’effectif/i);
  const cached = await loadEffectifReferential({ fetchImpl: mock.fetchImpl, clock: mock.clock });
  assert.equal(cached.cached, true);
  assert.equal(mock.requests.filter((u) => u.includes('raw.githubusercontent.com')).length, 1, 'cache référentiel');

  const route = await zoneReferentialsRoute(
    new Request('https://atlas.local/api/atlas/zone-referentials?name=effectif'),
    {},
    { fetchImpl: mock.fetchImpl, clock: mock.clock },
  );
  assert.equal(route.status, 200);
  const body = await route.json();
  assert.equal(body.ok, true);
  assert.equal(body.name, 'effectif');
  assert.equal(body.count, 3);
  assert.equal(body.categories[0].label, '10 à 19 salariés');
  assert.ok(!JSON.stringify(body).includes('10 à 19 salariés') || body.categories.some((c) => c.label === '10 à 19 salariés'));

  const naf = await zoneReferentialsRoute(
    new Request('https://atlas.local/api/atlas/zone-referentials?name=naf'),
    {},
    { fetchImpl: mock.fetchImpl, clock: mock.clock },
  );
  assert.equal(naf.status, 503, 'NAF absent du mock : erreur chiffrée 503');
  const nafBody = await naf.json();
  assert.equal(nafBody.name, 'naf');
  for (const field of ['request', 'responseStatus', 'response', 'objectsRead', 'matched', 'pages', 'bytes', 'latencyMs']) {
    assert.ok(field in nafBody.blocked, `blocked.${field}`);
  }

  const invalid = await zoneReferentialsRoute(new Request('https://atlas.local/api/atlas/zone-referentials?name=inconnu'));
  assert.equal(invalid.status, 400);

  resetZoneFluxCaches();
  const withoutUrl = effectifMock({ withUrl: false });
  await assert.rejects(
    () => loadEffectifReferential({ fetchImpl: withoutUrl.fetchImpl, clock: withoutUrl.clock }),
    (error) => {
      assert.ok(error instanceof ZoneFluxError);
      assert.equal(error.details.reason, 'Référentiel des effectifs introuvable');
      assert.ok(error.details.request.includes('/openapi.json'));
      return true;
    },
  );

  resetZoneFluxCaches();
  const failing = effectifMock({ fail: true });
  await assert.rejects(
    () => loadEffectifReferential({ fetchImpl: failing.fetchImpl, clock: failing.clock }),
    (error) => {
      assert.ok(error instanceof ZoneFluxError);
      assert.equal(error.details.responseStatus, 503);
      assert.ok(error.details.bytes > 0);
      return true;
    },
  );
});

/* ---------- 2. Permis : géocodage par lots, déduplication, requêtes nettoyées et plafond explicite ---------- */
function densePermisMock({ count = 105 } = {}) {
  const { state, clock, tick } = makeClock();
  const requests = [];
  let geocodeCalls = 0;
  const rows = Array.from({ length: count }, (_, i) => {
    const num = String((i % 2) + 1);
    const street = i === 0 ? '"Rue A"' : `Rue ${i % 5}`;
    return {
      COMM: '99999',
      TYPE_DAU: 'PC',
      NUM_DAU: `A${i}`,
      DENOM_DEM: `Demandeur ${i}`,
      DATE_REELLE_AUTORISATION: '2026-01-01',
      ADR_NUM_TER: num,
      ADR_LIBVOIE_TER: street,
      ADR_LOCALITE_TER: i === 0 ? 'Commune test' : 'Commune test',
      ADR_CODPOST_TER: '',
      NB_LGT_TOT_CREES: 1,
    };
  });
  const meta = {
    rid: 'rid1',
    title: "Liste des autorisations d'urbanisme créant des logements",
    millesime: '2026-11',
    rows: count,
    columns: ['COMM', 'TYPE_DAU', 'NUM_DAU', 'DENOM_DEM', 'DATE_REELLE_AUTORISATION', 'ADR_NUM_TER', 'ADR_LIBVOIE_TER', 'ADR_LOCALITE_TER', 'ADR_CODPOST_TER', 'NB_LGT_TOT_CREES'],
  };
  const fetchImpl = async (url) => {
    tick();
    const parsed = new URL(String(url));
    requests.push(parsed.href);
    if (parsed.hostname === 'www.data.gouv.fr' && parsed.pathname === '/api/1/dataservices/') {
      if (/geocodage/i.test(parsed.searchParams.get('q') || '')) {
        return jsonRes({ data: [{ title: 'API Géoplateforme - Géocodage', base_api_url: 'https://geo.exemple.test/geocodage' }] });
      }
      return jsonRes({ data: [] });
    }
    if (parsed.hostname === 'www.data.gouv.fr' && parsed.pathname === '/api/1/datasets/') {
      return jsonRes({
        data: [{
          title: 'Liste des permis de construire et autres autorisations d’urbanisme',
          organization: { name: 'Service des données et études statistiques (SDES)' },
          resources: [{ format: 'csv', title: "Liste des autorisations d'urbanisme créant des logements", url: 'https://dido.exemple.test/dido/api/v1/datafiles/rid1/csv' }],
        }],
      });
    }
    if (parsed.hostname === 'dido.exemple.test' && parsed.pathname === '/dido/api/v1/datafiles/rid1') {
      return jsonRes(meta);
    }
    if (parsed.hostname === 'dido.exemple.test' && parsed.pathname === '/dido/api/v1/datafiles/rid1/rows') {
      const page = Number(parsed.searchParams.get('page') || 1);
      const pageSize = Number(parsed.searchParams.get('pageSize') || 100);
      const slice = rows.slice((page - 1) * pageSize, page * pageSize);
      return jsonRes({ total: count, page, pageSize, data: slice, nextPage: page * pageSize < count });
    }
    if (parsed.hostname === 'geo.exemple.test' && parsed.pathname === '/geocodage/getcapabilities') {
      return jsonRes({ operations: [{ id: 'search', url: '/search?', parameters: [{ name: 'q' }, { name: 'limit' }] }] });
    }
    if (parsed.hostname === 'geo.exemple.test' && parsed.pathname === '/geocodage/search') {
      geocodeCalls += 1;
      const q = parsed.searchParams.get('q') || '';
      assert.ok(!q.includes('"'), 'les guillemets sont retirés de la requête de géocodage');
      if (q.startsWith('!!!')) {
        return new Response(JSON.stringify({ code: 400, message: 'Failed parsing query', detail: ['q: must contain between 3 and 200 chars and start with a number or a letter'] }), { status: 400 });
      }
      assert.ok(/^[a-z0-9]/i.test(q), `la requête commence par un chiffre ou une lettre : ${q}`);
      const streetIndex = Number((q.match(/Rue (\d)/) || [])[1] || 0);
      const coords = [1.5 + streetIndex * 0.0001, 1.5];
      return jsonRes({
        features: [{
          geometry: { type: 'Point', coordinates: coords },
          properties: { label: `${q} 99999 Commune test`, score: 0.9, citycode: '99999' },
        }],
      });
    }
    if (parsed.searchParams.get('request') === 'GetCapabilities') {
      return new Response(capsXml([{
        name: 'SERVICE_TEST:commune_libre',
        title: 'Limites administratives mises a jour en continu - commune',
        abstract: 'Limites administratives mises a jour en continu (ADMIN EXPRESS) - commune ; édition 2026-12-15',
      }], { countDefault: 7, href: 'https://geo.exemple.test/wfs' }), { headers: { 'Content-Type': 'application/xml' } });
    }
    if (parsed.searchParams.get('request') === 'GetFeature') {
      return jsonRes({ type: 'FeatureCollection', numberMatched: 1, numberReturned: 1, features: [communeFeature()] });
    }
    return new Response('not found', { status: 404 });
  };
  return { fetchImpl, state, clock, tick, requests, get geocodeCalls() { return geocodeCalls; } };
}

test('étape 12 — permis : plus de 100 autorisations géocodées par lots (déduplication, concurrence 8, cache 24 h) sans plafond à 30/100', async () => {
  resetZoneFluxCaches();
  const mock = densePermisMock({ count: 105 });
  const result = await queryZoneFlux({
    layerId: 'permis',
    bbox: [1, 1, 2, 2],
    zoom: 500,
    fetchImpl: mock.fetchImpl,
    clock: mock.clock,
    cache: new Map(),
  });
  assert.equal(result.complete, true);
  assert.equal(result.objects, 105, 'les 105 autorisations sont lues et placées');
  assert.equal(result.objectsRead, 105);
  assert.equal(result.pages, 2, 'deux pages DiDo de 100 et 5 lignes');
  assert.equal(result.geocoding.uniqueAddresses, 11, 'déduplication des adresses identiques');
  assert.equal(result.geocoding.requests, 11);
  assert.equal(result.geocoding.limit, Number.MAX_SAFE_INTEGER, 'aucun plafond de géocodage par défaut (étape 53)');
  assert.equal(result.geocoding.concurrency, 8);
  assert.equal(mock.geocodeCalls, 11, 'une requête par adresse unique, pas par autorisation');
  const didoRows = mock.requests.filter((u) => u.includes('/datafiles/rid1/rows'));
  assert.equal(didoRows.length, 2);
  assert.ok(mock.requests.filter((u) => /\/csv(\?|$)/.test(u)).every((u) => /[?&]COMM=eq%3A|[?&]COMM=eq:/.test(u)), 'CSV filtré par commune, jamais national');
  assert.ok(result.features.every((f) => f.geometry === 'point' && f.properties.adresse_geocodee));

  // Cache long 24 h : un second appel dans une nouvelle zone réutilise les adresses géocodées.
  const mock2 = densePermisMock({ count: 12 });
  resetZoneFluxCaches();
  const first = await queryZoneFlux({ layerId: 'permis', bbox: [1, 1, 2, 2], zoom: 500, fetchImpl: mock2.fetchImpl, clock: mock2.clock, cache: new Map() });
  assert.equal(first.geocoding.requests, 11);
  mock2.tick(); // avance de quelques ms
  const second = await queryZoneFlux({ layerId: 'permis', bbox: [1, 1, 2, 2], zoom: 500, fetchImpl: mock2.fetchImpl, clock: mock2.clock, cache: new Map() });
  assert.equal(second.geocoding.uniqueAddresses, 11);
  assert.equal(second.geocoding.requests, 0, 'toutes les adresses viennent du cache long');
  assert.equal(second.geocoding.cached, 11);
  assert.equal(mock2.geocodeCalls, 11, 'aucun nouvel appel de géocodage');

  // Plafond explicite encore respecté et chiffré avant tout appel de géocodage.
  resetZoneFluxCaches();
  const capped = densePermisMock({ count: 105 });
  await assert.rejects(
    () => queryZoneFlux({ layerId: 'permis', bbox: [1, 1, 2, 2], zoom: 500, fetchImpl: capped.fetchImpl, clock: capped.clock, cache: new Map(), maxGeocode: 5 }),
    (error) => {
      assert.ok(error instanceof ZoneFluxError);
      assert.equal(error.details.limit.maxGeocode, 5);
      assert.match(error.details.response, /adresses_uniques=11/);
      assert.match(error.details.response, /autorisations=105/);
      assert.match(error.details.response, /maximum géocodable=5/);
      assert.equal(capped.geocodeCalls, 0);
      return true;
    },
  );
});

test('étape 12 — permis : requête commençant par un caractère invalide (HTTP 400) comptée non géocodée, sans faire tomber la zone', async () => {
  resetZoneFluxCaches();
  const mock = densePermisMock({ count: 3 });
  // Remplace la première ligne par une voie invalide qui déclenche un 400 de géocodage.
  const originalFetch = mock.fetchImpl;
  const fetchImpl = async (url) => {
    const parsed = new URL(String(url));
    if (parsed.hostname === 'dido.exemple.test' && parsed.pathname.endsWith('/rows')) {
      return jsonRes({
        total: 3,
        page: 1,
        pageSize: 100,
        data: [
          { COMM: '99999', TYPE_DAU: 'PC', NUM_DAU: 'B1', DENOM_DEM: 'Bon', ADR_NUM_TER: '1', ADR_LIBVOIE_TER: 'Rue 1', ADR_LOCALITE_TER: 'Commune test', ADR_CODPOST_TER: '', NB_LGT_TOT_CREES: 1 },
          { COMM: '99999', TYPE_DAU: 'PC', NUM_DAU: 'B2', DENOM_DEM: 'Invalide', ADR_NUM_TER: null, ADR_LIBVOIE_TER: '!!!', ADR_LOCALITE_TER: 'Commune test', ADR_CODPOST_TER: '', NB_LGT_TOT_CREES: 1 },
          { COMM: '99999', TYPE_DAU: 'PC', NUM_DAU: 'B3', DENOM_DEM: 'Sans adresse', ADR_NUM_TER: null, ADR_LIBVOIE_TER: '', ADR_LOCALITE_TER: '', ADR_CODPOST_TER: '', NB_LGT_TOT_CREES: 1 },
        ],
        nextPage: false,
      });
    }
    return originalFetch(url);
  };
  const result = await queryZoneFlux({ layerId: 'permis', bbox: [1, 1, 2, 2], zoom: 500, fetchImpl, clock: mock.clock, cache: new Map() });
  assert.equal(result.objects, 1);
  assert.equal(result.objectsRead, 3);
  assert.equal(result.excluded.missingAddress, 1);
  assert.equal(result.excluded.missingGeocode, 1);
  assert.equal(result.unplaced, 2);
  assert.ok(result.blockages.some((b) => /Permis non localisés/.test(b.reason) && /non_géocodées=1/.test(b.response)));
});

test('étape 12 — géocodage : cache adresses long 24 h (2 h reste en cache, 25 h expire)', async () => {
  resetZoneFluxCaches();
  const mock = densePermisMock({ count: 1 });
  const first = await geocodeQuery('1 Rue Test', { fetchImpl: mock.fetchImpl, clock: mock.clock });
  assert.equal(first.ok, true);
  const calls = mock.geocodeCalls;
  mock.tick(2 * 60 * 60 * 1000);
  const within = await geocodeQuery('1 Rue Test', { fetchImpl: mock.fetchImpl, clock: mock.clock });
  assert.equal(within.cached, true);
  assert.equal(mock.geocodeCalls, calls, 'aucun nouvel appel après 2 h');
  mock.tick(25 * 60 * 60 * 1000);
  const expired = await geocodeQuery('1 Rue Test', { fetchImpl: mock.fetchImpl, clock: mock.clock });
  assert.equal(expired.cached, false);
  assert.equal(mock.geocodeCalls, calls + 1, 'nouvel appel après 24 h');
});

/* ---------- 3. Front VM : panneau de résultats par zone ---------- */
function makeZoneResultsVm({ entry, layer = null, live = {}, flux = {}, fetchImpl, zones = null }) {
  const listeners = {};
  const nafSelect = { innerHTML: '', value: '' };
  const nafCount = { textContent: '' };
  const body = {
    innerHTML: '',
    scrollTop: 0,
    listeners,
    addEventListener(type, fn) { listeners[type] = fn; },
    querySelector(sel) {
      if (sel === '#zrNafSelect') return nafSelect;
      if (sel === '#zrNafCount') return nafCount;
      return null;
    },
  };
  const el = { body, querySelector(sel) { return sel === '.body' ? body : body.querySelector(sel); } };
  let opened = false;
  let lastHtml = '';
  let lastTitle = '';
  const anchors = [];
  let lastBlob = null;
  const document = {
    getElementById(id) { return id === 'panel-zone-results' && opened ? el : null; },
    createElement(tag) {
      const anchor = { tagName: tag, clicked: false, click() { this.clicked = true; }, remove() {} };
      anchors.push(anchor);
      return anchor;
    },
    body: { append() {} },
  };
  const sandbox = {
    document,
    Intl,
    URLSearchParams,
    encodeURIComponent,
    decodeURIComponent,
    console,
    Math,
    JSON,
    Date,
    Number,
    String,
    Array,
    Object,
    Map,
    Set,
    RegExp,
    Error,
    Promise,
  };
  sandbox.window = sandbox;
  sandbox.setTimeout = (fn) => { fn?.(); return 0; };
  sandbox.Blob = class {
    constructor(parts, options) {
      this.parts = parts;
      this.type = options?.type;
    }
  };
  sandbox.URL = {
    createObjectURL(blob) { lastBlob = blob; return 'blob:test'; },
    revokeObjectURL() {},
  };
  sandbox.panel = (key, title, html) => {
    assert.equal(key, 'zone-results');
    lastTitle = title;
    lastHtml = html;
    body.innerHTML = html;
    opened = true;
    return el;
  };
  sandbox.ATLAS_LIVE = {
    entry: (id) => (entry && entry.id === id ? entry : null),
    isOn: (id) => Boolean(entry && entry.id === id),
    zones: (id) => (zones && entry?.id === id ? zones : null),
    zoneFilters: (id) => (live.filters && live.filters[id]) || null,
    setZoneFilters: live.setZoneFilters || (async () => null),
    toggle: live.toggle || (async () => null),
  };
  sandbox.ATLAS_ZONE_FLUX = {
    layer: (id) => (layer && (layer.id === id || layer.key === id) ? layer : null),
    has: (id) => Boolean(layer && (layer.id === id || layer.key === id)),
    read: flux.read || (async () => null),
  };
  sandbox.fetch = fetchImpl || (async () => jsonRes({ ok: false, error: 'fetch non mocké' }));
  const code = readFileSync('public/atlas/zone-results.js', 'utf8');
  new Script(code).runInNewContext(sandbox);
  const api = sandbox.ATLAS_ZONE_RESULTS;
  const settle = async () => {
    for (let i = 0; i < 6; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
  };
  const click = async (action, dataset = {}) => {
    const target = {
      dataset: { zrAction: action, ...dataset },
      closest(sel) { return sel === '[data-zr-action]' ? this : null; },
    };
    listeners.click?.({ target, preventDefault() {} });
    await settle();
  };
  const change = async (target) => {
    listeners.change?.({ target });
    await settle();
  };
  const input = (target) => {
    listeners.input?.({ target });
  };
  return {
    api, sandbox, body, listeners, nafSelect, nafCount, anchors, settle, click, change, input,
    get html() { return body.innerHTML; },
    get title() { return lastTitle; },
    get blob() { return lastBlob; },
  };
}

function nafReferential(count = 732) {
  const categories = [];
  for (let i = 0; i < count - 1; i += 1) {
    categories.push({ code: `X${String(i).padStart(3, '0')}`, label: `Activité test ${i}` });
  }
  categories.push({ code: '56.10A', label: 'Restauration traditionnelle' });
  return {
    ok: true,
    name: 'naf',
    count: categories.length,
    categories,
    source: { name: 'Codes NAF INSEE — référentiel test', endpoint: 'https://ref.exemple.test/naf.json', license: 'Licence Ouverte 2.0' },
    bytes: 49348,
    latencyMs: 1598,
    cached: false,
  };
}

function effectifReferential() {
  const categories = [
    { code: '11', label: '10 à 19 salariés' },
    { code: '12', label: '20 à 49 salariés' },
    { code: 'NN', label: 'Unité non employeuse' },
  ];
  for (let i = 0; i < 13; i += 1) categories.push({ code: `T${String(i).padStart(2, '0')}`, label: `Tranche test ${i}` });
  return {
    ok: true,
    name: 'effectif',
    count: categories.length,
    categories,
    source: { name: 'API Recherche d’Entreprises — tranches d’effectif salarié', endpoint: 'https://raw.exemple.test/tranches.json', license: 'Licence Ouverte 2.0' },
    bytes: 689,
    latencyMs: 105,
    cached: false,
  };
}

function entreprisesFixture() {
  const bbox = [-0.5785, 44.8375, -0.5775, 44.8385];
  const baseRecords = [
    {
      id: 'etab-1', geometry: 'point', lat: 44.84, lon: -0.58, title: 'Alpha — 1 rue "A", Bordeaux',
      properties: { siret: '11111111100011', siren: '111111111', nom_complet: 'Alpha', nom_commercial: 'Alpha resto', naf: '56.10A', naf_label: 'Restauration traditionnelle', tranche_effectif: '11', etat_administratif: 'A', adresse: '1 rue "A", Bordeaux' },
    },
    {
      id: 'etab-2', geometry: 'point', lat: 44.85, lon: -0.58, title: 'Beta — 2 rue B',
      properties: { siret: '22222222200022', siren: '222222222', nom_complet: 'Beta', nom_commercial: 'Beta', naf: '56.10A', naf_label: 'Restauration traditionnelle', tranche_effectif: '12', etat_administratif: 'A', adresse: '2 rue B' },
    },
    {
      id: 'etab-3', geometry: 'point', lat: 44.8401, lon: -0.578, title: 'Gamma — 3 rue C',
      properties: { siret: '33333333300033', siren: '333333333', nom_complet: 'Gamma', nom_commercial: 'Gamma', naf: '56.10C', naf_label: 'Restauration collective', tranche_effectif: '11', etat_administratif: 'A', adresse: '3 rue C' },
    },
  ];
  const meta = {
    ok: true,
    layer: 'entreprises',
    layerId: 'fr-entreprises',
    label: 'Entreprises et établissements actifs (SIRENE — flux par zone)',
    unit: 'établissements',
    bbox,
    zoom: 500,
    objects: 3,
    objectsRead: 4,
    matched: 4,
    unplaced: 0,
    pages: 1,
    bytes: 15637,
    latencyMs: 215,
    cached: false,
    fallback: false,
    fetchedAt: '2026-12-16T23:10:00.000Z',
    source: { name: 'API Recherche d’Entreprises (SIRENE)', endpoint: 'https://entreprises.exemple.test/near_point', license: 'Licence Ouverte 2.0' },
    filters: { naf: null, effectif: null },
    excluded: { inactive: 1, outsideBbox: 0, naf: 0, effectif: 0 },
    blockages: [],
    features: baseRecords,
  };
  const entry = {
    id: 'fr-entreprises',
    desc: { label: meta.label, unit: 'établissements' },
    status: 'chargée',
    count: 3,
    records: baseRecords,
    flux: true,
    zoneFlux: true,
    fluxMeta: meta,
    provider: 'entreprises',
    license: 'Licence Ouverte 2.0',
  };
  const layer = {
    id: 'fr-entreprises',
    key: 'entreprises',
    label: meta.label,
    unit: 'établissements',
    filters: ['naf', 'effectif'],
  };
  return { entry, meta, layer, baseRecords };
}

test('étape 12 — front VM : panneau résultats, preuve, filtres NAF/effectif sourcés, recherche, CSV échappé daté, tournée réelle, plafond 6, carte, RH', async () => {
  const fx = entreprisesFixture();
  const fetchCalls = [];
  const filterCalls = [];
  const rhCalls = [];
  const filters = {};
  const entry = fx.entry;
  const meta = fx.meta;
  const baseRecords = fx.baseRecords;
  const live = {
    filters,
    async setZoneFilters(id, next) {
      filterCalls.push({ id, filters: { ...next } });
      if (next.naf || next.effectif) filters[id] = { ...next };
      else delete filters[id];
      let rows = baseRecords.slice();
      if (next.naf) rows = rows.filter((r) => r.properties.naf === next.naf);
      if (next.effectif) rows = rows.filter((r) => r.properties.tranche_effectif === next.effectif);
      entry.records = rows;
      entry.count = rows.length;
      meta.objects = rows.length;
      meta.filters = {
        naf: next.naf ? { codes: [next.naf], labels: next.naf === '56.10A' ? { '56.10A': 'Restauration traditionnelle' } : {} } : null,
        effectif: next.effectif ? { codes: [next.effectif] } : null,
      };
      entry.fluxMeta = meta;
      sandboxWindow?.ATLAS_ZONE_RESULTS?.entryChanged?.(id);
      return { ok: true };
    },
  };
  let sandboxWindow = null;
  const fetchImpl = async (url, options) => {
    const text = String(url);
    fetchCalls.push({ url: text, options });
    if (text.startsWith('/api/atlas/zone-referentials?name=naf')) return jsonRes(nafReferential(732));
    if (text.startsWith('/api/atlas/zone-referentials?name=effectif')) return jsonRes(effectifReferential());
    if (text.startsWith('/api/atlas/zone-travel?points=')) {
      const decoded = decodeURIComponent(text.split('points=')[1]);
      const pairs = decoded.split(';');
      assert.ok(pairs.length === 3 || pairs.length === 51, `taille de tournée inattendue : ${pairs.length}`);
      const n = pairs.length;
      const distances = n === 3
        ? [[0, 200, 1300], [200, 0, 1100], [1300, 1100, 0]]
        : Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 0 : 200 + Math.abs(i - j) * 100)));
      const durations = n === 3
        ? [[0, 30, 150], [30, 0, 120], [150, 120, 0]]
        : Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 0 : 30 + Math.abs(i - j) * 10)));
      return {
        ok: true,
        status: 200,
        headers: { get: (name) => (name === 'x-zone-travel-cache' ? 'miss' : null) },
        json: async () => ({
          ok: true,
          mode: 'matrix',
          points: pairs.map((pair) => {
            const [lon, lat] = pair.split(',').map(Number);
            return { lon, lat };
          }),
          matrix: { distances, durations },
          pairs: n * (n - 1),
          pages: pairs.length === 3 ? 3 : 51 * 50,
          bytes: 25200,
          latencyMs: 900,
          source: { name: 'API Géoplateforme — Calcul d’itinéraire (matrice par paires)', endpoint: 'https://nav.exemple.test/navigation/itineraire', license: 'Licence Ouverte 2.0' },
        }),
      };
    }
    return jsonRes({ ok: false, error: 'URL inattendue', blocked: { reason: '404', responseStatus: 404, objectsRead: 0, pages: 0, bytes: 0, latencyMs: 0 } }, 404);
  };
  const flux = {
    async read(layerId, cam, options) {
      rhCalls.push({ layerId, options });
      assert.equal(layerId, 'fr-population-communes');
      assert.deepEqual(options.bbox, fx.meta.bbox);
      return {
        records: [
          { id: 'insee:33020', title: 'Auriolles — 136 habitants', lat: 44.76, lon: 0.01, properties: { nom: 'Auriolles', code_insee: '33020', population: 136, millesime: 2023 } },
          { id: 'insee:33153', title: 'Doulezon — 200 habitants', lat: 44.77, lon: 0.02, properties: { nom: 'Doulezon', code_insee: '33153', population: 200, millesime: 2023 } },
        ],
        meta: {
          ok: true,
          bbox: fx.meta.bbox,
          millesime: 2023,
          source: { name: 'INSEE Melodi — population légale par commune', endpoint: 'https://api.insee.fr/melodi' },
          missingCommunes: [],
          objects: 2,
          units: 'communes',
        },
      };
    },
  };
  const vm = makeZoneResultsVm({ entry, meta, layer: fx.layer, live, flux, fetchImpl });
  sandboxWindow = vm.sandbox;
  const plain = (value) => String(value).replace(/[\u202f\u00a0]/g, ' ');
  const h = () => plain(vm.html);
  vm.api.open('fr-entreprises');
  await vm.settle();
  assert.equal(vm.title, 'Résultats par zone');
  assert.ok(h().includes('3 établissements'), 'compteur exact');
  assert.ok(h().includes('bbox -0.57850, 44.83750, -0.57750, 44.83850'), 'preuve bbox');
  assert.ok(h().includes('API Recherche d’Entreprises (SIRENE)') && h().includes('https://entreprises.exemple.test/near_point'), 'preuve source');
  assert.ok(h().includes('16/12/2026') && h().includes('15 637 o') && h().includes('215 ms'), 'preuve date/mesure');
  assert.ok(h().includes('Alpha') && h().includes('siret') && h().includes('tranche_effectif'), 'liste et champs réels');
  assert.ok(h().includes('inactive=1'), 'exclusions comptées');
  assert.ok(h().includes('Filtres NAF et tranche d’effectif'));
  assert.ok(h().includes('732 catégories NAF'), 'référentiel NAF sourcé');
  assert.ok(h().includes('10 à 19 salariés') && h().includes('API Recherche d’Entreprises — tranches d’effectif salarié'), 'libellés effectif sourcés');
  assert.ok(h().includes('Aucun filtre NAF ou effectif appliqué.'));
  assert.ok(h().includes('732 / 732 catégories NAF'), 'compteur des catégories NAF');
  assert.equal((vm.html.match(/<option/g) || []).length >= 732 + 16, true, 'sélecteurs alimentés par les référentiels');

  // Recherche NAF : filtre les options sans recharger la liste.
  vm.input({ id: 'zrNafSearch', value: 'restauration' });
  assert.ok(vm.nafCount.textContent.includes('1 / 732'), 'recherche NAF : 1 catégorie sur 732');
  assert.ok(vm.nafSelect.innerHTML.includes('56.10A') && vm.nafSelect.innerHTML.includes('Restauration traditionnelle'));
  assert.ok(!vm.nafSelect.innerHTML.includes('Activité test 0'), 'options hors recherche retirées');

  // Filtre NAF appliqué via setZoneFilters, libellés et compteur mis à jour.
  await vm.change({ id: 'zrNafSelect', value: '56.10A' });
  assert.deepEqual(filterCalls.at(-1), { id: 'fr-entreprises', filters: { naf: '56.10A', effectif: '' } });
  assert.ok(h().includes('Filtres appliqués : NAF 56.10A — Restauration traditionnelle'), 'filtre affiché');
  assert.ok(h().includes('2 objet(s) affiché(s)'), 'liste filtrée NAF');
  assert.ok(!h().includes('Gamma — 3 rue C'));

  // Filtre effectif (côté client, libellé sourcé) : NAF conservé, exclusions affichées.
  await vm.change({ id: 'zrEffectifSelect', value: '11' });
  assert.deepEqual(filterCalls.at(-1), { id: 'fr-entreprises', filters: { naf: '56.10A', effectif: '11' } });
  assert.ok(h().includes('effectif 11 — 10 à 19 salariés'), 'filtre effectif affiché avec son libellé source');
  assert.ok(h().includes('Le filtre effectif est appliqué côté client'), 'mention filtre client');
  assert.ok(h().includes('1 objet(s) affiché(s)'));

  // Effacer les filtres restaure les 3 objets pour la tournée.
  await vm.click('reset-filters');
  assert.deepEqual(filterCalls.at(-1), { id: 'fr-entreprises', filters: { naf: '', effectif: '' } });
  assert.ok(h().includes('3 objet(s) affiché(s)'));
  assert.ok(h().includes('Alpha — 1 rue &quot;A&quot;, Bordeaux'));

  // Export CSV : contenu échappé, BOM, en-tête réel, nom daté, téléchargement déclenché.
  await vm.click('csv');
  assert.equal(vm.anchors.length, 1);
  assert.equal(vm.anchors[0].clicked, true);
  assert.equal(vm.anchors[0].href, 'blob:test');
  assert.match(vm.anchors[0].download, /^atlas-zone-fr-entreprises-\d{8}-\d{4}\.csv$/);
  const csv = vm.blob.parts[0];
  assert.ok(csv.startsWith('\uFEFFid,title,lat,lon,'));
  assert.ok(csv.includes('siret') && csv.includes('tranche_effectif'));
  assert.ok(csv.includes('"Alpha — 1 rue ""A"", Bordeaux"'), 'guillemets CSV doublés');
  assert.ok(csv.includes('"1 rue ""A"", Bordeaux"'), 'virgule et guillemets échappés');
  assert.equal(csv.split('\r\n').filter(Boolean).length, 4, 'en-tête + 3 lignes');

  // Tournée : sélection de tous les points, ordre par proximité réelle, matrice réelle.
  await vm.click('select-all');
  assert.ok(h().includes('Sélection : 3 point(s)'));
  const travelBefore = fetchCalls.filter((c) => c.url.includes('/api/atlas/zone-travel')).length;
  await vm.click('tour-compute');
  const travelCalls = fetchCalls.filter((c) => c.url.includes('/api/atlas/zone-travel'));
  assert.equal(travelCalls.length, travelBefore + 1);
  const sentPoints = decodeURIComponent(travelCalls[0].url.split('points=')[1]);
  // Le premier point sélectionné est Alpha (-0.58,44.84) : le plus proche est Gamma (-0.578,44.8401), puis Beta (-0.58,44.85).
  assert.equal(sentPoints, '-0.58,44.84;-0.578,44.8401;-0.58,44.85', 'ordre attendu depuis le premier point : Gamma (proche), puis Beta');
  assert.ok(h().includes('zrTourTotals') && h().includes('Distance totale : 1,3 km') && h().includes('Durée totale : 2 min 30 s'));
  assert.ok(h().includes('API Géoplateforme') && h().includes('6 paire(s)') && h().includes('900 ms'));
  const alphaPos = h().indexOf('<li>Alpha');
  const gammaPos = h().indexOf('<li>Gamma');
  const betaPos = h().indexOf('<li>Beta');
  assert.ok(alphaPos > 0 && gammaPos > alphaPos && betaPos > gammaPos, 'ordre de passage affiché');

  // Points choisis sur la carte : mode actif, polygone refusé, 7 points => plafond dit et chiffré, pas de troncature ni d’appel.
  await vm.click('tour-toggle-pick');
  assert.ok(h().includes('Mode carte : cliquez un point affiché sur la carte'));
  assert.equal(vm.api.onMapPick({ id: 'hit-poly', geometry: 'polygon', lat: 44.84, lon: -0.58, name: 'Parcelle' }), true);
  assert.ok(h().includes('Sélection : 3 point(s)'), 'un polygone n’est pas ajouté');
  for (let i = 1; i <= 48; i += 1) {
    assert.equal(vm.api.onMapPick({ id: `hit-${i}`, geometry: 'point', lat: 44.84 + i * 0.001, lon: -0.579, name: `Point carte ${i}` }), true);
  }
  await vm.settle();
  assert.ok(h().includes('Sélection : 51 point(s)'));
  assert.ok(!h().includes('zrTourCap'), 'plus de plafond de sélection côté front');
  const travelBeforeCap = fetchCalls.filter((c) => c.url.includes('/api/atlas/zone-travel')).length;
  await vm.click('tour-compute');
  await vm.settle();
  const travelAfter = fetchCalls.filter((c) => c.url.includes('/api/atlas/zone-travel'));
  assert.equal(travelAfter.length, travelBeforeCap + 1, 'la tournée de 51 points part sans plafond');
  assert.equal(decodeURIComponent(travelAfter.at(-1).url.split('points=')[1]).split(';').length, 51);
  assert.ok(h().includes('zrTourResult') && !h().includes('Plafond de tournée dépassé'));

  // Vider la sélection puis calibrage RH : population chargée à la demande, chiffres sources sans extrapolation.
  await vm.click('clear-selection');
  assert.ok(h().includes('Sélection : 0 point(s)'));
  await vm.click('load-rh', { zrLayer: 'fr-population-communes' });
  assert.equal(rhCalls.length, 1);
  assert.ok(h().includes('Population cumulée : 336 habitant(s)') && h().includes('2 commune(s) avec valeur') && h().includes('millésime 2023'));
  assert.ok(h().includes('Auriolles') && h().includes('136 hab.') && h().includes('Doulezon'));
  assert.ok(h().includes('Établissements visibles : 3'));
  assert.ok(h().includes('Tranche d’effectif renseignée : 3 / 3'));
  assert.ok(h().includes('11 — 10 à 19 salariés') && h().includes('12 — 20 à 49 salariés'));
  assert.ok(h().includes('Aucune extrapolation') && !h().includes('salariés au total'));
  assert.ok(h().includes('Aucune extrapolation : les tranches d’effectif sont des intervalles de la source, pas un nombre de salariés.'));
});

test('étape 12 — front VM : zone vide et plafond de géocodage affichés avec chiffres ; zones nbval existantes listées ; erreurs de référentiel affichées', async () => {
  const bbox = [-0.5792, 44.8375, -0.5788, 44.8379];
  const emptyMeta = {
    ok: true, layer: 'entreprises', layerId: 'fr-entreprises', unit: 'établissements', bbox, zoom: 500,
    objects: 0, objectsRead: 0, matched: 0, unplaced: 0, pages: 1, bytes: 71, latencyMs: 175,
    fetchedAt: '2026-12-16T23:15:00.000Z', cached: false, fallback: false,
    source: { name: 'API Recherche d’Entreprises', endpoint: 'https://entreprises.exemple.test/near_point', license: 'Licence Ouverte 2.0' },
    blockages: [{ reason: 'Zone vide : aucun établissement actif localisé dans la bbox', responseStatus: 200, response: 'inactifs=0, hors_bbox=0', objectsRead: 0, matched: 0, pages: 1, bytes: 71, latencyMs: 175 }],
    features: [],
  };
  const emptyEntry = { id: 'fr-entreprises', status: 'chargée', count: 0, records: [], fluxMeta: emptyMeta, desc: { label: 'Entreprises', unit: 'établissements' } };
  const fetchImpl = async (url) => {
    const text = String(url);
    if (text.includes('name=naf')) return new Response(JSON.stringify({ ok: false, error: 'Référentiel NAF en échec', blocked: { reason: 'Référentiel NAF en échec', responseStatus: 503, objectsRead: 0, matched: null, pages: 1, bytes: 321, latencyMs: 55, request: 'https://ref.exemple.test/naf.json' } }), { status: 503, headers: { 'Content-Type': 'application/json' } });
    if (text.includes('name=effectif')) return jsonRes(effectifReferential());
    return jsonRes({ ok: false, error: '404', blocked: { reason: '404' } }, 404);
  };
  const vm = makeZoneResultsVm({
    entry: emptyEntry,
    meta: emptyMeta,
    layer: { id: 'fr-entreprises', key: 'entreprises', label: 'Entreprises', unit: 'établissements', filters: ['naf', 'effectif'] },
    fetchImpl,
  });
  const plain = (value) => String(value).replace(/[\u202f\u00a0]/g, ' ');
  vm.api.open('fr-entreprises');
  await vm.settle();
  assert.ok(plain(vm.html).includes('0 établissement'));
  assert.ok(plain(vm.html).includes('Zone vide : aucun établissement actif localisé dans la bbox'));
  assert.ok(plain(vm.html).includes('71 o') && plain(vm.html).includes('175 ms') && plain(vm.html).includes('1 page(s)'));
  assert.ok(plain(vm.html).includes('Référentiel NAF indisponible') && plain(vm.html).includes('HTTP 503') && plain(vm.html).includes('321 o') && plain(vm.html).includes('55 ms'));
  assert.ok(plain(vm.html).includes('Aucun objet affiché pour cette zone et ces filtres.'));

  // Plafond de géocodage : entrée en échec avec blockage complet (comme live-layers le conserve).
  const capBlock = {
    reason: 'Plafond technique de géocodage atteint',
    request: 'https://dido.exemple.test/datafiles/rid1/rows?page=18',
    responseStatus: 200,
    response: 'autorisations=151 · maximum géocodable=30',
    objectsRead: 151, matched: 151, pages: 18, bytes: 652956, latencyMs: 90145,
    limit: { maxGeocode: 30 }, layer: 'permis', provider: 'permis',
  };
  const capEntry = {
    id: 'fr-permis-construire', status: 'échec', count: 0, records: [],
    error: 'Flux par zone bloqué : Plafond technique de géocodage atteint · objets lus 151/151 · 652956 o · 90145 ms',
    fluxMeta: { blocked: capBlock }, desc: { label: 'Permis de construire', unit: 'autorisations' },
  };
  const vmCap = makeZoneResultsVm({
    entry: capEntry,
    meta: { blocked: capBlock },
    layer: { id: 'fr-permis-construire', key: 'permis', label: 'Permis de construire', unit: 'autorisations' },
    fetchImpl,
  });
  vmCap.api.open('fr-permis-construire');
  await vmCap.settle();
  assert.ok(plain(vmCap.html).includes('Plafond technique de géocodage atteint'));
  assert.ok(plain(vmCap.html).includes('maxGeocode=30'));
  assert.ok(plain(vmCap.html).includes('autorisations=151 · maximum géocodable=30'));
  assert.ok(plain(vmCap.html).includes('652 956 o') && plain(vmCap.html).includes('90 145 ms') && plain(vmCap.html).includes('151/151'));

  // Zones nbval existantes : liste, compteur exact, preuve, export CSV.
  const gridEntry = {
    id: 'fr-dvf-zones', zone: true, status: 'chargée', readAt: '2026-12-16T12:00:00.000Z',
    desc: { label: 'DVF — zones nbval', unit: 'ventes', sourceUrl: 'https://dvf.exemple.test', license: 'Licence Ouverte 2.0' },
    zoneStats: { nbvalTotal: 42, zones: 2, mode: 'heatmap' }, provider: 'DVF',
  };
  const zones = {
    mode: 'heatmap', zonePas: 0.05, level: 'departement', metric: { key: 'prix', unit: '€/m²' },
    zones: [
      { w: 1, s: 2, e: 3, n: 4, nbval: 20, value: 3200 },
      { w: 3, s: 2, e: 5, n: 4, nbval: 22, value: 3500 },
    ],
  };
  const fetchGrid = async (url) => {
    const text = String(url);
    if (text.includes('name=naf')) return jsonRes(nafReferential(732));
    if (text.includes('name=effectif')) return jsonRes(effectifReferential());
    return jsonRes({ ok: false, error: '404' }, 404);
  };
  const vmGrid = makeZoneResultsVm({ entry: gridEntry, zones, fetchImpl: fetchGrid });
  vmGrid.api.open('fr-dvf-zones');
  await vmGrid.settle();
  assert.ok(plain(vmGrid.html).includes('42 nbval') && plain(vmGrid.html).includes('2 zone(s) affichée(s)'));
  assert.ok(plain(vmGrid.html).includes('bbox 1.00000, 2.00000, 5.00000, 4.00000'));
  assert.ok(plain(vmGrid.html).includes('Zone 1 (20 nbval)') && plain(vmGrid.html).includes('prix') && plain(vmGrid.html).includes('3500'));
  await vmGrid.click('csv');
  assert.ok(vmGrid.blob.parts[0].includes('w,s,e,n,nbval,prix'));
  assert.ok(vmGrid.blob.parts[0].includes('1,2,3,4,20,3200'));
});

test('étape 12/13 — front VM : preuve permis avec taux de localisation exact par méthode et blocages chiffrés', async () => {
  const bbox = [0, 44.75, 0.03, 44.78];
  const localization = {
    total: 4, localized: 3, nonLocalized: 1, placed: 3, outsideBbox: 0, rate: 0.75,
    byMethod: { source: 1, ban: 1, cadastre: 0, geocode: 1 }, placedByMethod: { source: 1, ban: 1, cadastre: 0, geocode: 1 },
    banIndex: { available: true, records: 47, matched: 1 },
  };
  const meta = {
    ok: true, layer: 'permis', layerId: 'fr-permis-construire', unit: 'autorisations', bbox, zoom: 500,
    objects: 3, objectsRead: 4, matched: 4, unplaced: 1, pages: 2, bytes: 3000, latencyMs: 120,
    fetchedAt: '2026-12-16T10:00:00.000Z', cached: false, fallback: false,
    source: { name: 'SDES DiDo / Sitadel', endpoint: 'https://dido.exemple.test/rows', license: 'Licence Ouverte 2.0' },
    localization,
    excluded: { missingAddress: 1, missingGeocode: 0, outsideBbox: 0 },
    blockages: [{
      reason: 'Permis non localisés dans la bbox', responseStatus: 200,
      response: 'Permis non localisés dans la bbox : 1 · adresses_absentes=1, non_géocodées=0, hors_bbox=0, localisés=3/4 (source=1, BAN=1, géocodage=1)',
      objectsRead: 4, matched: 4, pages: 2, bytes: 3000, latencyMs: 120,
    }],
    features: [
      { id: 'S1', title: 'PC S1', geometry: 'point', lat: 44.76, lon: 0.01, properties: { type_autorisation: 'PC', numero_dossier: 'S1', methode_localisation: 'source', adresse_geocodee: '10 Rue Source' } },
      { id: 'S2', title: 'PC S2', geometry: 'point', lat: 44.76, lon: 0.015, properties: { type_autorisation: 'PC', numero_dossier: 'S2', methode_localisation: 'ban', adresse_geocodee: 'SAINT-FLORIN' } },
      { id: 'S3', title: 'PC S3', geometry: 'point', lat: 44.77, lon: 0.02, properties: { type_autorisation: 'PC', numero_dossier: 'S3', methode_localisation: 'geocode', adresse_geocodee: 'LE BOURG' } },
    ],
  };
  const entry = { id: 'fr-permis-construire', status: 'chargée', count: 3, records: meta.features, fluxMeta: meta, desc: { label: 'Permis de construire', unit: 'autorisations' } };
  const fetchImpl = async () => jsonRes({ ok: false, error: '404' }, 404);
  const vm = makeZoneResultsVm({
    entry,
    meta,
    layer: { id: 'fr-permis-construire', key: 'permis', label: 'Permis de construire', unit: 'autorisations' },
    fetchImpl,
  });
  vm.api.open('fr-permis-construire');
  await vm.settle();
  const plain = (value) => String(value).replace(/[\u202f\u00a0]/g, ' ');
  assert.ok(plain(vm.html).includes('localisation 3/4 (75.0 %)'));
  assert.ok(plain(vm.html).includes('source=1 · BAN=1 · cadastre=0 · géocodage=1'));
  assert.ok(plain(vm.html).includes('non localisés=1'));
  assert.ok(plain(vm.html).includes('index BAN zone 47 adresse(s), 1 lue(s)'));
  assert.ok(plain(vm.html).includes('Permis non localisés dans la bbox'));
  assert.ok(plain(vm.html).includes('adresses_absentes=1'));
});

test('étape 12 — front VM : fonctions pures CSV, ordre de proximité, totaux de tournée, formats et nom daté', () => {

  const vm = makeZoneResultsVm({ entry: null, fetchImpl: async () => jsonRes({ ok: false }) });
  const api = vm.api;
  assert.equal(api.csvEscape('simple'), 'simple');
  assert.equal(api.csvEscape('a,b'), '"a,b"');
  assert.equal(api.csvEscape('a"b'), '"a""b"');
  assert.equal(api.csvEscape('a\nb'), '"a\nb"');
  const csv = api.toCsv(['id', 'label'], [['1', 'a,b'], ['2', 'ligne "2"']]);
  assert.equal(csv, '\uFEFFid,label\r\n1,"a,b"\r\n2,"ligne ""2"""\r\n');
  assert.equal(api.csvFilename('fr-entreprises', new Date('2026-12-16T23:45:12Z')), 'atlas-zone-fr-entreprises-20261216-2345.csv');
  const points = [
    { id: 'A', lat: 44.84, lon: -0.58 },
    { id: 'B', lat: 44.86, lon: -0.58 },
    { id: 'C', lat: 44.8402, lon: -0.5802 },
    { id: 'D', lat: 44.85, lon: -0.58 },
  ];
  const ordered = api.orderByProximity(points);
  assert.deepEqual(Array.from(ordered.map((p) => p.id)), ['A', 'C', 'D', 'B'], 'ordre par proximité géographique réelle');
  assert.ok(api.haversineKm([-0.58, 44.84], [-0.58, 44.85]) > 1.1 && api.haversineKm([-0.58, 44.84], [-0.58, 44.85]) < 1.2);
  const summary = api.summarizeTour({
    points: [{}, {}, {}],
    matrix: { distances: [[0, 200, 1300], [200, 0, 1100], [1300, 1100, 0]], durations: [[0, 30, 150], [30, 0, 120], [150, 120, 0]] },
  });
  assert.equal(summary.distanceMeters, 1300);
  assert.equal(summary.durationSeconds, 150);
  assert.equal(JSON.stringify(summary.legs.map((l) => [l.distanceMeters, l.durationSeconds])), JSON.stringify([[200, 30], [1100, 120]]));
  assert.equal(api.summarizeTour({ matrix: {} }), null);
  assert.equal(api.formatDistanceMeters(850), '850 m');
  assert.equal(api.formatDistanceMeters(1300), '1,3 km');
  assert.equal(api.formatDurationSeconds(45), '45 s');
  assert.equal(api.formatDurationSeconds(150), '2 min 30 s');
  assert.equal(api.formatDurationSeconds(3900), '1 h 05 min');
  assert.equal(api.MAX_TOUR_POINTS, Number.MAX_SAFE_INTEGER);
  const blocked = api.blockedInline({ responseStatus: 503, objectsRead: 4, matched: 7, pages: 2, bytes: 512, latencyMs: 120, limit: { maxGeocode: 30 } });
  assert.equal(blocked, 'HTTP 503 · objets lus 4/7 · 2 page(s) · 512 o · 120 ms · plafond maxGeocode=30');
});

test('étape 12 — intégration front : live-layers expose filtres/résultats, app.js branche le clic carte, index charge le module et son style', () => {
  const live = readFileSync('public/atlas/live-layers.js', 'utf8');
  assert.ok(live.includes('zoneFilters: new Map()'));
  assert.ok(live.includes('setZoneFilters(id, filters = {})'));
  assert.ok(live.includes('data-open-zone-results'));
  assert.ok(live.includes('ATLAS_ZONE_RESULTS?.entryChanged?.(id)'));
  assert.ok(live.includes('fluxKey: zoneFlux.viewKey(id, cam, state.zoneFilters?.get?.(id))'));
  const zoneFlux = readFileSync('public/atlas/zone-flux.js', 'utf8');
  assert.ok(zoneFlux.includes('function viewKey(id, cam, filters = {}, bboxOverride = null)') && zoneFlux.includes('eff='));
  const app = readFileSync('public/atlas/app.js', 'utf8');
  assert.ok(app.includes('window.ATLAS_ZONE_RESULTS?.onMapPick?.(hit)'), 'clic carte branché');
  const html = readFileSync('index.html', 'utf8');
  assert.ok(html.includes('/atlas/zone-results.js?v=20261218a'));
  assert.ok(html.includes('/atlas/zone-results.css?v=20261216a'));
  assert.ok(html.includes('/atlas/zone-flux.js?v=20261224i'));
  assert.ok(html.includes('/atlas/live-layers.js?v=20261224i'));
  assert.ok(existsSync('public/atlas/zone-results.css'));
  const results = readFileSync('public/atlas/zone-results.js', 'utf8');
  for (const forbidden of ['56.10A', '56.10C', '10 à 19 salariés', 'Restauration traditionnelle', '732 catégories']) {
    assert.ok(!results.includes(forbidden), `zone-results.js ne code pas en dur « ${forbidden} »`);
  }
  const worker = readFileSync('scripts/site-worker.mjs', 'utf8');
  assert.ok(worker.includes('zoneReferentialsRoute'));
  const css = readFileSync('public/atlas/zone-results.css', 'utf8');
  assert.ok(css.includes('.zr-blocked') && css.includes('.zr-tour') && css.includes('@media(max-width:750px)'));
});
