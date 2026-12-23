import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import worker from '../scripts/site-worker.mjs';
import { resoudreZoneAffichage, trancheWfsAgregee } from '../scripts/atlas-simulation.mjs';
import { resetZoneBusinessCaches } from '../src/layers/franceIgn/zoneBusiness.js';
import { resetZoneFluxCaches } from '../src/layers/franceIgn/zoneFlux.js';
import { resetWfsFluxCaches } from '../src/layers/franceIgn/wfsFlux.js';

const req = (path, options) => new Request('https://atlas.test' + path, options);
const post = (path, body) => req(path, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});
const jsonRes = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json', ...headers },
});
const xmlRes = (body, status = 200) => new Response(String(body), {
  status, headers: { 'Content-Type': 'application/xml' },
});

const CAPS_ROADS = `<?xml version="1.0" encoding="UTF-8"?>
<wfs:WFS_Capabilities version="2.0.0" xmlns:wfs="http://www.opengis.net/wfs/2.0" xmlns:ows="http://www.opengis.net/ows/1.1" xmlns:xlink="http://www.w3.org/1999/xlink">
  <ows:OperationsMetadata><ows:Operation name="GetFeature">
    <ows:DCP><ows:HTTP><ows:Get xlink:href="https://data.geopf.fr/wfs"/></ows:HTTP></ows:DCP>
    <ows:Parameter name="outputFormat"><ows:AllowedValues><ows:Value>application/json</ows:Value></ows:AllowedValues></ows:Parameter>
    <ows:Constraint name="CountDefault"><ows:DefaultValue>5000</ows:DefaultValue></ows:Constraint>
  </ows:Operation></ows:OperationsMetadata>
  <FeatureType><Name>BDTOPO_V3:troncon_de_route</Name><Title>BD TOPO® : Tronçons de route</Title>
    <DefaultCRS>urn:ogc:def:crs:EPSG::4326</DefaultCRS></FeatureType>
</wfs:WFS_Capabilities>`;

const SCHEMA_ROADS = `<?xml version="1.0" encoding="UTF-8"?>
<xsd:schema xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:gml="http://www.opengis.net/gml/3.2">
  <xsd:complexType name="routesType"><xsd:complexContent><xsd:extension base="gml:AbstractFeatureType"><xsd:sequence>
    <xsd:element maxOccurs="1" minOccurs="0" name="cleabs" nillable="true" type="xsd:string"/>
    <xsd:element maxOccurs="1" minOccurs="0" name="geometrie" nillable="true" type="gml:CurvePropertyType"/>
  </xsd:sequence></xsd:extension></xsd:complexContent></xsd:complexType>
  <xsd:element name="troncon_de_route" substitutionGroup="gml:AbstractFeature" type="x:routesType"/>
</xsd:schema>`;

function roadFeature(i, bbox) {
  const lon = bbox[0] + ((i * 37) % 997) / 997 * (bbox[2] - bbox[0]);
  const lat = bbox[1] + ((i * 53) % 991) / 991 * (bbox[3] - bbox[1]);
  return {
    type: 'Feature',
    id: `route.${i}`,
    geometry: { type: 'Point', coordinates: [lon, lat] },
    properties: { cleabs: `route.${i}`, nom: `Route ${i}` },
  };
}

function wfsMock(zoneMatched = () => 5) {
  const calls = [];
  const fetchImpl = async (url) => {
    const parsed = new URL(String(url));
    const request = parsed.searchParams.get('request');
    if (!request) return new Response('absent', { status: 404 });
    calls.push({ request, start: Number(parsed.searchParams.get('startIndex') || 0), url: parsed.href });
    if (request === 'GetCapabilities') return xmlRes(CAPS_ROADS);
    if (request === 'DescribeFeatureType') return xmlRes(SCHEMA_ROADS);
    const bboxParam = parsed.searchParams.get('bbox') || parsed.searchParams.get('BBOX') || '';
    const bbox = bboxParam.split(',').map(Number).filter(Number.isFinite);
    const matched = zoneMatched(bbox, parsed);
    if (request === 'GetFeature' && parsed.searchParams.get('resultType') === 'hits') {
      return xmlRes(`<wfs:FeatureCollection numberMatched="${matched}" numberReturned="0"/>`);
    }
    if (request === 'GetFeature') {
      const start = Number(parsed.searchParams.get('startIndex') || 0);
      const count = Number(parsed.searchParams.get('count') || 5000);
      const stop = Math.min(matched, start + count);
      const features = [];
      for (let i = start; i < stop; i += 1) features.push(roadFeature(i, bbox.length === 4 ? bbox : [-1.48, 43.50, 0.09, 44.49]));
      return jsonRes({ type: 'FeatureCollection', numberMatched: matched, numberReturned: features.length, features });
    }
    return new Response('absent', { status: 404 });
  };
  return { calls, fetchImpl };
}

