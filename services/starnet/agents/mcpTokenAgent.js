/**
 * The token agent: it asks for every MCP token, once, and makes the answer
 * usable.
 *
 * The integration army parks a server as `needs-connector` when it answers 401.
 * That verdict is correct and useless on its own: somebody has to hold the
 * token. This agent is that somebody's counterpart — it does not invent a
 * credential, it writes **the request**: which host is asking, how many servers
 * it blocks, which scheme and realm it announced, and where the answer goes.
 *
 * The answer is not a chat message. `provideToken` writes it into the encrypted
 * connection vault under `mcp-<host>` and puts that host's candidates back in
 * the army's queue, so the next cycle really retries with the header. A request
 * nobody can answer is a counter; this one changes the queue.
 *
 * The request file is the artefact: `.gev/credentials/mcp-requests.json`, dated,
 * with one line per host. No token value ever enters it.
 */

import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  MCP_REQUEUE_QUEUE,
  readIntegrationState,
} from './integrationArmy.js';
import { readJsonFile, withFileLock, writeJsonFile } from './stateLock.js';
import {
  DEFAULT_SCHEME,
  hostOf,
  mcpTokenFor,
  providerIdForHost,
  saveMcpToken,
} from './mcpTokens.js';

export const MCP_TOKEN_AGENT_VERSION = 1;

/**
 * All MCP servers are not worth the same effort: one that *holds data* answers
 * with rows, one that *manages a tool* answers with an empty page until the
 * owner has created something to manage. The request list is therefore ordered
 * by what the server carries, not by how many servers a host blocks.
 *
 * The words below are the only evidence available before the first call:
 * title and description, as the registry published them.
 */
const DATA_HINT =
  /(compan|entrepri|registry|registre|register|annuaire|directory|siren|siret|lei\b|nif\b|vat\b|database|bases? de donn|base de donn|dataset|jeux? de donn|records?|rows?\b|statistic|stats?\b|financial|financ|revenue|revenu|turnover|chiffre d|address|adresse|geocod|population|census|recensement|immobilier|real estate|procurement|tender|appel d.offre|jurisprud|legislation|legal|law\b|patent|brevet|sanction|insolvenc|d.faillance|bodacc|naf\b|ape\b|effectif|employees?\b|market data|catalog|catalogue|price|prix|stock|inventory|scientific|research papers|publications?\b|medical|clinical|disease|weather|m.t.o|flight|trafic|traffic|energy|.nergie|academic)/i;
const MANAGEMENT_HINT =
  /(wallet|portefeuille|payment|paiement|invoic|factur|billing|crm\b|calendar|agenda|task|t.che|project management|deploy|d.ploiement|publish|publier|posting|schedul|planif|workflow|automat|orchestrat|agent builder|agent runtime|manage|gestion|admin|dashboard|tableau de bord|notion|slack|trello|jira|send email|envoi de mail|sms\b|webhook|secret|api key|configuration|settings|team members|collaborat)/i;

/** How many times a hint fires in a text — plural and case included. */
function hits(re, text) {
  const found = String(text || '').match(new RegExp(re.source, 'gi'));
  return found ? found.length : 0;
}

/**
 * Classify one request row as `data` (it carries rows), `tool` (it exists to
 * manage something that must be created first) or `unknown`.
 *
 * Pure and exported: the ordering is the point, so it is testable on its own.
 */
export function classifyMcpHost(row) {
  const title = String(row?.samples?.[0] || row?.host || '');
  const text = [title, ...(row?.hints || []), ...(row?.samples || [])].join(' ');
  // A data word in the *name* outweighs a management word in a description.
  const titleData = hits(DATA_HINT, title);
  const titleTool = hits(MANAGEMENT_HINT, title);
  const data = hits(DATA_HINT, text);
  const tool = hits(MANAGEMENT_HINT, text);
  const score = titleData * 3 + data - (titleTool * 3 + tool);
  const kind = score > 0 ? 'data' : score < 0 ? 'tool' : 'unknown';
  const why =
    kind === 'data'
      ? `${titleData ? 'nom' : 'description'} : données (${titleData || data} indice(s))`
      : kind === 'tool'
        ? `outil de gestion (${titleTool || tool} indice(s))`
        : 'aucun indice de données ni de gestion';
  return { kind, score, why };
}
export const MCP_TOKEN_INTERVAL_MS = 30 * 60_000;
export const MCP_TOKEN_DELAY_MS = 45_000;
/** Enough hosts for the screen; the file keeps them all. */
const HOSTS_IN_STATUS = 24;

