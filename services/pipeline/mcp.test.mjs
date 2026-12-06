import assert from 'node:assert/strict';
import test from 'node:test';

import { createPipelineMcp } from './mcp.mjs';

const analyzeCalls = [];

const ckan = {
  ckanSiloStatus: () => ({
    available: true,
    records: 2,
    portals: [{ portal: 'https://data.gov.uk', records: 2 }],
    runs: [],
  }),
  searchCkanCatalog: async () => ({
    ok: true,
    portal: 'https://data.gov.uk',
    total: 1,
    datasets: [{ id: 'd1' }],
  }),
  inspectPackage: async () => ({ ok: true, id: 'd1', resources: [] }),
  analyzeCkanPortal: async (args) => {
    analyzeCalls.push(args);
    return {
      ok: true,
      portal: 'https://data.gov.uk',
      packages: 1,
      resources: 1,
      services: [],
      geoResources: [],
      layers: [{ id: 'ckan-points' }],
      complete: true,
      truncated: false,
    };
  },
  datastoreSearch: async () => ({ records: [] }),
  readSiloRows: () => ({ ok: true, total: 2, rows: [] }),
  readSiloPoints: () => ({
    ok: true,
    total: 2,
    points: [{ id: 'a', lat: 1, lon: 2 }],
    portals: [],
    datasets: [],
  }),
};

const defibrillators = {
  loadDefibrillatorSnapshot: async () => ({
    generatedAt: '2026-11-26T10:00:00.000Z',
    count: 2,
    countries: { GB: 1, CH: 1 },
    sources: { 'trafford-data-lab': 1, 'basel-stadt': 1 },
    access: { public: 1, restricted: 1 },
    skipped: [],
    duplicates: 0,
    errors: [],
    points: [
      {
        id: 'defib:trafford-data-lab:1',
        name: 'Town Hall',
        lat: 53.4,
        lon: -2.3,
        access: 'public',
        sourceId: 'trafford-data-lab',
        source: 'Trafford Data Lab',
        country: 'GB',
      },
      {
        id: 'defib:basel-stadt:2',
        name: 'Bahnhof',
        lat: 47.55,
        lon: 7.59,
        access: 'restricted',
        sourceId: 'basel-stadt',
        source: 'Basel-Stadt',
        country: 'CH',
      },
    ],
  }),
  filterDefibrillatorPoints: (snapshot, options = {}) =>
    (snapshot.points || [])
      .filter((point) => !options.country || point.country === options.country)
      .slice(0, options.limit || 5000),
  defibrillatorStatus: (snapshot) => ({
    ok: true,
    layerId: 'defibrillators',
    generatedAt: snapshot.generatedAt,
    count: snapshot.count,
  }),
};

const places = {
  placeSource: (id) =>
    ({
      libraries: { id: 'libraries', label: 'Bibliothèques' },
      pharmacies: { id: 'pharmacies', label: 'Pharmacies' },
    })[id] || null,
  loadPlaceSnapshot: async (theme) => ({
    layerId: theme,
    label: theme === 'libraries' ? 'Bibliothèques' : 'Pharmacies',
    generatedAt: '2026-11-26T10:00:00.000Z',
    count: theme === 'libraries' ? 1 : 2,
    points:
      theme === 'libraries'
        ? [{ id: 'place:libraries:1', name: 'Altrincham Library', lat: 53.38, lon: -2.35 }]
        : [
            { id: 'place:pharmacies:1', name: 'Allied Pharmacy', lat: 53.45, lon: -2.36 },
            { id: 'place:pharmacies:2', name: 'Boots', lat: 53.46, lon: -2.37 },
          ],
  }),
  filterPlacePoints: (snapshot) => snapshot.points,
  placeStatus: (snapshot) => ({
    ok: true,
    layerId: snapshot.layerId,
    count: snapshot.count,
  }),
};

const starNetCalls = [];

const askStarNet = async (pathname, options = {}) => {
  starNetCalls.push({ pathname, options });
  if (pathname === '/health') return { ok: true };
  if (pathname.startsWith('/api/businesses/sources/inventory'))
    return {
      generatedAt: '2026-12-06T10:00:00.000Z',
      families: [
        { id: 'revit', label: 'BIM Revit', count: 9 },
        { id: 'mcp', label: 'Serveurs MCP', count: 1 },
      ],
      counts: { total: 2, actionable: 0, gaps: 2 },
      census: { runs: 3, lastRunAt: '2026-12-06T09:00:00.000Z' },
      entries: [
        {
          id: 'revit:elements',
          family: 'revit',
          label: 'Éléments du modèle',
          status: 'needs-config',
          requires: ['GEV_REVIT_MCP_URL'],
          provides: ['elementId'],
          sourceFile: 'services/starnet/agents/revitSources.js',
          docs: 'docs/REVIT-SOURCES.md',
        },
        {
          id: 'mcp:server',
          family: 'mcp',
          label: 'Serveur MCP',
          status: 'candidate',
          health: { ok: true, records: 4, ms: 12 },
        },
      ],
    };
  if (pathname === '/api/businesses/sources/census/run')
    return {
      result: {
        ok: true,
        all: true,
        probed: 12,
        records: 4,
        failed: 1,
        deferred: [],
      },
      census: { runs: 4 },
    };
  if (pathname.startsWith('/api/macro/sources'))
    return { sources: [{ id: 'fr' }] };
  if (pathname.startsWith('/api/businesses/companies'))
    return {
      companies: [{ id: 'b1', name: 'B', lat: 48.8, lon: 2.3 }],
    };
  if (pathname.startsWith('/api/macro/points'))
    return { points: [{ id: 'm1', lat: 1, lon: 2 }], total: 1 };
  if (pathname.startsWith('/api/macro/ckan/extract'))
    return { ok: true, rowsRead: 1 };
  throw new Error(`unexpected ${pathname}`);
};

