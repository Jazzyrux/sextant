/**
 * Integration army.
 *
 * The acquisition army collects companies and the macro army collects
 * national indicators. This army does neither: it owns one data-integration
 * team per country and receives candidates discovered elsewhere (MCP registry,
 * source inventory, registers). A team reviews the licence and integration
 * path, but it never installs a server or approves a connector on its own.
 *
 * The important separation:
 *
 *   discovery agents  -> find candidates
 *   integration army  -> assign each candidate to its country team
 *   country team      -> licence/endpoint/connector review
 *
 * A team only handles data integration. It has no census, macro or company
 * collection role. The owner observes the teams from the admin console; the
 * owner does not add candidates by hand.
 */

import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { dirname, resolve } from 'node:path';
import { buildCountryUnits } from './countryArmy.js';
import { readMcpState } from './mcpDiscovery.js';
import { readMacroWorldState } from './macroWorld.js';
import { COUNTRY_ALIASES } from './sectors.js';
import { buildSourceInventory } from './sourceInventory.js';
import { integrateCountryDataset } from './countryMacroIntegration.js';
import { discoverCountryDatasets } from './portalDiscovery.js';
import { integrateMcpCandidate } from './mcpIntegration.js';
import { hostOf, mcpTokenFor } from './mcpTokens.js';
import { acquireFileLock, readJsonFile, withFileLock, writeJsonFile } from './stateLock.js';
import { locateCompany } from './placeIndex.js';
import { openBusinessStore } from './store.js';

export const INTEGRATION_ARMY_VERSION = 1;
export const INTEGRATION_ARMY_INTERVAL_MS = 10 * 60_000;
export const INTEGRATION_ARMY_DELAY_MS = 30_000;
export const INTEGRATION_TEAM_ROLES = Object.freeze([
  'veille-sources',
  'revue-licence',
  'constructeur-connecteur',
  'controle-qualite',
]);
export const GLOBAL_INTEGRATION_TEAM = 'GLOBAL';

const MAX_CANDIDATES_PER_TEAM = 2_000;
/**
 * A cycle that has run this long is not working, it is waiting.
 *
 * One candidate whose HTTP answer never arrives used to hold `inFlight`
 * forever: every later tick returned early, and the state showed 4½ hours
 * without a run while the process was still up. The slot is released instead.
 */
const CYCLE_MAX_MS =
  Number(process.env.GEV_INTEGRATION_CYCLE_MAX_MS) || 20 * 60_000;
const DEFAULT_TEAMS_PER_CYCLE = 6;
const DEFAULT_CANDIDATES_PER_CYCLE = 4;
const RETRY_MS = 15 * 60_000;

function integrationPath(file) {
  return resolve(
    file ||
      process.env.GEV_INTEGRATION_STATE ||
      '.gev/agents/integration-army.json',
  );
}

// Every read and every write of the integration state goes through the same
// two helpers, so a write is always atomic and can always be taken under the
// file lock below.
const readJson = (path) => readJsonFile(path);
const writeJson = (path, value) => writeJsonFile(path, value);

function nowIso(now) {
  return new Date(now).toISOString();
}

/**
 * Publish a state, under the file lock.
 *
 * The cycle holds the cycle lock, so no other cycle is running; this lock is
 * for the short writers (the cycle trace) that read-modify-write the same file.
 * A busy lock for twenty seconds means something is broken elsewhere: the copy
 * in hand is still newer than what is on disk, so it is written anyway.
 */
function publishState(path, state) {
  try {
    withFileLock(path, () => state, { timeoutMs: 20_000 });
  } catch {
    writeJson(path, state);
  }
}

/**
 * The last cycle, written to the state file.
 *
 * It is persisted rather than kept in memory because Vite can serve this module
 * from more than one graph: an in-memory counter then reads null while the army
 * is working, which is exactly the kind of "nothing is happening" the screen
 * must not show.
 */
function noteCycle(path, cycle) {
  try {
    // Re-read inside the lock: the cycle that owns the state writes its own
    // candidates, and a stale copy here would erase them.
    withFileLock(
      path,
      (current) => {
        const state = current && typeof current === 'object' ? current : emptyState();
        state.lastCycle = cycle;
        return state;
      },
      { timeoutMs: 20_000 },
    );
  } catch {
    // The cycle happened; only its trace failed.
  }
}

function countryName(code) {
  if (!code || code === GLOBAL_INTEGRATION_TEAM) return 'International';
  try {
    return (
      new Intl.DisplayNames(['fr'], { type: 'region' }).of(code) || code
    );
  } catch {
    return code;
  }
}

function emptyState() {
  return {
    version: INTEGRATION_ARMY_VERSION,
    runs: 0,
    lastRunAt: null,
    lastSyncAt: null,
    assigned: 0,
    skipped: 0,
    sources: { mcp: 0, inventory: 0 },
    teams: {},
    log: [],
  };
}

export function readIntegrationState(file) {
  const parsed = readJson(integrationPath(file));
  if (!parsed || typeof parsed !== 'object') return emptyState();
  return {
    ...emptyState(),
    ...parsed,
    teams:
      parsed.teams && typeof parsed.teams === 'object' ? parsed.teams : {},
    sources: { ...emptyState().sources, ...(parsed.sources || {}) },
    log: Array.isArray(parsed.log) ? parsed.log : [],
  };
}

