import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { integrateMcpCandidate } from './mcpIntegration.js';
import {
  headerFor,
  hostOf,
  isHostname,
  mcpTokenFor,
  providerIdForHost,
  saveMcpToken,
} from './mcpTokens.js';
import {
  classifyMcpHost,
  collectMcpTokenRequests,
  provideToken,
  runMcpTokenCycle,
} from './mcpTokenAgent.js';
import { consumeMcpRequeues, readIntegrationState } from './integrationArmy.js';

function sandbox() {
  const dir = mkdtempSync(join(tmpdir(), 'mcp-tokens-'));
  return {
    dir,
    env: {
      GEV_CONNECTIONS_DB: join(dir, 'connections.sqlite'),
      GEV_CONNECTIONS_KEY_FILE: join(dir, 'connections.key'),
    },
  };
}

test('un jeton est rangé par hôte dans le coffre et rendu en en-tête', () => {
  const { dir, env } = sandbox();
  try {
    assert.equal(hostOf('https://api.example.test/mcp'), 'api.example.test');
    assert.equal(providerIdForHost('api.example.test'), 'mcp-api-example-test');
    assert.equal(isHostname('../evil'), false);
    assert.equal(providerIdForHost('../evil'), null);
    assert.equal(mcpTokenFor('https://api.example.test/mcp', { env }), null);

    const saved = saveMcpToken(
      { host: 'api.example.test', token: 'secret-token', scheme: 'Bearer' },
      { env },
    );
    assert.equal(saved.provider, 'mcp-api-example-test');
    assert.equal(JSON.stringify(saved).includes('secret-token'), false);

    // The same token covers every server of that host, whatever the path.
    const auth = mcpTokenFor('https://api.example.test/other/mcp', { env });
    assert.equal(auth.token, 'secret-token');
    assert.equal(auth.scheme, 'Bearer');
    assert.equal(headerFor(auth), 'Bearer secret-token');

    // An empty value is refused before anything is encrypted.
    assert.throws(
      () => saveMcpToken({ host: 'api.example.test', token: '   ' }, { env }),
      /vide/,
    );
    assert.throws(
      () => saveMcpToken({ host: '../evil', token: 'x' }, { env }),
      /Hôte inconnu/,
    );
    assert.equal(headerFor(null), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('le jeton part dans l’en-tête, et un 401 dit quel schéma il veut', async () => {
  const headers = [];
  const fetchImpl = async (_url, init) => {
    headers.push(init.headers.Authorization || null);
    return new Response('{}', {
      status: 401,
      headers: {
        'www-authenticate':
          'Bearer realm="mcp", resource_metadata="https://a.test/.well-known/oauth-protected-resource"',
      },
    });
  };
  const candidate = {
    endpoint: 'https://a.test/mcp',
    kind: 'mcp',
    country: 'GLOBAL',
  };
  const denied = await integrateMcpCandidate(candidate, { fetchImpl });
  assert.equal(denied.verdict, 'token');
  assert.equal(denied.auth.scheme, 'Bearer');
  assert.equal(denied.auth.realm, 'mcp');
  assert.equal(
    denied.auth.resourceMetadata,
    'https://a.test/.well-known/oauth-protected-resource',
  );
  // Without a token nothing is sent: a 401 is not answered with a guess.
  assert.equal(headers[0], null);
  // With a token the header carries it, and a refused token says so.
  const refused = await integrateMcpCandidate(candidate, {
    fetchImpl,
    auth: { token: 'tok', scheme: 'Bearer' },
  });
  assert.equal(headers[1], 'Bearer tok');
  assert.match(refused.reason, /jeton du coffre a été refusé/);
});

function armyState() {
  return {
    version: 1,
    runs: 4,
    teams: {
      GLOBAL: {
        country: 'GLOBAL',
        name: 'International',
        scope: 'global',
        roles: [],
        candidates: [
          {
            id: 'mcp:alpha-one',
            kind: 'mcp',
            title: 'Alpha un',
            endpoint: 'https://alpha.test/mcp',
            status: 'needs-connector',
            verdict: 'token',
            reason: 'Serveur MCP : authentification requise (401)',
            auth: { scheme: 'Bearer', realm: 'mcp' },
          },
          {
            id: 'mcp:alpha-two',
            kind: 'mcp',
            title: 'Alpha deux',
            endpoint: 'https://alpha.test/other',
            status: 'needs-connector',
            // Written before the verdict existed: the sentence is the evidence.
            reason:
              'Serveur MCP : authentification requise (401) — connecteur dédié requis.',
          },
          {
            id: 'mcp:beta',
            kind: 'mcp',
            title: 'Beta',
            endpoint: 'https://beta.test/mcp',
            status: 'needs-connector',
            verdict: 'token',
            reason: 'Serveur MCP : authentification requise (403)',
          },
          {
            id: 'mcp:gamma',
            kind: 'mcp',
            title: 'Gamma',
            endpoint: 'https://gamma.test/mcp',
            status: 'needs-connector',
            verdict: 'transient',
            reason: 'MCP injoignable (TIMEOUT)',
          },
          {
            id: 'mcp:alpha-ok',
            kind: 'mcp',
            title: 'Alpha déjà intégré',
            endpoint: 'https://alpha.test/ok',
            status: 'integrated',
            reason: '12 entreprise(s) intégrée(s)',
          },
        ],
      },
    },
  };
}

test('l’agent demande un jeton par hôte, et rien d’autre', () => {
  const { dir, env } = sandbox();
  const file = join(dir, 'army.json');
  const requests = join(dir, 'requests.json');
  try {
    writeFileSync(file, JSON.stringify(armyState()), 'utf8');
    const state = readIntegrationState(file);
    const collected = collectMcpTokenRequests(state, { now: 5_000, env });
    // Two hosts, three servers: gamma is a deadline, not a credential.
    assert.equal(collected.totals.hosts, 2);
    assert.equal(collected.totals.servers, 3);
    assert.deepEqual(
      collected.hosts.map((row) => row.host),
      ['alpha.test', 'beta.test'],
    );
    const alpha = collected.hosts[0];
    assert.equal(alpha.servers, 2);
    assert.equal(alpha.realm, 'mcp');
    assert.equal(alpha.provider, 'mcp-alpha-test');
    assert.deepEqual(alpha.schemes, { Bearer: 2 });
    assert.ok(alpha.samples.includes('Alpha un'));

    const cycle = runMcpTokenCycle({ file, requestsFile: requests, now: 5_000, env });
    assert.equal(cycle.totals.hosts, 2);
    assert.equal(cycle.totals.servers, 3);
    assert.equal(cycle.totals.provided, 0);
    assert.equal(cycle.totals.missing, 2);
    // The queue also says what it is made of.
    assert.equal(
      cycle.totals.data + cycle.totals.tools + cycle.totals.unknown,
      cycle.totals.hosts,
    );
    const written = JSON.parse(readFileSync(requests, 'utf8'));
    assert.equal(written.runs, 1);
    assert.equal(written.hosts.length, 2);
    // The file says where the answer goes; it never carries a value.
    assert.match(written.note, /coffre chiffré/);
    assert.equal(written.hosts.some((row) => 'token' in row), false);
    // The request is dated in the agent's own file, and the army's state is left
    // alone: the agent never opens a file it does not own.
    assert.equal(written.hosts[0].askedAt, 5_000);
    assert.equal(readFileSync(file, 'utf8').includes('askedAt'), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('la file des jetons met les serveurs de données devant les outils de gestion', () => {
  // Ce que le registre publie suffit à trancher avant le premier appel : un
  // serveur qui porte des lignes passe avant celui qui gère ce que son
  // propriétaire n’a pas encore créé.
  const state = {
    teams: {
      GLOBAL: {
        candidates: [
          {
            id: 'mcp:wallet',
            kind: 'mcp',
            title: 'Agent Wallet',
            description: 'An agent wallet over MCP: balances, sends and swaps.',
            endpoint: 'https://wallet.test/mcp',
            status: 'needs-connector',
            verdict: 'token',
          },
          {
            id: 'mcp:french',
            kind: 'mcp',
            title: 'French Companies Registry Data',
            description:
              'French company data by SIREN or search: address, NAF code, directors, VAT and financials',
            endpoint: 'https://data.test/mcp',
            status: 'needs-connector',
            verdict: 'token',
          },
          {
            id: 'mcp:mystery',
            kind: 'mcp',
            title: 'Zeta',
            description: 'A server.',
            endpoint: 'https://zeta.test/mcp',
            status: 'needs-connector',
            verdict: 'token',
          },
        ],
      },
    },
  };
  const { hosts, totals } = collectMcpTokenRequests(state, {
    checkVault: false,
    env: { GEV_CONNECTIONS_DB: ':memory:' },
  });
  assert.equal(hosts[0].host, 'data.test');
  assert.equal(hosts[0].kind, 'data');
  assert.equal(hosts.at(-1).host, 'wallet.test');
  assert.equal(hosts.at(-1).kind, 'tool');
  assert.equal(totals.data, 1);
  assert.equal(totals.tools, 1);
  // The classification names its evidence instead of asserting a verdict.
  assert.match(hosts[0].why, /données/);
  assert.equal(classifyMcpHost({ samples: ['BODACC notices'], hints: [] }).kind, 'data');
  assert.equal(
    classifyMcpHost({ samples: ['Invoice builder'], hints: ['create invoices'] })
      .kind,
    'tool',
  );
});

test('un jeton fourni passe par la file : l’armée seule écrit son état', () => {
  const { dir, env } = sandbox();
  const file = join(dir, 'army.json');
  const requests = join(dir, 'requests.json');
  const queue = join(dir, 'requeues.json');
  try {
    writeFileSync(file, JSON.stringify(armyState()), 'utf8');
    runMcpTokenCycle({ file, requestsFile: requests, now: 5_000, env });
    const armyBefore = readFileSync(file, 'utf8');
    const saved = provideToken({
      host: 'alpha.test',
      token: 'alpha-secret',
      env,
      requestsFile: requests,
      queueFile: queue,
      now: 6_000,
    });
    assert.equal(saved.provider, 'mcp-alpha-test');
    assert.equal(saved.servers, 2);
    assert.equal(saved.queued, true);
    // The agent wrote its own files only: the army's state is byte-identical.
    assert.equal(readFileSync(file, 'utf8'), armyBefore);
    // Providing twice does not duplicate the request.
    provideToken({
      host: 'alpha.test',
      token: 'alpha-secret',
      env,
      requestsFile: requests,
      queueFile: queue,
      now: 6_500,
    });
    assert.equal(JSON.parse(readFileSync(queue, 'utf8')).entries.length, 1);

    // The army drains the queue and requeues exactly the two parked servers.
    const state = readIntegrationState(file);
    const drained = consumeMcpRequeues(state, { queueFile: queue, now: 7_000 });
    assert.deepEqual(drained.hosts, ['alpha.test']);
    assert.equal(drained.applied, 2);
    const byId = new Map(
      state.teams.GLOBAL.candidates.map((row) => [row.id, row]),
    );
    assert.equal(byId.get('mcp:alpha-one').status, 'queued');
    assert.equal(byId.get('mcp:alpha-two').status, 'queued');
    assert.equal(byId.get('mcp:alpha-one').retryAt, 0);
    assert.match(byId.get('mcp:alpha-one').reason, /jeton fourni le/);
    // Another host's 401 is not fixed by this token.
    assert.equal(byId.get('mcp:beta').status, 'needs-connector');
    // Drained once: a second pass has nothing left to apply.
    assert.equal(consumeMcpRequeues(state, { queueFile: queue, now: 8_000 }).applied, 0);

    // The request file says the host is answered, and no value is in it.
    const text = readFileSync(requests, 'utf8');
    const written = JSON.parse(text);
    assert.equal(written.hosts.find((row) => row.host === 'alpha.test').provided, true);
    assert.equal(text.includes('alpha-secret'), false);
    const next = runMcpTokenCycle({ file, requestsFile: requests, now: 9_000, env });
    assert.equal(next.totals.provided, 1);
    assert.equal(next.totals.missing, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