const askSextant = async (pathname) => {
  if (pathname === '/api/news/hotspots') return { hotspots: [] };
  if (pathname === '/api/intel/reference?kind=market')
    return { reference: null };
  throw new Error(`unexpected sextant ${pathname}`);
};

function server() {
  return createPipelineMcp({
    askStarNet,
    askSextant,
    ckan,
    defibrillators,
    places,
  });
}

test('the pipeline MCP exposes its own generic tools', () => {
  const mcp = server();
  const names = mcp.listTools().map((tool) => tool.name);
  for (const expected of [
    'pipeline_status',
    'pipeline_sources',
    'pipeline_catalog',
    'pipeline_analyze',
    'pipeline_query',
    'pipeline_points',
    'pipeline_gdp',
    'pipeline_defibrillators',
    'pipeline_places',
    'pipeline_layers',
  ])
    assert.ok(names.includes(expected), expected);
  assert.equal(mcp.serverInfo.name, 'sextant-pipeline');
  assert.equal(
    mcp.listResources().some((row) => row.uri === 'pipeline://sources'),
    true,
  );
});

test('initialize, tools/list and tools/call speak JSON-RPC', async () => {
  const mcp = server();
  const init = await mcp.handle({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: {},
  });
  assert.equal(init.result.serverInfo.name, 'sextant-pipeline');

  const list = await mcp.handle({
    jsonrpc: '2.0',
    id: 2,
    method: 'tools/list',
  });
  assert.ok(list.result.tools.length >= 10);

  const sources = await mcp.handle({
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: { name: 'pipeline_sources', arguments: {} },
  });
  assert.equal(sources.result.isError, false);
  assert.equal(
    sources.result.structuredContent.sources.some((row) => row.id === 'ckan'),
    true,
  );
  assert.equal(
    sources.result.structuredContent.sources.some((row) => row.id === 'news'),
    true,
  );
  assert.equal(
    sources.result.structuredContent.sources.some((row) => row.id === 'intel'),
    true,
  );

  const unknown = await mcp.handle({
    jsonrpc: '2.0',
    id: 4,
    method: 'tools/call',
    params: { name: 'ckan_nope', arguments: {} },
  });
  assert.equal(unknown.result.isError, true);
  assert.match(unknown.result.content[0].text, /Outil inconnu/);
});

test('CKAN and StarNet sources answer through the same registry', async () => {
  const mcp = server();
  const catalog = await mcp.callTool('pipeline_catalog', {
    source: 'ckan',
    portal: 'https://data.gov.uk',
  });
  assert.equal(catalog.isError, false);
  assert.equal(catalog.structuredContent.total, 1);

  const macro = await mcp.callTool('pipeline_points', { source: 'macro' });
  assert.equal(macro.isError, false);
  assert.equal(macro.structuredContent.points.length, 1);

  const businesses = await mcp.callTool('pipeline_points', {
    source: 'businesses',
  });
  assert.equal(businesses.isError, false);
  assert.equal(businesses.structuredContent.points[0].id, 'business:b1');

  const query = await mcp.callTool('pipeline_query', {
    source: 'macro',
    operation: 'catalog',
    params: {},
  });
  assert.equal(query.isError, false);
  assert.equal(query.structuredContent.sources.length, 1);

  const news = await mcp.callTool('pipeline_query', {
    source: 'news',
    operation: 'read',
    params: { path: '/hotspots' },
  });
  assert.equal(news.isError, false);
  assert.deepEqual(news.structuredContent.hotspots, []);

  const traversal = await mcp.callTool('pipeline_query', {
    source: 'news',
    operation: 'read',
    params: { path: '/../admin/connections' },
  });
  assert.equal(traversal.isError, true);
  assert.match(traversal.content[0].text, /invalide/);
});