function teamRecord(country, name) {
  return {
    country,
    name: name || countryName(country),
    scope: country === GLOBAL_INTEGRATION_TEAM ? 'global' : 'country',
    focus: 'data-integration',
    roles: [...INTEGRATION_TEAM_ROLES],
    status: 'idle',
    runs: 0,
    lastRunAt: null,
    nextRunAt: 0,
    lastError: null,
    assigned: 0,
    reviewed: 0,
    candidates: [],
    stats: {
      queued: 0,
      retrying: 0,
      reviewing: 0,
      needsConnector: 0,
      blocked: 0,
      ready: 0,
      integrated: 0,
    },
  };
}

function ensureTeam(state, country, name) {
  const code = String(country || GLOBAL_INTEGRATION_TEAM).toUpperCase();
  state.teams[code] ??= teamRecord(code, name);
  if (name && state.teams[code].name !== name)
    state.teams[code].name = name;
  return state.teams[code];
}

function ensureTeams(state, countries) {
  ensureTeam(state, GLOBAL_INTEGRATION_TEAM, 'International');
  let seeds = countries;
  if (!Array.isArray(seeds) || !seeds.length) {
    try {
      seeds = buildCountryUnits().map((unit) => ({
        country: unit.country,
        name: unit.name,
      }));
    } catch {
      seeds = [];
    }
  }
  for (const seed of seeds) {
    const code =
      typeof seed === 'string' ? seed : seed?.country || seed?.code || null;
    if (!code) continue;
    ensureTeam(
      state,
      String(code).toUpperCase(),
      typeof seed === 'object' ? seed.name : null,
    );
  }
  return state;
}

function safeHost(value) {
  if (!value) return '';
  try {
    return new URL(String(value)).hostname.toLowerCase();
  } catch {
    return '';
  }
}

/**
 * Infer a country from names, never from a bare two-letter token. A two-letter
 * token is commonly a language (`es`, `pt`) rather than a country, and would
 * otherwise send hundreds of international MCP servers to the wrong team.
 */
function countryFromText(value) {
  const haystack = ` ${String(value || '').toLowerCase()} `;
  for (const [code, aliases] of Object.entries(COUNTRY_ALIASES)) {
    if (
      aliases.some(
        (alias) =>
          alias.length > 2 &&
          (haystack.includes(` ${alias} `) ||
            haystack.includes(`${alias},`)),
      )
    )
      return code.toUpperCase();
  }
  return null;
}

function mcpCountry(server) {
  const tags = Array.isArray(server.tags) ? server.tags : [];
  const text = [
    server.title,
    server.name,
    server.description,
    ...tags,
    server.websiteUrl,
    server.repositoryUrl,
    server.url,
  ]
    .filter(Boolean)
    .join(' ');
  const inferred = countryFromText(text);
  if (inferred) return inferred;
  const host = safeHost(server.websiteUrl || server.url);
  const tld = host.split('.').pop();
  if (tld === 'fr') return 'FR';
  return GLOBAL_INTEGRATION_TEAM;
}

function sourceCountry(entry) {
  const code = String(entry.country || '').toUpperCase();
  if (/^[A-Z]{2}$/.test(code) && code !== 'WD') return code;
  const inferred = countryFromText(
    [entry.label, entry.provider, entry.note, entry.endpoint]
      .filter(Boolean)
      .join(' '),
  );
  return inferred || GLOBAL_INTEGRATION_TEAM;
}

function mcpCandidate(server, at) {
  return {
    id: `mcp:${server.id}`,
    kind: 'mcp',
    source: 'mcp-registry',
    sourceId: server.id || null,
    title: server.title || server.name || server.id,
    description: server.description || null,
    endpoint: server.url || null,
    tags: Array.isArray(server.tags) ? server.tags.slice(0, 20) : [],
    country: mcpCountry(server),
    status: 'queued',
    addedAt: nowIso(at),
    addedBy: 'mcp-discovery-agent',
    lastActionAt: null,
    reason: null,
    licence: null,
  };
}

function sourceCandidate(entry, at) {
  return {
    id: `source:${entry.id}`,
    kind: 'source',
    source: entry.family || entry.source || 'inventory',
    sourceId: entry.id || null,
    title: entry.label || entry.id,
    description: entry.note || null,
    endpoint: entry.endpoint || null,
    provider: entry.provider || null,
    country: sourceCountry(entry),
    status: 'queued',
    sourceStatus: entry.status || null,
    licence: entry.licence || null,
    addedAt: nowIso(at),
    addedBy: 'source-inventory-agent',
    lastActionAt: null,
    reason: null,
  };
}

const DATASET_FORMATS = new Set(['CSV', 'JSON', 'GEOJSON']);
const MAX_DATASET_CANDIDATES = 400;

function guessGranularity(title) {
  const text = String(title || '').toLowerCase();
  if (/iris|neighbo|quartier|sector/.test(text)) return 'subnational';
  if (/commune|municipal|municipio|gemeinde|comune/.test(text))
    return 'municipality';
  if (/county|district|province|prefecture|department/.test(text))
    return 'county';
  if (/population|census|recensement|recensement|habitants/.test(text))
    return 'subnational';
  return 'subnational';
}

/**
 * Dataset candidates come from the macro-world agent: it has already searched
 * every discovered CKAN portal and recorded the datasets it found with their
 * licence and resource files. A team can therefore integrate a readable CSV or
 * GeoJSON resource instead of only admiring a portal homepage.
 */