function geoMock() {
  const calls = [];
  const communes = (minLon, minLat, maxLon, maxLat) => [
    { nom: 'Ouest-Sud', code: '00001', centre: { type: 'Point', coordinates: [minLon, minLat] } },
    { nom: 'Est-Nord', code: '00002', centre: { type: 'Point', coordinates: [maxLon, maxLat] } },
    { nom: 'Centre', code: '00003', centre: { type: 'Point', coordinates: [(minLon + maxLon) / 2, (minLat + maxLat) / 2] } },
  ];
  const fetchImpl = async (url) => {
    const parsed = new URL(String(url));
    assert.equal(parsed.hostname, 'geo.api.gouv.fr');
    calls.push(parsed.pathname + parsed.search);
    if (parsed.pathname === '/departements') {
      const nom = String(parsed.searchParams.get('nom') || '').toLowerCase();
      if (nom.includes('landes')) return jsonRes([{ nom: 'Landes', code: '40', chefLieu: '40192' }]);
      if (nom.includes('oise')) return jsonRes([
        { nom: "Val-d'Oise", code: '95', chefLieu: '95127' },
        { nom: 'Oise', code: '60', chefLieu: '60057' },
      ]);
      return jsonRes([]);
    }
    const codeDept = parsed.pathname === '/communes' ? parsed.searchParams.get('codeDepartement') : null;
    if (parsed.pathname === '/departements/40/communes' || codeDept === '40') return jsonRes(communes(-1.4717, 43.5103, 0.0843, 44.4776));
    if (parsed.pathname === '/departements/60/communes' || codeDept === '60') return jsonRes(communes(1.7143, 49.0809, 3.1295, 49.7455));
    return new Response('absent', { status: 404 });
  };
  return { calls, fetchImpl };
}

function entreprisesMock() {
  const calls = [];
  const cats = [{ code: '99.99Z', libelle: 'Activité test' }];
  for (let i = 1; i < 732; i += 1) cats.push({ code: `X${String(i).padStart(3, '0')}`, libelle: `Activité test ${i}` });
  const openapi = {
    servers: [{ url: 'https://entreprises.exemple.test' }],
    paths: {
      '/near_point': {
        get: {
          parameters: [
            { name: 'lat', in: 'query', description: 'latitude', schema: { type: 'number' } },
            { name: 'long', in: 'query', description: 'longitude', schema: { type: 'number' } },
            { name: 'radius', in: 'query', description: 'Rayon de recherche en km entre 0.001 et 500 km', schema: { type: 'number' } },
            { name: 'activite_principale', in: 'query', description: 'Code NAF ou APE', schema: { type: 'string' } },
            { name: 'limite_matching_etablissements', in: 'query', description: 'Nombre maximum entre 1 et 100', schema: { type: 'integer' } },
            { name: 'page', in: 'query', description: 'Page demandée', schema: { type: 'integer' } },
            { name: 'per_page', in: 'query', description: 'Résultats par page, limité à 25', schema: { type: 'integer' } },
          ],
        },
      },
    },
  };
  const fetchImpl = async (url) => {
    const parsed = new URL(String(url));
    calls.push(parsed.href);
    if (parsed.hostname === 'www.data.gouv.fr' && parsed.pathname === '/api/1/dataservices/') {
      return jsonRes({ data: [{ title: 'API Recherche d’Entreprises', base_api_url: 'https://entreprises.exemple.test' }] });
    }
    if (parsed.hostname === 'www.data.gouv.fr' && parsed.pathname === '/api/1/datasets/') {
      return jsonRes({ data: [{ title: 'Codes NAF INSEE', slug: 'codes-naf-insee', resources: [{ format: 'json', title: 'Référentiel NAF JSON', url: 'https://ref.exemple.test/naf.json' }] }] });
    }
    if (parsed.hostname === 'ref.exemple.test' && parsed.pathname === '/naf.json') return jsonRes({ values: cats });
    if (parsed.hostname === 'entreprises.exemple.test' && parsed.pathname === '/openapi.json') return jsonRes(openapi);
    if (parsed.hostname === 'entreprises.exemple.test' && (parsed.pathname === '/near_point' || parsed.pathname === '/search')) {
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
          latitude: 44.0 + (start + i) * 0.001,
          longitude: -0.6 + (start + i) * 0.002,
          adresse: `${start + i + 1} rue Test`,
        }],
      }));
      return jsonRes({ results, total_results: total, total_pages: Math.ceil(total / perPage), page, per_page: perPage });
    }
    return new Response('absent', { status: 404 });
  };
  return { calls, fetchImpl };
}

