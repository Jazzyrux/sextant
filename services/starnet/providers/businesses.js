import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readRequestBodyCapped } from '../../../server/providers/common/request.js';
import { readThread } from '../agents/factionThread.js';
import { countryIso2, readMacroWorldSnapshot } from '../agents/macroWorld.js';
import { readSubjects, subjectsReport } from '../agents/subjects.js';
import {
  adoptItem,
  adoptedIds,
  evaluateItem,
  factsFrom,
  readRoadmap,
  roadmapReport,
} from '../agents/roadmap.js';
import { probeRoadmap, readEvidence } from '../agents/roadmapProbe.js';
import {
  draftPrompt,
  extractDrafts,
  loadKeptModules,
  testPrompt,
} from '../agents/codeSmith.js';
import { graphifyNext } from '../agents/companyGraph.js';
import {
  countFiles,
  listDatasets,
  writeTrainingSet,
} from '../agents/trainingSet.js';
import { readModel, trainLocalModel } from '../agents/localModel.js';
import { readCoverage } from '../agents/sourceCompleteness.js';
import { createZip } from '../agents/zipWriter.js';
import {
  stewardCycle,
  stewardRunning,
  stewardStatus,
  startSteward,
  stopSteward,
} from '../agents/steward.js';
import {
  sameSiteGated,
  selfOriginGated,
} from '../../../server/providers/common/same-site.js';
import { createBusinessAgents } from '../agents/runner.js';
import { dossierPatch, researchCompany } from '../agents/dossier.js';
import {
  createConnectorSmith,
  importRecipes,
} from '../agents/connectorSmith.js';
import { ladderStatus } from '../agents/dossierLevels.js';
import { searchPublicWeb } from '../agents/enrich.js';
import { registryAvailability, searchRegistry } from '../agents/registries.js';
import {
  answerBusinessQuestion,
  registerUnlockRequest,
  sectorLegend,
} from '../agents/chat.js';
import { createIntel } from '../intel/index.js';
import { createBilling } from '../../../server/billing/index.js';
import { SECTOR_IDS, cityNear } from '../agents/sectors.js';
import {
  GLOBAL_REGISTERS,
  collectionPlan,
  registerCoverage,
  registerFor,
  unlockPath,
} from '../agents/worldRegisters.js';
import { platform } from '../platform/index.js';
import { createRegisterScout } from '../agents/registerScout.js';
import {
  countryArmyStatus,
  runCountryArmyCycle,
  startCountryArmy,
  stopCountryArmy,
} from '../agents/countryArmy.js';
import { consolidationReport } from '../agents/consolidation.js';
import {
  censusCorpsStatus,
  runCensusCycle,
  startCensusCorps,
  stopCensusCorps,
} from '../agents/censusCorps.js';
import {
  acquisitionStatus,
  readAcquisitionState,
  requeueCountry,
  startCountryAcquisitionArmy,
  stopCountryAcquisitionArmy,
} from '../agents/countryAcquisitionArmy.js';
import {
  bookCounts,
  factionsStatus,
  reviveRole,
  runFactionCycle,
  setFactionIntegrationSnapshot,
  startFactionUltron,
  stopFactionUltron,
} from '../agents/factions.js';
import { duplicateGroups } from '../agents/dedupe.js';
import { createEnrichmentSwarm } from '../agents/swarm.js';
import {
  ACCOUNT_REQUIRED,
  KEYLESS_SOURCES,
  keylessCoverage,
  nationalKeylessSources,
  probeKeylessSources,
} from '../agents/keylessSources.js';
import {
  BULK_BLOCKED,
  BULK_DIRECTORIES,
  bulkAccounts,
  bulkCoverage,
  resolveBulkDownload,
} from '../agents/bulkDirectories.js';
import { classifyCompanyName, sectorModelInfo } from '../agents/sectorModel.js';
import {
  classifySpecialists,
  intelligenceCatalog,
  specialistModelInfo,
} from '../agents/specialists.js';
import {
  runSourceScout,
  scoutCandidates,
  scoutStatus,
} from '../agents/sourceScout.js';
import {
  createMicroAgentManager,
  MICRO_AGENT_LIMITS,
} from '../agents/micro.js';
import { runVisualQueue, visualStatus } from '../agents/visualScraper.js';
import {
  buildSourceInventory,
  inventorySummary,
} from '../agents/sourceInventory.js';
import {
  censusHealth,
  censusStatus,
  runSourceCensus,
  startSourceCensus,
} from '../agents/sourceCensus.js';
import {
  mcpServers,
  mcpStatus,
  runMcpDiscovery,
  startMcpDiscovery,
  stopMcpDiscovery,
} from '../agents/mcpDiscovery.js';
import {
  integrationStatus,
  integrationTeam,
  integrationTeams,
  startIntegrationArmy,
  stopIntegrationArmy,
} from '../agents/integrationArmy.js';
import {
  mcpTokenAgentRunning,
  mcpTokenStatus,
  provideToken,
  runMcpTokenCycle,
  startMcpTokenAgent,
} from '../agents/mcpTokenAgent.js';
import {
  beginAuthorization,
  completeAuthorization,
  oauthStatus,
} from '../agents/mcpOAuth.js';
import { buildConsolidatedReport } from './consolidatedReport.js';
import { classifyIndustriesWithAi } from '../agents/aiEnrich.js';
import { aiConfig } from '../../../server/providers/ai.js';
import { importBulkSources, recordBulkFile } from '../agents/bulkSources.js';
import { mergeBook } from '../agents/merge.js';
import { buildRecipes, materializeRecipes } from '../agents/mcpRecipes.js';
import {
  ESCALATION,
  dossierFor,
  listDossiers,
} from '../agents/countryDossiers.js';
import { exploreCountry } from '../agents/countryExplorer.js';
import { downloadProduct } from '../agents/censusImporters.js';
import { importArchive } from '../agents/bulkImport.js';

/**
 * `/api/businesses/*` — the read side of the business graph and the controls
 * for the two agents.
 *
 * One plugin owns the whole route group so the browser has a single same-origin
 * surface: the map layer reads `/companies`, the chat posts `/chat`, the panel
 * reads `/status`, and `POST /agents` starts, stops or queues work. The agents
 * themselves are a lazy singleton created on first request: importing this
 * module (as the tests and the package exports do) opens no database.
 */

const MAX_BODY_BYTES = 64 * 1024;
// A connector archive travels base64 inside JSON: four thirds of the ZIP plus
// the envelope. The generic cap would refuse any archive past ~47 KiB, which
// the directory reaches after a few dozen countries.
const ARCHIVE_BODY_BYTES = 8 * 1024 * 1024;

/** One classification at a time: the model is local and CPU-bound. */
let classifying = false;

/** A live audit hits every source; ten minutes of cache keeps it polite. */
let keylessProbe = { at: 0, value: null };
async function cachedKeylessProbe() {
  if (keylessProbe.value && Date.now() - keylessProbe.at < 600_000)
    return keylessProbe.value;
  keylessProbe = { at: Date.now(), value: await probeKeylessSources() };
  return keylessProbe.value;
}

/** A resolved bulk URL is stable for hours; one hour of cache avoids re-parsing. */
const bulkResolveCache = new Map();
async function cachedBulkResolve(id) {
  const cached = bulkResolveCache.get(id);
  if (cached && Date.now() - cached.at < 3600_000) return cached.value;
  const value = await resolveBulkDownload(id);
  bulkResolveCache.set(id, { at: Date.now(), value });
  return value;
}

let singleton = null;
let scoutSingleton = null;
let swarmSingleton = null;
let microSingleton = null;
let scoutTimer = null;
let swarmTimer = null;
let sourceWatchTimer = null;
let visualTimer = null;
let censusAgent = null;

/**
 * The process-wide agents, created on first use.
 *
 * They start collecting immediately unless `GEV_BUSINESS_AGENTS=0`, because a
 * harvester that waits for a click is a harvester that never runs. On an empty
 * book they also seed the labelled demonstration rows, so the layer and the
 * chat have something to show before the first registry answers; set
 * `GEV_BUSINESS_DEMO=0` for a book with real records only.
 */
export function businessAgents() {
  if (!singleton) {
    singleton = createBusinessAgents();
    if (
      process.env.GEV_BUSINESS_DEMO !== '0' &&
      singleton.status().book.total === 0
    )
      singleton.seedDemo();
    if (process.env.GEV_BUSINESS_AGENTS !== '0') {
      singleton.start();
      startSourceWatch();
      startMcpDiscovery();
      if (process.env.GEV_INTEGRATION_ARMY !== '0') startIntegrationArmy();
      // The token agent reads the army's 401 verdicts and asks for one token
      // per host; a token that arrives requeues that host on its own.
      startMcpTokenAgent();
      if (process.env.GEV_SOURCE_CENSUS !== '0')
        censusAgent ??= startSourceCensus();
      // The country army is the factions' own infantry: it seeds and consumes
      // the `army:*` tasks. It runs beside the census acquisition army, never
      // as a legacy fallback: a faction without its unit is not an army.
      if (process.env.GEV_COUNTRY_ARMY !== '0')
        startCountryArmy({
          agents: singleton,
          sourceProbe: (country) =>
            ensureScout({ limit: 1, countries: [country] }),
        });
      if (process.env.GEV_ACQUISITION_ARMY !== '0')
        startCountryAcquisitionArmy();
      // The faction layer: one Ultron per country above those armies. It
      // supervises the acquisition units and runs the bounded roles they do
      // not own (explorer, harvest, enrichment, sources, control).
      setFactionIntegrationSnapshot(integrationStatus());
      startFactionUltron({ agents: singleton });
    }
  }
  return singleton;
}

let connectorSmithSingleton = null;

/**
 * The agent that learns a country's register. One per process, because a recipe
 * is a file: two instances would learn the same country twice and race on the
 * same write. Learning is on demand (opening a fiche of that country), never a
 * background loop — a connector is written once and then answers for months.
 */
export function connectorSmith() {
  if (!connectorSmithSingleton)
    connectorSmithSingleton = createConnectorSmith({
      root: process.env.GEV_CONNECTOR_DIR || '.gev/connectors',
      store: businessAgents().store,
      ttlMs:
        Number(process.env.GEV_CONNECTOR_TTL_MS) || 7 * 24 * 60 * 60 * 1000,
    });
  return connectorSmithSingleton;
}

let intelInstance = null;

/**
 * The intelligence layer bound to this process's book. The book is injected
 * rather than imported so `server/intel` never depends on a provider.
 */
export function businessIntel() {
  intelInstance ??= createIntel({ getBook: () => businessAgents().store });
  return intelInstance;
}

let billingInstance = null;

/**
 * Billing bound to this process: the book supplies the stock counters, the
 * intel layer supplies the declared sources.
 */
export function businessBilling() {
  billingInstance ??= createBilling({
    getStorage: () => ({
      companies: businessAgents().store.count(),
      sources: businessIntel().sources().sources.length,
    }),
  });
  return billingInstance;
}

/** Close the billing stores; used by tests and by server shutdown. */
export function closeBilling() {
  billingInstance?.close();
  billingInstance = null;
}

/** Close the singleton; used by tests and by server shutdown. */
export function closeBusinessAgents() {
  stopCountryArmy();
  stopCensusCorps();
  stopCountryAcquisitionArmy();
  stopFactionUltron();
  stopIntegrationArmy();
  microSingleton?.close();
  microSingleton = null;
  stopMcpDiscovery();
  if (sourceWatchTimer) clearInterval(sourceWatchTimer);
  sourceWatchTimer = null;
  if (visualTimer) clearInterval(visualTimer);
  visualTimer = null;
  censusAgent?.stop?.();
  censusAgent = null;
  singleton?.close();
  singleton = null;
}

function sendJson(res, status, body) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(body));
}

