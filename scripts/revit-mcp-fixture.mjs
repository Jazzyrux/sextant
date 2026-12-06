#!/usr/bin/env node
/**
 * A `revit-mcp` bridge fixture — verification only.
 *
 * It speaks the same streamable-HTTP MCP handshake Sextant uses
 * (initialize → notifications/initialized → tools/list → tools/call) and answers
 * `get_elements` with a small fixed sample of model rows, so the Revit path can
 * be exercised end to end on a machine that has no Autodesk Revit.
 *
 * It is NOT Revit and never pretends to be: the rows are a constant sample
 * declared in this file, no coordinate is invented (a Revit element without a
 * published position has none), and the revit sources stay `needs-config`
 * unless `GEV_REVIT_MCP_URL` points here.
 *
 *   node scripts/revit-mcp-fixture.mjs --port 4191
 *   GEV_REVIT_MCP_URL=http://127.0.0.1:4191/mcp npm run starnet
 */

import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';

/** The sample the fixture serves. Declared here, measured nowhere else. */
export const FIXTURE_ELEMENTS = Object.freeze([
  {
    elementId: 1001,
    uniqueId: 'fixture-wall-1001',
    category: 'Walls',
    family: 'Basic Wall',
    type: 'Generic 200mm',
    level: 'Level 1',
    workset: 'Fixture',
  },
  {
    elementId: 1002,
    uniqueId: 'fixture-wall-1002',
    category: 'Walls',
    family: 'Basic Wall',
    type: 'Generic 200mm',
    level: 'Level 1',
    workset: 'Fixture',
  },
  {
    elementId: 1003,
    uniqueId: 'fixture-door-1003',
    category: 'Doors',
    family: 'Single-Flush',
    type: '0915 x 2134mm',
    level: 'Level 1',
    workset: 'Fixture',
  },
  {
    elementId: 1004,
    uniqueId: 'fixture-window-1004',
    category: 'Windows',
    family: 'Fixed',
    type: '0915 x 1220mm',
    level: 'Level 2',
    workset: 'Fixture',
  },
  {
    elementId: 1005,
    uniqueId: 'fixture-room-1005',
    category: 'Rooms',
    family: 'Office',
    type: 'Open Plan',
    level: 'Level 1',
    workset: 'Fixture',
  },
  {
    elementId: 1006,
    uniqueId: 'fixture-room-1006',
    category: 'Rooms',
    family: 'Meeting',
    type: 'Boardroom',
    level: 'Level 2',
    workset: 'Fixture',
  },
  {
    elementId: 1007,
    uniqueId: 'fixture-sheet-1007',
    category: 'Sheets',
    family: 'A1 metric',
    type: 'Plan',
    level: null,
    workset: 'Fixture',
  },
  {
    elementId: 1008,
    uniqueId: 'fixture-family-1008',
    category: 'Furniture',
    family: 'Desk',
    type: '1500 x 750mm',
    level: 'Level 2',
    workset: 'Fixture',
  },
  {
    elementId: 1009,
    uniqueId: 'fixture-level-1009',
    category: 'Levels',
    family: 'Level',
    type: 'Level 3',
    level: 'Level 3',
    workset: 'Fixture',
  },
]);