function datasetCandidates({ countryByIso3, at, datasets = null }) {
  const candidates = [];
  let sources = null;
  if (Array.isArray(datasets)) sources = datasets;
  else {
    try {
      sources = readMacroWorldState()?.sources || [];
    } catch {
      sources = [];
    }
  }
  for (const source of sources || []) {
    if (candidates.length >= MAX_DATASET_CANDIDATES) break;
    const iso3 = String(source.countryIso || '').toUpperCase();
    const country = countryByIso3.get(iso3);
    if (!country) continue;
    const resources = (source.resources || [])
      .filter(
        (resource) =>
          DATASET_FORMATS.has(String(resource.format || '').toUpperCase()) &&
          /^https?:\/\//.test(String(resource.url || '')),
      )
      .slice(0, 3);
    for (const [index, resource] of resources.entries()) {
      candidates.push({
        id: `dataset:${source.portalId || 'portal'}:${source.name || index}:${index}`,
        kind: 'dataset',
        source: 'macro-world-discovery',
        sourceId: source.name || null,
        title: `${source.title || source.name} — ${resource.name || resource.format}`,
        description: source.licence ? `Licence : ${source.licence}` : null,
        endpoint: resource.url,
        provider: source.organization || source.portalTitle || null,
        country,
        granularity: guessGranularity(source.title),
        licence: source.licence || null,
        status: 'queued',
        addedAt: nowIso(at),
        addedBy: 'macro-world-agent',
        lastActionAt: null,
        reason: null,
      });
    }
  }
  return candidates;
}

function refreshTeamStats(team, { now = Date.now() } = {}) {
  const stats = {
    queued: 0,
    retrying: 0,
    reviewing: 0,
    needsConnector: 0,
    blocked: 0,
    ready: 0,
    integrated: 0,
    points: 0,
    companies: 0,
  };
  for (const candidate of team.candidates || []) {
    // A candidate waiting out its backoff is not work available now: counting
    // it as `queued` made every team look due forever while it could only
    // retry a dead endpoint.
    if (candidate.status === 'queued')
      (Number(candidate.retryAt) || 0) > now
        ? (stats.retrying += 1)
        : (stats.queued += 1);
    else if (candidate.status === 'reviewing') stats.reviewing += 1;
    else if (candidate.status === 'needs-connector') stats.needsConnector += 1;
    else if (candidate.status === 'blocked') stats.blocked += 1;
    else if (candidate.status === 'ready') stats.ready += 1;
    else if (candidate.status === 'integrated') {
      stats.integrated += 1;
      stats.points += Number(candidate.points) || 0;
      stats.companies += Number(candidate.companies) || 0;
    }
  }
  team.stats = stats;
  if (team.status !== 'working')
    team.status =
      stats.queued || stats.reviewing
        ? 'waiting'
        : stats.retrying
          ? 'retrying'
          : 'idle';
  return stats;
}

function appendLog(state, level, message, at) {
  state.log.push({
    at: nowIso(at),
    level,
    message: String(message).slice(0, 400),
  });
  state.log = state.log.slice(-100);
}

/**
 * Assign all discovered MCP servers and inventory sources to their country
 * team. This is the only function that adds a candidate; the admin never calls
 * it. Duplicate IDs are ignored, and a candidate is never marked integrated.
 */
export function assignIntegrationCandidates({
  file,
  mcpServers = null,
  sourceEntries = null,
  datasets = null,
  countries = null,
  now = Date.now(),
} = {}) {
  const path = integrationPath(file);
  const state = ensureTeams(readIntegrationState(path), countries);
  const mcp = Array.isArray(mcpServers)
    ? mcpServers
    : readMcpState().servers || [];
  const inventory = Array.isArray(sourceEntries)
    ? sourceEntries
    : (buildSourceInventory().entries || []).filter(
        (entry) => entry.family !== 'mcp',
      );
  let countryByIso3 = new Map();
  try {
    countryByIso3 = new Map(
      buildCountryUnits()
        .filter((unit) => unit.iso3)
        .map((unit) => [String(unit.iso3).toUpperCase(), unit.country]),
    );
  } catch {
    countryByIso3 = new Map();
  }
  const countryById = new Map();
  for (const server of mcp)
    countryById.set(`mcp:${server.id}`, mcpCountry(server));
  for (const entry of inventory)
    countryById.set(`source:${entry.id}`, sourceCountry(entry));

  // A candidate parked by an infrastructure error (not by the dataset itself)
  // goes back to the queue once that error is fixed, instead of staying parked
  // forever.
  for (const team of Object.values(state.teams)) {
    for (const candidate of team.candidates || []) {
      if (
        candidate.status === 'needs-connector' &&
        /A fetch implementation is required/.test(candidate.reason || '')
      ) {
        candidate.status = 'queued';
        candidate.reason = null;
      }
    }
  }

  // Repair candidates assigned by an earlier, weaker country heuristic. A
  // candidate is moved to the team its metadata now names; no candidate is
  // dropped and no review status is reset.
  let moved = 0;
  let skipped = 0;
  const byId = new Map();
  for (const team of Object.values(state.teams)) {
    for (const candidate of team.candidates || []) byId.set(candidate.id, candidate);
  }
  for (const [id, wanted] of countryById) {
    const candidate = byId.get(id);
    if (!candidate || candidate.country === wanted) continue;
    for (const team of Object.values(state.teams)) {
      const index = (team.candidates || []).findIndex(
        (entry) => entry.id === candidate.id,
      );
      if (index >= 0) team.candidates.splice(index, 1);
    }
    candidate.country = wanted;
    const target = ensureTeam(state, wanted);
    if ((target.candidates || []).length < MAX_CANDIDATES_PER_TEAM) {
      target.candidates.push(candidate);
      moved += 1;
    } else {
      skipped += 1;
    }
  }

  const existing = new Set();
  for (const team of Object.values(state.teams)) {
    for (const candidate of team.candidates || []) existing.add(candidate.id);
  }
  let added = 0;
  let skippedCount = 0;
  let mcpAdded = 0;
  let sourceAdded = 0;

  const add = (candidate) => {
    if (!candidate?.id || existing.has(candidate.id)) return;
    const team = ensureTeam(state, candidate.country);
    if ((team.candidates || []).length >= MAX_CANDIDATES_PER_TEAM) {
      skippedCount += 1;
      return;
    }
    team.candidates.push(candidate);
    team.assigned = (team.assigned || 0) + 1;
    existing.add(candidate.id);
    added += 1;
    if (candidate.kind === 'mcp') mcpAdded += 1;
    else sourceAdded += 1;
  };

  for (const server of mcp) add(mcpCandidate(server, now));
  for (const entry of inventory) add(sourceCandidate(entry, now));
  for (const candidate of datasetCandidates({
    countryByIso3,
    at: now,
    datasets,
  }))
    add(candidate);
  for (const team of Object.values(state.teams)) refreshTeamStats(team);

  skipped += skippedCount;
  const changed = added > 0 || moved > 0 || !state.lastSyncAt;
  state.assigned = (state.assigned || 0) + added;
  state.skipped = (state.skipped || 0) + skipped;
  state.sources.mcp = (state.sources.mcp || 0) + mcpAdded;
  state.sources.inventory = (state.sources.inventory || 0) + sourceAdded;
  state.lastSyncAt = nowIso(now);
  if (changed) publishState(path, state);
  return {
    state,
    added,
    moved,
    skipped,
    mcpAdded,
    sourceAdded,
    teams: Object.keys(state.teams).length,
  };
}

