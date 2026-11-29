/**
 * MCP recipes — what an agent needs to use a server it cannot call yet.
 *
 * Discovery lists 8 000+ servers; integration reaches the ones that answer on
 * an open endpoint and reports the rest as "authentification requise (401)". A
 * 401 is not a dead end, it is a missing key. This module turns the registry
 * metadata of each such server into an executable recipe: the endpoint, the
 * environment variable that carries the key, a JSON-RPC probe, and — when the
 * server speaks HTTP — a runnable script that lists its tools and runs a query.
 *
 * A recipe never contains a credential. It is the procedure the agent follows
 * once the operator puts the key in the environment, which is the only part a
 * skill cannot invent.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const DATA_TAGS = [
  'companies',
  'open-data',
  'database',
  'finance',
  'geo',
  'business',
  'crm',
];

const slug = (value) =>
  String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'mcp';

/** `MCP_ACME_COM_TOKEN` from a host or a title. */
export function envNameFor(server) {
  const host = (() => {
    try {
      return new URL(server?.endpoint || server?.url || '').hostname;
    } catch {
      return '';
    }
  })();
  const declared = (server?.packages || [])
    .flatMap((entry) => entry.environmentVariables || [])
    .find((variable) => variable.isSecret && variable.name);
  if (declared) return declared.name;
  const base = slug(host || server?.name || 'server')
    .replace(/-/g, '_')
    .toUpperCase();
  return `MCP_${base}_TOKEN`;
}

const HTTP_TRANSPORT = /^(streamable-http|streamablehttp|http|sse|websocket)$/i;
// A registry entry often carries a repository or a product page in `url`; it is
// documentation, not a server, and POSTing an MCP handshake there is nonsense.
const NOT_AN_ENDPOINT =
  /(^|\.)(github\.com|gitlab\.com|bitbucket\.org|raw\.githubusercontent\.com|npmjs\.com|pypi\.org)$/i;

function isEndpointUrl(value) {
  let url;
  try {
    url = new URL(String(value || ''));
  } catch {
    return false;
  }
  if (url.protocol !== 'https:') return false;
  if (NOT_AN_ENDPOINT.test(url.hostname)) return false;
  if (/\.git$|\/(tree|blob|issues|releases)(\/|$)/i.test(url.pathname)) return false;
  return true;
}

/**
 * The HTTP endpoint a remote server answers on, or null.
 *
 * Only an explicit remote transport counts. `server.url` is the registry's
 * convenience field — it holds the repository when a server has no remote — and
 * using it as an endpoint is how a recipe ended up probing GitHub.
 */
export function endpointFor(server) {
  const remotes = Array.isArray(server?.remotes) ? server.remotes : [];
  const explicit = remotes.find(
    (entry) =>
      HTTP_TRANSPORT.test(String(entry?.type || '')) &&
      isEndpointUrl(entry?.url),
  );
  if (explicit?.url) return explicit.url;
  // A remote whose type the registry left blank is still a remote, as long as
  // the URL is a service and not a repository.
  const untyped = remotes.find(
    (entry) => !entry?.type && isEndpointUrl(entry?.url),
  );
  return untyped?.url || null;
}

/**
 * One recipe for one server. `runnable` is false for a package-only server:
 * the recipe still says how to install it, but this build will not pretend a
 * stdio package can be called over HTTP.
 */
export function recipeFor(server) {
  const endpoint = endpointFor(server);
  const transport = endpoint
    ? (server?.remotes || []).find(
        (entry) => String(entry?.url || '') === endpoint,
      )?.type || 'streamable-http'
    : 'stdio';
  const envVar = envNameFor({ ...server, endpoint });
  const id = slug(server?.id || server?.name);
  const pkg = (server?.packages || []).find((entry) => entry.identifier) || null;
  const tools = pkg?.identifier
    ? `npx -y ${pkg.identifier}`
    : endpoint
      ? `node .gev/mcp/recipes/${id}.mjs --query "boulangerie"`
      : null;
  return {
    id,
    name: server?.name || id,
    title: server?.title || server?.name || id,
    description: server?.description || null,
    tags: server?.tags || [],
    status: server?.status || 'unknown',
    endpoint,
    transport,
    envVar,
    package: pkg?.identifier || null,
    runnable: Boolean(endpoint),
    steps: [
      `export ${envVar}=… (clé fournie par ${server?.title || server?.name || 'le serveur'})`,
      ...(endpoint
        ? [`curl -sS -X POST ${endpoint} -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"sextant","version":"1.0"}}}'`]
        : []),
      ...(tools ? [tools] : ['aucun point d’entrée HTTP : installation locale requise']),
      ...(endpoint
        ? []
        : [
            'transport stdio : installation locale requise, aucun endpoint HTTP à interroger',
          ]),
    ],
    probe: endpoint
      ? {
          method: 'POST',
          url: endpoint,
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
            Authorization: `Bearer $${envVar}`,
          },
          body: {
            jsonrpc: '2.0',
            id: 1,
            method: 'initialize',
            params: {
              protocolVersion: '2025-06-18',
              capabilities: {},
              clientInfo: { name: 'sextant', version: '1.0' },
            },
          },
        }
      : null,
  };
}