function sendHtml(res, status, title, message) {
  const escape = (text) =>
    String(text).replace(
      /[&<>"]/g,
      (character) =>
        ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[character],
    );
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(
    `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${escape(title)}</title></head>` +
      `<body style="font:14px/1.5 system-ui;background:#04090e;color:#cfe3ee;padding:40px;max-width:640px">` +
      `<h1 style="font-size:18px;margin:0 0 12px">${escape(title)}</h1>` +
      `<p style="margin:0">${escape(message)}</p></body></html>`,
  );
}

function parseBbox(value) {
  if (!value) return null;
  const parts = String(value)
    .split(',')
    .map((entry) => Number(entry));
  if (parts.length !== 4 || parts.some((entry) => !Number.isFinite(entry)))
    return null;
  const [west, south, east, north] = parts;
  if (west >= east || south >= north) return null;
  return { west, south, east, north };
}

function parsePoint(value) {
  if (!value || typeof value !== 'object') return null;
  const lat = Number(value.lat);
  const lon = Number(value.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat, lon };
}

/**
 * The registers' memory of this process: a scout that walks the world directory
 * and the swarm that widens agent 2. Both are lazy, like the agents, so importing
 * this module opens neither a database nor a socket.
 */
export function registerScout() {
  if (!scoutSingleton)
    scoutSingleton = createRegisterScout({
      store: businessAgents().store,
      timeoutMs: Number(process.env.GEV_REGISTER_PROBE_MS) || 8000,
    });
  return scoutSingleton;
}

/**
 * Start the scout's walk on first use and keep it going: one pass immediately,
 * then a bounded pass every ninety seconds. A country costs one HEAD request at
 * most, so the walk is cheap enough to run beside the harvest.
 */
export function ensureScout({ limit = 3, countries = null } = {}) {
  if (process.env.STARNET_LEGACY_LOOPS !== '1') return registerScout();
  if (process.env.GEV_REGISTER_SCOUT === '0') return registerScout();
  const scout = registerScout();
  void scout.cycle({ limit, countries });
  if (!scoutTimer) {
    scoutTimer = setInterval(() => {
      void scout.cycle({ limit: 3 });
    }, 90_000);
    scoutTimer.unref?.();
  }
  return scout;
}

export function enrichmentSwarm() {
  if (!swarmSingleton) {
    const agents = businessAgents();
    swarmSingleton = createEnrichmentSwarm({
      store: agents.store,
      lanes: Number(process.env.GEV_SWARM_LANES) || 6,
    });
    // Starting the swarm pauses the sequential enricher: one queue, one owner.
    const start = swarmSingleton.start;
    const stop = swarmSingleton.stop;
    swarmSingleton.start = () => {
      if (process.env.STARNET_LEGACY_LOOPS !== '1')
        return swarmSingleton.status();
      agents.pauseEnrichment?.(true);
      const state = start();
      if (!swarmTimer) {
        swarmTimer = setInterval(() => {
          void swarmSingleton.cycle();
        }, 25_000);
        swarmTimer.unref?.();
      }
      return state;
    };
    swarmSingleton.stop = () => {
      if (swarmTimer) clearInterval(swarmTimer);
      swarmTimer = null;
      agents.pauseEnrichment?.(false);
      return stop();
    };
  }
  return swarmSingleton;
}

/**
 * Level 1 is the platform census: the process-wide harvester, enricher,
 * register scout and source watch. It is the only layer allowed to write the
 * mother book.
 */
export function platformAgentStatus() {
  const agents = businessAgents();
  const core = agents.status();
  return {
    tier: 'platform',
    scope: 'all',
    running: core.running,
    startedAt: core.startedAt,
    // The book plus its country split. The panel's country grid and the
    // "fiches avec un pays" sentence read this instead of waiting for
    // /registers, whose country plan takes seconds; one GROUP BY on 140 k rows
    // is milliseconds.
    book: { ...(core.book || {}), byCountry: bookByCountry(agents.store) },
    queue: core.queue,
    // Rows read against the total each source announces, per register × country.
    loads: core.loads || [],
    // The harvest queue is often asleep by design (weekly re-reads, source
    // backoffs); the panel needs the due count and the next wake-up to say so.
    queueDue: core.queueDue || 0,
    nextTaskAt: core.nextTaskAt || null,
    // The archives on disk: the panel imports them from the browser.
    bulkSources: core.bulkSources || [],
    // Which model the agents run on, and whether it is in the cloud.
    ai: (() => {
      const config = aiConfig();
      const display =
        config.providerId === 'none'
          ? 'DeepSeek 4.1 Flash'
          : config.providerId === 'orcarouter'
            ? 'DeepSeek 4.1 Flash · OrcaRouter'
            : `${config.label} · ${config.model}`;
      return {
        providerId: config.providerId,
        label: config.label,
        model: config.model,
        display,
        cloud: config.provider === 'remote' || config.providerId === 'none',
        ready: config.configured,
        free: config.free,
        missing: config.missing || [],
        // Why a key that is present still does not enable the model (retired
        // route), shown in the chip's tooltip.
        note: config.note || null,
      };
    })(),
    agents: core.agents,
    registries: core.registries,
    sourceWatch: scoutStatus(),
    visual: visualStatus(),
    sourceCensus: censusStatus(),
    mcp: mcpStatus(),
    integration: integrationStatus(),
    sources: inventorySummary({ health: censusHealth() }),
    registerScout: registerScout().status(),
    // Which registers the agents have actually learned to read, and the depth
    // ladder a fiche can reach: level 0 identity, 1 notices, 2 footprint.
    connectors: connectorSmith().status(),
    levels: ladderStatus(),
    swarm: enrichmentSwarm().status(),
    army: countryArmyStatus({ store: agents.store }),
    census: censusCorpsStatus(),
    acquisition: acquisitionStatus(),
    demo: core.demo,
    logs: core.logs,
    note: 'Niveau 1 : recensement global. Seul ce niveau écrit la base mère.',
  };
}

/** Explicit owner start; unlike the lazy singleton it ignores the dev flag. */
export function startPlatformAgents() {
  if (process.env.STARNET_LEGACY_LOOPS !== '1') return platformAgentStatus();
  const agents = businessAgents();
  agents.start();
  startSourceWatch();
  startMcpDiscovery();
  startIntegrationArmy();
  startMcpTokenAgent();
  censusAgent ??=
    process.env.GEV_SOURCE_CENSUS === '0' ? null : startSourceCensus();
  ensureScout({ limit: 3 });
  if (process.env.GEV_ACQUISITION_ARMY === '0') {
    startCountryArmy({
      agents,
      sourceProbe: (country) => ensureScout({ limit: 1, countries: [country] }),
    });
  } else {
    startCountryAcquisitionArmy();
  }
  return platformAgentStatus();
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', '::1', 'localhost']);

/**
 * The owner on their own machine.
 *
 * `GEV_OWNER_ACCESS=1` is how a hosted deployment declares its owner. On the
 * owner's machine the browser talks to loopback directly, so a request whose
 * socket *and* Host are loopback is the owner without any flag — which is what
 * a self-hosted instance is. Behind a tunnel the socket is loopback too but
 * Host is the public domain, so a visitor never inherits this.
 */
function localOwner(req) {
  const address = String(req?.socket?.remoteAddress || '');
  if (!/^(127.0.0.1|::1|::ffff:127.0.0.1)$/.test(address)) return false;
  const host = String(req?.headers?.host || '')
    .replace(/:\d+$/, '')
    .replace(/^\[|\]$/g, '')
    .toLowerCase();
  return host === '' || LOOPBACK_HOSTS.has(host);
}

function currentAccount(req = null, billing = businessBilling()) {
  const status = billing.status();
  return {
    id: status.account?.id || 'default',
    plan: status.plan?.id || 'demo',
    owner: Boolean(status.owner) || localOwner(req),
  };
}

/**
 * Level 2 singleton. The plan is read at call time so a plan change is felt
 * without restarting the process; the store itself is account-scoped.
 */
export function microAgents() {
  if (!microSingleton) {
    const billing = businessBilling();
    // A read-only facade: level 2 can search the mother book, never update it.
    const book = businessAgents().store;
    microSingleton = createMicroAgentManager({
      globalStore: Object.freeze({
        search: (options) => book.search(options),
      }),
      planId: () => billing.status().plan?.id || 'demo',
      file: process.env.GEV_MICRO_DB,
    });
    if (process.env.STARNET_LEGACY_LOOPS === '1') microSingleton.start();
  }
  return microSingleton;
}

export function accountAgentStatus(req = null) {
  const account = currentAccount(req);
  const manager = microAgents();
  const status = manager.status(account.id);
  return {
    ...status,
    owner: account.owner,
    plan: account.plan,
    limits: {
      ...status.limits,
      agents: Object.hasOwn(MICRO_AGENT_LIMITS, account.plan)
        ? MICRO_AGENT_LIMITS[account.plan]
        : MICRO_AGENT_LIMITS.demo,
    },
    platform: account.owner ? platformAgentStatus() : null,
    note: account.owner
      ? 'Niveau 1 (propriétaire) + niveau 2 (votre compte).'
      : 'Niveau 2 : votre espace micro, en lecture seule sur la base mère.',
  };
}

/** Read a body once, with the same limit as the other business POSTs. */
async function jsonBody(req, maxBytes = MAX_BODY_BYTES) {
  return JSON.parse(
    (await readRequestBodyCapped(req, maxBytes)).toString() || '{}',
  );
}

/**
 * Keep the in-app source watch alive beside the census. It is metadata-only:
 * it records candidates and never promotes one without a licence check.
 */
export function startSourceWatch({
  intervalMs = 6 * 3_600_000,
  visualIntervalMs = 15 * 60_000,
} = {}) {
  if (process.env.STARNET_LEGACY_LOOPS !== '1')
    return { ...scoutStatus(), visual: visualStatus() };
  if (!sourceWatchTimer) {
    sourceWatchTimer = setInterval(() => {
      void runSourceScout({ probe: true, probeLimit: 10 }).catch(() => {});
    }, intervalMs);
    sourceWatchTimer.unref?.();
  }
  if (!visualTimer) {
    visualTimer = setInterval(() => {
      void runVisualQueue({ limit: 3 }).catch(() => {});
    }, visualIntervalMs);
    visualTimer.unref?.();
  }
  return { ...scoutStatus(), visual: visualStatus() };
}

/** Country counts for the whole book, not the six the chat reports. */
export function bookByCountry(store) {
  const rows = store.query(
    "SELECT country, COUNT(*) AS total FROM companies WHERE country IS NOT NULL AND country <> '' GROUP BY country",
  );
  return Object.fromEntries(rows.map((row) => [row.country, row.total]));
}

/** Everything the coverage layer and the registers panel need, computed once. */
export function registerSummary() {
  const agents = businessAgents();
  const byCountry = bookByCountry(agents.store);
  const coverage = registerCoverage(byCountry);
  // Each country says which keyless source can answer for it without a signup,
  // so the coverage layer never has to guess from the access label alone.
  coverage.countries = coverage.countries.map((entry) => ({
    ...entry,
    keyless: nationalKeylessSources(entry.country).map((source) => source.id),
  }));
  coverage.keyless = keylessCoverage();
  coverage.bulk = bulkCoverage();
  return {
    coverage,
    global: GLOBAL_REGISTERS,
    plan: collectionPlan({ bookByCountry: byCountry }),
    book: { byCountry },
    probes: agents.store.registerProbes?.() || [],
    scout: registerScout().status(),
    swarm: enrichmentSwarm().status(),
  };
}

/**
 * The faction layer's read model: the same files the armies write, joined with
 * the book. `factionsStatus` refuses to estimate a coverage, so this route
 * reports roles answered, never a promised percentage of a country.
 */
/**
 * What the night shift reads and the one way it acts. The team gets the same
 * facts the panel gets (learned recipes, faction state) and can only wake a
 * country's own faction — never write a fiche itself.
 */
/**
 * Ask the model for a patch — and only a patch.
 *
 * The prompt is built by the agent layer from the item's own sentence; the HTTP
 * stays in the provider layer; nothing is written here. `applyDrafts` decides,
 * after importing the module and running its test, whether the repository keeps
 * the draft at all.
 */
/** One call to the configured model; a transport failure says so. */
async function askModel(config, { system, user, maxTokens }) {
  let response;
  try {
    response = await fetch(`${config.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(config.key ? { Authorization: `Bearer ${config.key}` } : {}),
      },
      body: JSON.stringify({
        model: config.model,
        temperature: 0.1,
        max_tokens: maxTokens,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      }),
      signal: AbortSignal.timeout(
        Number(process.env.GEV_AI_TIMEOUT_MS) || 420_000,
      ),
    });
  } catch (error) {
    return {
      ok: false,
      transport: true,
      reason: `modèle injoignable : ${String(error?.message || error).slice(0, 140)}`,
    };
  }
  if (!response.ok)
    return {
      ok: false,
      transport: true,
      reason: `fournisseur HTTP ${response.status}`,
    };
  const body = await response.json().catch(() => ({}));
  const choice = body?.choices?.[0];
  return {
    ok: true,
    content: choice?.message?.content || '',
    finish: choice?.finish_reason || null,
    tokens: Number(body?.usage?.completion_tokens) || null,
  };
}

async function draftCode(task, { feedback = null } = {}) {
  const config = aiConfig();
  if (!config.configured)
    return {
      ok: false,
      transport: true,
      reason: `aucun modèle : renseigne ${(config.missing || []).join(' ou ')} dans .env puis redémarre le serveur`,
    };
  // Two answers, not one: a module *and* its test in a single reply was cut at
  // the token ceiling every time, and the missing closing fence looked like a
  // model that refused to write anything.
  const budget = Number(process.env.GEV_CODER_MAX_TOKENS) || 16_000;
  const prompt = draftPrompt(task, { part: 'module' });
  // A first draft that failed the gate is not thrown away silently: the real
  // failure is handed back once, because most failures here are a detail the
  // model can fix when it is told which one.
  const retryNote = feedback
    ? `\n\nTon brouillon précédent a été refusé par le garde-fou : ${feedback}\nRéécris le module en corrigeant exactement cela.`
    : '';
  const first = await askModel(config, {
    system: prompt.system,
    user: prompt.user + retryNote,
    maxTokens: budget,
  });
  if (!first.ok) return first;
  const [moduleDraft] = extractDrafts(first.content).filter(
    (file) => !/\.test\.m?js$/.test(file.file),
  );
  if (!moduleDraft)
    return {
      ok: false,
      transport: first.finish === 'length',
      reason:
        first.finish === 'length'
          ? `réponse tronquée à ${first.tokens || '?'} tokens : le module ne tient pas dans une réponse`
          : 'le modèle n’a proposé aucun module balisé',
    };
  const spec = testPrompt(task, moduleDraft);
  const second = await askModel(config, {
    system: spec.system,
    user: spec.user + retryNote,
    maxTokens: Math.min(budget, 8_000),
  });
  if (!second.ok) return second;
  const [testDraft] = extractDrafts(second.content).filter((file) =>
    /\.test\.m?js$/.test(file.file),
  );
  if (!testDraft)
    return {
      ok: false,
      transport: second.finish === 'length',
      reason:
        second.finish === 'length'
          ? `test tronqué à ${second.tokens || '?'} tokens : le module existe mais sa preuve ne tient pas`
          : 'le modèle n’a proposé aucun test balisé',
    };
  return { ok: true, files: [moduleDraft, testDraft], model: config.model };
}

function stewardContext() {
  return {
    connectors: connectorSmith().status(),
    factions: factionStatusPayload(),
    // The book and the census queue: the dataset's freshness is measured from
    // the traces, and a blocked census is a role a repair can start from.
    store: businessAgents().store,
    acquisition: readAcquisitionState(),
    wake: async (country) => {
      await runFactionCycle({
        agents: businessAgents(),
        only: country,
        limitFactions: 1,
      });
    },
    // The only way the shift touches a role: put it back on its own clock and
    // clear the army's six-hour park, so the next cycle really retries it.
    revive: async (country, role) => {
      const requeued = requeueCountry(country);
      const revived = reviveRole(country, role);
      return revived.revived
        ? { ...revived, requeued: requeued.requeued === true }
        : { ...revived, reason: revived.reason || requeued.reason || null };
    },
    // The night shift can also settle a recipe it inherited without proof:
    // replay it on a second company of the same country.
    crossCheck: (country) => connectorSmith().crossCheck(country),
    // What is left to build, with the status the road map has just measured:
    // the programmer drafts only for an item that is neither delivered nor
    // blocked by a licence or a human decision.
    codeItems: (() => {
      const { phases } = readRoadmap();
      const report = roadmapReport(phases, roadmapFacts());
      const status = new Map(
        report.phases.flatMap((phase) =>
          phase.items.map((item) => [item.id, item.status]),
        ),
      );
      return phases
        .flatMap((phase) => phase.items)
        .map((item) => ({
          ...item,
          status: status.get(item.id) || 'unmeasured',
        }));
    })(),
    // The brain is not emulated: without a key this answers why, and the pass
    // records it instead of writing a stub that would look like progress.
    codeModel: aiConfig().configured,
    draft: (task, options) => draftCode(task, options),
    // Graphify one company per pass. The graph is built from what the book and
    // the intel layer already hold, then written down with its date.
    graphify: async () =>
      graphifyNext({
        store: businessAgents().store,
        intelStore: businessIntel().store,
      }),
    // Write the fine-tuning dataset from the traces the book already holds, so
    // the corpus follows the collection instead of waiting for a manual script.
    buildTrainingSet: async () => {
      const set = writeTrainingSet({ store: businessAgents().store });
      if (!set.written) return set;
      // The dataset alone changes nothing: the model is retrained on it, and its
      // accuracy on the validation split is what gets reported.
      return { ...set, model: trainLocalModel() };
    },
  };
}

export function factionStatusPayload() {
  const agents = businessAgents();
  const integration = integrationStatus();
  setFactionIntegrationSnapshot(integration);
  return factionsStatus({
    acquisition: acquisitionStatus(),
    integration,
    book: bookCounts(agents.store),
  });
}

/**
 * The subject registry as this process can really measure it: one count per
 * country for each corpus that is wired here. `/subjects` and `/roadmap` both
 * read this function, so the two screens can never disagree on a number.
 */
function subjectRollup() {
  const factions = factionStatusPayload();
  const rows = Array.isArray(factions.factions) ? factions.factions : [];
  const businesses = {};
  for (const row of rows) businesses[row.country] = Number(row.fiches) || 0;
  const dossiers = {};
  for (const row of listDossiers())
    dossiers[row.country] = Number(row.total) || 0;
  const recipes = {};
  for (const row of connectorSmith().status().countries || [])
    if (row.steps?.length) recipes[row.country] = row.steps.length;
  const corpora = { businesses, dossiers, recipes };
  const snapshot = readMacroWorldSnapshot();
  const macro = {};
  for (const row of Array.isArray(snapshot?.countries)
    ? snapshot.countries
    : []) {
    const code = countryIso2(row?.iso3 || row?.name || '');
    if (!code) continue;
    const units = Object.values(row?.values || {}).filter((entry) =>
      Number.isFinite(entry?.value),
    ).length;
    if (units) macro[code] = units;
  }
  if (Object.keys(macro).length) corpora.macro = macro;
  const { subjects, rejected } = readSubjects();
  return {
    rows,
    rejected,
    report: subjectsReport(subjects, corpora, {
      countries: rows.map((row) => row.country),
    }),
  };
}

/**
 * The facts a road map item may be measured against: the subject registry, the
 * night shift's last inventory and its intentions. Nothing is fetched, nothing
 * is estimated — a missing fact makes an item `unmeasured` instead.
 */
function roadmapFacts() {
  const { report } = subjectRollup();
  const status = stewardStatus({ running: stewardRunning() });
  const facts = factsFrom({
    subjects: report,
    inventory: status.inventory,
    intents: status.intents,
  });
  // What can be counted on disk right now: the trained model, persisted graphs,
  // built datasets. No database, no guess — an absent directory is a count of
  // zero, not an estimate. Freshness is not recomputed here: the inventory
  // measured it once, above, from the same book.
  const model = readModel();
  facts.models = model ? 1 : 0;
  if (model && Number.isFinite(model.accuracy)) {
    facts.modelAccuracy = model.accuracy;
    if (Number.isFinite(model.baseline?.share))
      facts.modelBaseline = model.baseline.share;
  }
  if (status.inventory?.training)
    facts.trainingStale = status.inventory.training.stale ? 1 : 0;
  facts.graphs = countFiles(
    process.env.GEV_GRAPH_DIR || '.gev/graphs',
    '.json',
  );
  facts.datasets = listDatasets().length;
  return facts;
}

/**
 * File a real request for a blocked register, in the platform's own queue.
 *
 * This is where "débloquer le Portugal" stops being advice: the unlock path the
 * directory computed becomes a durable `registry` request, deduplicated by title
 * so a repeated question does not flood the queue. An open register files
 * nothing — there is nothing to ask for.
 */
export async function requestRegisterAccess(country) {
  const register = registerFor(country);
  if (!register)
    return {
      status: 404,
      error: 'Aucun registre dans l’annuaire pour ce pays.',
    };
  const unlock = unlockPath(register.country);
  if (!unlock.blocker)
    return {
      status: 409,
      alreadyOpen: true,
      register,
      detail: unlock.action,
    };
  await platform().ready();
  const title = `Accès ${register.register} — ${register.name}`;
  const existing = platform()
    .requests.list({ kind: 'registry', limit: 200 })
    .find((request) => request.title === title);
  if (existing)
    return { status: 200, created: false, request: existing, register };
  const request = platform().requests.create({
    kind: 'registry',
    title,
    detail: unlock.action,
    requester: 'business chat',
  });
  return { status: 201, created: true, request, register };
}

/**
 * @param {{agents?: () => object}} [options]
 * @returns {import('vite').Plugin}
 */
export function businessesProxy({ agents = businessAgents } = {}) {
  const install = (server) => {
    // Like the macro agent, the census and its country army start with the
    // server, not with the first page view. The lazy singleton remains for
    // tests and for callers that import this module without mounting it.
    if (process.env.GEV_BUSINESS_AGENTS !== '0') businessAgents();
    // The night shift starts with the server, like the armies: it reads the
    // state, forges the missing skills and wakes one country per pass. Nothing
    // in it waits for a page view.
    if (process.env.GEV_STEWARD !== '0') {
      try {
        startSteward({ context: async () => stewardContext() });
      } catch {
        // A missing state directory must not stop the API from mounting.
      }
    }
    server.middlewares.use('/api/businesses', async (req, res, next) => {
      const url = new URL(req.url || '/', 'http://localhost');
      const route = url.pathname.replace(/\/+$/, '') || '/';
      try {
        if (req.method === 'GET' && route === '/status') {
          // The page polls this route; starting the account scheduler here
          // means a saved micro agent keeps watching without the user opening
          // its tab. The scheduler itself is account-scoped.
          try {
            microAgents().start();
          } catch {
            // A missing billing store must not break the read-only status.
          }
          return sendJson(res, 200, {
            ...agents().status(),
            discovery: scoutStatus(),
            visual: visualStatus(),
          });
        }

        if (req.method === 'GET' && route === '/agents')
          return sendJson(res, 200, accountAgentStatus(req));

        if (req.method === 'GET' && route === '/census') {
          const account = currentAccount(req);
          if (!account.owner)
            return sendJson(res, 403, {
              error: 'Le recensement par pays est réservé au propriétaire.',
              code: 'OWNER_ONLY',
            });
          return sendJson(res, 200, {
            ...censusCorpsStatus(),
            acquisition: acquisitionStatus(),
          });
        }

        if (req.method === 'GET' && route === '/acquisition') {
          const account = currentAccount(req);
          if (!account.owner)
            return sendJson(res, 403, {
              error: 'Le statut des armées pays est réservé au propriétaire.',
              code: 'OWNER_ONLY',
            });
          return sendJson(res, 200, acquisitionStatus());
        }

        if (req.method === 'GET' && route === '/factions') {
          const account = currentAccount(req);
          if (!account.owner)
            return sendJson(res, 403, {
              error: 'Les factions pays sont réservées au propriétaire.',
              code: 'OWNER_ONLY',
            });
          return sendJson(res, 200, factionStatusPayload());
        }

        if (req.method === 'POST' && route === '/factions') {
          return sameSiteGated(async (_request, response) => {
            const account = currentAccount(req);
            if (!account.owner)
              return sendJson(response, 403, {
                error: 'Les factions pays sont réservées au propriétaire.',
                code: 'OWNER_ONLY',
              });
            let body;
            try {
              body = await jsonBody(req);
            } catch {
              return sendJson(response, 400, { error: 'Invalid JSON body' });
            }
            const action = String(body.action || '');
            const agents = businessAgents();
            try {
              if (action === 'start')
                return sendJson(response, 200, {
                  action,
                  factions: startFactionUltron({ agents }),
                });
              if (action === 'stop')
                return sendJson(response, 200, {
                  action,
                  factions: stopFactionUltron({ store: agents.store }),
                });
              if (action === 'cycle' || action === 'wake') {
                const only =
                  String(body.country || '')
                    .toUpperCase()
                    .slice(0, 2) || null;
                const limit = Math.max(
                  1,
                  Math.min(Number(body.limit) || 4, 12),
                );
                const integration = integrationStatus();
                setFactionIntegrationSnapshot(integration);
                // A pass visits the network; the request answers now and the
                // panel follows the state file instead of holding the socket
                // open for minutes.
                void runFactionCycle({
                  agents,
                  only,
                  limitFactions: limit,
                  integration,
                }).catch(() => {});
                return sendJson(response, 200, {
                  action: 'cycle',
                  started: true,
                  country: only,
                  factions: factionStatusPayload(),
                });
              }
              return sendJson(response, 400, {
                error: 'action must be start, stop or cycle',
              });
            } catch (error) {
              return sendJson(response, error.status || 500, {
                error: String(error.message || error).slice(0, 400),
                code: error.code || null,
              });
            }
          })(req, res);
        }

        if (req.method === 'POST' && route === '/census') {
          return sameSiteGated(async (_request, response) => {
            const account = currentAccount(req);
            if (!account.owner)
              return sendJson(response, 403, {
                error: 'Le recensement par pays est réservé au propriétaire.',
                code: 'OWNER_ONLY',
              });
            let body;
            try {
              body = await jsonBody(req);
            } catch {
              return sendJson(response, 400, { error: 'Invalid JSON body' });
            }
            const action = String(body.action || '');
            try {
              if (action === 'start')
                return sendJson(response, 200, {
                  action,
                  census: startCensusCorps(),
                  acquisition: startCountryAcquisitionArmy(),
                });
              if (action === 'stop')
                return sendJson(response, 200, {
                  action,
                  census: stopCensusCorps(),
                  acquisition: stopCountryAcquisitionArmy(),
                });
              if (action === 'cycle') {
                const result = await runCensusCycle({
                  limitCountries: body.limit,
                });
                return sendJson(response, 200, {
                  action,
                  selected: result.selected,
                  results: result.results,
                  census: censusCorpsStatus({ state: result.state }),
                  acquisition: acquisitionStatus(),
                });
              }
              return sendJson(response, 400, {
                error: 'action must be start, stop or cycle',
              });
            } catch (error) {
              return sendJson(response, error.status || 500, {
                error: String(error.message || error).slice(0, 400),
                code: error.code || null,
              });
            }
          })(req, res);
        }

        if (req.method === 'GET' && route === '/report') {
          const account = currentAccount(req);
          if (!account.owner)
            return sendJson(res, 403, {
              error: 'Le rapport consolidé est réservé au propriétaire.',
              code: 'OWNER_ONLY',
            });
          const agents = businessAgents();
          return sendJson(
            res,
            200,
            buildConsolidatedReport({
              store: agents.store,
              army: countryArmyStatus({ store: agents.store }),
              intel: businessIntel(),
            }),
          );
        }

        if (req.method === 'GET' && route === '/platform') {
          const account = currentAccount(req);
          if (!account.owner)
            return sendJson(res, 403, {
              error: 'Le niveau 1 est réservé au propriétaire.',
              code: 'OWNER_ONLY',
            });
          return sendJson(res, 200, platformAgentStatus());
        }

        if (req.method === 'GET' && route === '/army') {
          const account = currentAccount(req);
          if (!account.owner)
            return sendJson(res, 403, {
              error: 'L’armée par pays est réservée au propriétaire.',
              code: 'OWNER_ONLY',
            });
          return sendJson(
            res,
            200,
            countryArmyStatus({ store: businessAgents().store }),
          );
        }

        if (req.method === 'POST' && route === '/army') {
          return sameSiteGated(async (_request, response) => {
            const account = currentAccount(req);
            if (!account.owner)
              return sendJson(response, 403, {
                error: 'L’armée par pays est réservée au propriétaire.',
                code: 'OWNER_ONLY',
              });
            let body;
            try {
              body = await jsonBody(req);
            } catch {
              return sendJson(response, 400, { error: 'Invalid JSON body' });
            }
            const action = String(body.action || '');
            const agents = businessAgents();
            try {
              if (action === 'start')
                return sendJson(response, 200, {
                  action,
                  army: startCountryArmy({ agents }),
                });
              if (action === 'stop')
                return sendJson(response, 200, {
                  action,
                  army: stopCountryArmy({ store: agents.store }),
                });
              if (action === 'cycle') {
                const result = await runCountryArmyCycle({
                  agents,
                  limit: Math.max(1, Math.min(Number(body.limit) || 6, 20)),
                  country: body.country || null,
                });
                return sendJson(response, 200, {
                  action,
                  countries: result.selected,
                  errors: result.errors,
                  army: countryArmyStatus({ store: agents.store }),
                });
              }
              return sendJson(response, 400, {
                error: 'action must be start, stop or cycle',
              });
            } catch (error) {
              return sendJson(response, error.status || 500, {
                error: String(error.message || error).slice(0, 400),
                code: error.code || null,
              });
            }
          })(req, res);
        }

        if (req.method === 'POST' && route === '/agents') {
          return sameSiteGated(async (_request, response) => {
            let body;
            try {
              body = await jsonBody(req);
            } catch {
              return sendJson(response, 400, { error: 'Invalid JSON body' });
            }
            const account = currentAccount(req);
            try {
              const created = microAgents().create(account.id, {
                name: body.name,
                brief: body.brief || body,
                intervalMinutes: body.intervalMinutes,
              });
              return sendJson(response, 201, {
                agent: created,
                ...accountAgentStatus(req),
              });
            } catch (error) {
              return sendJson(response, error.status || 400, {
                error: String(error.message || error).slice(0, 300),
                code: error.code || null,
                limit: error.limit || null,
              });
            }
          })(req, res);
        }

        if (req.method === 'POST' && route === '/platform') {
          return sameSiteGated(async (_request, response) => {
            const account = currentAccount(req);
            if (!account.owner)
              return sendJson(response, 403, {
                error: 'Le niveau 1 est réservé au propriétaire.',
                code: 'OWNER_ONLY',
              });
            let body;
            try {
              body = await jsonBody(req);
            } catch {
              return sendJson(response, 400, { error: 'Invalid JSON body' });
            }
            const action = String(body.action || '');
            try {
              if (action === 'start')
                return sendJson(response, 200, {
                  action,
                  platform: startPlatformAgents(),
                });
              if (action === 'stop') {
                businessAgents().stop();
                stopIntegrationArmy();
                stopMcpDiscovery();
                return sendJson(response, 200, {
                  action,
                  platform: platformAgentStatus(),
                });
              }
              if (action === 'harvest') {
                const result = await businessAgents().runHarvestCycle();
                return sendJson(response, 200, {
                  action,
                  result,
                  platform: platformAgentStatus(),
                });
              }
              if (action === 'enrich') {
                const result = await businessAgents().runEnrichCycle({
                  limit: 1,
                });
                return sendJson(response, 200, {
                  action,
                  result,
                  platform: platformAgentStatus(),
                });
              }
              if (action === 'scout') {
                // ensureScout starts the walk and its timer; calling cycle() on
                // the returned scout here would run the same pass twice.
                ensureScout({
                  limit: Math.max(1, Math.min(Number(body.limit) || 3, 12)),
                });
                return sendJson(response, 200, {
                  action,
                  platform: platformAgentStatus(),
                });
              }
              if (action === 'swarm-start') {
                return sendJson(response, 200, {
                  action,
                  swarm: enrichmentSwarm().start(),
                  platform: platformAgentStatus(),
                });
              }
              if (action === 'swarm-stop') {
                return sendJson(response, 200, {
                  action,
                  swarm: enrichmentSwarm().stop(),
                  platform: platformAgentStatus(),
                });
              }
              if (action === 'swarm-cycle') {
                return sendJson(response, 200, {
                  action,
                  result: await enrichmentSwarm().cycle(),
                  platform: platformAgentStatus(),
                });
              }
              // The two operations that used to need a terminal: classify a
              // register's activity labels with the model, and import every
              // archive the directory script left on disk.
              if (action === 'classify') {
                const source = String(body.source || '').trim();
                if (!source)
                  return sendJson(response, 400, {
                    error: 'source is required (a register id)',
                  });
                const ai = aiConfig();
                if (!ai.configured)
                  return sendJson(response, 409, {
                    error: `Aucune clé cloud : renseigne ${ai.missing.join(' ou ')} dans .env (modèle attendu : ${ai.model})${ai.note ? ` · ${ai.note}` : ''}`,
                    code: 'NEEDS_CONFIG',
                    missing: ai.missing,
                    model: ai.model,
                  });
                // A 32B model on CPU answers in minutes, not milliseconds: the
                // request starts the work and returns, the panel follows the
                // `ai:industries:<source>` row. Two runs at once would fight
                // over the same rows and the same RAM.
                if (classifying)
                  return sendJson(response, 409, {
                    error: 'Un classement est déjà en cours.',
                    code: 'ALREADY_RUNNING',
                  });
                classifying = true;
                void classifyIndustriesWithAi({
                  store: businessAgents().store,
                  source,
                  limit: Number(body.limit) || 40,
                  batchSize: 5,
                  timeoutMs: Number(process.env.GEV_AI_TIMEOUT_MS) || 600_000,
                })
                  .catch(() => {})
                  .finally(() => {
                    classifying = false;
                  });
                return sendJson(response, 202, {
                  action,
                  started: true,
                  source,
                  platform: platformAgentStatus(),
                });
              }
              if (action === 'import-all') {
                return sendJson(response, 200, {
                  action,
                  summary: await importBulkSources({
                    store: businessAgents().store,
                    ids: Array.isArray(body.ids) ? body.ids : null,
                  }),
                  platform: platformAgentStatus(),
                });
              }
              return sendJson(response, 400, {
                error:
                  'action must be start, stop, harvest, enrich, scout, swarm-start, swarm-stop, swarm-cycle, classify or import-all',
              });
            } catch (error) {
              return sendJson(response, error.status || 500, {
                error: String(error.message || error).slice(0, 400),
                code: error.code || null,
              });
            }
          })(req, res);
        }

        const agentAction = route.match(
          /^\/agents\/([^/]+)\/(run|pause|resume)$/,
        );
        if (req.method === 'POST' && agentAction) {
          return sameSiteGated(async (_request, response) => {
            const account = currentAccount(req);
            const id = decodeURIComponent(agentAction[1]);
            const action = agentAction[2];
            try {
              if (action === 'run') {
                const result = microAgents().run(account.id, id);
                if (!result)
                  return sendJson(response, 404, { error: 'Agent not found' });
                return sendJson(response, 200, {
                  action,
                  ...result,
                  ...accountAgentStatus(req),
                });
              }
              const updated = microAgents().update(account.id, id, {
                status: action === 'pause' ? 'paused' : 'active',
              });
              if (!updated)
                return sendJson(response, 404, { error: 'Agent not found' });
              return sendJson(response, 200, {
                action,
                agent: updated,
                ...accountAgentStatus(req),
              });
            } catch (error) {
              return sendJson(response, error.status || 400, {
                error: String(error.message || error).slice(0, 300),
                code: error.code || null,
              });
            }
          })(req, res);
        }

        if (req.method === 'DELETE' && /^\/agents\/[^/]+$/.test(route)) {
          return sameSiteGated(async (_request, response) => {
            const account = currentAccount(req);
            const id = decodeURIComponent(route.slice('/agents/'.length));
            const removed = microAgents().remove(account.id, id);
            if (!removed)
              return sendJson(response, 404, { error: 'Agent not found' });
            return sendJson(response, 200, {
              removed: true,
              ...accountAgentStatus(req),
            });
          })(req, res);
        }

        const findingAction = route.match(/^\/agents\/findings\/(\d+)$/);
        if (req.method === 'POST' && findingAction) {
          return sameSiteGated(async (_request, response) => {
            let body;
            try {
              body = await jsonBody(req);
            } catch {
              return sendJson(response, 400, { error: 'Invalid JSON body' });
            }
            const account = currentAccount(req);
            try {
              const updated = microAgents().setFindingStatus(
                account.id,
                Number(findingAction[1]),
                String(body.status || ''),
              );
              if (!updated)
                return sendJson(response, 404, { error: 'Finding not found' });
              return sendJson(response, 200, {
                finding: updated,
                ...accountAgentStatus(req),
              });
            } catch (error) {
              return sendJson(response, error.status || 400, {
                error: String(error.message || error).slice(0, 300),
                code: error.code || null,
              });
            }
          })(req, res);
        }

        if (req.method === 'GET' && route === '/registries')
          return sendJson(res, 200, {
            registries: registryAvailability(),
            legend: sectorLegend(),
            sectors: SECTOR_IDS,
          });

        if (req.method === 'GET' && route === '/registers') {
          ensureScout({ limit: 2 });
          return sendJson(res, 200, registerSummary());
        }

        if (req.method === 'GET' && route === '/keyless') {
          const coverage = keylessCoverage();
          const body = {
            ...coverage,
            sources: KEYLESS_SOURCES,
            accountRequired: ACCOUNT_REQUIRED,
          };
          if (url.searchParams.get('probe') === '1')
            return sendJson(res, 200, {
              ...body,
              probe: await cachedKeylessProbe(),
            });
          return sendJson(res, 200, body);
        }

        if (req.method === 'GET' && route === '/bulk') {
          return sendJson(res, 200, {
            ...bulkCoverage(),
            directories: BULK_DIRECTORIES,
            blockedProducts: BULK_BLOCKED,
            accounts: bulkAccounts(),
            note: 'Les fichiers se téléchargent par la commande node scripts/directories.mjs ; la route ne lance aucun transfert de plusieurs giga-octets.',
          });
        }

        if (req.method === 'GET' && route === '/country/dossiers') {
          return sendJson(res, 200, {
            dossiers: listDossiers(),
            escalation: ESCALATION,
          });
        }

        const exploreMatch = route.match(/^\/country\/([A-Za-z]{2})\/explore$/);
        if (req.method === 'POST' && exploreMatch) {
          return sameSiteGated(async (_request, response) => {
            const account = currentAccount(req);
            if (!account.owner)
              return sendJson(response, 403, {
                error: 'La découverte pays est réservée au propriétaire.',
                code: 'OWNER_ONLY',
              });
            let body = {};
            try {
              body = await jsonBody(req);
            } catch {
              return sendJson(response, 400, { error: 'Invalid JSON body' });
            }
            // The agent reads pages, so the run is bounded: a click is a few
            // jurisdictions, never a fifty-site crawl.
            const dossier = await exploreCountry(exploreMatch[1], {
              limit: Number(body.limit) || 6,
              delayMs: Number(body.delayMs) || undefined,
            });
            return sendJson(response, 200, {
              ok: true,
              country: dossier.country,
              visited: dossier.lastVisited,
              total: dossier.total,
              counts: dossier.counts,
              errors: dossier.lastErrors,
            });
          })(req, res);
        }

        const dossierMatch = route.match(/^\/country\/([A-Za-z]{2})\/dossier$/);
        if (req.method === 'GET' && dossierMatch) {
          const dossier = dossierFor(dossierMatch[1]);
          if (!dossier)
            return sendJson(res, 404, {
              error: 'Pays sans dossier de découverte',
              country: dossierMatch[1].toUpperCase(),
            });
          return sendJson(res, 200, dossier);
        }

        if (req.method === 'GET' && route === '/model') {
          return sendJson(res, 200, {
            ...sectorModelInfo(),
            specialists: specialistModelInfo(),
          });
        }

        if (req.method === 'GET' && route === '/intelligences') {
          return sendJson(res, 200, intelligenceCatalog());
        }

        if (req.method === 'GET' && route === '/sources/inventory') {
          const family = url.searchParams.get('family');
          const inventory = buildSourceInventory({ health: censusHealth() });
          return sendJson(res, 200, {
            ...inventory,
            entries: family
              ? inventory.entries.filter((entry) => entry.family === family)
              : inventory.entries,
            census: censusStatus(),
          });
        }

        if (req.method === 'GET' && route === '/sources/census') {
          return sendJson(res, 200, {
            census: censusStatus(),
            health: censusHealth(),
          });
        }

        if (req.method === 'POST' && route === '/sources/census/run') {
          // The source census is read-only network probing of public endpoints:
          // it costs no credential and no spend. A hosted app drives it from its
          // own page through the tunnel it is served behind, so that page is
          // admitted; a foreign or cross-site caller is still refused.
          return selfOriginGated(async (_request, response) => {
            let body = {};
            try {
              body = JSON.parse(
                (await readRequestBodyCapped(req, MAX_BODY_BYTES)).toString() ||
                  '{}',
              );
            } catch {
              return sendJson(response, 400, { error: 'Invalid JSON body' });
            }
            // `all` (or `limit: 0`) is the explicit "reconnect every source"
            // pass: every probeable entry, real MCP/Revit data reads included.
            const all = body.all === true || Number(body.limit) === 0;
            const requested = Number(body.limit);
            const limit = all
              ? 0
              : Math.max(
                  1,
                  Math.min(
                    Number.isFinite(requested) && requested > 0 ? requested : 6,
                    500,
                  ),
                );
            const result = await runSourceCensus({ limit, all });
            return sendJson(response, 200, {
              result,
              census: censusStatus(),
            });
          })(req, res);
        }

        if (req.method === 'GET' && route === '/sources/visual') {
          const account = currentAccount(req);
          if (!account.owner)
            return sendJson(res, 403, {
              error: 'Le niveau 1 est réservé au propriétaire.',
              code: 'OWNER_ONLY',
            });
          return sendJson(res, 200, visualStatus());
        }

        if (req.method === 'POST' && route === '/sources/visual/run') {
          return sameSiteGated(async (_request, response) => {
            const account = currentAccount(req);
            if (!account.owner)
              return sendJson(response, 403, {
                error: 'Le niveau 1 est réservé au propriétaire.',
                code: 'OWNER_ONLY',
              });
            let body = {};
            try {
              body = JSON.parse(
                (await readRequestBodyCapped(req, MAX_BODY_BYTES)).toString() ||
                  '{}',
              );
            } catch {
              return sendJson(response, 400, { error: 'Invalid JSON body' });
            }
            const result = await runVisualQueue({
              limit: Math.max(1, Math.min(Number(body.limit) || 3, 10)),
            });
            return sendJson(response, 200, { result, visual: visualStatus() });
          })(req, res);
        }

        if (req.method === 'GET' && route === '/sources/discovery') {
          return sendJson(res, 200, {
            status: scoutStatus(),
            candidates: scoutCandidates(),
            visual: visualStatus(),
          });
        }

        if (req.method === 'POST' && route === '/sources/discovery') {
          return sameSiteGated(async (_request, response) => {
            const { state } = await runSourceScout({
              probe: true,
              probeLimit: 10,
            });
            return sendJson(response, 200, {
              status: scoutStatus(),
              candidates: state.candidates,
              visual: visualStatus(),
            });
          })(req, res);
        }

        if (req.method === 'GET' && route === '/sources/mcp') {
          const tag = url.searchParams.get('tag');
          return sendJson(res, 200, {
            status: mcpStatus(),
            servers: mcpServers(undefined, {
              limit: Number(url.searchParams.get('limit')) || 200,
              tag,
            }),
          });
        }

        if (req.method === 'POST' && route === '/sources/mcp') {
          return sameSiteGated(async (_request, response) => {
            let body = {};
            try {
              body = JSON.parse(
                (await readRequestBodyCapped(req, MAX_BODY_BYTES)).toString() ||
                  '{}',
              );
            } catch {
              return sendJson(response, 400, { error: 'Invalid JSON body' });
            }
            const result = await runMcpDiscovery({
              pages: Math.max(1, Math.min(Number(body.pages) || 3, 10)),
              search: typeof body.search === 'string' ? body.search : null,
            });
            return sendJson(response, 200, {
              result: {
                newServers: result.newServers,
                foundThisRun: result.foundThisRun,
                pageCount: result.pageCount,
                pages: result.pages,
                search: result.search,
                errors: result.errors,
              },
              status: mcpStatus(),
              servers: mcpServers(undefined, { limit: 60 }),
            });
          })(req, res);
        }

        if (req.method === 'GET' && route === '/integration') {
          const account = currentAccount(req);
          if (!account.owner)
            return sendJson(res, 403, {
              error:
                'Les équipes d’intégration sont réservées au propriétaire.',
              code: 'OWNER_ONLY',
            });
          return sendJson(res, 200, {
            ...integrationStatus(),
            teamList: integrationTeams(undefined, 60),
          });
        }

        if (req.method === 'GET' && route === '/integration/team') {
          const account = currentAccount(req);
          if (!account.owner)
            return sendJson(res, 403, {
              error:
                'Les équipes d’intégration sont réservées au propriétaire.',
              code: 'OWNER_ONLY',
            });
          const country = String(
            url.searchParams.get('country') || '',
          ).toUpperCase();
          if (!country)
            return sendJson(res, 400, { error: 'country is required' });
          const team = integrationTeam(undefined, country);
          if (!team)
            return sendJson(res, 404, { error: 'Unknown integration team' });
          return sendJson(res, 200, team);
        }

        // ── MCP tokens ───────────────────────────────────────────────────
        // The request list, and the only door a token comes in through. The
        // value goes to the encrypted vault; it is never read back, logged or
        // returned here.
        if (req.method === 'GET' && route === '/integration/tokens') {
          const account = currentAccount(req);
          if (!account.owner)
            return sendJson(res, 403, {
              error: 'Les jetons MCP sont réservés au propriétaire.',
              code: 'OWNER_ONLY',
            });
          return sendJson(res, 200, {
            ...mcpTokenStatus(),
            running: mcpTokenAgentRunning(),
            oauth: oauthStatus(),
          });
        }

        // The host's consent page sends the browser back here. The `state` binds
        // the answer to a request this server issued, and the code is useless
        // without the PKCE verifier kept on this machine.
        if (req.method === 'GET' && route === '/integration/oauth/callback') {
          const refused = url.searchParams.get('error');
          if (refused)
            return sendHtml(
              res,
              400,
              'Connexion refusée',
              `${refused} — ${url.searchParams.get('error_description') || ''}`.slice(
                0,
                300,
              ),
            );
          const answer = await completeAuthorization({
            code: url.searchParams.get('code'),
            state: url.searchParams.get('state'),
          });
          return sendHtml(
            res,
            answer.ok ? 200 : 400,
            answer.ok ? 'Jeton reçu' : 'Jeton non reçu',
            answer.ok
              ? `${answer.host} : le jeton est dans le coffre chiffré, ${answer.host} est remis dans la file d’intégration. Tu peux fermer cet onglet.`
              : String(answer.reason || 'réponse illisible'),
          );
        }

        if (req.method === 'POST' && route === '/integration/tokens') {
          return sameSiteGated(async (_request, response) => {
            const account = currentAccount(req);
            if (!account.owner)
              return sendJson(response, 403, {
                error: 'Les jetons MCP sont réservés au propriétaire.',
                code: 'OWNER_ONLY',
              });
            let body = {};
            try {
              body = await jsonBody(req);
            } catch {
              return sendJson(response, 400, { error: 'Invalid JSON body' });
            }
            // The consent link for one host: a real client registration, then
            // the exact authorization URL with PKCE prepared server-side.
            if (String(body.action || '') === 'authorize') {
              const host = String(body.host || '').trim();
              if (!host)
                return sendJson(response, 400, { error: 'host est requis' });
              const started = await beginAuthorization({
                host,
                resource: body.resource ? String(body.resource) : null,
              });
              return sendJson(response, started.ok ? 200 : 400, started);
            }
            // Asking again is a read of the army's verdicts, not a new request
            // somebody typed: the agent writes its own dated list.
            if (String(body.action || '') === 'ask') {
              const cycle = runMcpTokenCycle({});
              return sendJson(response, 200, {
                action: 'ask',
                at: cycle.at,
                totals: cycle.totals,
                ...mcpTokenStatus(),
              });
            }
            // A whole set at once: the owner usually holds several tokens and
            // should not have to call this once per host.
            if (body.tokens && typeof body.tokens === 'object') {
              const results = [];
              for (const [host, value] of Object.entries(body.tokens)) {
                try {
                  results.push(
                    provideToken({
                      host,
                      token: String(value || ''),
                      scheme: body.schemes?.[host]
                        ? String(body.schemes[host])
                        : undefined,
                    }),
                  );
                } catch (error) {
                  results.push({
                    ok: false,
                    host,
                    error: String(error?.message || error).slice(0, 240),
                    code: error?.code || 'TOKEN_REFUSED',
                  });
                }
              }
              return sendJson(response, 200, {
                action: 'provide-many',
                added: results.filter((row) => row.ok).length,
                results,
                ...mcpTokenStatus(),
              });
            }
            const host = String(body.host || '').trim();
            const token = String(body.token || '').trim();
            if (!host || !token)
              return sendJson(response, 400, {
                error: 'host et token sont requis',
                code: 'BAD_REQUEST',
              });
            try {
              const saved = provideToken({
                host,
                token,
                scheme: body.scheme ? String(body.scheme) : undefined,
              });
              // The token's own answer comes last: the list keeps its own note.
              return sendJson(response, 200, {
                ...mcpTokenStatus(),
                ...saved,
              });
            } catch (error) {
              return sendJson(response, 400, {
                error: String(error?.message || error).slice(0, 240),
                code: error?.code || 'TOKEN_REFUSED',
              });
            }
          })(req, res);
        }

        if (req.method === 'POST' && route === '/classify-specialists') {
          return sameSiteGated(async (_request, response) => {
            let body = {};
            try {
              body = JSON.parse(
                (await readRequestBodyCapped(req, MAX_BODY_BYTES)).toString() ||
                  '{}',
              );
            } catch {
              return sendJson(response, 400, { error: 'Invalid JSON body' });
            }
            const name = String(body.name || '').trim();
            if (!name)
              return sendJson(response, 400, { error: 'name is required' });
            return sendJson(response, 200, {
              name,
              specialists: classifySpecialists(name.slice(0, 400)),
            });
          })(req, res);
        }

        if (req.method === 'POST' && route === '/classify') {
          return sameSiteGated(async (_request, response) => {
            let body = {};
            try {
              body = JSON.parse(
                (await readRequestBodyCapped(req, MAX_BODY_BYTES)).toString() ||
                  '{}',
              );
            } catch {
              return sendJson(response, 400, { error: 'Invalid JSON body' });
            }
            const name = String(body.name || '').trim();
            if (!name)
              return sendJson(response, 400, { error: 'name is required' });
            const prediction = classifyCompanyName(name.slice(0, 400));
            if (!prediction)
              return sendJson(response, 503, {
                error: 'No sector model is installed',
              });
            return sendJson(response, 200, { name, ...prediction });
          })(req, res);
        }

        if (req.method === 'POST' && route === '/bulk/download') {
          return sameSiteGated(async (_request, response) => {
            const account = currentAccount(req);
            if (!account.owner)
              return sendJson(response, 403, {
                error:
                  'Le téléchargement des archives est réservé au propriétaire.',
                code: 'OWNER_ONLY',
              });
            let body = {};
            try {
              body = await jsonBody(req);
            } catch {
              return sendJson(response, 400, { error: 'Invalid JSON body' });
            }
            const id = String(body.id || '').trim();
            if (!id)
              return sendJson(response, 400, { error: 'id is required' });
            // Same ceiling as the CLI: a wrong URL must not fill the disk.
            const maxBytes = Math.max(
              0,
              Number(body.maxBytes) || 512 * 1024 * 1024,
            );
            try {
              const downloaded = await downloadProduct(id, { maxBytes });
              const loadId = `file:${id}:import`;
              const imported = await importArchive({
                file: downloaded.path,
                store: agents().store,
                loadId,
                source: id,
                country: downloaded.product?.country || null,
                label: `${downloaded.product?.label || id} · import`,
              });
              if (!imported.ok)
                agents().store.failLoad(loadId, imported.reason);
              const manifest = recordBulkFile({
                id,
                label: downloaded.product?.label || id,
                country: downloaded.product?.country || null,
                bytes: downloaded.bytes,
                path: downloaded.path,
                resolvedUrl: downloaded.url,
                importedRows: imported.ok ? imported.extracted : 0,
              });
              return sendJson(response, imported.ok ? 200 : 502, {
                id,
                bytes: downloaded.bytes,
                path: downloaded.path,
                import: imported,
                manifest,
                bulkSources: agents().status().bulkSources || [],
              });
            } catch (error) {
              return sendJson(response, error.code ? 409 : 502, {
                id,
                error: String(error?.message || error).slice(0, 300),
                code: error.code || null,
              });
            }
          })(req, res);
        }

        if (req.method === 'GET' && route === '/bulk/resolve') {
          const id = String(url.searchParams.get('id') || '').trim();
          if (!id) return sendJson(res, 400, { error: 'id is required' });
          try {
            return sendJson(res, 200, await cachedBulkResolve(id));
          } catch (error) {
            return sendJson(res, 502, {
              id,
              error: String(error.message || error).slice(0, 240),
            });
          }
        }

        if (req.method === 'GET' && route === '/lookup') {
          const source = String(url.searchParams.get('source') || '').trim();
          const query = String(url.searchParams.get('q') || '').trim();
          if (!source || !query)
            return sendJson(res, 400, { error: 'source and q are required' });
          const registry = registryAvailability().find(
            (entry) => entry.id === source,
          );
          if (!registry)
            return sendJson(res, 404, { error: `Unknown source: ${source}` });
          if (!registry.available)
            return sendJson(res, 409, {
              error: `${registry.keyEnv || source} is not configured`,
            });
          const limit = Math.max(
            1,
            Math.min(Number(url.searchParams.get('limit')) || 25, 100),
          );
          try {
            const result = await searchRegistry(source, { query, limit });
            return sendJson(res, 200, {
              source,
              query,
              limit,
              companies: result.companies,
              note: result.note || null,
            });
          } catch (error) {
            return sendJson(res, 502, {
              source,
              query,
              error: String(error.message || error).slice(0, 240),
            });
          }
        }

        if (req.method === 'GET' && route === '/duplicates') {
          const limit = Math.max(
            100,
            Math.min(Number(url.searchParams.get('limit')) || 5000, 5000),
          );
          const rows = agents().store.search({ limit });
          const report = duplicateGroups(rows);
          return sendJson(res, 200, {
            total: rows.length,
            ...report,
            groups: report.groups.slice(
              0,
              Math.max(
                1,
                Math.min(Number(url.searchParams.get('groups')) || 200, 500),
              ),
            ),
          });
        }

        if (req.method === 'POST' && route === '/registers/request') {
          return sameSiteGated(async (_request, response) => {
            let body = {};
            try {
              body = JSON.parse(
                (await readRequestBodyCapped(req, MAX_BODY_BYTES)).toString() ||
                  '{}',
              );
            } catch {
              return sendJson(response, 400, { error: 'Invalid JSON body' });
            }
            const country = String(body.country || '').toUpperCase();
            if (!country)
              return sendJson(response, 400, { error: 'country is required' });
            const filed = await requestRegisterAccess(country);
            return sendJson(response, filed.status, filed);
          })(req, res);
        }

        if (req.method === 'POST' && route === '/scout') {
          return sameSiteGated(async (_request, response) => {
            let body = {};
            try {
              body = JSON.parse(
                (await readRequestBodyCapped(req, MAX_BODY_BYTES)).toString() ||
                  '{}',
              );
            } catch {
              return sendJson(response, 400, { error: 'Invalid JSON body' });
            }
            const scout = registerScout();
            const countries = Array.isArray(body.countries)
              ? body.countries.map((code) => String(code).toUpperCase())
              : null;
            if (body.country) {
              const state = await scout.probe(
                String(body.country).toUpperCase(),
              );
              return sendJson(response, 200, {
                probe: state,
                scout: scout.status(),
              });
            }
            const result = await scout.cycle({
              limit: Math.max(1, Math.min(Number(body.limit) || 4, 12)),
              countries,
            });
            return sendJson(response, 200, {
              result,
              scout: scout.status(),
            });
          })(req, res);
        }

        if (req.method === 'POST' && route === '/swarm') {
          return sameSiteGated(async (_request, response) => {
            let body = {};
            try {
              body = JSON.parse(
                (await readRequestBodyCapped(req, MAX_BODY_BYTES)).toString() ||
                  '{}',
              );
            } catch {
              return sendJson(response, 400, { error: 'Invalid JSON body' });
            }
            const swarm = enrichmentSwarm();
            switch (body.action) {
              case 'start':
                return sendJson(response, 200, { swarm: swarm.start() });
              case 'stop':
                return sendJson(response, 200, { swarm: swarm.stop() });
              case 'cycle':
                return sendJson(response, 200, {
                  result: await swarm.cycle(),
                  swarm: swarm.status(),
                });
              default:
                return sendJson(response, 400, {
                  error: 'action must be start, stop or cycle',
                });
            }
          })(req, res);
        }

        if (req.method === 'GET' && route === '/clusters') {
          // The globe cannot draw the whole book point by point, and a fixed
          // 5 000-row slice would draw an arbitrary corner of it. A grid cell
          // carries its count, so density is exact at any zoom.
          const bbox = parseBbox(url.searchParams.get('bbox'));
          const zoom = Math.max(
            0,
            Math.min(18, Number(url.searchParams.get('zoom')) || 4),
          );
          const result = agents().store.clusters({
            bbox,
            zoom,
            q: url.searchParams.get('q') || '',
            sector: url.searchParams.get('sector') || null,
            country: url.searchParams.get('country')?.toUpperCase() || null,
            city: url.searchParams.get('city') || null,
            limit: Number(url.searchParams.get('limit')) || 600,
          });
          return sendJson(res, 200, {
            zoom,
            step: result.step,
            // Rows on the grid versus located rows in the scope: the panel can
            // say "412 cellules pour 107 653 entreprises localisées".
            total: result.total,
            count: result.clusters.length,
            clusters: result.clusters,
          });
        }

        if (req.method === 'GET' && route === '/merge') {
          const account = currentAccount(req);
          if (!account.owner)
            return sendJson(res, 403, {
              error: 'La fusion des sources est réservée au propriétaire.',
              code: 'OWNER_ONLY',
            });
          // The old handler called `mergeBook`, which loads the whole book in
          // memory: on 31 M rows it never returned. The full plan now runs as a
          // batch job; this route reports the last one.
          return sendJson(
            res,
            200,
            consolidationReport({ store: agents().store }),
          );
        }

        if (req.method === 'GET' && route === '/consolidation') {
          return sendJson(
            res,
            200,
            consolidationReport({ store: agents().store }),
          );
        }

        if (req.method === 'POST' && route === '/merge') {
          return sameSiteGated(async (_request, response) => {
            const account = currentAccount(req);
            if (!account.owner)
              return sendJson(response, 403, {
                error: 'La fusion des sources est réservée au propriétaire.',
                code: 'OWNER_ONLY',
              });
            let body = {};
            try {
              body = await jsonBody(req);
            } catch {
              return sendJson(response, 400, { error: 'Invalid JSON body' });
            }
            // A write needs an explicit `dryRun: false`; anything else is the
            // report, so a mistyped body can never merge by accident.
            // A request must not try to reconcile 31 M rows: `mergeBook`
            // collects every row before clustering. Bound it explicitly and
            // point at the batch job for the whole book.
            const requested = Number(body.limit);
            if (
              !Number.isFinite(requested) ||
              requested <= 0 ||
              requested > 50_000
            )
              return sendJson(response, 400, {
                error:
                  'Indiquez limit (1 à 50 000). Le rapprochement complet se lance par `node scripts/consolidate-business.mjs --apply`.',
                code: 'LIMIT_REQUIRED',
              });
            const report = mergeBook(agents().store, {
              dryRun: body.dryRun !== false,
              limit: requested,
            });
            return sendJson(response, 200, report);
          })(req, res);
        }

        if (req.method === 'GET' && route === '/merge/aliases') {
          const id = String(url.searchParams.get('id') || '').trim();
          if (!id) return sendJson(res, 400, { error: 'id is required' });
          return sendJson(res, 200, {
            id,
            aliases: agents().store.aliases(id),
            mergedInto: agents().store.alias(id),
            stats: agents().store.mergeStats(),
          });
        }

        if (req.method === 'GET' && route === '/sources/mcp/recipes') {
          const servers = mcpServers(undefined, {
            limit: 1000,
            tag: url.searchParams.get('tag'),
          });
          const recipes = buildRecipes(servers, {
            limit: Number(url.searchParams.get('limit')) || 40,
          });
          return sendJson(res, 200, {
            count: recipes.length,
            catalogued: servers.length,
            recipes,
          });
        }

        if (req.method === 'POST' && route === '/sources/mcp/recipes') {
          return sameSiteGated(async (_request, response) => {
            const account = currentAccount(req);
            if (!account.owner)
              return sendJson(response, 403, {
                error: 'Les recettes MCP sont réservées au propriétaire.',
                code: 'OWNER_ONLY',
              });
            let body = {};
            try {
              body = await jsonBody(req);
            } catch {
              return sendJson(response, 400, { error: 'Invalid JSON body' });
            }
            const result = materializeRecipes({
              servers: mcpServers(undefined, { limit: 1000 }),
              limit: Math.max(1, Math.min(Number(body.limit) || 40, 500)),
            });
            return sendJson(response, 200, {
              dir: result.dir,
              written: result.written,
              recipes: result.recipes.map((recipe) => ({
                id: recipe.id,
                title: recipe.title,
                transport: recipe.transport,
                envVar: recipe.envVar,
                runnable: recipe.runnable,
              })),
            });
          })(req, res);
        }

        // The learned connectors: what the agents can read today, per country,
        // with the endpoint, the fields and the sample each was verified on.
        if (req.method === 'GET' && route === '/connectors') {
          return sendJson(res, 200, {
            connectors: connectorSmith().status(),
            levels: ladderStatus(),
          });
        }

        // Learn a country now: the only write a connector gets. A country with
        // no reachable register comes back with its failed attempts instead of
        // a recipe, which is the honest answer the panel shows.
        if (req.method === 'POST' && route === '/connectors') {
          return sameSiteGated(async (_request, response) => {
            let body = {};
            try {
              body = await jsonBody(req);
            } catch {
              return sendJson(response, 400, { error: 'Invalid JSON body' });
            }
            const countries = Array.isArray(body.countries)
              ? body.countries.map((entry) => String(entry).toUpperCase())
              : [];
            const country = String(body.country || '').toUpperCase();
            const smith = connectorSmith();
            if (!countries.length && !/^[A-Z]{2}$/.test(country))
              return sendJson(response, 400, {
                error: 'Un code pays à deux lettres est requis',
                code: 'BAD_REQUEST',
              });
            if (countries.length) {
              const result = await smith.cycle({ countries, maxLearn: 4 });
              return sendJson(response, 200, {
                ...result,
                connectors: smith.status(),
                levels: ladderStatus(),
              });
            }
            const recipe = await smith.learn(country, {
              force: Boolean(body.force),
            });
            return sendJson(response, recipe ? 200 : 200, {
              country,
              learned: Boolean(recipe),
              recipe,
              connectors: smith.status(),
            });
          })(req, res);
        }

        // ── The cell's thread ────────────────────────────────────────────
        // What this country's Ultron, its roles and JARVIS's hands said to
        // each other. Written by the faction pass, read-only here.
        if (req.method === 'GET' && route === '/factions/thread') {
          const account = currentAccount(req);
          if (!account.owner)
            return sendJson(res, 403, {
              error: 'Le fil des factions est réservé au propriétaire.',
              code: 'OWNER_ONLY',
            });
          const country = String(url.searchParams.get('country') || '')
            .toUpperCase()
            .slice(0, 2);
          if (!/^[A-Z]{2}$/.test(country))
            return sendJson(res, 400, {
              error: 'Un code pays à deux lettres est requis',
              code: 'BAD_REQUEST',
            });
          return sendJson(res, 200, {
            country,
            messages: readThread(country, {
              limit: Number(url.searchParams.get('limit')) || 80,
            }),
          });
        }

        // ── The night shift ────���────────────────────────────────────────
        if (req.method === 'GET' && route === '/steward') {
          const account = currentAccount(req);
          if (!account.owner)
            return sendJson(res, 403, {
              error: 'L’atelier est réservé au propriétaire.',
              code: 'OWNER_ONLY',
            });
          return sendJson(
            res,
            200,
            stewardStatus({ running: stewardRunning() }),
          );
        }

        if (req.method === 'POST' && route === '/steward') {
          return sameSiteGated(async (_request, response) => {
            const account = currentAccount(req);
            if (!account.owner)
              return sendJson(response, 403, {
                error: 'L’atelier est réservé au propriétaire.',
                code: 'OWNER_ONLY',
              });
            let body = {};
            try {
              body = await jsonBody(req);
            } catch {
              return sendJson(response, 400, { error: 'Invalid JSON body' });
            }
            const action = String(body.action || 'run');
            try {
              if (action === 'stop')
                return sendJson(response, 200, {
                  action,
                  steward: stopSteward(),
                });
              if (action === 'start') {
                startSteward({ context: async () => stewardContext() });
                return sendJson(response, 200, {
                  action,
                  steward: stewardStatus({ running: true }),
                });
              }
              const pass = await stewardCycle(stewardContext());
              // The modules the programmer kept are loaded and exercised for
              // real after a manual pass too, not only on the timer.
              try {
                loadKeptModules();
              } catch {
                // The next pass tries again; the load is a proof, not a step.
              }
              return sendJson(response, 200, {
                action: 'run',
                skipped: pass.skipped || null,
                inventory: pass.inventory,
                actions: pass.actions,
                steward: stewardStatus({ running: stewardRunning() }),
              });
            } catch (error) {
              return sendJson(response, error.status || 500, {
                error: String(error.message || error).slice(0, 400),
                code: error.code || null,
              });
            }
          })(req, res);
        }

        // ── Connector archives ───────────────────────────────────────────
        // Download the learned recipes as a real ZIP, and take one back in.
        // The download is what the owner needs to keep a copy of months of
        // learning; the upload is how a recipe travels between machines.
        if (req.method === 'GET' && route === '/connectors/archive') {
          const root = process.env.GEV_CONNECTOR_DIR || '.gev/connectors';
          const names = existsSync(root)
            ? readdirSync(root).filter((name) => /^[A-Z]{2}\.json$/.test(name))
            : [];
          const entries = names.sort().map((name) => ({
            name: `connectors/${name}`,
            data: readFileSync(join(root, name)),
          }));
          entries.unshift({
            name: 'LISEZ-MOI.txt',
            data: [
              'Recettes de registres apprises par les agents de Sextant.',
              'Chaque fichier <CC>.json est une recette vérifiée sur deux entreprises',
              'du pays (crossChecked: true). Une recette non recoupée porte',
              'crossChecked: false et ne remplit pas le niveau 0.',
              `Recettes incluses : ${names.length}.`,
              'Réimport : POST /api/businesses/connectors/archive { file: base64 }.',
            ].join('\n'),
          });
          const archive = createZip(entries);
          res.writeHead(200, {
            'content-type': 'application/zip',
            'content-disposition':
              'attachment; filename="sextant-connecteurs.zip"',
            'content-length': String(archive.length),
            'cache-control': 'no-store',
          });
          return res.end(archive);
        }

        if (req.method === 'POST' && route === '/connectors/archive') {
          return sameSiteGated(async (_request, response) => {
            let body = {};
            try {
              body = await jsonBody(req, ARCHIVE_BODY_BYTES);
            } catch (error) {
              if (error.code === 'BODY_TOO_LARGE')
                return sendJson(response, 413, {
                  error: `archive trop volumineuse : ${ARCHIVE_BODY_BYTES / 1024 / 1024} Mo encodés au maximum`,
                  code: 'BODY_TOO_LARGE',
                });
              return sendJson(response, 400, { error: 'Invalid JSON body' });
            }
            const encoded = String(body.file || '').replace(/^data:[^,]*,/, '');
            if (!encoded)
              return sendJson(response, 400, {
                error: 'archive absente (file: base64)',
                code: 'BAD_REQUEST',
              });
            const root = process.env.GEV_CONNECTOR_DIR || '.gev/connectors';
            let result;
            try {
              result = importRecipes(Buffer.from(encoded, 'base64'), { root });
            } catch (error) {
              return sendJson(response, 400, {
                error: `archive illisible : ${String(error.message || error).slice(0, 200)}`,
                code: 'BAD_ARCHIVE',
              });
            }
            return sendJson(response, 200, {
              ...result,
              connectors: connectorSmith().status(),
            });
          })(req, res);
        }

        // ── Subjects ─────────────────────────────────────────────────────
        // What the app can be asked about, measured against the corpora this
        // process actually holds. A subject is a file in `data/subjects`; a
        // corpus that is not wired is reported as such, never as zero.
        if (req.method === 'GET' && route === '/subjects') {
          const { report, rejected } = subjectRollup();
          return sendJson(res, 200, { ...report, rejected });
        }

        // ── The road map ─────────────────────────────────────────────────
        // The phases are files and every item says how it is observed. This
        // read recomputes each status against the state of the app: an item is
        // delivered only when its own observation says so. `adopt` turns an
        // item into a real intention, so the road map drives the shift.
        if (req.method === 'GET' && route === '/roadmap') {
          const account = currentAccount(req);
          if (!account.owner)
            return sendJson(res, 403, {
              error: 'La feuille de route est réservée au propriétaire.',
              code: 'OWNER_ONLY',
            });
          const facts = roadmapFacts();
          const { phases, rejected } = readRoadmap();
          const evidence = readEvidence();
          return sendJson(res, 200, {
            ...roadmapReport(phases, facts, {
              evidence,
              adopted: new Set(adoptedIds()),
            }),
            evidence: {
              at: evidence.at,
              probed: Object.keys(evidence.probes || {}).length,
              exercised: Object.values(evidence.probes || {}).filter(
                (row) => row?.exercised?.ok,
              ).length,
            },
            rejected,
          });
        }

        if (req.method === 'POST' && route === '/roadmap') {
          return sameSiteGated(async (_request, response) => {
            const account = currentAccount(req);
            if (!account.owner)
              return sendJson(response, 403, {
                error: 'La feuille de route est réservée au propriétaire.',
                code: 'OWNER_ONLY',
              });
            let body = {};
            try {
              body = await jsonBody(req);
            } catch {
              return sendJson(response, 400, { error: 'Invalid JSON body' });
            }
            const action = String(body.action || 'adopt');
            // Loading the declared modules is a real measurement of the road
            // map's own evidence: it runs here, not in a slide.
            if (action === 'probe') {
              const { phases } = readRoadmap();
              const probe = await probeRoadmap(phases);
              return sendJson(response, 200, {
                action,
                probe: {
                  at: probe.at,
                  inspected: probe.inspected,
                  probed: probe.probed,
                  ok: probe.ok,
                  broken: probe.broken,
                  exercised: probe.exercised,
                  exercising: probe.exercising,
                },
                ...roadmapReport(phases, roadmapFacts(), {
                  evidence: readEvidence(),
                  adopted: new Set(adoptedIds()),
                }),
              });
            }
            if (action !== 'adopt')
              return sendJson(response, 400, {
                error: 'action inconnue',
                code: 'BAD_REQUEST',
              });
            const facts = roadmapFacts();
            const { phases } = readRoadmap();
            const id = String(body.id || '');
            const item = phases
              .flatMap((phase) => phase.items)
              .map((entry) => evaluateItem(entry, facts))
              .find((entry) => entry.id === id);
            if (!item)
              return sendJson(response, 404, {
                error: 'item inconnu dans la feuille de route',
                code: 'NOT_FOUND',
              });
            const adopted = adoptItem(item);
            return sendJson(response, adopted.ok ? 200 : 409, adopted);
          })(req, res);
        }

        if (req.method === 'GET' && route === '/company') {
          const id = String(url.searchParams.get('id') || '').trim();
          const row = id ? agents().store.get(id) : null;
          if (!row)
            return sendJson(res, 404, {
              error: 'Entreprise inconnue',
              code: 'NOT_FOUND',
            });
          return sendJson(res, 200, { company: row, dossier: row.dossier });
        }

        // One company, read properly: registry identity, legal notice, officers,
        // platform links. Bounded (one homepage, four pages, two queries) and
        // saved on the row, so opening the same fiche again costs nothing.
        if (req.method === 'POST' && route === '/research') {
          return sameSiteGated(async (_request, response) => {
            let body;
            try {
              body = await jsonBody(req);
            } catch {
              return sendJson(response, 400, { error: 'Invalid JSON body' });
            }
            const store = agents().store;
            const row = body.id ? store.get(String(body.id)) : null;
            const target = row || {
              name: String(body.name || '').slice(0, 400),
              city: body.city ? String(body.city).slice(0, 160) : null,
              country: body.country ? String(body.country).slice(0, 3) : null,
              postalCode: body.postalCode
                ? String(body.postalCode).slice(0, 12)
                : null,
              website: body.website ? String(body.website).slice(0, 600) : null,
            };
            if (!target.name)
              return sendJson(response, 400, {
                error: 'Un identifiant ou un nom est requis',
                code: 'BAD_REQUEST',
              });
            const dossier = await researchCompany(target, {
              search: searchPublicWeb,
              smith: connectorSmith(),
            });
            if (row) {
              try {
                store.update(row.id, dossierPatch(dossier, row));
              } catch (error) {
                dossier.notes.push(
                  `Enregistrement: ${String(error.message || error).slice(0, 200)}`,
                );
              }
            }
            return sendJson(response, 200, {
              dossier,
              company: row ? store.get(row.id) : null,
            });
          })(req, res);
        }

        if (req.method === 'GET' && route === '/companies') {
          const bbox = parseBbox(url.searchParams.get('bbox'));
          // The map only plots located rows; an imported register without
          // coordinates is still queryable with mapped=0.
          const mappedOnly = url.searchParams.get('mapped') !== '0';
          const rows = agents()
            .store.search({
              q: url.searchParams.get('q') || '',
              sector: url.searchParams.get('sector') || null,
              country: url.searchParams.get('country')?.toUpperCase() || null,
              city: url.searchParams.get('city') || null,
              bbox,
              limit: Number(url.searchParams.get('limit')) || 500,
            })
            .filter(
              (row) => !mappedOnly || (row.lat != null && row.lon != null),
            );
          return sendJson(res, 200, {
            count: rows.length,
            companies: rows.map((row) => ({
              id: row.id,
              name: row.name,
              sector: row.sector,
              subsector: row.subsector,
              city: row.city,
              country: row.country,
              address: row.address,
              lat: row.lat,
              lon: row.lon,
              phone: row.phone,
              email: row.email,
              website: row.website,
              employees: row.employees,
              employeesBand: row.employeesBand,
              industry: row.industry,
              naf: row.naf,
              legalForm: row.legalForm,
              legalCapital: row.legalCapital,
              registration: row.registration,
              registrationKind: row.registrationKind,
              status: row.status,
              siren: row.siren,
              directory: row.director,
              founded: row.founded,
              linkedin: row.linkedin,
              mapsUrl: row.mapsUrl,
              tripadvisor: row.tripadvisor,
              dossierScore: row.dossier?.score ?? null,
              revenue: row.revenue,
              revenueBasis: row.revenueBasis,
              completeness: row.completeness,
              confidence: row.confidence,
              demo: row.demo,
            })),
          });
        }

        if (req.method === 'GET' && route === '/completeness') {
          // What the census holds versus what the book carries, per source.
          // `truncated` is computed, never declared: the panel and the chat read
          // the same numbers, so a 50 000-row slice cannot pass for a register.
          return sendJson(res, 200, {
            ...readCoverage({ businessPath: agents().store.path }),
            book: agents().status().book,
          });
        }

        if (req.method === 'GET' && route === '/stats') {
          const bbox = parseBbox(url.searchParams.get('bbox'));
          return sendJson(res, 200, {
            stats: agents().store.stats({
              bbox,
              sector: url.searchParams.get('sector') || null,
              country: url.searchParams.get('country')?.toUpperCase() || null,
            }),
            status: agents().status().book,
          });
        }

        if (req.method === 'GET' && route === '/export') {
          const rows = agents().store.search({ limit: 5000 });
          res.writeHead(200, {
            'Content-Type': 'application/geo+json; charset=utf-8',
            'Cache-Control': 'no-store',
            'Content-Disposition': 'attachment; filename="businesses.geojson"',
          });
          res.end(
            JSON.stringify({
              type: 'FeatureCollection',
              generatedAt: new Date().toISOString(),
              features: rows
                .filter((row) => row.lat != null && row.lon != null)
                .map((row) => ({
                  type: 'Feature',
                  geometry: { type: 'Point', coordinates: [row.lon, row.lat] },
                  properties: {
                    id: row.id,
                    name: row.name,
                    sector: row.sector,
                    city: row.city,
                    country: row.country,
                    address: row.address,
                    phone: row.phone,
                    email: row.email,
                    website: row.website,
                    employees: row.employees,
                    revenue: row.revenue,
                    revenueBasis: row.revenueBasis,
                    completeness: row.completeness,
                    demo: row.demo,
                  },
                })),
            }),
          );
          return undefined;
        }

        if (req.method === 'POST' && route === '/chat') {
          return sameSiteGated(async (_req, response) => {
            let body;
            try {
              body = JSON.parse(
                (await readRequestBodyCapped(req, MAX_BODY_BYTES)).toString() ||
                  '{}',
              );
            } catch {
              return sendJson(response, 400, { error: 'Invalid JSON body' });
            }
            const message =
              typeof body.message === 'string'
                ? body.message.slice(0, 4000)
                : '';
            if (!message.trim())
              return sendJson(response, 400, {
                error: 'A message is required',
              });
            let billing = null;
            let quota = null;
            try {
              billing = businessBilling();
              quota = billing.guard('queries', 1);
              if (!quota.ok && quota.enforce)
                return sendJson(response, 402, {
                  error: quota.reason,
                  code: 'QUOTA_EXCEEDED',
                  quota,
                });
            } catch {
              // Billing is a guard, not a dependency: a broken meter must not
              // stop the chat from answering.
            }
            const answer = await answerBusinessQuestion({
              message,
              at: parsePoint(body.at),
              store: agents().store,
              agents: agents(),
              intel: businessIntel(),
              swarm: () => enrichmentSwarm().status(),
            });
            const unlock = registerUnlockRequest(message);
            if (unlock) {
              try {
                if (unlock.alreadyOpen) {
                  answer.answer += `\n${unlock.register} est déjà accessible par machine : aucune demande n’est nécessaire.`;
                } else {
                  const filed = await requestRegisterAccess(unlock.country);
                  if (filed.request) {
                    answer.request = {
                      id: filed.request.id,
                      status: filed.request.status,
                      title: filed.request.title,
                      created: Boolean(filed.created),
                    };
                    answer.answer += `\n${
                      filed.created
                        ? 'Demande d’accès enregistrée dans la file des extensions'
                        : 'Demande déjà en file'
                    } (${filed.request.id}) : ${filed.request.title}.`;
                  }
                }
              } catch (error) {
                answer.answer += `\nLa demande n’a pas pu être enregistrée : ${String(error?.message || error).slice(0, 160)}`;
              }
            }
            try {
              billing?.charge('queries', 1, { intent: answer.intent });
            } catch {
              // Same: never fail an answer because usage could not be written.
            }
            return sendJson(response, 200, answer);
          })(req, res);
        }

        if (req.method === 'POST' && route === '/agents') {
          return sameSiteGated(async (_req, response) => {
            let body;
            try {
              body = JSON.parse(
                (await readRequestBodyCapped(req, MAX_BODY_BYTES)).toString() ||
                  '{}',
              );
            } catch {
              return sendJson(response, 400, { error: 'Invalid JSON body' });
            }
            const agent = agents();
            switch (body.action) {
              case 'start':
                agent.start();
                break;
              case 'stop':
                agent.stop();
                break;
              case 'harvest': {
                const result = await agent.runHarvestCycle();
                return sendJson(response, 200, {
                  result,
                  status: agent.status(),
                });
              }
              case 'enrich': {
                const limit = Math.max(1, Math.min(Number(body.limit) || 1, 5));
                const result = await agent.runEnrichCycle({ limit });
                return sendJson(response, 200, {
                  result,
                  status: agent.status(),
                });
              }
              case 'seed':
                agent.seedDemo();
                break;
              case 'queue': {
                const point = parsePoint(body.at);
                const city =
                  body.city ||
                  (point ? cityNear(point.lat, point.lon, 80)?.name : null);
                const task = agent.queue({
                  sector: SECTOR_IDS.includes(body.sector)
                    ? body.sector
                    : 'other',
                  city,
                  at: point ? { ...point, name: city } : null,
                });
                return sendJson(response, 200, {
                  queued: Boolean(task),
                  task,
                  status: agent.status(),
                });
              }
              default:
                return sendJson(response, 400, { error: 'Unknown action' });
            }
            return sendJson(response, 200, { status: agent.status() });
          })(req, res);
        }

        return next();
      } catch (error) {
        return sendJson(res, 500, {
          error: 'Business intelligence request failed',
          detail: String(error?.message || error).slice(0, 300),
        });
      }
    });
  };
  return {
    name: 'businesses-proxy',
    configureServer: install,
    configurePreviewServer: install,
  };
}
