import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

/**
 * MCP registry discovery.
 *
 * The official MCP registry is a public metadata API. This agent walks its
 * cursor-paginated `GET /v0.1/servers` endpoint, normalizes one record per
 * server, and persists the catalogue locally. It never installs a server and
 * never sends a credential: a discovered server is a lead, not a trusted
 * connector.
 *
 * The registry can contain thousands of versions. We ask for `version=latest`
 * so the same server does not appear once per release, deduplicate by name, and
 * keep one cursor so a run continues where the previous one stopped. When the
 * registry stops returning a cursor, the next run starts a fresh pass.
 */

export const MCP_REGISTRY_URL =
  'https://registry.modelcontextprotocol.io/v0.1/servers';
export const MCP_STATE_FILE = '.gev/discovery/mcp-state.json';
export const MCP_INTERVAL_MS = 6 * 3_600_000;
export const MCP_DEFAULT_PAGE_SIZE = 100;
export const MCP_MAX_PAGE_SIZE = 100;
export const MCP_MAX_SERVERS = 20_000;
export const MCP_SEARCH_TERMS = Object.freeze([
  'database',
  'companies',
  'open data',
]);

const DEFAULT_PAGES = 2;
const MAX_PAGES = 20;
const MAX_ERRORS = 30;
const FETCH_TIMEOUT_MS = 20_000;

const DATA =
  /\b(data|dataset|database|sql|postgres|mysql|sqlite|mongodb|warehouse|catalog|registry|register|open data|statistic|census|geospatial|company|companies|business|finance|sanctions|procurement|map)\b/i;

export function mcpStatePath(file) {
  return resolve(
    file || process.env.GEV_MCP_DISCOVERY_STATE || MCP_STATE_FILE,
  );
}

function emptyState() {
  return {
    version: 1,
    runs: 0,
    lastRunAt: null,
    nextCursor: null,
    lastPageCount: 0,
    totalSeen: 0,
    servers: [],
    errors: [],
    source: 'Official MCP Registry',
    endpoint: MCP_REGISTRY_URL,
  };
}

export function readMcpState(file) {
  return readJson(mcpStatePath(file));
}

function readJson(path) {
  if (!existsSync(path)) return emptyState();
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'));
    if (!parsed || typeof parsed !== 'object') return emptyState();
    return {
      ...emptyState(),
      ...parsed,
      servers: Array.isArray(parsed.servers) ? parsed.servers : [],
      errors: Array.isArray(parsed.errors) ? parsed.errors : [],
    };
  } catch {
    return emptyState();
  }
}

function writeJson(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(temporary, path);
}

function text(value, max = 500) {
  if (value === null || value === undefined) return null;
  const normalized = String(value).replace(/\s+/g, ' ').trim();
  return normalized ? normalized.slice(0, max) : null;
}