function assetEnv(overrides = {}) {
  return {
    ASSETS: {
      async fetch(request) {
        const path = new URL(request.url).pathname;
        if (Object.prototype.hasOwnProperty.call(overrides, path)) {
          const value = overrides[path];
          if (typeof value === 'function') return value(request);
          return jsonRes(value);
        }
        try {
          const relative = path.startsWith('/') ? path.slice(1) : path;
          const text = await readFile(new URL('../public/' + relative, import.meta.url), 'utf8');
          return new Response(text, { status: 200, headers: { 'Content-Type': 'application/json' } });
        } catch {
          return new Response('{}', { status: 404, headers: { 'Content-Type': 'application/json' } });
        }
      },
    },
  };
}

function parseSse(text) {
  return text.split('\n\n').map((block) => {
    let event = 'message';
    const data = [];
    for (const line of block.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) data.push(line.slice(5).trim());
    }
    if (!data.length) return null;
    let parsed = null;
    try { parsed = JSON.parse(data.join('\n')); } catch { parsed = null; }
    return { event, data: parsed };
  }).filter(Boolean);
}

function chatReply(message, status = 200) {
  return jsonRes({ model: 'deepseek-chat', choices: [{ message }] }, status);
}

function toolCall(id, name, args) {
  return { id, type: 'function', function: { name, arguments: typeof args === 'string' ? args : JSON.stringify(args) } };
}

function chatHandler(sequence) {
  let index = 0;
  const calls = [];
  return {
    calls,
    async fetch(url, options = {}) {
      const target = String(url);
      const body = options.body ? JSON.parse(options.body) : null;
      calls.push({ url: target, body });
      const entry = typeof sequence === 'function'
        ? sequence({ target, body, index })
        : sequence[Math.min(index, sequence.length - 1)];
      index += 1;
      return typeof entry === 'function' ? entry({ target, body, index }) : entry;
    },
  };
}

test('étape 44 — résolution officielle des départements Landes et Oise (bbox issues des communes)', async (t) => {
  resetZoneBusinessCaches();
  const geo = geoMock();
  t.mock.method(globalThis, 'fetch', geo.fetchImpl);
  const landes = await resoudreZoneAffichage('département des Landes');
  assert.equal(landes.ok, true);
  assert.equal(landes.code, '40');
  assert.equal(landes.label, 'Landes');
  assert.deepEqual(landes.bbox, [-1.4817, 43.5003, 0.0943, 44.4876]);
  const oise = await resoudreZoneAffichage('Oise');
  assert.equal(oise.ok, true);
  assert.equal(oise.code, '60', 'Oise choisit le département exact, pas Val-d’Oise');
  assert.equal(oise.label, 'Oise');
  assert.deepEqual(oise.bbox, [1.7043, 49.0709, 3.1395, 49.7555]);
  assert.ok(geo.calls.some((entry) => entry.startsWith('/departements?nom=Landes')));
  assert.ok(geo.calls.some((entry) => entry.startsWith('/departements/60/communes') || (entry.startsWith('/communes?') && entry.includes('codeDepartement=60'))));
});