/** The candidates worth a recipe, data servers with an endpoint first. */
export function buildRecipes(servers = [], { limit = 40 } = {}) {
  return servers
    .filter((server) => server && (server.name || server.id))
    .map(recipeFor)
    .sort((left, right) => {
      const score = (recipe) =>
        (recipe.runnable ? 4 : 0) +
        (recipe.tags.some((tag) => DATA_TAGS.includes(tag)) ? 2 : 0) +
        (recipe.package ? 1 : 0);
      return (
        score(right) - score(left) ||
        left.title.localeCompare(right.title)
      );
    })
    .slice(0, Math.max(1, Math.min(Number(limit) || 40, 500)));
}

const RUNNER = (recipe, relativeClient) => `#!/usr/bin/env node
/**
 * Recette MCP — ${recipe.title}
 * Générée par Sextant. Aucun secret n'est écrit ici.
 *
 *   export ${recipe.envVar}=…
 *   node .gev/mcp/recipes/${recipe.id}.mjs --query "boulangerie"
 */
import { openMcpSession } from '${relativeClient}';

const ENDPOINT = process.env.MCP_ENDPOINT_${recipe.id
  .replace(/-/g, '_')
  .toUpperCase()} || ${JSON.stringify(recipe.endpoint)};
const TOKEN = process.env.${recipe.envVar} || '';
const args = Object.fromEntries(
  process.argv.slice(2).map((arg) => {
    const [key, ...rest] = arg.replace(/^--/, '').split('=');
    return [key, rest.join('=')];
  }),
);
const query = args.query || 'company';

const session = await openMcpSession(ENDPOINT, {
  fetchImpl: (url, options = {}) =>
    fetch(url, {
      ...options,
      headers: {
        ...(options.headers || {}),
        ...(TOKEN ? { Authorization: \`Bearer \${TOKEN}\` } : {}),
      },
    }),
});
console.log(
  \`\${session.server?.name || 'serveur'} — \${session.tools.length} outil(s)\`,
);
for (const tool of session.tools)
  console.log(\`- \${tool.name}: \${tool.description || ''}\`);
const tool =
  session.tools.find((entry) => entry.name === args.tool) ||
  session.tools.find((entry) =>
    /(search|find|list|query|lookup|companies|organizations)/i.test(
      \`\${entry.name} \${entry.description || ''}\`,
    ),
  );
if (!tool) process.exit(0);
const properties = tool.inputSchema?.properties || {};
const call = Object.fromEntries(
  Object.entries(properties)
    .filter(([, definition]) => definition.type === 'string')
    .slice(0, 1)
    .map(([name]) => [name, query]),
);
const answer = await session.call(tool.name, call);
console.log(JSON.stringify(answer, null, 2).slice(0, 8000));
`;

/**
 * Write the recipes where an agent can pick them up:
 * `.gev/mcp/recipes/<id>.json` always, `<id>.mjs` when the server answers over
 * HTTP, and an index README that says which key each one needs.
 */
export function materializeRecipes({
  servers = [],
  limit = 40,
  dir = resolve('.gev/mcp/recipes'),
  clientPath = '../../../services/starnet/agents/mcpClient.js',
} = {}) {
  const recipes = buildRecipes(servers, { limit });
  mkdirSync(dir, { recursive: true });
  const written = [];
  for (const recipe of recipes) {
    const jsonPath = resolve(dir, `${recipe.id}.json`);
    writeFileSync(jsonPath, `${JSON.stringify(recipe, null, 2)}\n`);
    written.push(jsonPath);
    if (recipe.runnable) {
      const scriptPath = resolve(dir, `${recipe.id}.mjs`);
      writeFileSync(scriptPath, RUNNER(recipe, clientPath));
      written.push(scriptPath);
    }
  }
  writeFileSync(
    resolve(dir, 'README.md'),
    [
      '# Recettes MCP',
      '',
      'Chaque recette porte l’endpoint, la variable d’environnement qui porte la clé',
      'et la commande à exécuter. Aucune clé n’est écrite ici : la poser dans',
      'l’environnement, puis lancer le `.mjs` correspondant.',
      '',
      '| Serveur | transport | variable | script |',
      '| --- | --- | --- | --- |',
      ...recipes.map(
        (recipe) =>
          `| ${recipe.title} | ${recipe.transport} | ${recipe.envVar} | ${recipe.runnable ? `\`${recipe.id}.mjs\`` : '—'} |`,
      ),
      '',
    ].join('\n'),
  );
  return { dir, written: written.length, recipes };
}