/** The tool list a bridge exposes; `get_elements` wins in `pickRevitTool`. */
export const FIXTURE_TOOLS = Object.freeze([
  {
    name: 'get_elements',
    title: 'Model elements',
    description: 'Elements of the open model, with category, family and level.',
    inputSchema: {
      type: 'object',
      properties: {
        category: { type: 'string' },
        limit: { type: 'integer', maximum: 200 },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_sheets',
    title: 'Sheets',
    description: 'Published sheets and their views.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'model_info',
    title: 'Project information',
    description: 'Project name, number and units.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
]);

function reply(id, result) {
  return { jsonrpc: '2.0', id: id ?? null, result };
}

function rows(elements, args = {}) {
  const category = args.category ? String(args.category) : null;
  const limit = Number.isFinite(Number(args.limit)) && Number(args.limit) > 0
    ? Math.min(Number(args.limit), elements.length)
    : elements.length;
  const filtered = category
    ? elements.filter((element) => element.category === category)
    : elements;
  return filtered.slice(0, limit);
}

/**
 * Start the fixture on `port` (0 picks a free one).
 * Resolves to `{ url, port, calls, close() }`; `url` is the MCP endpoint.
 */
export function createRevitBridge({
  port = 0,
  host = '127.0.0.1',
  elements = FIXTURE_ELEMENTS,
} = {}) {
  const calls = [];
  const server = createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, fixture: true }));
      return;
    }
    if (req.method !== 'POST') {
      res.writeHead(405, { Allow: 'POST', 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'POST only' }));
      return;
    }
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => {
      let message = null;
      try {
        message = JSON.parse(body || '{}');
      } catch {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }));
        return;
      }
      const method = String(message?.method || '');
      calls.push({ method, name: message?.params?.name || null, args: message?.params?.arguments || null });
      const send = (payload) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(payload));
      };
      // A notification carries no id and expects no body.
      if (method.startsWith('notifications/')) {
        res.writeHead(202, { 'Content-Type': 'application/json' });
        res.end();
        return;
      }
      if (method === 'initialize')
        return send(
          reply(message.id, {
            protocolVersion: String(message?.params?.protocolVersion || '2025-06-18'),
            capabilities: { tools: { listChanged: false } },
            serverInfo: { name: 'revit-mcp-fixture', version: '0.1.0-fixture' },
          }),
        );
      if (method === 'tools/list') return send(reply(message.id, { tools: FIXTURE_TOOLS }));
      if (method === 'tools/call') {
        const name = String(message?.params?.name || '');
        const args = message?.params?.arguments || {};
        if (name === 'get_elements') {
          const found = rows(elements, args);
          return send(
            reply(message.id, {
              content: [
                { type: 'text', text: JSON.stringify({ results: found }) },
              ],
              structuredContent: { results: found },
              isError: false,
            }),
          );
        }
        if (name === 'get_sheets')
          return send(
            reply(message.id, {
              content: [
                {
                  type: 'text',
                  text: JSON.stringify({
                    results: elements
                      .filter((element) => element.category === 'Sheets')
                      .map((element) => ({
                        sheetNumber: element.elementId,
                        sheetName: element.type,
                      })),
                  }),
                },
              ],
              isError: false,
            }),
          );
        if (name === 'model_info')
          return send(
            reply(message.id, {
              content: [
                {
                  type: 'text',
                  text: JSON.stringify({
                    results: [{ projectName: 'Fixture model', units: 'millimetres' }],
                  }),
                },
              ],
              isError: false,
            }),
          );
        return send({
          jsonrpc: '2.0',
          id: message.id ?? null,
          error: { code: -32602, message: `Unknown tool: ${name}` },
        });
      }
      return send({
        jsonrpc: '2.0',
        id: message.id ?? null,
        error: { code: -32601, message: `Unknown method: ${method}` },
      });
    });
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      const address = server.address();
      resolve({
        url: `http://${host}:${address.port}/mcp`,
        port: address.port,
        calls,
        close: () =>
          new Promise((done) => {
            server.close(() => done());
          }),
      });
    });
  });
}

const invokedDirectly =
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  const flag = process.argv.indexOf('--port');
  const port = flag === -1 ? 4191 : Number(process.argv[flag + 1]) || 4191;
  const bridge = await createRevitBridge({ port });
  process.stderr.write(
    `PONT REVIT DE TEST (fixture, pas un Revit réel) — MCP sur ${bridge.url}\n` +
      `GEV_REVIT_MCP_URL=${bridge.url} npm run starnet\n`,
  );
}
