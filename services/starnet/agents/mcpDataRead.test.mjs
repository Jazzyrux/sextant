import assert from 'node:assert/strict';
import test from 'node:test';
import {
  argumentsFor,
  mcpDatasetRecords,
  parseDatasetReport,
  pickSearchTool,
  recordsFromToolResult,
} from './mcpDataRead.js';

/**
 * Le MCP officiel data.gouv.fr répond un rapport en texte, pas du JSON. Ces
 * tests tiennent la seule chose qui compte pour un registre : une ligne sans
 * identifiant officiel n'existe pas, et rien n'est reconstruit à partir d'une
 * description.
 */

const REPORT = `Found 3 dataset(s) for query: 'entreprises'
Page 1 of results:

1. Base Sirene des entreprises et de leurs établissements (SIREN, SIRET)
   qui couvre aussi les établissements
   ID: 5b7ffc618b4c4169d30727e0
   Organization: Institut national de la statistique et des études économiques (Insee)
   Resources: 24
   URL: https://www.data.gouv.fr/datasets/base-sirene

2. Index Egalité Professionnelle F/H des entreprises de 50 salariés ou plus
   ID: 61a73dcfe3171089843587bf
   Organization: Ministère du Travail
   Resources: 2
   URL: https://www.data.gouv.fr/datasets/index-egalite

3. Jeu sans identifiant officiel
   Organization: personne
`;

test('le rapport du MCP devient des lignes avec identifiant, titre et organisme', () => {
  const rows = parseDatasetReport(REPORT);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], {
    id: '5b7ffc618b4c4169d30727e0',
    name: 'Base Sirene des entreprises et de leurs établissements (SIREN, SIRET) qui couvre aussi les établissements',
    organisation: 'Institut national de la statistique et des études économiques (Insee)',
    resources: 24,
    url: 'https://www.data.gouv.fr/datasets/base-sirene',
  });
  assert.equal(rows[1].resources, 2);
  // A block without an ID is not a register line.
  assert.ok(rows.every((row) => row.id));
});

test('une réponse JSON est lue aussi, sans passer par le rapport', () => {
  const json = recordsFromToolResult({
    content: [{ type: 'text', text: JSON.stringify({ results: [{ id: 'a', title: 'Jeu A' }] }) }],
  });
  assert.equal(json.format, 'json');
  assert.equal(json.records.length, 1);
  const report = recordsFromToolResult({ content: [{ type: 'text', text: REPORT }] });
  assert.equal(report.format, 'report');
  assert.equal(report.records.length, 2);
  assert.deepEqual(recordsFromToolResult({ content: [] }), { records: [], format: 'unknown' });
});

test('l’outil de recherche est choisi par son schéma, et les arguments respectent ses bornes', () => {
  const tools = [
    { name: 'get_metrics', inputSchema: { properties: { dataset_id: { type: 'string' } } } },
    {
      name: 'search_datasets',
      inputSchema: {
        properties: {
          query: { type: 'string' },
          page_size: { type: 'integer', maximum: 100 },
        },
      },
    },
  ];
  const tool = pickSearchTool(tools);
  assert.equal(tool.name, 'search_datasets');
  assert.deepEqual(argumentsFor(tool, { query: 'entreprises', pageSize: 500 }), {
    query: 'entreprises',
    page_size: 100,
  });
  // Un argument que le schéma ne déclare pas n'est pas envoyé.
  assert.deepEqual(argumentsFor(tools[0], { query: 'x', pageSize: 10 }), {});
});

function fakeServer(report) {
  const calls = [];
  const fetchImpl = async (url, options) => {
    const body = JSON.parse(options.body);
    calls.push(body.method);
    const respond = (message) => ({
      ok: true,
      status: 200,
      headers: { get: (name) => (name.toLowerCase() === 'mcp-session-id' ? 'session-1' : null) },
      text: async () => JSON.stringify(message),
    });
    if (body.method === 'initialize')
      return respond({
        jsonrpc: '2.0',
        id: body.id,
        result: { protocolVersion: '2025-06-18', serverInfo: { name: 'data.gouv.fr MCP server' } },
      });
    if (body.method === 'notifications/initialized') return respond({ jsonrpc: '2.0' });
    if (body.method === 'tools/list')
      return respond({
        jsonrpc: '2.0',
        id: body.id,
        result: {
          tools: [
            {
              name: 'search_datasets',
              inputSchema: { properties: { query: { type: 'string' }, page_size: { type: 'integer' } } },
            },
          ],
        },
      });
    if (body.method === 'tools/call')
      return respond({
        jsonrpc: '2.0',
        id: body.id,
        result: { content: [{ type: 'text', text: report }] },
      });
    return respond({ jsonrpc: '2.0', id: body.id, error: { message: 'inconnu' } });
  };
  return { fetchImpl, calls };
}

test('un serveur MCP vivant rend les lignes, et l’appel envoyé porte la requête', async () => {
  const { fetchImpl, calls } = fakeServer(REPORT);
  const result = await mcpDatasetRecords({
    endpoint: 'https://mcp.example.test/mcp',
    query: 'entreprises',
    fetchImpl,
  });
  assert.equal(result.ok, true);
  assert.equal(result.tool, 'search_datasets');
  assert.equal(result.format, 'report');
  assert.equal(result.records.length, 2);
  assert.equal(result.server, 'data.gouv.fr MCP server');
  assert.deepEqual(calls, ['initialize', 'notifications/initialized', 'tools/list', 'tools/call']);
});

test('une session MCP muette est une raison lisible, pas une ligne inventée', async () => {
  const { fetchImpl } = fakeServer('Aucun résultat pour cette requête.');
  const result = await mcpDatasetRecords({
    endpoint: 'https://mcp.example.test/mcp',
    query: 'zzz',
    fetchImpl,
  });
  assert.equal(result.ok, false);
  assert.match(result.reason, /aucune ligne lisible/);
});
