import { BULK_BLOCKED, BULK_DIRECTORIES } from './bulkDirectories.js';
import {
  ACCOUNT_REQUIRED,
  AUDIT_DATE,
  KEYLESS_SOURCES,
} from './keylessSources.js';
import { WORLD_REGISTERS } from './worldRegisters.js';
import { RESEARCH_SOURCES } from './researchCandidates.js';
import { enterpriseConnectorCatalog } from './enterpriseConnectors.js';
import { MACRO_AUDIT_DATE, MACRO_SOURCES } from './macroSources.js';
import { REVIT_AUDIT_DATE, revitSources } from './revitSources.js';
import { readScoutState } from './sourceScout.js';
import { readMcpState } from './mcpDiscovery.js';
import { visualStatus } from './visualScraper.js';

/**
 * One answer to "where is every source we talked about?".
 *
 * The existing catalogues stay the source of truth: this module does not copy
 * their licences or endpoints into a second database. It flattens them into one
 * auditable list with a family, a status, the file that owns it and the doc to
 * read. A `ready` source is not an imported source: promotion and bulk import
 * remain explicit operations.
 */

const FILE = Object.freeze({
  world: 'services/starnet/agents/worldRegisters.js',
  keyless: 'services/starnet/agents/keylessSources.js',
  bulk: 'services/starnet/agents/bulkDirectories.js',
  research: 'services/starnet/agents/researchCandidates.js',
  discovered: '.gev/discovery/scout-state.json',
  mcp: '.gev/discovery/mcp-state.json',
  visual: '.gev/discovery/visual-queue.json',
  enterprise: 'services/starnet/agents/enterpriseConnectors.js',
  macro: 'services/starnet/agents/macroSources.js',
  revit: 'services/starnet/agents/revitSources.js',
});

const DOC = Object.freeze({
  world: 'docs/WORLD-REGISTERS.md',
  keyless: 'docs/KEYLESS-SOURCES.md',
  bulk: 'docs/BULK-DIRECTORIES.md',
  research: 'docs/SOURCE-CANDIDATES.md',
  discovered: 'docs/SOURCE-DISCOVERY.md',
  mcp: 'docs/MCP-DISCOVERY.md',
  visual: 'docs/SOURCE-DISCOVERY.md',
  enterprise: 'docs/ENTERPRISE-CONNECTORS.md',
  macro: 'docs/MACRO-SOURCES.md',
  revit: 'docs/REVIT-SOURCES.md',
});

const FAMILY_META = Object.freeze({
  registers: { label: 'Registres nationaux', docs: DOC.world },
  keyless: { label: 'Sources sans compte', docs: DOC.keyless },
  accounts: { label: 'Sources à compte ou clé', docs: DOC.keyless },
  bulk: { label: 'Fichiers complets', docs: DOC.bulk },
  research: { label: 'Candidats de recherche', docs: DOC.research },
  discovered: { label: 'Découvertes CKAN', docs: DOC.discovered },
  mcp: { label: 'Serveurs MCP', docs: DOC.mcp },
  visual: { label: 'Extraction visuelle', docs: DOC.visual },
  enterprise: { label: 'Systèmes d’entreprise', docs: DOC.enterprise },
  macro: { label: 'Macro France / Chine', docs: DOC.macro },
  revit: { label: 'BIM Revit', docs: DOC.revit },
});

const worldStatus = {
  'open-bulk': 'bulk-ready',
  'open-api': 'api-ready',
  search: 'search-only',
  paid: 'licensed',
  fragmented: 'fragmented',
};

function add(entries, entry, healthById, env) {
  const needsConfig = (entry.requires || []).some((name) => !env[name]);
  const health = needsConfig ? null : healthById[entry.id] || null;
  const status =
    health && health.ok === false && entry.status !== 'blocked'
      ? 'probe-failed'
      : entry.status;
  entries.push(
    Object.freeze({
      ...entry,
      status,
      health,
      lastCheckedAt: health?.checkedAt || null,
    }),
  );
}

function worldEntries(entries, healthById, env) {
  for (const register of WORLD_REGISTERS) {
    add(
      entries,
      {
        id: `register:${register.country.toLowerCase()}`,
        family: 'registers',
        label: `${register.country} — ${register.register}`,
        country: register.country,
        access: register.access,
        licence: register.licence,
        status: worldStatus[register.access] || 'catalogued',
        provider: register.operator,
        endpoint: register.api || register.bulk || register.url,
        requires: register.key ? [register.key] : [],
        provides: register.fields,
        note: register.note,
        sourceFile: FILE.world,
        docs: DOC.world,
      },
      healthById,
      env,
    );
  }
}