export const MCP_REQUESTS_FILE = () =>
  process.env.GEV_MCP_TOKEN_REQUESTS || '.gev/credentials/mcp-requests.json';

function requestsPath(file) {
  return resolve(file || MCP_REQUESTS_FILE());
}

const readJson = (path) => readJsonFile(path);
const writeJson = (path, value) => writeJsonFile(path, value);

/** A candidate that asks for a credential, not one that is merely unreachable. */
export function needsToken(candidate) {
  if (candidate?.kind !== 'mcp' || !candidate?.endpoint) return false;
  if (candidate.status !== 'needs-connector') return false;
  if (candidate.verdict === 'token') return true;
  // Older rows were parked before the verdict was recorded: the sentence they
  // carry is still the evidence, and reading it costs nothing.
  return /authentification requise|\(401\)|\(403\)/i.test(String(candidate.reason || ''));
}

function schemesOf(candidate) {
  const scheme = String(candidate?.auth?.scheme || DEFAULT_SCHEME).trim();
  return scheme || DEFAULT_SCHEME;
}

/**
 * The request list, grouped by host: one token usually unlocks every server of
 * a host. Pure: it reads the army state it is given, never the disk behind the
 * caller's back, and never touches the vault unless asked.
 */
export function collectMcpTokenRequests(
  state,
  { now = Date.now(), checkVault = true, env = process.env } = {},
) {
  const hosts = new Map();
  for (const team of Object.values(state?.teams || {})) {
    for (const candidate of team?.candidates || []) {
      if (!needsToken(candidate)) continue;
      const host = hostOf(candidate.endpoint);
      if (!host) continue;
      const entry = hosts.get(host) || {
        host,
        // The exact MCP URL: OAuth wants it as the `resource` of the request.
        endpoint: String(candidate.endpoint),
        provider: providerIdForHost(host),
        servers: 0,
        samples: [],
        schemes: {},
        realm: null,
        resourceMetadata: null,
        askedAt: null,
        provided: false,
        lastReason: null,
        // Up to three published descriptions: the only evidence of what the
        // server carries before anyone has a token.
        hints: [],
        // The exact candidates the request covers: marking by host alone also
        // stamped servers that were already integrated.
        ids: [],
      };
      entry.servers += 1;
      entry.ids.push(String(candidate.id));
      if (entry.samples.length < 3)
        entry.samples.push(
          String(candidate.title || candidate.name || candidate.id).slice(0, 90),
        );
      const hint = String(candidate.description || '').replace(/\s+/g, ' ').trim();
      if (hint && entry.hints.length < 3 && !entry.hints.includes(hint.slice(0, 200)))
        entry.hints.push(hint.slice(0, 200));
      const scheme = schemesOf(candidate);
      entry.schemes[scheme] = (entry.schemes[scheme] || 0) + 1;
      entry.realm ||= candidate?.auth?.realm || null;
      entry.resourceMetadata ||= candidate?.auth?.resourceMetadata || null;
      entry.askedAt = Math.max(Number(entry.askedAt) || 0, Number(candidate.askedAt) || 0) || null;
      entry.lastReason = String(candidate.reason || '').slice(0, 200) || entry.lastReason;
      hosts.set(host, entry);
    }
  }
  const rows = [...hosts.values()]
    .map((row) => ({ ...row, ...classifyMcpHost(row) }))
    .sort(
      (left, right) =>
        // Data first, then the servers nobody could classify, then the tools
        // that only manage what their owner has not created yet.
        right.score - left.score ||
        right.servers - left.servers ||
        left.host.localeCompare(right.host),
    );
  for (const row of rows)
    row.provided = checkVault
      ? Boolean(mcpTokenFor(`https://${row.host}`, { env }))
      : false;
  const totals = {
    hosts: rows.length,
    servers: rows.reduce((sum, row) => sum + row.servers, 0),
    provided: rows.filter((row) => row.provided).length,
    missing: rows.filter((row) => !row.provided).length,
    // What the queue is actually made of, so a good-looking total cannot hide
    // a list full of management tools.
    data: rows.filter((row) => row.kind === 'data').length,
    tools: rows.filter((row) => row.kind === 'tool').length,
    unknown: rows.filter((row) => row.kind === 'unknown').length,
  };
  return { at: now, totals, hosts: rows };
}