const DISCOVERY_INTERVAL_MS = 6 * 60 * 60 * 1000;

/**
 * A team that emptied its queue searches its own country's portal for more
 * resources. Bounded to a few teams per cycle and rotated through terms, so the
 * army keeps finding data on its own without hammering the portals.
 */
async function discoverForTeams(state, { now, fetchImpl, limit = 3 } = {}) {
  const existing = new Set();
  for (const team of Object.values(state.teams)) {
    for (const candidate of team.candidates || []) existing.add(candidate.id);
  }
  const teams = Object.values(state.teams)
    .filter((team) => team.scope === 'country')
    .filter((team) => {
      refreshTeamStats(team);
      // A team with a thousand MCP servers and no data resource must still go
      // and look for data on its own portal; a busy team searches on its own
      // slower schedule instead of never.
      const next = Date.parse(
        team.discoveryNextAt || team.discoveryAt || '',
      );
      return !Number.isFinite(next) || next <= now;
    })
    .sort(
      (left, right) =>
        (Date.parse(left.discoveryAt || '') || 0) -
          (Date.parse(right.discoveryAt || '') || 0) ||
        left.country.localeCompare(right.country),
    )
    .slice(0, Math.max(1, Math.min(Number(limit) || 3, 8)));
  let added = 0;
  const notes = [];
  // Portals are independent: probing eight countries in parallel keeps one
  // dead portal from holding the whole discovery pass.
  await Promise.all(
    teams.map(async (team) => {
      const termIndex = Number(team.discoveryRuns) || 0;
      team.discoveryAt = nowIso(now);
      team.discoveryRuns = termIndex + 1;
      try {
        const found = await discoverCountryDatasets({
          country: team.country,
          termIndex,
          fetchImpl: fetchImpl || globalThis.fetch,
          now,
        });
        team.discoveryTerm = found.term;
        team.discoveryError = found.errors?.length
          ? found.errors.join(' · ').slice(0, 200)
          : null;
        for (const candidate of found.candidates) {
          if (existing.has(candidate.id)) continue;
          if ((team.candidates || []).length >= MAX_CANDIDATES_PER_TEAM) break;
          team.candidates.push(candidate);
          team.assigned = (team.assigned || 0) + 1;
          existing.add(candidate.id);
          added += 1;
        }
        if (found.candidates.length)
          notes.push(`${team.country}: ${found.candidates.length} « ${found.term} »`);
      } catch (error) {
        team.discoveryError = String(error?.message || error).slice(0, 200);
      }
      // A portal that failed is retried in 15 minutes, not in six hours.
      team.discoveryNextAt = nowIso(
        now +
          (team.discoveryError ? 15 * 60 * 1000 : DISCOVERY_INTERVAL_MS),
      );
      refreshTeamStats(team);
    }),
  );
  if (teams.length) {
    state.sources = state.sources || { mcp: 0, inventory: 0 };
    state.sources.portal = (state.sources.portal || 0) + added;
    appendLog(
      state,
      'info',
      `Recherche des portails pays : ${
        notes.length ? notes.join(' · ') : 'aucun nouveau jeu de données'
      }`,
      now,
    );
  }
  return { teams: teams.length, added };
}

function selectDueTeams(state, { limit, now }) {
  return Object.values(state.teams)
    .filter((team) => {
      const stats = refreshTeamStats(team, { now });
      return (
        (stats.queued > 0 || stats.reviewing > 0) &&
        (team.nextRunAt || 0) <= now
      );
    })
    .sort(
      (left, right) =>
        (left.nextRunAt || 0) - (right.nextRunAt || 0) ||
        (right.stats.queued || 0) - (left.stats.queued || 0) ||
        left.country.localeCompare(right.country),
    )
    .slice(0, Math.max(1, Math.min(Number(limit) || DEFAULT_TEAMS_PER_CYCLE, 30)));
}

/**
 * Review then build: the team reads the candidate's licence, then hands it to
 * the generic country connector, which downloads the resource and writes the
 * points it can prove. A candidate that cannot be read without a bespoke
 * connector is parked as `needs-connector` with the reason write-down.
 */
let businessStore = null;
function store() {
  businessStore ??= openBusinessStore();
  return businessStore;
}

