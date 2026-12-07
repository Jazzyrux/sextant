import assert from 'node:assert/strict';
import test from 'node:test';

import { createRevitBridge } from '../../../scripts/revit-mcp-fixture.mjs';
import {
  CLE_PONT,
  PONT_INJOIGNABLE,
  PONT_INVALIDE,
  adressePont,
  adresseValide,
  lirePontRevit,
  records,
  structured,
} from './pont.js';

test('the bridge address comes from the page, the build, then the browser', () => {
  const magasin = { getItem: (key) => (key === CLE_PONT ? ' http://127.0.0.1:4191/mcp ' : null) };
  assert.equal(
    adressePont({ recherche: '?revit=http://exemple.test/mcp', env: { VITE_REVIT_MCP_URL: 'http://build.test/mcp' }, magasin }),
    'http://exemple.test/mcp',
  );
  assert.equal(
    adressePont({ recherche: '', env: { VITE_REVIT_MCP_URL: 'http://build.test/mcp' }, magasin }),
    'http://build.test/mcp',
  );
  assert.equal(adressePont({ recherche: '', env: {}, magasin }), 'http://127.0.0.1:4191/mcp');
  assert.equal(adressePont({ recherche: '', env: {}, magasin: null }), null);
});

test('only an http(s) address is a bridge', () => {
  assert.equal(adresseValide('http://127.0.0.1:4191/mcp')?.href, 'http://127.0.0.1:4191/mcp');
  assert.equal(adresseValide('ftp://127.0.0.1/mcp'), null);
  assert.equal(adresseValide('pas une url'), null);
  assert.equal(adresseValide(''), null);
});

test('a tool answer is read from structuredContent or from its text', () => {
  assert.deepEqual(records({ structuredContent: { results: [{ elementId: 1 }] } }), [{ elementId: 1 }]);
  assert.deepEqual(records({ content: [{ type: 'text', text: '{"results":[{"elementId":2}]}' }] }), [
    { elementId: 2 },
  ]);
  assert.equal(structured({ content: [{ type: 'text', text: 'pas du json' }] }), null);
  assert.deepEqual(records(null), []);
});

test('the fixture bridge answers with its elements and its geometry', async () => {
  const bridge = await createRevitBridge({ port: 0 });
  try {
    const lecture = await lirePontRevit(bridge.url);
    assert.equal(lecture.ok, true);
    assert.equal(lecture.motif, null);
    assert.ok(lecture.outils.includes('get_elements'));
    assert.ok(lecture.outils.includes('get_geometry'));
    assert.equal(lecture.elements.length, 9);
    assert.equal(lecture.geometrie?.fixture, true);
    assert.equal(lecture.geometrie.elements.length, 10);
    assert.equal(lecture.geometrie.units, 'millimetres');
  } finally {
    await bridge.close();
  }
});

test('a bridge without get_geometry reports no geometry instead of inventing one', async () => {
  const seen = [];
  const fetchImpl = async (_url, init) => {
    const message = JSON.parse(init.body);
    seen.push(message.method);
    const answer = (result) =>
      new Response(JSON.stringify({ jsonrpc: '2.0', id: message.id, result }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    if (message.method === 'initialize')
      return answer({ protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'sans-geo' } });
    if (message.method === 'notifications/initialized') return new Response(null, { status: 202 });
    if (message.method === 'tools/list')
      return answer({ tools: [{ name: 'get_elements', inputSchema: { type: 'object' } }] });
    if (message.method === 'tools/call')
      return answer({ content: [{ type: 'text', text: '{"results":[{"elementId":7}]}' }] });
    return answer({});
  };
  const lecture = await lirePontRevit('http://pont.test/mcp', { fetchImpl });
  assert.equal(lecture.ok, true);
  assert.equal(lecture.geometrie, null);
  assert.equal(lecture.elements.length, 1);
  assert.deepEqual(seen, ['initialize', 'notifications/initialized', 'tools/list', 'tools/call']);
});

test('a bridge that cannot be reached says so, with the reason', async () => {
  const fetchImpl = async () => {
    throw new Error('NetworkError: connection refused');
  };
  const lecture = await lirePontRevit('http://127.0.0.1:9/mcp', { fetchImpl });
  assert.equal(lecture.ok, false);
  assert.equal(lecture.motif, PONT_INJOIGNABLE);
  assert.match(lecture.detail, /injoignable/);
  assert.equal(lecture.elements.length, 0);
  assert.equal(lecture.geometrie, null);
});

test('a bad address never becomes a request', async () => {
  let called = false;
  const lecture = await lirePontRevit('pas une adresse', {
    fetchImpl: async () => {
      called = true;
      return new Response('{}');
    },
  });
  assert.equal(lecture.motif, PONT_INVALIDE);
  assert.equal(called, false);
});