test('étape 44 — une tranche WFS agrégée reste bornée (curseur, 4 pages, aucune géométrie rendue)', async () => {
  resetWfsFluxCaches();
  const wfs = wfsMock(() => 25005);
  const result = await trancheWfsAgregee({
    layer: 'roads', bbox: [-1.4817, 43.5003, 0.0943, 44.4876], zoom: 500, slicePages: 4,
    fetchImpl: wfs.fetchImpl,
  });
  assert.equal(result.ok, true);
  assert.equal(result.unite, 'wfs');
  assert.equal(result.tranche, true);
  assert.equal(result.agregat, true);
  assert.equal(result.objectsRead, 20000);
  assert.equal(result.matched, 25005);
  assert.equal(result.pages, 4);
  assert.deepEqual(result.curseur, { depart: 0, suivant: 20000, done: false, pageSize: 5000, totalPages: 6 });
  assert.equal(Object.prototype.hasOwnProperty.call(result, 'features'), false, 'aucune géométrie brute dans le résultat compact');
  assert.ok(Array.isArray(result.cellules) && result.cellules.length > 0);
  assert.ok(result.cellules.length <= 25);
  const pages = wfs.calls.filter((entry) => entry.request === 'GetFeature' && entry.start !== undefined && !entry.url.includes('resultType=hits'));
  assert.equal(pages.length, 4);
  assert.ok(wfs.calls.length <= 9, `découverte + 4 pages ≤ 9 sous-requêtes (${wfs.calls.length})`);
  assert.ok(!/coordinates|geometrie/.test(JSON.stringify(result)));
});

