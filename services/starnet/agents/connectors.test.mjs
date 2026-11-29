import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { companiesFromRows, findRows } from './companyRows.js';
import { openMcpSession } from './mcpClient.js';
import { integrateMcpCandidate } from './mcpIntegration.js';
import { countryPlaceIndex, locateCompany } from './placeIndex.js';

test('records are mapped to companies with their own vocabulary', () => {
  const rows = [
    {
      company_name: 'Boulangerie Martin',
      address: '12 rue Haute',
      city: 'Lille',
      country_code: 'fr',
      latitude: '50.63',
      longitude: '3.06',
      siret: '12345678900011',
    },
    { legalName: 'Nord Logistique', municipality: 'Lens', country: 'FR' },
    { nothing: 'here' },
  ];
  const companies = companiesFromRows(rows, { source: 'mcp', sector: 'retail' });
  assert.equal(companies.length, 2);
  assert.equal(companies[0].name, 'Boulangerie Martin');
  assert.equal(companies[0].country, 'FR');
  assert.equal(companies[0].lat, 50.63);
  assert.equal(companies[0].sourceId, '12345678900011');
  assert.equal(companies[1].city, 'Lens');
});

test('CKAN CSV headers keep their case and dotted names', () => {
  const rows = [
    {
      CompanyName: 'CALDERDALE METALS LTD',
      CompanyNumber: '00056547',
      'RegAddress.PostTown': 'SOWERBY BRIDGE',
      'RegAddress.County': 'WEST YORKSHIRE',
      'RegAddress.Country': 'United Kingdom',
      'RegAddress.PostCode': 'HX6 1AN',
      Latitude: '53.70838',
      Longitude: '-1.91594',
      'SICCode.SicText_1': '46720 - Wholesale of metals and metal ores',
    },
  ];
  const companies = companiesFromRows(rows, { source: 'ckan', country: 'GB' });
  assert.equal(companies.length, 1);
  assert.equal(companies[0].name, 'CALDERDALE METALS LTD');
  assert.equal(companies[0].sourceId, '00056547');
  assert.equal(companies[0].registration, '00056547');
  assert.equal(companies[0].registrationKind, 'national');
  assert.equal(companies[0].city, 'SOWERBY BRIDGE');
  assert.equal(companies[0].region, 'WEST YORKSHIRE');
  assert.equal(companies[0].postalCode, 'HX6 1AN');
  assert.equal(companies[0].lat, 53.70838);
  // "United Kingdom" is not an ISO code: the explicit country wins.
  assert.equal(companies[0].country, 'GB');
  assert.match(companies[0].sector, /Wholesale/);
});

test('documentation titles are not accepted as companies', () => {
  const rows = [{ title: 'Getting started' }, { title: 'API reference' }];
  assert.equal(
    companiesFromRows(rows, { source: 'mcp', requireEvidence: true }).length,
    0,
  );
  // Without the guard the same rows would be stored as "companies".
  assert.equal(companiesFromRows(rows, { source: 'mcp' }).length, 2);
});

test('an MCP text answer is unwrapped into its records', () => {
  const rows = findRows({
    content: [
      {
        type: 'text',
        text: JSON.stringify([{ name: 'Acme', city: 'Oslo', country: 'NO' }]),
      },
    ],
  });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].name, 'Acme');
});

test('the MCP client speaks JSON-RPC and falls back to SSE', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push(body.method);
    if (body.method === 'initialize')
      return new Response(
        JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          result: { protocolVersion: '2025-06-18', serverInfo: { name: 'stub' } },
        }),
        { status: 200, headers: { 'mcp-session-id': 'session-1' } },
      );
    if (body.method === 'tools/list')
      return new Response(
        `event: message\ndata: ${JSON.stringify({
          jsonrpc: '2.0',
          id: 2,
          result: { tools: [{ name: 'search_companies' }] },
        })}\n\n`,
        { status: 200, headers: { 'content-type': 'text/event-stream' } },
      );
    return new Response(
      JSON.stringify({
        jsonrpc: '2.0',
        id: 3,
        result: { content: [{ type: 'text', text: '[]' }] },
      }),
      { status: 200 },
    );
  };
  const session = await openMcpSession('https://example.test/mcp', { fetchImpl });
  assert.equal(session.tools.length, 1);
  assert.equal(session.tools[0].name, 'search_companies');
  assert.equal(session.sessionId, 'session-1');
  assert.deepEqual(calls, ['initialize', 'notifications/initialized', 'tools/list']);
});

test('a token-protected MCP server is reported as such', async () => {
  const fetchImpl = async () =>
    new Response(JSON.stringify({ error: 'invalid_token' }), { status: 401 });
  const result = await integrateMcpCandidate(
    { endpoint: 'https://example.test/mcp', kind: 'mcp', country: 'GLOBAL' },
    { fetchImpl },
  );
  assert.equal(result.ok, false);
  assert.match(result.reason, /authentification requise \(401\)/);
});

test('a register row is placed at its own city, never at the capital', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'places-'));
  const previous = process.env.GEV_DIVISION_DIR;
  mkdirSync(directory, { recursive: true });
  writeFileSync(
    join(directory, 'places.geojson'),
    JSON.stringify({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: {
            ISO_A2: 'NO',
            NAME: 'Bergen',
            LATITUDE: 60.39,
            LONGITUDE: 5.32,
          },
          geometry: { type: 'Point', coordinates: [5.32, 60.39] },
        },
      ],
    }),
  );
  process.env.GEV_DIVISION_DIR = directory;
  try {
    const index = await countryPlaceIndex('NO', {
      fetchImpl: async () => new Response('[]', { status: 200 }),
    });
    assert.equal(index.size, 1);
    const placed = await locateCompany({
      name: 'Fisk AS',
      city: 'Bergen',
      country: 'NO',
    });
    assert.equal(placed.lat, 60.39);
    const unknown = await locateCompany({
      name: 'Ukjent AS',
      city: 'Ingen By',
      country: 'NO',
    });
    assert.equal(unknown.lat, undefined);
  } finally {
    if (previous === undefined) delete process.env.GEV_DIVISION_DIR;
    else process.env.GEV_DIVISION_DIR = previous;
    rmSync(directory, { recursive: true, force: true });
  }
});