test('pipeline_layers returns the layer catalog and analyzed CKAN services', async () => {
  const mcp = server();
  const layers = await mcp.callTool('pipeline_layers', {});
  assert.equal(layers.isError, false);
  assert.equal(layers.structuredContent.schema, 'pipeline-layer-catalog/1');
  assert.equal(
    layers.structuredContent.layers.some(
      (row) => row.id === 'defibrillators-points',
    ),
    true,
  );
  for (const added of ['libraries-points', 'pharmacies-points'])
    assert.equal(
      layers.structuredContent.layers.some((row) => row.id === added),
      true,
      added,
    );
  for (const removed of ['ckan-points', 'ckan-services', 'ckan-geojson'])
    assert.equal(
      layers.structuredContent.layers.some((row) => row.id === removed),
      false,
      `${removed} is no longer a layer descriptor`,
    );
  const analyzed = await mcp.callTool('pipeline_layers', {
    portal: 'https://data.gov.uk',
    analyze: true,
    maxPages: 2,
    maxPackages: 7,
  });
  assert.equal(analyzed.isError, false);
  assert.equal(analyzed.structuredContent.analysis.complete, true);
  assert.equal(analyzeCalls.at(-1).maxPages, 2);
  assert.equal(analyzeCalls.at(-1).maxPackages, 7);
});

test('pipeline_defibrillators returns the consolidated thematic layer', async () => {
  const mcp = server();
  const result = await mcp.callTool('pipeline_defibrillators', {});
  assert.equal(result.isError, false);
  assert.equal(result.structuredContent.layerId, 'defibrillators');
  assert.equal(result.structuredContent.schema, 'layer-point/1');
  assert.equal(result.structuredContent.points.length, 2);
  assert.equal(result.structuredContent.status.count, 2);

  const swiss = await mcp.callTool('pipeline_defibrillators', {
    country: 'CH',
  });
  assert.equal(swiss.structuredContent.points.length, 1);
  assert.equal(swiss.structuredContent.points[0].name, 'Bahnhof');
});

test('pipeline_places returns the two themed place layers', async () => {
  const mcp = server();
  const libraries = await mcp.callTool('pipeline_places', {
    theme: 'libraries',
  });
  assert.equal(libraries.isError, false);
  assert.equal(libraries.structuredContent.layerId, 'libraries');
  assert.equal(libraries.structuredContent.label, 'Bibliothèques');
  assert.equal(libraries.structuredContent.points.length, 1);

  const pharmacies = await mcp.callTool('pipeline_places', {
    theme: 'pharmacies',
  });
  assert.equal(pharmacies.isError, false);
  assert.equal(pharmacies.structuredContent.points.length, 2);

  const unknown = await mcp.callTool('pipeline_places', { theme: 'nope' });
  assert.equal(unknown.isError, true);
  assert.match(unknown.content[0].text, /Thème inconnu/);
});

test('a missing portal is an MCP tool error, not a server crash', async () => {
  const mcp = server();
  const result = await mcp.callTool('pipeline_analyze', {});
  assert.equal(result.isError, true);
  assert.match(result.content[0].text, /portal requis/);
});

test('the inventory and the census are reachable from MCP, Revit included', async () => {
  const mcp = server();
  const names = mcp.listTools().map((tool) => tool.name);
  for (const added of ['pipeline_inventory', 'pipeline_reconnect'])
    assert.ok(names.includes(added), added);

  const inventory = await mcp.callTool('pipeline_inventory', {});
  assert.equal(inventory.isError, false);
  const payload = inventory.structuredContent;
  assert.equal(payload.schema, 'source-inventory/1');
  assert.equal(payload.total, 2);
  assert.equal(payload.families.some((row) => row.id === 'revit'), true);
  assert.equal(
    payload.entries.find((entry) => entry.id === 'revit:elements').sourceFile,
    'services/starnet/agents/revitSources.js',
  );
  assert.equal(payload.census.runs, 3);
  assert.equal(payload.truncated, false);

  const revit = await mcp.callTool('pipeline_inventory', { family: 'revit' });
  assert.equal(
    revit.structuredContent.entries.every((entry) => entry.family === 'revit'),
    true,
  );

  const filtered = await mcp.callTool('pipeline_inventory', {
    status: 'candidate',
  });
  assert.equal(filtered.structuredContent.entries.length, 1);

  const bounded = await mcp.callTool('pipeline_inventory', { limit: 1 });
  assert.equal(bounded.structuredContent.returned, 1);
  assert.equal(bounded.structuredContent.truncated, true);

  const reconnect = await mcp.callTool('pipeline_reconnect', { all: true });
  assert.equal(reconnect.isError, false);
  assert.deepEqual(reconnect.structuredContent.requested, { all: true });
  assert.equal(reconnect.structuredContent.result.probed, 12);
  assert.equal(reconnect.structuredContent.result.records, 4);
  const sweep = starNetCalls.filter(
    (call) => call.pathname === '/api/businesses/sources/census/run',
  );
  assert.equal(JSON.parse(sweep.at(-1).options.body).all, true);

  const viaQuery = await mcp.callTool('pipeline_query', {
    source: 'inventory',
    operation: 'read',
    params: { family: 'revit' },
  });
  assert.equal(viaQuery.isError, false);
  assert.equal(viaQuery.structuredContent.total, 1);

  const descriptor = await mcp.callTool('pipeline_source', { source: 'revit' });
  assert.equal(descriptor.isError, false);
  assert.equal(descriptor.structuredContent.source.transport, 'mcp');
});