/**
 * One pass of the agent: read the army's verdicts, write the dated request file,
 * and mark each candidate as asked so the request is traceable and not rewritten
 * as new every thirty minutes.
 */
export function runMcpTokenCycle({
  file = null,
  requestsFile = null,
  now = Date.now(),
  env = process.env,
} = {}) {
  const state = readIntegrationState(file || undefined);
  const requests = collectMcpTokenRequests(state, { now, env });
  const path = requestsPath(requestsFile);
  const previous = readJson(path) || {};
  const before = new Map(
    (Array.isArray(previous.hosts) ? previous.hosts : []).map((row) => [
      row.host,
      Number(row.askedAt) || 0,
    ]),
  );
  // The date of a request lives here, in the agent's own file. It used to be
  // stamped on the army's candidates, which meant this agent rewrote a 2.5 MB
  // state it does not own — one lost update waiting for its moment.
  const hosts = requests.hosts.map((row) => ({
    ...row,
    askedAt: row.provided ? null : before.get(row.host) || now,
  }));
  const record = {
    version: MCP_TOKEN_AGENT_VERSION,
    at: now,
    runs: (Number(previous.runs) || 0) + 1,
    lastRunAt: now,
    totals: totalsOf(hosts),
    // A host that has a token stays in the file as `provided`: the screen can
    // show what was answered instead of silently dropping it.
    hosts,
    note:
      'Un jeton par hôte, dans le coffre chiffré : `POST /api/businesses/integration/tokens` avec { host, token, scheme }. Aucune valeur n’est écrite ici.',
  };
  writeJson(path, record);
  invalidateStatus();
  return { ...record, file: path };
}

function totalsOf(hosts) {
  const list = Array.isArray(hosts) ? hosts : [];
  const provided = list.filter((row) => row.provided).length;
  return {
    hosts: list.length,
    servers: list.reduce((sum, row) => sum + (Number(row.servers) || 0), 0),
    provided,
    missing: list.length - provided,
    data: list.filter((row) => row.kind === 'data').length,
    tools: list.filter((row) => row.kind === 'tool').length,
    unknown: list.filter((row) => row.kind === 'unknown').length,
  };
}

// The screen polls this route; the request file only changes when the agent
// writes it. Parsing 146 KB on every poll cost milliseconds the page cannot
// afford on a busy loop, so the shaped answer is kept until the file changes.
let statusCache = null;

function invalidateStatus() {
  statusCache = null;
}

/** What the screen reads: the last request list, shaped for display. */
export function mcpTokenStatus({ file = null, limit = HOSTS_IN_STATUS } = {}) {
  const path = requestsPath(file);
  const size = Math.max(1, Math.min(Number(limit) || HOSTS_IN_STATUS, 60));
  const key = `${path}|${size}`;
  if (statusCache?.key === key) return { ...statusCache.value };
  const raw = readJson(path) || null;
  const hosts = Array.isArray(raw?.hosts) ? raw.hosts : [];
  const value = {
    available: Boolean(raw),
    at: Number(raw?.at) || null,
    runs: Number(raw?.runs) || 0,
    file: path,
    totals: raw?.totals || { hosts: 0, servers: 0, provided: 0, missing: 0 },
    hosts: hosts.slice(0, size),
    hidden: Math.max(0, hosts.length - size),
    note:
      raw?.note ||
      'Aucune demande encore : l’agent lit les verdicts 401 de l’armée et écrit sa liste au premier passage.',
  };
  statusCache = { key, value };
  return { ...value };
}

/**
 * Ask the army to retry one host.
 *
 * This agent never opens the army's state file: it appends to its own queue,
 * which the army drains under a lock. A queue entry that was written is an
 * entry that will be read.
 */
export function enqueueMcpRequeue({ host, queueFile = null, at = Date.now() } = {}) {
  const target = String(host || '').toLowerCase().trim();
  if (!target) return false;
  const path = resolve(queueFile || MCP_REQUEUE_QUEUE());
  withFileLock(
    path,
    (current) => {
      const entries = (Array.isArray(current?.entries) ? current.entries : [])
        .filter((entry) => String(entry?.host || '') !== target);
      entries.push({ host: target, at });
      return {
        entries: entries.slice(-200),
        updatedAt: new Date(at).toISOString(),
      };
    },
    { timeoutMs: 5_000 },
  );
  return true;
}