function iso(value) {
  const date = new Date(value || '');
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

function https(value) {
  return typeof value === 'string' && /^https:\/\//i.test(value);
}

function inferKind(server) {
  if ((server.remotes || []).length) return 'remote';
  if ((server.packages || []).length) return 'package';
  return 'metadata';
}

function inferTags(server) {
  const tags = new Set();
  const haystack = `${server.name} ${server.title || ''} ${server.description || ''}`;
  if (DATA.test(haystack)) tags.add('data');
  if (/\b(database|sql|postgres|mysql|sqlite|mongodb|warehouse)\b/i.test(haystack))
    tags.add('database');
  if (/\b(company|companies|business|sirene|registry|register)\b/i.test(haystack))
    tags.add('companies');
  if (/\b(map|geospatial|geo|location|postal)\b/i.test(haystack)) tags.add('geo');
  if (/\b(finance|financial|accounting|revenue|sanction)\b/i.test(haystack))
    tags.add('finance');
  if (/\b(open data|dataset|catalog|statistic|census)\b/i.test(haystack))
    tags.add('open-data');
  return [...tags];
}

/**
 * Normalize one registry record (`{server, _meta}`) into the small shape the
 * inventory and the admin screen use. Only public metadata is kept.
 */
export function normalizeMcpServer(record) {
  const server = record?.server && typeof record.server === 'object'
    ? record.server
    : record;
  const name = text(server?.name, 240);
  if (!name) return null;
  const meta = record?._meta?.['io.modelcontextprotocol.registry/official'] || {};
  const remotes = (Array.isArray(server.remotes) ? server.remotes : [])
    .filter((remote) => remote && https(remote.url))
    .slice(0, 8)
    .map((remote) => ({
      type: text(remote.type, 40) || 'unknown',
      url: remote.url,
    }));
  const packages = (Array.isArray(server.packages) ? server.packages : [])
    .slice(0, 8)
    .map((entry) => ({
      registryType: text(entry.registryType, 40) || 'unknown',
      identifier: text(entry.identifier, 300) || null,
      version: text(entry.version, 80) || null,
      runtimeHint: text(entry.runtimeHint, 40) || null,
      transport: text(entry.transport?.type, 40) || null,
      environmentVariables: (Array.isArray(entry.environmentVariables)
        ? entry.environmentVariables
        : []
      )
        .slice(0, 12)
        .map((variable) => ({
          name: text(variable.name, 120),
          description: text(variable.description, 300),
          isSecret: Boolean(variable.isSecret),
        }))
        .filter((variable) => variable.name),
    }));
  const repositoryUrl = https(server.repository?.url)
    ? server.repository.url
    : null;
  const websiteUrl = https(server.websiteUrl) ? server.websiteUrl : null;
  const url = remotes[0]?.url || repositoryUrl || websiteUrl;
  const normalized = {
    id: name,
    name,
    title: text(server.title, 240) || name,
    description: text(server.description, 1600),
    version: text(server.version, 80),
    websiteUrl,
    repositoryUrl,
    url,
    kind: inferKind({ remotes, packages }),
    remotes,
    packages,
    tags: inferTags({ ...server, name }),
    status: text(meta.status, 40) || 'unknown',
    publishedAt: iso(meta.publishedAt),
    updatedAt: iso(meta.updatedAt),
    isLatest: meta.isLatest !== false,
  };
  return normalized;
}

/** Parse one `GET /v0.1/servers` payload. */
export function parseMcpResponse(payload) {
  const rows = Array.isArray(payload?.servers) ? payload.servers : [];
  const servers = rows.map(normalizeMcpServer).filter(Boolean);
  return {
    servers,
    nextCursor: text(payload?.metadata?.nextCursor, 500),
    count: Number(payload?.metadata?.count) || servers.length,
  };
}

async function fetchPage({
  cursor = null,
  limit = MCP_DEFAULT_PAGE_SIZE,
  search = null,
  fetchImpl = globalThis.fetch,
  timeoutMs = FETCH_TIMEOUT_MS,
} = {}) {
  const url = new URL(MCP_REGISTRY_URL);
  url.searchParams.set('version', 'latest');
  url.searchParams.set(
    'limit',
    String(Math.max(1, Math.min(Number(limit) || MCP_DEFAULT_PAGE_SIZE, MCP_MAX_PAGE_SIZE))),
  );
  if (search) url.searchParams.set('search', search);
  if (cursor) url.searchParams.set('cursor', cursor);
  const response = await fetchImpl(url, {
    headers: {
      Accept: 'application/json',
      'User-Agent': 'Sextant MCP discovery/1.0',
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok)
    throw Object.assign(new Error(`MCP registry HTTP ${response.status}`), {
      status: response.status,
    });
  return parseMcpResponse(await response.json());
}

function mergeServers(current, incoming) {
  const byName = new Map((current || []).map((server) => [server.id, server]));
  for (const server of incoming) {
    const previous = byName.get(server.id);
    if (!previous) {
      byName.set(server.id, server);
      continue;
    }
    const previousAt = Date.parse(previous.updatedAt || '') || 0;
    const nextAt = Date.parse(server.updatedAt || '') || 0;
    byName.set(server.id, nextAt >= previousAt ? server : previous);
  }
  return [...byName.values()]
    .sort(
      (left, right) =>
        (Date.parse(right.updatedAt || '') || 0) -
          (Date.parse(left.updatedAt || '') || 0) ||
        left.id.localeCompare(right.id),
    )
    .slice(0, MCP_MAX_SERVERS);
}

/**
 * One bounded discovery run. `pages` is capped so an HTTP request cannot turn
 * into an unbounded crawl. The agent's background loop uses two pages; the
 * admin can request more for a deliberate full pass.
 */
export async function runMcpDiscovery({
  pages = DEFAULT_PAGES,
  pageSize = MCP_DEFAULT_PAGE_SIZE,
  search = null,
  stateFile,
  fetchImpl = globalThis.fetch,
  timeoutMs = FETCH_TIMEOUT_MS,
} = {}) {
  const path = mcpStatePath(stateFile);
  const state = readJson(path);
  const wanted = Math.max(1, Math.min(Number(pages) || DEFAULT_PAGES, MAX_PAGES));
  const query = typeof search === 'string' && search.trim()
    ? search.trim().slice(0, 80)
    : null;
  const seen = new Set();
  const fresh = [];
  const errors = [];
  // A targeted search is a sample, not a full pass: it must not move the
  // persistent cursor used by the complete registry walk.
  let cursor = query ? null : state.nextCursor || null;
  let pageCount = 0;

  for (let index = 0; index < wanted; index += 1) {
    try {
      const page = await fetchPage({
        cursor,
        limit: pageSize,
        search: query,
        fetchImpl,
        timeoutMs,
      });
      pageCount += page.count;
      for (const server of page.servers) {
        if (!seen.has(server.id)) {
          seen.add(server.id);
          fresh.push(server);
        }
      }
      if (!page.nextCursor) {
        cursor = null;
        break;
      }
      cursor = page.nextCursor;
    } catch (error) {
      errors.push({
        at: new Date().toISOString(),
        cursor,
        error: String(error?.message || error).slice(0, 240),
      });
      break;
    }
  }

  const previousNames = new Set((state.servers || []).map((server) => server.id));
  const servers = mergeServers(state.servers, fresh);
  const newServers = fresh.filter((server) => !previousNames.has(server.id));
  const next = {
    ...state,
    version: 1,
    runs: (state.runs || 0) + 1,
    lastRunAt: new Date().toISOString(),
    nextCursor: query ? state.nextCursor || null : cursor,
    lastSearch: query || state.lastSearch || null,
    searches: {
      ...(state.searches || {}),
      ...(query ? { [query]: fresh.length } : {}),
    },
    lastPageCount: pageCount,
    totalSeen: (state.totalSeen || 0) + pageCount,
    servers,
    errors: [...(state.errors || []), ...errors].slice(-MAX_ERRORS),
    source: 'Official MCP Registry',
    endpoint: MCP_REGISTRY_URL,
  };
  writeJson(path, next);
  return {
    state: next,
    pages: wanted,
    pageCount,
    search: query,
    foundThisRun: fresh.length,
    newServers: newServers.length,
    fresh: newServers,
    errors,
  };
}

export function mcpStatus(file) {
  const state = readJson(mcpStatePath(file));
  const servers = state.servers || [];
  const tags = {};
  for (const server of servers) {
    for (const tag of server.tags || []) tags[tag] = (tags[tag] || 0) + 1;
  }
  return {
    available: true,
    running: mcpRunning(),
    runs: state.runs || 0,
    lastRunAt: state.lastRunAt || null,
    lastSearch: state.lastSearch || null,
    searches: state.searches || {},
    nextRunAt: state.lastRunAt
      ? new Date(
          Date.parse(state.lastRunAt) + (runtime.intervalMs || MCP_INTERVAL_MS),
        ).toISOString()
      : null,
    nextCursor: state.nextCursor || null,
    servers: servers.length,
    remotes: servers.filter((server) => server.kind === 'remote').length,
    packages: servers.filter((server) => server.kind === 'package').length,
    databases: servers.filter((server) =>
      (server.tags || []).includes('database'),
    ).length,
    tags,
    errors: (state.errors || []).slice(-5),
    path: mcpStatePath(file),
    source: state.source || 'Official MCP Registry',
    endpoint: state.endpoint || MCP_REGISTRY_URL,
    note: 'Métadonnées publiques du registre MCP ; un serveur découvert reste un candidat à vérifier, jamais un connecteur approuvé.',
  };
}

export function mcpServers(file, { limit = 200, tag = null } = {}) {
  const state = readJson(mcpStatePath(file));
  const rows = state.servers || [];
  const filtered = tag
    ? rows.filter((server) => (server.tags || []).includes(String(tag)))
    : rows;
  return filtered.slice(0, Math.max(1, Math.min(Number(limit) || 200, 1000)));
}

// Vite can load this module through more than one server-side graph. Sharing
// the runtime through globalThis keeps a single timer and a single in-flight
// scan instead of starting duplicate registry crawls.
const RUNTIME = Symbol.for('sextant.mcpDiscovery.runtime');
const runtime = (globalThis[RUNTIME] ??= {
  timer: null,
  interval: null,
  startedAt: null,
  intervalMs: MCP_INTERVAL_MS,
  inFlight: null,
  searchIndex: 0,
});

export function mcpRunning() {
  return Boolean(runtime.timer || runtime.interval || runtime.inFlight);
}

/** Start the persisted discovery loop; no network work at import time. */
export function startMcpDiscovery({
  intervalMs: requestedInterval = Number(process.env.GEV_MCP_INTERVAL_MS) ||
    MCP_INTERVAL_MS,
  initialDelayMs = Number(process.env.GEV_MCP_DELAY_MS) || 20_000,
  pages = DEFAULT_PAGES,
} = {}) {
  if (process.env.STARNET_LEGACY_LOOPS !== '1') return mcpStatus();
  if (process.env.GEV_MCP_DISCOVERY === '0') return mcpStatus();
  if (runtime.timer || runtime.interval || runtime.inFlight)
    return mcpStatus();
  runtime.intervalMs = Math.max(
    60_000,
    Number(requestedInterval) || MCP_INTERVAL_MS,
  );
  runtime.startedAt = new Date().toISOString();
  const run = () => {
    if (runtime.inFlight) return;
    const search = MCP_SEARCH_TERMS[runtime.searchIndex % MCP_SEARCH_TERMS.length];
    runtime.searchIndex += 1;
    // The full cursor walk finds everything eventually. A rotating targeted
    // search makes databases and companies visible without waiting for an
    // alphabetical full scan to reach them.
    runtime.inFlight = runMcpDiscovery({ pages })
      .then(() => runMcpDiscovery({ pages: 1, search }))
      .catch(() => {})
      .finally(() => {
        runtime.inFlight = null;
      });
  };
  runtime.timer = setTimeout(
    () => {
      runtime.timer = null;
      run();
      runtime.interval = setInterval(run, runtime.intervalMs);
      runtime.interval.unref?.();
    },
    Math.max(0, initialDelayMs),
  );
  runtime.timer.unref?.();
  return mcpStatus();
}

export function stopMcpDiscovery() {
  if (runtime.timer) clearTimeout(runtime.timer);
  if (runtime.interval) clearInterval(runtime.interval);
  runtime.timer = null;
  runtime.interval = null;
  runtime.startedAt = null;
  runtime.inFlight = null;
  return mcpStatus();
}