for (const scenario of [
  {
    name: 'affiche les routes du département des Landes',
    sequence: [
      chatReply({ role: 'assistant', content: null, tool_calls: [toolCall('l1', 'atlas_search_layers', { q: 'routes', limit: 5 })] }),
      chatReply({ role: 'assistant', content: null, tool_calls: [toolCall('w1', 'atlas_wfs_zone', { layer: 'lignes-france-roads', place: 'département des Landes' })] }),
      chatReply({ role: 'assistant', content: 'Les routes du département des Landes sont chargées sur la carte.' }),
    ],
    matched: () => 25005,
    expectedBbox: '-1.4817,43.5003,0.0943,44.4876',
    expectedZoom: 134,
    expectedCursors: true,
    toolName: 'atlas_wfs_zone',
    expectedLayerId: 'lignes-france-roads',
    extraToolCalls: null,
  },
  {
    name: 'montre les routes de l’Oise',
    sequence: [
      chatReply({ role: 'assistant', content: null, tool_calls: [toolCall('w1', 'atlas_wfs_zone', { layer: 'roads', place: 'Oise' })] }),
      chatReply({ role: 'assistant', content: null, tool_calls: [
        toolCall('m1', 'atlas_map', { action: 'showLayer', layerId: 'lignes-france-roads' }),
        toolCall('m2', 'atlas_map', { action: 'frameZone', layerId: 'lignes-france-roads', place: 'Oise' }),
      ] }),
      chatReply({ role: 'assistant', content: 'Les routes de l’Oise sont chargées sur la carte.' }),
    ],
    matched: () => 5,
    expectedBbox: '1.7043,49.0709,3.1395,49.7555',
    expectedZoom: 194,
    expectedCursors: false,
    toolName: 'atlas_wfs_zone',
    expectedLayerId: 'lignes-france-roads',
    extraToolCalls: 'atlas_map',
  },
  {
    name: 'affiche les entreprises des Landes',
    sequence: [
      chatReply({ role: 'assistant', content: null, tool_calls: [toolCall('z1', 'atlas_zone_flux', { layer: 'entreprises', place: 'Landes', zoom: 9 })] }),
      chatReply({ role: 'assistant', content: 'Les entreprises des Landes sont chargées sur la carte.' }),
    ],
    matched: null,
    expectedBbox: '-1.4817,43.5003,0.0943,44.4876',
    expectedZoom: 134,
    expectedCursors: false,
    toolName: 'atlas_zone_flux',
    expectedLayerId: 'fr-entreprises',
    extraToolCalls: null,
  },
]) {
  test(`étape 44 — SSE réel simulé « ${scenario.name} » : action carte unique, résultat compact, ≤ 50 sous-requêtes`, async (t) => {
    resetZoneBusinessCaches();
    resetZoneFluxCaches();
    resetWfsFluxCaches();
    const geo = geoMock();
    const wfs = wfsMock(scenario.matched || (() => 5));
    const entreprise = entreprisesMock();
    const chat = chatHandler(scenario.sequence);
    let totalFetch = 0;
    let wfsCount = 0;
    const providerUrl = (url, options) => chat.fetch(url, options);
    const mockFetch = async (url, options = {}) => {
      totalFetch += 1;
      const parsed = new URL(String(url));
      if (parsed.hostname === 'geo.api.gouv.fr') return geo.fetchImpl(url);
      if (parsed.searchParams.get('request') && /wfs|geopf/i.test(parsed.hostname + parsed.pathname)) {
        wfsCount += 1;
        return wfs.fetchImpl(url);
      }
      if (['www.data.gouv.fr', 'entreprises.exemple.test', 'ref.exemple.test'].includes(parsed.hostname)) {
        return entreprise.fetchImpl(url);
      }
      return providerUrl(url, options);
    };
    t.mock.method(globalThis, 'fetch', mockFetch);
    const env = { ...assetEnv(), DEEPSEEK_API_KEY: 'test-key' };
    const response = await worker.fetch(post('/api/ai/chat', {
      messages: [{ role: 'user', content: scenario.name }],
      context: { bbox: '-5,41,10,52', zoom: 1 },
      enabledTools: ['atlas_search_layers', 'atlas_map', 'atlas_wfs_zone', 'atlas_zone_flux'],
    }), env);
    assert.equal(response.status, 200);
    const events = parseSse(await response.text());
    const toolCalls = events.filter((entry) => entry.event === 'tool_call');
    const tools = events.filter((entry) => entry.event === 'tool');
    const actions = events.filter((entry) => entry.event === 'action').map((entry) => entry.data);
    const deltas = events.filter((entry) => entry.event === 'delta').map((entry) => entry.data.text).join('');
    const done = events[events.length - 1];
    assert.ok(toolCalls.length >= 1);
    assert.ok(tools.length >= 1);
    assert.ok(deltas.length > 0);
    assert.equal(done.event, 'done');
    assert.equal(done.data.ok, true);
    assert.ok(!events.some((entry) => entry.event === 'error' && /subrequest/i.test(JSON.stringify(entry.data))));
    assert.equal(actions.length, 1, 'une seule action carte est émise');
    assert.equal(actions[0].type, 'map');
    assert.equal(actions[0].action, 'frameZone');
    assert.equal(actions[0].layerId, scenario.expectedLayerId);
    assert.equal(actions[0].bbox, scenario.expectedBbox);
    assert.equal(actions[0].tool, scenario.toolName);
    assert.equal(actions[0].zoom, scenario.expectedZoom, 'zoom cadré sur la bbox départementale (vue globe, pas zoom monde)');
    const main = tools.find((entry) => entry.data.name === scenario.toolName).data.result;
    assert.equal(main.ok, true, JSON.stringify(main).slice(0, 900));
    assert.equal(main.layerId, scenario.expectedLayerId);
    assert.equal(main.bbox, scenario.expectedBbox);
    assert.equal(main.action.action, 'frameZone');
    assert.equal(main.action.layerId, scenario.expectedLayerId);
    assert.equal(main.action.zoom, scenario.expectedZoom);
    assert.equal(Object.prototype.hasOwnProperty.call(main, 'features'), false);
    assert.ok(Array.isArray(main.cellules) && main.cellules.length > 0);
    assert.ok(main.objectsRead > 0);
    if (scenario.toolName === 'atlas_zone_flux') {
      assert.equal(main.pages, 1, 'une seule page source entreprises dans l’invocation du chat');
      assert.equal(main.objectsRead, 25);
      assert.equal(main.nextPage, 2);
    }
    assert.ok(main.source);
    assert.ok(!/coordinates|geometrie/.test(JSON.stringify(main)));
    if (scenario.expectedCursors) {
      assert.equal(main.curseur.depart, 0);
      assert.equal(main.curseur.suivant, 20000);
      assert.equal(main.curseur.done, false);
      assert.equal(main.tranche, true);
      assert.equal(main.unite, 'wfs');
      assert.ok(wfsCount <= 9, `WFS borné ≤ 9 sous-requêtes (${wfsCount})`);
    }
    if (scenario.extraToolCalls) {
      const extras = tools.filter((entry) => entry.data.name === scenario.extraToolCalls);
      assert.equal(extras.length, 2, 'les deux outils atlas_map sont bien exécutés');
      assert.ok(extras.every((entry) => entry.data.result.action), 'leurs actions existent dans les résultats d’outil');
      assert.equal(extras[1].data.result.action.bbox, scenario.expectedBbox);
    }
    assert.ok(totalFetch <= 50, `≤ 50 sous-requêtes par requête (${totalFetch})`);
    const wireTool = chat.calls[chat.calls.length - 1].body.messages.filter((message) => message.role === 'tool');
    assert.ok(wireTool.length >= 1);
    assert.ok(wireTool.every((message) => message.content.length < 12000), 'résultat d’outil compact pour le modèle');
    const system = chat.calls[0].body.messages.find((message) => message.role === 'system').content;
    assert.match(system, /action carte frameZone/);
    assert.match(system, /N’appelle pas atlas_map pour répéter/);
    assert.match(system, /département des Landes/);
    const wfsDef = chat.calls[0].body.tools.find((entry) => entry.function.name === 'atlas_wfs_zone').function;
    assert.ok(wfsDef.parameters.properties.place, 'atlas_wfs_zone accepte place');
    assert.match(wfsDef.description, /action carte frameZone/);
  });
}