/**
 * Store the answer and ask for the retry. The value goes to the vault; the
 * request list learns that this host is answered, the army learns nothing but
 * the host name.
 */
/** Mark one host answered in the request list (single writer: this module). */
export function markHostProvided({ host, requestsFile = null, now = Date.now() } = {}) {
  const path = requestsPath(requestsFile);
  const target = String(host || '').toLowerCase().trim();
  if (!target) return 0;
  let servers = 0;
  try {
    withFileLock(
      path,
      (current) => {
        if (!current || typeof current !== 'object') return false;
        let touched = false;
        current.hosts = (Array.isArray(current.hosts) ? current.hosts : []).map(
          (row) => {
            if (row.host !== target) return row;
            touched = true;
            servers = Number(row.servers) || 0;
            return { ...row, provided: true, providedAt: now, askedAt: null };
          },
        );
        if (!touched) return false;
        current.totals = totalsOf(current.hosts);
        return current;
      },
      { timeoutMs: 5_000 },
    );
  } catch {
    // The request list is a view; the vault is the fact.
  }
  invalidateStatus();
  return servers;
}

export function provideToken({
  host,
  endpoint = null,
  token,
  scheme = DEFAULT_SCHEME,
  requestsFile = null,
  queueFile = null,
  env = process.env,
  now = Date.now(),
} = {}) {
  const saved = saveMcpToken({ host, endpoint, token, scheme }, { env });
  const servers = markHostProvided({ host: saved.host, requestsFile, now });
  enqueueMcpRequeue({ host: saved.host, queueFile, at: now });
  return {
    ok: true,
    provider: saved.provider,
    host: saved.host,
    field: saved.field,
    scheme: String(scheme || DEFAULT_SCHEME),
    servers,
    queued: true,
    note: servers
      ? `jeton dans le coffre ; ${servers} serveur(s) de ${saved.host} en file : l’armée les retente à son prochain cycle.`
      : `jeton enregistré pour ${saved.host} ; aucun serveur en attente sur cet hôte.`,
  };
}

// One agent per process, like the army: Vite can load this module twice.
const RUNTIME = Symbol.for('sextant.mcpTokenAgent.runtime');
const runtime = (globalThis[RUNTIME] ??= {
  timer: null,
  interval: null,
  inFlight: null,
  runs: 0,
  lastRunAt: null,
  lastError: null,
});

export function mcpTokenAgentRunning() {
  return Boolean(runtime.timer || runtime.interval || runtime.inFlight);
}

export function startMcpTokenAgent({
  intervalMs = Number(process.env.GEV_MCP_TOKEN_INTERVAL_MS) || MCP_TOKEN_INTERVAL_MS,
  initialDelayMs = Number(process.env.GEV_MCP_TOKEN_DELAY_MS) || MCP_TOKEN_DELAY_MS,
} = {}) {
  if (process.env.STARNET_LEGACY_LOOPS !== '1')
    return { running: false, ...mcpTokenStatus() };
  if (process.env.GEV_MCP_TOKEN_AGENT === '0')
    return { running: false, ...mcpTokenStatus() };
  if (runtime.timer || runtime.interval || runtime.inFlight)
    return { running: true, ...mcpTokenStatus() };
  const run = () => {
    if (runtime.inFlight) return;
    runtime.inFlight = Promise.resolve()
      .then(() => runMcpTokenCycle({}))
      .then(() => {
        runtime.runs += 1;
        runtime.lastRunAt = Date.now();
        runtime.lastError = null;
      })
      .catch((error) => {
        runtime.lastError = String(error?.message || error).slice(0, 240);
      })
      .finally(() => {
        runtime.inFlight = null;
      });
  };
  runtime.timer = setTimeout(() => {
    runtime.timer = null;
    run();
    runtime.interval = setInterval(run, Math.max(60_000, Number(intervalMs) || MCP_TOKEN_INTERVAL_MS));
    runtime.interval.unref?.();
  }, Math.max(0, initialDelayMs));
  runtime.timer.unref?.();
  return { running: true, ...mcpTokenStatus() };
}

export function stopMcpTokenAgent() {
  if (runtime.timer) clearTimeout(runtime.timer);
  if (runtime.interval) clearInterval(runtime.interval);
  runtime.timer = null;
  runtime.interval = null;
  runtime.inFlight = null;
  return { running: false, ...mcpTokenStatus() };
}
