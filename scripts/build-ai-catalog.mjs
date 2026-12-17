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

async function mcpConnectors() {
  const dir = resolve(root, 'public/atlas');
  const entries = existsSync(dir) ? await readdir(dir) : [];
  const found = new Map();
  for (const name of entries.filter((entry) => /^mcp-.+\.js$/.test(entry)).sort()) {
    const source = await readFile(resolve(dir, name), 'utf8');
    const pattern = /id:\s*['"]([^'"]+)['"][\s\S]{0,500}?label:\s*['"]([^'"]+)['"]/g;
    for (const match of source.matchAll(pattern)) {
      const id = match[1].trim();
      if (!id || found.has(id)) continue;
      found.set(id, {
        id,
        label: match[2].trim(),
        kind: 'mcp',
        transport: 'public-data',
        source: `public/atlas/${name}`,
      });
    }
  }
  if (existsSync(resolve(root, 'mcp/sextant-3d/server.mjs'))) {
    found.set('mcp-sextant-3d', {
      id: 'mcp-sextant-3d',
      label: 'Serveur MCP Sextant 3D (stdio local)',
      kind: 'mcp',
      transport: 'stdio',
      source: 'mcp/sextant-3d',
    });
  }
  if (existsSync(resolve(root, 'server/mcp/server.js'))) {
    found.set('mcp-local', {
      id: 'mcp-local',
      label: 'Serveur MCP local /mcp',
      kind: 'mcp',
      transport: 'http-local',
      source: 'server/mcp',
    });
  }
  return [...found.values()].sort((a, b) => a.label.localeCompare(b.label, 'fr'));
}

const [skills, connectors, mcp] = await Promise.all([
  repoSkills(),
  nativeConnectors(),
  mcpConnectors(),
]);

const catalog = {
  version: 1,
  skills: [...BUILTIN_SKILLS, ...skills],
  connectors,
  mcp,
  counts: {
    skills: BUILTIN_SKILLS.length + skills.length,
    connectors: connectors.length,
    mcp: mcp.length,
  },
};

await mkdir(outDir, { recursive: true });
await writeFile(outFile, JSON.stringify(catalog, null, 2) + '\n');
console.log(
  `ATLAS AI catalog: ${catalog.counts.skills} skills, ${catalog.counts.connectors} connecteurs natifs, ${catalog.counts.mcp} serveurs MCP`,
);