/** MCP rows are already companies: place them by city, then write them. */
async function writeMcpCompanies(companies) {
  const located = [];
  for (const company of companies)
    located.push(await locateCompany(company));
  const written = store().upsertMany(located);
  return {
    written,
    located: located.filter(
      (company) =>
        Number.isFinite(company.lat) && Number.isFinite(company.lon),
    ).length,
  };
}

async function integrateCandidate(
  candidate,
  now,
  { fetchImpl, datasetTotal = null, signal = null } = {},
) {
  candidate.lastActionAt = nowIso(now);
  if (candidate.status === 'queued') {
    candidate.status = 'reviewing';
    candidate.reason =
      'Revue de licence, de sécurité et du mode d’intégration par l’équipe pays.';
  }
  if (candidate.status !== 'reviewing') return false;
  // An MCP server is not a dataset: it is called, and its answer is kept.
  if (candidate.kind === 'mcp') {
    const loadId = `mcp:${candidate.id}`;
    // The token the owner stored for this host, read from the encrypted vault.
    // The value is used to build the header below and is never written into the
    // candidate, the state file or the log.
    const auth = mcpTokenFor(candidate.endpoint);
    store().startLoad({
      id: loadId,
      source: 'mcp',
      label: `MCP · ${candidate.title || candidate.name || candidate.id}`.slice(
        0,
        120,
      ),
      scope: candidate.country || 'GLOBAL',
      unit: 'lignes',
    });
    const result = await integrateMcpCandidate(candidate, {
      fetchImpl: fetchImpl || globalThis.fetch,
      signal,
      auth,
    });
    if (result.ok) {
      const written = await writeMcpCompanies(result.companies);
      store().addLoad(loadId, {
        extracted: result.companies.length,
        written: written.written,
        // The server announced no total: leave it unknown rather than
        // presenting the rows we happened to get as a complete register.
        unit: 'lignes',
        status: 'done',
      });
      candidate.status = 'integrated';
      candidate.companies = written.written;
      candidate.points = written.located;
      candidate.tools = result.tools;
      candidate.tool = result.tool;
      candidate.reason = `${written.written} entreprise(s) intégrée(s) via « ${
        result.tool
      } » (${result.tools} outil(s) exposés, ${written.located} localisée(s)).`;
      candidate.integratedAt = nowIso(now);
      candidate.authProvided = Boolean(auth);
      if (auth) candidate.tokenProvider = auth.provider;
      candidate.tokenRejected = false;
      return true;
    }
    store().failLoad(
      loadId,
      String(result.reason || 'MCP injoignable').slice(0, 200),
    );
    candidate.verdict = result.verdict || null;
    if (result.verdict === 'token') {
      // The server told us what it wants; the token agent turns that into a
      // dated request instead of leaving the reason as prose.
      candidate.auth = result.auth || candidate.auth || null;
      candidate.tokenRejected = Boolean(auth);
    }
    if (result.transient) {
      // Half of the catalogue is behind a deadline or a dead socket, not a
      // missing connector. Parking those forever is what froze 880 of 2152
      // candidates: the queue must get them back, on a growing pause.
      const tries = (Number(candidate.retries) || 0) + 1;
      candidate.status = 'queued';
      candidate.retries = tries;
      candidate.retryAt = now + RETRY_MS * Math.min(tries, 8);
      candidate.reason = `${String(result.reason).slice(0, 200)} — nouvel essai ${tries} dans ${Math.round(
        (candidate.retryAt - now) / 60_000,
      )} min, pas d’abandon.`;
      return true;
    }
    candidate.status = 'needs-connector';
    candidate.tools = result.tools || null;
    candidate.reason = `${result.reason} — connecteur dédié requis.`;
    return true;
  }
  // Country datasets are counted in datasets, not rows: the bar reads
  // "4 / 9 jeux intégrés" for the country's team.
  const loadId = `dataset:${candidate.country || 'GLOBAL'}`;
  store().startLoad({
    id: loadId,
    source: 'dataset',
    label: `Jeux de données · ${candidate.country || 'GLOBAL'}`,
    scope: candidate.country || 'GLOBAL',
    unit: 'jeux',
    pageSize: 1,
    total: datasetTotal,
  });
  const result = await integrateCountryDataset(
    fetchImpl ? { candidate, now, fetchImpl } : { candidate, now },
  );
  if (result.ok) {
    store().addLoad(loadId, {
      extracted: 1,
      written: 1,
      pageSize: 1,
      unit: 'jeux',
      total: datasetTotal,
      status: 'idle',
    });
    candidate.status = 'integrated';
    // A register gives rows, not points: saying "0 point(s) intégré(s)" would
    // read like a failure for the one source that had something to give.
    candidate.reason = result.registry
      ? `${result.rows} ligne(s) de registre · ${result.located || 0} localisée(s) en ${
          result.points
        } point(s) de couche${
          result.unplaced ? ` · ${result.unplaced} sans position connue` : ''
        }${
          result.templated ? ' (page d’exemple d’un endpoint de recherche, pas le fichier complet)' : ''
        }${result.mcp ? ` · via MCP ${result.tool} « ${result.query} »` : ''} · champs détectés : ${result.fields.join(', ') || 'aucun'}`
      : `${result.points} point(s) intégré(s) · champs détectés : ${result.fields.join(', ') || 'aucun'}`;
    candidate.integratedAt = nowIso(now);
    candidate.points = result.points;
    candidate.rows = result.rows || 0;
    candidate.dataset = result.dataset;
    return true;
  }
  store().failLoad(
    loadId,
    String(result.reason || 'jeu de données illisible').slice(0, 200),
  );
  candidate.status = 'needs-connector';
  candidate.reason = `${result.reason} — connecteur dédié requis.`;
  return true;
}

