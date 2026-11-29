import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  buildRecipes,
  endpointFor,
  envNameFor,
  materializeRecipes,
  recipeFor,
} from './mcpRecipes.js';

const remote = {
  id: 'acme-companies',
  name: 'com.acme/companies',
  title: 'Acme Companies',
  tags: ['companies', 'open-data'],
  status: 'active',
  remotes: [{ type: 'streamable-http', url: 'https://mcp.acme.com/mcp' }],
  packages: [],
};

const packaged = {
  id: 'sqlite-reader',
  name: 'io.example/sqlite',
  title: 'SQLite Reader',
  tags: ['database'],
  status: 'active',
  remotes: [],
  packages: [
    {
      identifier: '@example/sqlite-mcp',
      transport: 'stdio',
      environmentVariables: [{ name: 'SQLITE_PATH', isSecret: false }],
    },
  ],
};

test('a remote server yields an endpoint, an env var and a runnable recipe', () => {
  const recipe = recipeFor(remote);
  assert.equal(recipe.endpoint, 'https://mcp.acme.com/mcp');
  assert.equal(recipe.transport, 'streamable-http');
  assert.equal(recipe.envVar, 'MCP_MCP_ACME_COM_TOKEN');
  assert.equal(recipe.runnable, true);
  assert.ok(recipe.steps.some((step) => step.includes('curl')));
  assert.equal(recipe.probe.headers.Authorization, 'Bearer $MCP_MCP_ACME_COM_TOKEN');
  assert.equal(recipe.probe.body.method, 'initialize');
});

test('a declared secret variable wins over a generated name', () => {
  assert.equal(
    envNameFor({
      endpoint: 'https://example.org/mcp',
      packages: [
        { environmentVariables: [{ name: 'ACME_API_KEY', isSecret: true }] },
      ],
    }),
    'ACME_API_KEY',
  );
});

test('a repository or product page is never mistaken for an endpoint', () => {
  const repo = {
    id: 'mcp-database-doctor',
    name: 'io.github.petrovicistefan/mcp-database-doctor',
    title: 'MCP Database Doctor',
    url: 'https://github.com/petrovicistefan/mcp-database-doctor',
    remotes: [],
    packages: [{ identifier: '@acme/db-doctor', transport: 'stdio' }],
  };
  assert.equal(endpointFor(repo), null);
  const recipe = recipeFor(repo);
  assert.equal(recipe.runnable, false);
  assert.equal(recipe.probe, null);
  assert.ok(!JSON.stringify(recipe).includes('github.com'));

  const website = { name: 'x', url: 'https://example.com/product', remotes: [] };
  assert.equal(endpointFor(website), null);

  // An explicit remote transport still wins, and an SSE remote is an endpoint.
  assert.equal(
    endpointFor({
      name: 'y',
      url: 'https://github.com/y/y',
      remotes: [{ type: 'sse', url: 'https://mcp.example.org/sse' }],
    }),
    'https://mcp.example.org/sse',
  );
});

test('a package-only server still gets instructions, not a fake HTTP probe', () => {
  const recipe = recipeFor(packaged);
  assert.equal(endpointFor(packaged), null);
  assert.equal(recipe.runnable, false);
  assert.equal(recipe.probe, null);
  assert.equal(recipe.package, '@example/sqlite-mcp');
  assert.ok(recipe.steps.some((step) => step.includes('installation locale')));
});

test('data servers with an HTTP endpoint come first', () => {
  const recipes = buildRecipes([packaged, remote, { name: 'zzz' }], { limit: 3 });
  assert.equal(recipes[0].id, 'acme-companies');
  assert.equal(recipes.length, 3);
});

test('materialising writes a JSON recipe, a runner and an index', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sextant-recipes-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const result = materializeRecipes({
    servers: [remote, packaged],
    dir,
    clientPath: '../../../services/starnet/agents/mcpClient.js',
  });
  assert.equal(result.recipes.length, 2);
  // Two JSON files, one runner (the package-only server has no HTTP script).
  assert.equal(result.written, 3);
  const json = JSON.parse(
    readFileSync(join(dir, 'acme-companies.json'), 'utf8'),
  );
  assert.equal(json.endpoint, 'https://mcp.acme.com/mcp');
  const runner = readFileSync(join(dir, 'acme-companies.mjs'), 'utf8');
  assert.ok(runner.includes('openMcpSession'));
  assert.ok(runner.includes('MCP_MCP_ACME_COM_TOKEN'));
  assert.ok(!runner.includes('Bearer ey'), 'no credential is written');
  const readme = readFileSync(join(dir, 'README.md'), 'utf8');
  assert.ok(readme.includes('Acme Companies'));
  assert.ok(readme.includes('SQLite Reader'));
});