test('étape 44 — atlas_read_layer sur une couche WFS passe aussi par la tranche agrégée et émet l’action', async (t) => {
  resetWfsFluxCaches();
  resetZoneBusinessCaches();
  const geo = geoMock();
  const wfs = wfsMock(() => 12);
  const chat = chatHandler([
    chatReply({ role: 'assistant', content: null, tool_calls: [toolCall('r1', 'atlas_read_layer', { layer: 'lignes-france-roads', place: 'Oise' })] }),
    chatReply({ role: 'assistant', content: 'Routes de l’Oise lues.' }),
  ]);
  t.mock.method(globalThis, 'fetch', async (url, options = {}) => {
    const parsed = new URL(String(url));
    if (parsed.hostname === 'geo.api.gouv.fr') return geo.fetchImpl(url);
    if (parsed.searchParams.get('request') && /wfs|geopf/i.test(parsed.hostname + parsed.pathname)) return wfs.fetchImpl(url);
    return chat.fetch(url, options);
  });
  const response = await worker.fetch(post('/api/ai/chat', {
    messages: [{ role: 'user', content: 'Lit les routes de l’Oise' }],
    context: {},
    enabledTools: ['atlas_read_layer'],
  }), { ...assetEnv(), DEEPSEEK_API_KEY: 'test-key' });
  const events = parseSse(await response.text());
  const tool = events.find((entry) => entry.event === 'tool').data.result;
  const actions = events.filter((entry) => entry.event === 'action').map((entry) => entry.data);
  assert.equal(tool.ok, true);
  assert.equal(tool.layerId, 'lignes-france-roads');
  assert.equal(tool.action.layerId, 'lignes-france-roads');
  assert.equal(tool.action.bbox, '1.7043,49.0709,3.1395,49.7555');
  assert.equal(tool.action.zoom, 194);
  assert.equal(tool.curseur.done, true);
  assert.equal(Object.prototype.hasOwnProperty.call(tool, 'features'), false);
  assert.equal(actions.length, 1);
  assert.equal(events[events.length - 1].data.ok, true);
});