/**
 * One bounded integration pass. Teams are selected by due date; each team
 * advances a few candidates from queued -> reviewing -> needs-connector. The
 * cycle never installs or approves anything.
 */
export async function runIntegrationCycle(options = {}) {
  const path = integrationPath(options.file);
  // One cycle at a time, across module graphs and processes. The lock is held
  // for the whole cycle, because the cycle keeps the state in memory for
  // minutes: a second cycle writing its own copy in parallel is precisely how
  // one of the two loses the other's work.
  const cycleLock = acquireFileLock(`${path}.cycle`, { staleMs: 150_000 });
  if (!cycleLock)
    return {
      skipped: 'busy',
      state: readIntegrationState(path),
      results: [],
      selected: 0,
      requeued: { hosts: [], applied: 0 },
    };
  // The lock is held for minutes: it beats, so "old lock" keeps meaning "dead
  // owner" and not "slow cycle". A killed cycle is stolen after ~2,5 min.
  const stopHeartbeat = cycleLock.heartbeat?.(15_000);
  try {
    return await runIntegrationCycleLocked(options);
  } finally {
    stopHeartbeat?.();
    cycleLock.release();
  }
}

async function runIntegrationCycleLocked({
  file,
  now = Date.now(),
  limitTeams = Number(process.env.GEV_INTEGRATION_COUNTRIES) ||
    DEFAULT_TEAMS_PER_CYCLE,
  limitCandidates = DEFAULT_CANDIDATES_PER_CYCLE,
  intervalMs = Number(process.env.GEV_INTEGRATION_INTERVAL_MS) ||
    INTEGRATION_ARMY_INTERVAL_MS,
  mcpServers = null,
  sourceEntries = null,
  datasets = null,
  countries = null,
  fetchImpl = null,
  signal = null,
  queueFile = null,
} = {}) {
  const startedAt = Date.now();
  const path = integrationPath(file);
  const sync = assignIntegrationCandidates({
    file: path,
    mcpServers,
    sourceEntries,
    datasets,
    countries,
    now,
  });
  const state = sync.state;
  // A token handed in while we were reading the state is applied before we
  // choose what to review, rather than waiting for the next cycle.
  const requeued = consumeMcpRequeues(state, { queueFile, now });
  const discovery = await discoverForTeams(state, {
    now,
    fetchImpl,
    limit: Number(process.env.GEV_INTEGRATION_DISCOVERY) || 8,
  });
  const selected = selectDueTeams(state, { limit: limitTeams, now });
  const results = [];
  for (const team of selected) {
    team.status = 'working';
    team.runs = (team.runs || 0) + 1;
    let processed = 0;
    const wanted = Math.max(
      1,
      Math.min(Number(limitCandidates) || DEFAULT_CANDIDATES_PER_CYCLE, 12),
    );
    // Datasets first: a resource the macro-world agent already located can be
    // read today, while a register homepage always needs a bespoke connector.
    const queue = (team.candidates || [])
      .filter(
        (candidate) =>
          candidate.status === 'reviewing' ||
          (candidate.status === 'queued' &&
            (Number(candidate.retryAt) || 0) <= now),
      )
      .sort(
        (left, right) =>
          (left.kind === 'dataset' ? 0 : 1) -
            (right.kind === 'dataset' ? 0 : 1) ||
          String(left.addedAt || '').localeCompare(String(right.addedAt || '')),
      );
    for (const candidate of queue) {
      if (processed >= wanted) break;
      if (
        await integrateCandidate(candidate, now, {
          fetchImpl,
          signal,
          datasetTotal: (team.candidates || []).filter(
            (entry) => entry.kind === 'dataset',
          ).length,
        })
      ) {
        processed += 1;
        team.reviewed = (team.reviewed || 0) + 1;
      }
    }
    refreshTeamStats(team);
    team.lastRunAt = nowIso(now);
    team.nextRunAt = now + Math.max(60_000, Number(intervalMs) || RETRY_MS);
    results.push({
      country: team.country,
      name: team.name,
      processed,
      queued: team.stats.queued,
      reviewing: team.stats.reviewing,
      needsConnector: team.stats.needsConnector,
    });
  }
  state.runs = (state.runs || 0) + 1;
  state.lastRunAt = nowIso(now);
  // Written with the cycle's own state, not by a second write afterwards: a
  // separate write can fail silently and leave "no cycle" in the file while the
  // army is working.
  state.lastCycle = {
    startedAt,
    ms: Date.now() - startedAt,
    ok: true,
    released: null,
    selected: selected.length,
    runs: state.runs,
  };
  appendLog(
    state,
    'info',
    `${selected.length} équipe(s) pays d’intégration traitée(s), ${sync.added} candidat(s) affecté(s).`,
    now,
  );
  // And again just before writing: a token that arrived during the cycle takes
  // effect now, not in ten minutes.
  const late = consumeMcpRequeues(state, { queueFile, now });
  requeued.applied += late.applied;
  requeued.hosts.push(...late.hosts);
  publishState(path, state);
  return {
    state,
    results,
    requeued,
    selected: selected.length,
    synced: sync.added,
    skipped: sync.skipped,
    teams: integrationStatus({
      file: path,
      state,
      now,
    }),
  };
}

