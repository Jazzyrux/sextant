import test from 'node:test';
import assert from 'node:assert/strict';
import {
  REVIT_SOURCES,
  pickRevitTool,
  probeRevit,
  revitEndpoint,
  revitSources,
  revitStatus,
} from './revitSources.js';

const ENDPOINT = 'http://127.0.0.1:8787/mcp';

const tools = [
  {
    name: 'get_elements',
    description: 'Read the model elements',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'number', maximum: 200 },
        query: { type: 'string' },
      },
    },
  },
];

const rows = [
  { elementId: '1001', category: 'Walls', level: 'Niveau 0' },
  { elementId: '1002', category: 'Doors', level: 'Niveau 0' },
];

/** A streamable-HTTP MCP server, answered from JSON instead of a socket. */
function mcpFetch({ status = 200, headers = {}, callResult } = {}) {
  const seen = [];
  const fetchImpl = async (url, init) => {
    const payload = JSON.parse(init.body);
    seen.push({ url, method: payload.method, params: payload.params });
    if (status !== 200)
      return new Response('{}', {
        status,
        headers: { 'content-type': 'application/json', ...headers },
      });
    let body = null;
    if (payload.method === 'initialize')
      body = {
        jsonrpc: '2.0',
        id: payload.id,
        result: {
          protocolVersion: '2025-06-18',
          serverInfo: { name: 'revit-mcp', version: '0.1' },
          capabilities: {},
        },
      };
    else if (payload.method === 'tools/list')
      body = { jsonrpc: '2.0', id: payload.id, result: { tools } };
    else if (payload.method === 'tools/call')
      body = {
        jsonrpc: '2.0',
        id: payload.id,
        result: callResult || {
          content: [{ type: 'text', text: JSON.stringify(rows) }],
        },
      };
    return new Response(body ? JSON.stringify(body) : '', {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  return { fetchImpl, seen };
}

test('the Revit family catalogues capabilities that need a configured bridge', () => {
  const unset = revitSources({});
  assert.equal(unset.length, REVIT_SOURCES.length);
  assert.ok(unset.length >= 8);
  assert.equal(revitStatus({}), 'needs-config');
  for (const entry of unset) {
    assert.equal(entry.status, 'needs-config', entry.id);
    assert.equal(entry.endpoint, null, entry.id);
    assert.deepEqual(entry.requires, ['GEV_REVIT_MCP_URL']);
    assert.match(entry.licence, /Autodesk/);
  }
  const ids = unset.map((entry) => entry.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.includes('elements'));
  assert.ok(ids.includes('schedules'));

  const configured = revitSources({ GEV_REVIT_MCP_URL: ` ${ENDPOINT} ` });
  assert.equal(revitEndpoint({ GEV_REVIT_MCP_URL: ` ${ENDPOINT} ` }), ENDPOINT);
  assert.equal(revitStatus({ GEV_REVIT_MCP_URL: ENDPOINT }), 'ready');
  assert.ok(configured.every((entry) => entry.status === 'ready'));
  assert.ok(configured.every((entry) => entry.endpoint === ENDPOINT));
});

test('a configured bridge is queried and the rows it returned are counted', async () => {
  const { fetchImpl, seen } = mcpFetch();
  const health = await probeRevit({
    env: { GEV_REVIT_MCP_URL: ENDPOINT },
    fetchImpl,
  });
  assert.equal(health.ok, true);
  assert.equal(health.verdict, 'data');
  assert.equal(health.status, 200);
  assert.equal(health.tools, tools.length);
  assert.equal(health.tool, 'get_elements');
  assert.equal(health.records, 2);
  assert.equal(health.format, 'json');
  // The session really went initialize -> tools/list -> tools/call.
  assert.deepEqual(
    seen.map((call) => call.method),
    ['initialize', 'notifications/initialized', 'tools/list', 'tools/call'],
  );
  assert.equal(seen[3].params.name, 'get_elements');
});

test('an empty answer is not a working source', async () => {
  const { fetchImpl } = mcpFetch({ callResult: { content: [] } });
  const health = await probeRevit({
    env: { GEV_REVIT_MCP_URL: ENDPOINT },
    fetchImpl,
  });
  assert.equal(health.ok, false);
  assert.equal(health.verdict, 'empty');
  assert.equal(health.records, 0);
});

test('no configured bridge is needs-config, never a success', async () => {
  let called = false;
  const health = await probeRevit({
    env: {},
    fetchImpl: async () => {
      called = true;
      return new Response('{}', { status: 200 });
    },
  });
  assert.equal(called, false);
  assert.equal(health.ok, false);
  assert.equal(health.verdict, 'needs-config');
  assert.equal(health.records, 0);
});

test('a refused bridge is a token request, with the challenge', async () => {
  const { fetchImpl } = mcpFetch({
    status: 401,
    headers: { 'www-authenticate': 'Bearer realm="revit"' },
  });
  const health = await probeRevit({
    env: { GEV_REVIT_MCP_URL: ENDPOINT },
    fetchImpl,
  });
  assert.equal(health.ok, false);
  assert.equal(health.verdict, 'token');
  assert.equal(health.status, 401);
  assert.match(health.challenge, /realm="revit"/);
});

test('a deadline is transient, not a verdict about the bridge', async () => {
  const health = await probeRevit({
    env: { GEV_REVIT_MCP_URL: ENDPOINT },
    fetchImpl: async () => {
      const error = new Error('délai dépassé');
      error.name = 'TimeoutError';
      throw error;
    },
  });
  assert.equal(health.ok, false);
  assert.equal(health.verdict, 'transient');
});

test('the data tool is chosen over a tool with no arguments', () => {
  const noArgs = { name: 'ping', inputSchema: { type: 'object', properties: {} } };
  assert.equal(pickRevitTool([noArgs, ...tools]).name, 'get_elements');
  assert.equal(pickRevitTool([noArgs]).name, 'ping');
  assert.equal(pickRevitTool([]), null);
});
