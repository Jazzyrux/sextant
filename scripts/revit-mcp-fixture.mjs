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

/**
 * Geometry the fixture publishes for its 3D view — SYNTHETIC, declared here.
 *
 * A real `revit-mcp` bridge publishes element extents only if its `get_geometry`
 * tool returns them; nothing in Sextant synthesises a coordinate. The fixture is
 * the one place where a box may be written down, because it is a constant of
 * this file, measured nowhere else and served with `fixture: true`. It carries a
 * local frame in millimetres (Revit's own project units) and no georeference:
 * a model is never placed on the globe without a published origin.
 */
export const FIXTURE_GEOMETRY = Object.freeze({
  fixture: true,
  projectName: 'Fixture model',
  units: 'millimetres',
  origin: null,
  levels: Object.freeze([
    Object.freeze({ name: 'Level 1', elevation: 0 }),
    Object.freeze({ name: 'Level 2', elevation: 3200 }),
    Object.freeze({ name: 'Level 3', elevation: 6400 }),
  ]),
  elements: Object.freeze([
    Object.freeze({
      elementId: 1001,
      category: 'Walls',
      level: 'Level 1',
      min: [0, 0, 0],
      max: [8000, 200, 3000],
    }),
    Object.freeze({
      elementId: 1011,
      category: 'Walls',
      level: 'Level 1',
      min: [7800, 0, 0],
      max: [8000, 6000, 3000],
    }),
    Object.freeze({
      elementId: 1012,
      category: 'Walls',
      level: 'Level 1',
      min: [0, 5800, 0],
      max: [8000, 6000, 3000],
    }),
    Object.freeze({
      elementId: 1013,
      category: 'Walls',
      level: 'Level 1',
      min: [0, 0, 0],
      max: [200, 6000, 3000],
    }),
    Object.freeze({
      elementId: 1003,
      category: 'Doors',
      level: 'Level 1',
      min: [3000, 0, 0],
      max: [4000, 200, 2134],
    }),
    Object.freeze({
      elementId: 1005,
      category: 'Rooms',
      level: 'Level 1',
      min: [200, 200, 0],
      max: [7800, 5800, 3200],
    }),
    Object.freeze({
      elementId: 1020,
      category: 'Floors',
      level: 'Level 2',
      min: [0, 0, 3200],
      max: [8000, 6000, 3400],
    }),
    Object.freeze({
      elementId: 1004,
      category: 'Windows',
      level: 'Level 2',
      min: [7800, 2000, 4200],
      max: [8000, 3200, 5400],
    }),
    Object.freeze({
      elementId: 1008,
      category: 'Furniture',
      level: 'Level 2',
      min: [2200, 2400, 3400],
      max: [3700, 3150, 4150],
    }),
    Object.freeze({
      elementId: 1021,
      category: 'Floors',
      level: 'Level 3',
      min: [0, 0, 6400],
      max: [8000, 6000, 6600],
    }),
  ]),
});

/** The tool list a bridge exposes; `get_elements` wins in `pickRevitTool`. */
export const FIXTURE_TOOLS = Object.freeze([
  {
    name: 'get_geometry',
    title: 'Element geometry',
    description:
      'Element extents of the open model in project units. A bridge that cannot publish geometry omits this tool.',
    inputSchema: {
      type: 'object',
      properties: { level: { type: 'string' } },
      additionalProperties: false,
    },
  },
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
  /**
   * The fixture answers any origin: the 3D view reads the bridge from the
   * browser, so the app's own origin (dev server, preview) must be allowed.
   * A real bridge decides its own policy; this is a verification server, not a
   * security boundary.
   */
  const cors = (req) => {
    const origin = String(req.headers.origin || '');
    return origin
      ? {
          'Access-Control-Allow-Origin': origin,
          'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
          'Access-Control-Allow-Headers':
            'content-type, mcp-protocol-version, accept, authorization',
          'Access-Control-Max-Age': '600',
          Vary: 'Origin',
        }
      : {};
  };
  const server = createServer((req, res) => {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, cors(req));
      res.end();
      return;
    }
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
        res.writeHead(200, { 'Content-Type': 'application/json', ...cors(req) });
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
        if (name === 'get_geometry') {
          const level = args.level ? String(args.level) : null;
          const served = level
            ? FIXTURE_GEOMETRY.elements.filter((element) => element.level === level)
            : FIXTURE_GEOMETRY.elements;
          const payload = { ...FIXTURE_GEOMETRY, elements: served };
          return send(
            reply(message.id, {
              content: [{ type: 'text', text: JSON.stringify(payload) }],
              structuredContent: payload,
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