function teamStatus(team) {
  return {
    country: team.country,
    name: team.name,
    scope: team.scope,
    focus: team.focus,
    status: team.status,
    candidates: team.candidates?.length || 0,
    assigned: team.assigned || 0,
    reviewed: team.reviewed || 0,
    queued: team.stats?.queued || 0,
    retrying: team.stats?.retrying || 0,
    reviewing: team.stats?.reviewing || 0,
    needsConnector: team.stats?.needsConnector || 0,
    blocked: team.stats?.blocked || 0,
    ready: team.stats?.ready || 0,
    integrated: team.stats?.integrated || 0,
    points: team.stats?.points || 0,
    companies: team.stats?.companies || 0,
    discoveryAt: team.discoveryAt || null,
    discoveryTerm: team.discoveryTerm || null,
    discoveryError: team.discoveryError || null,
    lastRunAt: team.lastRunAt || null,
    nextRunAt: team.nextRunAt
      ? new Date(team.nextRunAt).toISOString()
      : null,
    lastError: team.lastError || null,
  };
}

export function integrationStatus({
  file,
  state = readIntegrationState(file),
  running = integrationArmyRunning(),
  limit = 24,
  now = Date.now(),
} = {}) {
  const teams = Object.values(state.teams || {});
  for (const team of teams) refreshTeamStats(team, { now });
  const counts = {
    queued: 0,
    retrying: 0,
    reviewing: 0,
    needsConnector: 0,
    blocked: 0,
    ready: 0,
    integrated: 0,
  };
  let candidates = 0;
  for (const team of teams) {
    candidates += team.candidates?.length || 0;
    for (const key of Object.keys(counts)) counts[key] += team.stats?.[key] || 0;
  }
  return {
    available: true,
    version: INTEGRATION_ARMY_VERSION,
    running,
    inFlight: Boolean(runtime.inFlight),
    // The last cycle, as it ended: a released cycle says so instead of leaving
    // a state that showed four hours without a run while the process was up.
    lastCycle: runtime.lastCycle || state.lastCycle || null,
    teams: teams.length,
    countries: teams.filter((team) => team.scope === 'country').length,
    candidates,
    assigned: state.assigned || 0,
    skipped: state.skipped || 0,
    runs: state.runs || 0,
    lastRunAt: state.lastRunAt || null,
    lastSyncAt: state.lastSyncAt || null,
    ...counts,
    sources: state.sources || { mcp: 0, inventory: 0 },
    points: teams.reduce((total, team) => total + (team.stats?.points || 0), 0),
    companies: teams.reduce(
      (total, team) => total + (team.stats?.companies || 0),
      0,
    ),
    // One row per country for the dashboard: found, integrated, points.
    countryTable: teams
      .filter((team) => team.scope === 'country')
      .sort(
        (left, right) =>
          (right.stats?.points || 0) - (left.stats?.points || 0) ||
          (right.stats?.integrated || 0) - (left.stats?.integrated || 0) ||
          (right.candidates?.length || 0) - (left.candidates?.length || 0) ||
          left.country.localeCompare(right.country),
      )
      .slice(0, 250)
      .map((team) => ({
        country: team.country,
        name: team.name,
        candidates: team.candidates?.length || 0,
        integrated: team.stats?.integrated || 0,
        points: team.stats?.points || 0,
        companies: team.stats?.companies || 0,
        needsConnector: team.stats?.needsConnector || 0,
        queued: team.stats?.queued || 0,
        retrying: team.stats?.retrying || 0,
        due:
          Boolean(
            (team.stats?.queued || 0) + (team.stats?.reviewing || 0),
          ) && (team.nextRunAt || 0) <= now,
      })),
    roles: [...INTEGRATION_TEAM_ROLES],
    topTeams: teams
      .slice()
      .sort(
        (left, right) =>
          (right.candidates?.length || 0) - (left.candidates?.length || 0) ||
          left.country.localeCompare(right.country),
      )
      .slice(0, Math.max(1, Math.min(Number(limit) || 24, 60)))
      .map((team) => ({
        ...teamStatus(team),
        due:
          Boolean(
            (team.stats?.queued || 0) + (team.stats?.reviewing || 0),
          ) && (team.nextRunAt || 0) <= now,
      })),
    note: 'Une équipe d’intégration par pays. Elle ne recense ni entreprises ni macro : elle reçoit les candidats MCP et sources, vérifie licence et endpoint, puis prépare un connecteur. Aucun serveur n’est installé ni approuvé automatiquement.',
  };
}

function integrationTeamList(file, limit = 60) {
  const state = readIntegrationState(file);
  return integrationStatus({ file, state, limit }).topTeams;
}

/** Read one team and its candidates without exposing any secret. */
export function integrationTeam(file, country) {
  const code = String(country || '').toUpperCase();
  const state = readIntegrationState(file);
  const team = state.teams[code];
  if (!team) return null;
  refreshTeamStats(team);
  return {
    ...teamStatus(team),
    candidates: (team.candidates || []).slice(0, 200),
  };
}

export function integrationTeams(file, limit = 60) {
  return integrationTeamList(file, limit);
}

/** Where the token agent asks for a retry, without opening the army's state. */
export const MCP_REQUEUE_QUEUE = () =>
  process.env.GEV_MCP_REQUEUE_QUEUE || '.gev/agents/mcp-requeues.json';

/**
 * Drain the retry requests the token agent wrote, and apply them to `state`.
 *
 * The army is the only writer of its own state file. The agent does not open
 * it: it appends `{host, at}` to this queue, and the army drains it at the start
 * and at the end of each cycle, under a lock. That is how "no write is lost"
 * holds without a three-way merge: one file, one writer, and the second party
 * speaks through a queue it owns.
 *
 * Returns the hosts actually applied, so a caller can say what changed instead
 * of claiming the token was used.
 */
