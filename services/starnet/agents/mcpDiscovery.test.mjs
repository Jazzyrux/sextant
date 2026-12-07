import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  mcpStatus,
  normalizeMcpServer,
  parseMcpResponse,
  runMcpDiscovery,
} from './mcpDiscovery.js';

const record = (name, extra = {}) => ({
  server: {
    name,
    title: extra.title || name,
    description: extra.description || 'A public data source.',
    version: extra.version || '1.0.0',
    remotes: extra.remotes || [],
    packages: extra.packages || [],
    repository: extra.repository,
    websiteUrl: extra.websiteUrl,
  },
  _meta: {
    'io.modelcontextprotocol.registry/official': {
      status: extra.status || 'active',
      publishedAt: '2026-01-01T00:00:00.000Z',
      updatedAt: extra.updatedAt || '2026-01-02T00:00:00.000Z',
      isLatest: true,
    },
  },
});

const response = (servers, nextCursor = null) => ({
  servers,
  metadata: { count: servers.length, nextCursor },
});

test('normalizes public MCP metadata without private values', () => {
  const server = normalizeMcpServer(
    record('io.example/database', {
      description: 'PostgreSQL database and French company registry',
      remotes: [{ type: 'streamable-http', url: 'https://example.test/mcp' }],
      packages: [
        {
          registryType: 'npm',
          identifier: '@example/mcp',
          environmentVariables: [
            { name: 'DATABASE_URL', isSecret: true, description: 'DSN' },
          ],
        },
      ],
    }),
  );
  assert.equal(server.id, 'io.example/database');
  assert.equal(server.kind, 'remote');
  assert.equal(server.url, 'https://example.test/mcp');
  assert.ok(server.tags.includes('database'));
  assert.ok(server.tags.includes('companies'));
  assert.equal(server.packages[0].environmentVariables[0].isSecret, true);
});

test('parses pagination and ignores records without a name', () => {
  const parsed = parseMcpResponse(
    response(
      [record('io.example/one'), { server: { description: 'no name' } }],
      'cursor-2',
    ),
  );
  assert.equal(parsed.servers.length, 1);
  assert.equal(parsed.nextCursor, 'cursor-2');
});

test('follows cursors, persists and deduplicates servers', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sextant-mcp-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'state.json');
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    const cursor = new URL(String(url)).searchParams.get('cursor');
    if (!cursor)
      return {
        ok: true,
        json: async () =>
          response(
            [record('io.example/one'), record('io.example/two')],
            'page-2',
          ),
      };
    return {
      ok: true,
      json: async () =>
        response(
          [
            record('io.example/two', {
              updatedAt: '2026-02-01T00:00:00.000Z',
            }),
            record('io.example/three'),
          ],
          null,
        ),
    };
  };

  const first = await runMcpDiscovery({
    pages: 2,
    stateFile: file,
    fetchImpl,
  });
  assert.equal(first.pageCount, 4);
  assert.equal(first.state.servers.length, 3);
  assert.equal(first.state.nextCursor, null);
  assert.equal(calls.length, 2);
  assert.match(calls[0], /version=latest/);
  assert.match(calls[0], /limit=100/);
  assert.match(calls[1], /cursor=page-2/);

  const second = await runMcpDiscovery({
    pages: 1,
    stateFile: file,
    fetchImpl,
  });
  assert.equal(second.state.servers.length, 3);
  assert.equal(calls.length, 3);
  assert.doesNotMatch(calls[2], /cursor=/);
  const status = mcpStatus(file);
  assert.equal(status.servers, 3);
  assert.equal(status.databases, 0);
  assert.equal(status.runs, 2);
});

test('a targeted search does not move the full-registry cursor', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sextant-mcp-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'state.json');
  const calls = [];
  await runMcpDiscovery({
    pages: 1,
    stateFile: file,
    fetchImpl: async () => ({
      ok: true,
      json: async () =>
        response([record('io.example/one')], 'full-cursor-2'),
    }),
  });
  const searched = await runMcpDiscovery({
    pages: 1,
    search: 'companies',
    stateFile: file,
    fetchImpl: async (url) => {
      calls.push(String(url));
      return {
        ok: true,
        json: async () =>
          response([
            record('io.example/companies', {
              description: 'Companies registry',
            }),
          ]),
      };
    },
  });
  assert.match(calls[0], /search=companies/);
  assert.equal(searched.state.nextCursor, 'full-cursor-2');
  assert.equal(searched.state.servers.length, 2);
});

test('records a registry error and keeps the previous catalogue', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sextant-mcp-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'state.json');
  await runMcpDiscovery({
    pages: 1,
    stateFile: file,
    fetchImpl: async () => ({
      ok: true,
      json: async () => response([record('io.example/one')]),
    }),
  });
  const failed = await runMcpDiscovery({
    pages: 1,
    stateFile: file,
    fetchImpl: async () => ({ ok: false, status: 503 }),
  });
  assert.equal(failed.state.servers.length, 1);
  assert.match(failed.state.errors[0].error, /503/);
  assert.equal(mcpStatus(file).servers, 1);
});