function keylessEntries(entries, healthById, env) {
  for (const source of KEYLESS_SOURCES) {
    add(
      entries,
      {
        id: `keyless:${source.id}`,
        family: 'keyless',
        label: source.label,
        country: source.scope === 'world' ? null : source.scope,
        access: source.kind,
        licence: source.licence,
        status: source.verified?.status === 200 ? 'verified' : 'catalogued',
        provider: source.operator,
        endpoint: source.endpoint,
        probeUrl: source.probeUrl,
        provides: source.provides,
        note: source.note,
        verifiedAt: source.verified?.status ? AUDIT_DATE : null,
        sourceFile: FILE.keyless,
        docs: DOC.keyless,
      },
      healthById,
      env,
    );
  }
  for (const source of ACCOUNT_REQUIRED) {
    add(
      entries,
      {
        id: `account:${source.id}`,
        family: 'accounts',
        label: source.label,
        country: source.country || null,
        access: 'account-required',
        licence: source.licence || null,
        status: 'needs-account',
        provider: source.operator || null,
        endpoint: source.endpoint || source.url || null,
        requires: source.env || source.requires_env || [],
        note: source.note || source.reason || null,
        sourceFile: FILE.keyless,
        docs: DOC.keyless,
      },
      healthById,
      env,
    );
  }
}

function bulkEntries(entries, healthById, env) {
  for (const product of BULK_DIRECTORIES) {
    add(
      entries,
      {
        id: `bulk:${product.id}`,
        family: 'bulk',
        label: product.label,
        country: product.country || null,
        access: product.access,
        licence: product.licence,
        status: 'downloadable',
        provider: product.operator,
        endpoint: product.url,
        provides: product.fields,
        note: product.note,
        sourceFile: FILE.bulk,
        docs: DOC.bulk,
      },
      healthById,
      env,
    );
  }
  for (const blocked of BULK_BLOCKED) {
    add(
      entries,
      {
        id: `blocked:${blocked.id}`,
        family: 'bulk',
        label: blocked.label,
        country: blocked.country || null,
        access: 'blocked',
        licence: null,
        status: 'blocked',
        provider: null,
        endpoint: null,
        requires: blocked.env || [],
        note: `${blocked.requires}. ${blocked.note || ''}`.trim(),
        sourceFile: FILE.bulk,
        docs: DOC.bulk,
      },
      healthById,
      env,
    );
  }
}

function researchEntries(entries, healthById, env) {
  for (const source of RESEARCH_SOURCES) {
    add(
      entries,
      {
        id: `research:${source.id}`,
        family: 'research',
        label: source.label,
        country: null,
        access: source.access,
        licence: source.licence,
        status: source.status,
        provider: source.category,
        endpoint: source.url,
        note: source.note,
        sourceFile: FILE.research,
        docs: DOC.research,
      },
      healthById,
      env,
    );
  }
}

function discoveredEntries(entries, healthById, scoutState, env) {
  for (const candidate of scoutState?.candidates || []) {
    add(
      entries,
      {
        id: `discovered:${candidate.portal}:${candidate.name || candidate.title}`,
        family: 'discovered',
        label: candidate.title || candidate.name,
        country: null,
        access: candidate.probe?.ok ? 'probe-ok' : 'candidate',
        licence: candidate.licence || null,
        status: candidate.probe?.ok ? 'probe-ok' : 'candidate',
        provider: candidate.portalLabel || candidate.portal,
        endpoint: candidate.url,
        provides: candidate.resources
          ?.map((resource) => resource.format)
          .filter(Boolean),
        note: candidate.resources?.length
          ? `${candidate.resources.length} ressource(s), licence à vérifier.`
          : 'Aucune ressource exploitable.',
        sourceFile: FILE.discovered,
        docs: DOC.discovered,
      },
      healthById,
      env,
    );
  }
}

function mcpEntries(entries, healthById, state, env) {
  for (const server of (state?.servers || []).slice(0, 200)) {
    add(
      entries,
      {
        id: `mcp:${server.id}`,
        family: 'mcp',
        label: server.title || server.name,
        country: (server.tags || []).includes('france') ? 'FR' : null,
        access: server.kind === 'remote' ? 'remote-http' : 'package',
        licence: null,
        status: 'candidate',
        provider: 'Official MCP Registry',
        endpoint: server.url,
        provides: server.tags || [],
        note: server.description || 'Métadonnées MCP publiques, à vérifier.',
        sourceFile: FILE.mcp,
        docs: DOC.mcp,
      },
      healthById,
      env,
    );
  }
}

function visualEntries(entries, healthById, visual, env) {
  for (const task of visual?.tasks || []) {
    add(
      entries,
      {
        id: `visual:${task.id}`,
        family: 'visual',
        label: task.title,
        country: null,
        access: 'public-html',
        licence: task.licence || null,
        status:
          task.status === 'done'
            ? 'visual-done'
            : task.status === 'needs_visual_review'
              ? 'visual-review'
              : task.status === 'blocked'
                ? 'visual-blocked'
                : 'visual-queued',
        provider: task.portalLabel || task.portal,
        endpoint: task.pageUrl,
        provides: task.extracted?.rows
          ? [`${task.extracted.rows} lignes extraites`]
          : [],
        note: task.lastError || task.reason || null,
        sourceFile: FILE.visual,
        docs: DOC.visual,
      },
      healthById,
      env,
    );
  }
}

