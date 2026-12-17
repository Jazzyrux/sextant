/**
 * Génère `public/atlas/ai/catalog.json` à partir des sources du dépôt :
 * - procédures intégrées (`scripts/atlas-ai-catalog.mjs`) ;
 * - skills du dépôt (`.agents/skills/<nom>/SKILL.md`) ;
 * - connecteurs natifs (`public/atlas/connectors/index.json`) ;
 * - serveurs MCP existants (`public/atlas/mcp-*.js`, `mcp/sextant-3d`, `server/mcp`).
 *
 * Aucune liste n'est écrite à la main dans le front : le fichier est régénéré
 * au build et lu par le Worker via `/api/ai/catalog`.
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { BUILTIN_SKILLS } from './atlas-ai-catalog.mjs';

const root = resolve(import.meta.dirname, '..');
const outDir = resolve(root, 'public/atlas/ai');
const outFile = resolve(outDir, 'catalog.json');

function frontmatter(source) {
  const match = /^---\s*\n([\s\S]*?)\n---\s*\n?/.exec(source);
  if (!match) return { meta: {}, body: source };
  const meta = {};
  for (const line of match[1].split('\n')) {
    const pair = /^([a-zA-Z0-9_-]+):\s*(.*)$/.exec(line.trim());
    if (pair) meta[pair[1]] = pair[2].replace(/^['"]|['"]$/g, '').trim();
  }
  return { meta, body: source.slice(match[0].length) };
}

function procedureOf(body) {
  const section = /##\s+Proc[ée]dure\s*\n([\s\S]*?)(?=\n##\s|\n*$)/i.exec(body);
  const text = (section?.[1] || body).replace(/\s+/g, ' ').trim();
  return text.slice(0, 900);
}

async function repoSkills() {
  const dir = resolve(root, '.agents/skills');
  if (!existsSync(dir)) return [];
  const entries = await readdir(dir, { withFileTypes: true });
  const skills = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const file = resolve(dir, entry.name, 'SKILL.md');
    if (!existsSync(file)) continue;
    const source = await readFile(file, 'utf8');
    const { meta, body } = frontmatter(source);
    const name = String(meta.name || entry.name).trim();
    if (!name) continue;
    skills.push({
      id: `repo:${name}`,
      name,
      description: String(meta.description || '').trim() || `Skill du dépôt ${entry.name}`,
      source: `.agents/skills/${entry.name}/SKILL.md`,
      procedure: procedureOf(body),
    });
  }
  return skills.sort((a, b) => a.name.localeCompare(b.name, 'fr'));
}

async function nativeConnectors() {
  const file = resolve(root, 'public/atlas/connectors/index.json');
  if (!existsSync(file)) return [];
  const payload = JSON.parse(await readFile(file, 'utf8'));
  return (Array.isArray(payload.layers) ? payload.layers : []).map((layer) => ({
    id: layer.id,
    label: layer.label,
    kind: 'native',
    theme: layer.theme || null,
    geometry: layer.geometry || null,
    points: layer.points ?? null,
    lines: layer.lines ?? null,
    live: Boolean(layer.live),
    endpoint: layer.endpoint || null,
    license: layer.license || null,
    attribution: layer.attribution || null,
    snapshotAt: layer.snapshotAt || null,
    source: 'public/atlas/connectors/index.json',
  }));
}

async function mcpCatalog() {
  const dir = resolve(root, 'public/atlas');
  const entries = existsSync(dir) ? await readdir(dir) : [];
  const servers = new Map();
  const layers = new Map();
  for (const name of entries.filter((entry) => /^mcp-.+\.js$/.test(entry)).sort()) {
    const source = await readFile(resolve(dir, name), 'utf8');
    const endpointMatch = source.match(/https:\/\/[a-z0-9.-]+\/mcp\b/i);
    const endpoint = endpointMatch ? endpointMatch[0] : null;
    const serverId = `mcp-${name.slice(4, -3)}`;
    if (endpoint) {
      let host = endpoint;
      try { host = new URL(endpoint).host; } catch { /* hôte brut conservé */ }
      servers.set(serverId, {
        id: serverId,
        label: `Serveur MCP ${host}`,
        kind: 'mcp',
        transport: 'http',
        endpoint,
        source: `public/atlas/${name}`,
      });
    }
    const pattern = /id:\s*['"]([^'"]+)['"][\s\S]{0,500}?label:\s*['"]([^'"]+)['"]/g;
    for (const match of source.matchAll(pattern)) {
      const id = match[1].trim();
      if (!id || layers.has(id)) continue;
      layers.set(id, {
        id,
        label: match[2].trim(),
        kind: 'mcpLayer',
        transport: 'public-data',
        server: endpoint ? serverId : null,
        source: `public/atlas/${name}`,
      });
    }
  }
  if (existsSync(resolve(root, 'mcp/sextant-3d/server.mjs'))) {
    servers.set('mcp-sextant-3d', {
      id: 'mcp-sextant-3d',
      label: 'Serveur MCP Sextant 3D (stdio local)',
      kind: 'mcp',
      transport: 'stdio',
      endpoint: null,
      source: 'mcp/sextant-3d',
    });
  }
  if (existsSync(resolve(root, 'server/mcp/server.js'))) {
    servers.set('mcp-local', {
      id: 'mcp-local',
      label: 'Serveur MCP local /mcp',
      kind: 'mcp',
      transport: 'http-local',
      endpoint: null,
      source: 'server/mcp',
    });
  }
  return {
    mcp: [...servers.values()].sort((a, b) => a.label.localeCompare(b.label, 'fr')),
    mcpLayers: [...layers.values()].sort((a, b) => a.label.localeCompare(b.label, 'fr')),
  };
}

const [skills, connectors, mcpData] = await Promise.all([
  repoSkills(),
  nativeConnectors(),
  mcpCatalog(),
]);

const catalog = {
  version: 2,
  skills: [...BUILTIN_SKILLS, ...skills],
  connectors,
  mcp: mcpData.mcp,
  mcpLayers: mcpData.mcpLayers,
  counts: {
    skills: BUILTIN_SKILLS.length + skills.length,
    connectors: connectors.length,
    mcp: mcpData.mcp.length,
    mcpLayers: mcpData.mcpLayers.length,
  },
};

await mkdir(outDir, { recursive: true });
await writeFile(outFile, JSON.stringify(catalog, null, 2) + '\n');
console.log(
  `ATLAS AI catalog: ${catalog.counts.skills} skills, ${catalog.counts.connectors} connecteurs natifs, ${catalog.counts.mcp} serveurs MCP, ${catalog.counts.mcpLayers} couches MCP`,
);