export function consumeMcpRequeues(
  state,
  { queueFile = null, now = Date.now() } = {},
) {
  const path = resolve(queueFile || MCP_REQUEUE_QUEUE());
  if (!existsSync(path)) return { hosts: [], applied: 0 };
  let entries = [];
  try {
    withFileLock(
      path,
      (current) => {
        entries = Array.isArray(current?.entries) ? current.entries : [];
        if (!entries.length) return false;
        return { entries: [], consumedAt: nowIso(now) };
      },
      { timeoutMs: 5_000 },
    );
  } catch {
    // A queue we cannot read now is a queue we read at the next cycle.
    return { hosts: [], applied: 0 };
  }
  const stamp = nowIso(now).slice(0, 16).replace('T', ' ');
  const appliedHosts = [];
  let applied = 0;
  for (const entry of entries) {
    const target = String(entry?.host || '').toLowerCase().trim();
    if (!target) continue;
    let touched = 0;
    for (const team of Object.values(state.teams || {})) {
      for (const candidate of team.candidates || []) {
        if (candidate?.kind !== 'mcp') continue;
        if (hostOf(candidate.endpoint) !== target) continue;
        if (
          candidate.status !== 'needs-connector' &&
          candidate.status !== 'blocked'
        )
          continue;
        candidate.status = 'queued';
        candidate.retryAt = 0;
        candidate.retries = 0;
        candidate.tokenRejected = false;
        candidate.lastActionAt = nowIso(now);
        candidate.reason = `jeton fourni le ${stamp} : l’équipe retente avec l’en-tête du coffre.`;
        touched += 1;
      }
      if (touched) refreshTeamStats(team, { now });
    }
    if (touched) {
      applied += touched;
      appliedHosts.push(target);
    }
  }
  return { hosts: appliedHosts, applied };
}

// Vite can load this module from more than one server graph. A shared runtime
// prevents two autonomous integration armies from running at the same time.
const RUNTIME = Symbol.for('sextant.integrationArmy.runtime');
const runtime = (globalThis[RUNTIME] ??= {
  timer: null,
  interval: null,
  inFlight: null,
  token: 0,
  cycleAt: null,
  abort: null,
  lastCycle: null,
  startedAt: null,
  intervalMs: INTEGRATION_ARMY_INTERVAL_MS,
});

export function integrationArmyRunning() {
  return Boolean(runtime.timer || runtime.interval || runtime.inFlight);
}

export function startIntegrationArmy({
  file,
  intervalMs: requestedInterval = Number(
    process.env.GEV_INTEGRATION_INTERVAL_MS,
  ) || INTEGRATION_ARMY_INTERVAL_MS,
  initialDelayMs = Number(process.env.GEV_INTEGRATION_DELAY_MS) ||
    INTEGRATION_ARMY_DELAY_MS,
  limitTeams = Number(process.env.GEV_INTEGRATION_COUNTRIES) ||
    DEFAULT_TEAMS_PER_CYCLE,
  limitCandidates = DEFAULT_CANDIDATES_PER_CYCLE,
} = {}) {
  if (process.env.STARNET_LEGACY_LOOPS !== '1')
    return integrationStatus({ file, running: false });
  if (process.env.GEV_INTEGRATION_ARMY === '0')
    return integrationStatus({ file, running: false });
  if (runtime.timer || runtime.interval || runtime.inFlight)
    return integrationStatus({ file, running: true });
  runtime.intervalMs = Math.max(
    60_000,
    Number(requestedInterval) || INTEGRATION_ARMY_INTERVAL_MS,
  );
  runtime.startedAt = new Date().toISOString();
  const run = () => {
    if (runtime.inFlight) {
      const startedAt = Number(runtime.cycleAt) || 0;
      const age = Date.now() - startedAt;
      if (age < CYCLE_MAX_MS) return;
      // The slot is given back **and** the call is aborted. Merely nulling it
      // left the old promise running: two cycles then wrote the same state, and
      // the stale `finally` cleared the slot of the cycle that had replaced it.
      runtime.abort?.abort();
      runtime.inFlight = null;
      runtime.abort = null;
      runtime.lastCycle = {
        startedAt,
        ms: age,
        ok: false,
        released: `délai de cycle dépassé (${Math.round(age / 60_000)} min)`,
      };
      noteCycle(integrationPath(file), runtime.lastCycle);
    }
    const token = (runtime.token += 1);
    const controller = new AbortController();
    const startedAt = Date.now();
    runtime.cycleAt = startedAt;
    runtime.abort = controller;
    runtime.inFlight = Promise.resolve()
      .then(() =>
        runIntegrationCycle({
          file,
          intervalMs: runtime.intervalMs,
          limitTeams,
          limitCandidates,
          signal: controller.signal,
        }),
      )
      .then((result) => {
        runtime.lastCycle = {
          startedAt,
          ms: Date.now() - startedAt,
          ok: true,
          released: null,
          selected: Number(result?.selected) || 0,
          runs: Number(result?.state?.runs) || null,
        };
        noteCycle(integrationPath(file), runtime.lastCycle);
        return result;
      })
      .catch((error) => {
        runtime.lastCycle = {
          startedAt,
          ms: Date.now() - startedAt,
          ok: false,
          released: null,
          error: String(error?.message || error).slice(0, 200),
        };
      })
      .finally(() => {
        // Only the cycle that owns the slot may clear it.
        if (runtime.token !== token) return;
        runtime.inFlight = null;
        runtime.abort = null;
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
  return integrationStatus({ file, running: true });
}

export function stopIntegrationArmy({ file } = {}) {
  if (runtime.timer) clearTimeout(runtime.timer);
  if (runtime.interval) clearInterval(runtime.interval);
  runtime.abort?.abort();
  runtime.timer = null;
  runtime.interval = null;
  runtime.abort = null;
  runtime.startedAt = null;
  runtime.inFlight = null;
  return integrationStatus({ file, running: false });
}