function macroEntries(entries, healthById, env) {
  for (const source of MACRO_SOURCES) {
    add(
      entries,
      {
        id: `macro:${source.id}`,
        family: 'macro',
        label: source.label,
        country: source.country,
        access: source.access,
        licence: source.licence,
        status: source.status,
        provider: source.operator,
        endpoint: source.endpoint,
        provides: source.indicators,
        granularity: source.granularity,
        format: source.format,
        geometry: source.geometry,
        joinKey: source.joinKey,
        note: source.note,
        sourceFile: FILE.macro,
        docs: DOC.macro,
      },
      healthById,
      env,
    );
  }
}

function revitEntries(entries, healthById, env) {
  for (const source of revitSources(env)) {
    add(
      entries,
      {
        id: `revit:${source.id}`,
        family: 'revit',
        label: source.label,
        country: null,
        access: source.access,
        licence: source.licence,
        status: source.status,
        provider: source.operator,
        endpoint: source.endpoint,
        requires: source.requires,
        provides: source.provides,
        note: source.note,
        sourceFile: FILE.revit,
        docs: DOC.revit,
      },
      healthById,
      env,
    );
  }
}

function enterpriseEntries(entries, healthById, env) {
  for (const connector of enterpriseConnectorCatalog(env)) {
    add(
      entries,
      {
        id: `enterprise:${connector.id}`,
        family: 'enterprise',
        label: connector.label,
        country: null,
        access: connector.auth,
        licence: 'conditions du fournisseur',
        status: connector.status,
        provider: connector.vendor,
        endpoint: connector.docs,
        provides: connector.data,
        requires: connector.requires,
        adapter: connector.adapter,
        operational: connector.operational,
        note: connector.description,
        sourceFile: FILE.enterprise,
        docs: DOC.enterprise,
      },
      healthById,
      env,
    );
  }
}

export function buildSourceInventory({
  env = process.env,
  scoutState = readScoutState(),
  mcpState = readMcpState(),
  visual = visualStatus(),
  health = {},
  generatedAt = new Date().toISOString(),
} = {}) {
  const entries = [];
  const healthById = health || {};
  worldEntries(entries, healthById, env);
  keylessEntries(entries, healthById, env);
  bulkEntries(entries, healthById, env);
  researchEntries(entries, healthById, env);
  discoveredEntries(entries, healthById, scoutState, env);
  mcpEntries(entries, healthById, mcpState, env);
  visualEntries(entries, healthById, visual, env);
  enterpriseEntries(entries, healthById, env);
  macroEntries(entries, healthById, env);
  revitEntries(entries, healthById, env);

  const byFamily = {};
  const byStatus = {};
  for (const entry of entries) {
    byFamily[entry.family] = (byFamily[entry.family] || 0) + 1;
    byStatus[entry.status] = (byStatus[entry.status] || 0) + 1;
  }

  const actionable = entries.filter((entry) =>
    [
      'verified',
      'api-ready',
      'bulk-ready',
      'downloadable',
      'ready',
      'probe-ok',
    ].includes(entry.status),
  ).length;
  const gaps = entries.filter((entry) =>
    [
      'needs-config',
      'needs-account',
      'licensed',
      'blocked',
      'search-only',
      'fragmented',
      'research',
      'candidate',
      'visual-review',
      'visual-blocked',
      'needs-adapter',
      'probe-failed',
    ].includes(entry.status),
  ).length;

  return {
    generatedAt,
    families: Object.entries(FAMILY_META).map(([id, meta]) => ({
      id,
      label: meta.label,
      count: byFamily[id] || 0,
      docs: meta.docs,
    })),
    counts: {
      total: entries.length,
      actionable,
      gaps,
      byFamily,
      byStatus,
      enterpriseOperational: entries.filter(
        (entry) => entry.family === 'enterprise' && entry.operational,
      ).length,
      enterpriseCatalogued: byFamily.enterprise || 0,
      revitCapabilities: byFamily.revit || 0,
      mcpRegistry: mcpState?.servers?.length || 0,
    },
    auditDates: {
      keyless: AUDIT_DATE,
      bulk: '2026-11-12',
      research: '2026-11-12',
      macro: MACRO_AUDIT_DATE,
      revit: REVIT_AUDIT_DATE,
    },
    entries,
    note: 'Chaque entrée indique le fichier qui la possède. « actionable » ne signifie pas importée : la licence et le téléchargement restent des étapes explicites.',
  };
}

export function inventorySummary({
  env = process.env,
  health = {},
  generatedAt = new Date().toISOString(),
} = {}) {
  const inventory = buildSourceInventory({ env, health, generatedAt });
  return {
    generatedAt: inventory.generatedAt,
    counts: inventory.counts,
    families: inventory.families,
    note: inventory.note,
  };
}
