/**
 * Factions: one country, one Ultron.
 *
 * A faction is not a new collector. It is the command layer above the agents
 * that already exist for one country: the jurisdiction explorer, the national
 * census, the macro pass, the harvester, the enricher, the source inventory and
 * the quality gate. Each of them is a *role* with its own cursor, its own
 * retry time and its own last error, so a failure in one role never erases what
 * the others did.
 *
 * The Ultron of a faction does three things, and nothing else:
 *
 *   1. it reads the real state of its country (acquisition unit, dossier,
 *      book counts, integration team) instead of assuming it;
 *   2. it starts the roles that are due, one bounded pass each;
 *   3. when a role fails, it does not drop it: it schedules the next attempt
 *      with a backoff, counts the revival, and — for the acquisition half —
 *      puts the country back in the army's own queue so the cycle that would
 *      have waited six hours runs again now.
 *
 * No figure here is an estimate: `progress` is the share of the faction's
 * roles that answered, never a claim about how much of a country is covered.
 * `blocked`, `open` and `retrying` are said as they are.
 */

import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  buildAcquisitionPlan,
  readAcquisitionState,
  requeueCountry,
} from './countryAcquisitionArmy.js';
import { readCountryArmyState } from './countryArmy.js';
import { countryRollup } from './countryRollup.js';
import { appendThread } from './factionThread.js';
import { exploreCountry } from './countryExplorer.js';
import { integrationStatus } from './integrationArmy.js';
import { createConnectorSmith } from './connectorSmith.js';
import { registerFor } from './worldRegisters.js';
import {
  ensureJarvis,
  jarvisFactionStatus,
  jarvisReview,
  jarvisTotals,
  runJarvisHelpers,
} from './jarvis.js';
import { recordRoleProduction } from './productionLedger.js';

export const FACTIONS_VERSION = 1;
// Chaque étage pays a son orchestrateur (le chef de faction). Il ne visite plus
// cinq pays toutes les quatre minutes : dix pays toutes les deux minutes, pour
// qu'un étage ne reste pas trois heures sans consigne. Les rôles réseau restent
// bornés à deux par faction, donc la charge sortante ne double pas.
export const FACTION_INTERVAL_MS = 2 * 60_000;
export const FACTION_DELAY_MS = 30_000;
// Ten countries per automatic pass. The owner's manual `only` run is not a
// batch: it launches one country immediately and bypasses this count.
export const FACTIONS_PER_CYCLE = 10;
export const FACTION_RETRY_BASE_MS = 2 * 60_000;
export const FACTION_RETRY_MAX_MS = 60 * 60_000;
// Two network roles per faction and per visit: a faction that runs its
// explorer, its harvester and its enricher in the same pass spends minutes on
// outbound requests and starves the other 217 countries.
export const FACTION_ACTIVE_ROLES = 2;
export const FACTION_EXPLORE_LIMIT = 3;
// JARVIS sends hands only where another pass can actually do something: the
// local roles (veille, sources, contrôle) read what is already on disk, so a
// second pair of hands on them would be theatre.
const JARVIS_ACTIONABLE = new Set([
  'juridictions',
  'collecte',
  'enrichissement',
  'recensement',
  'macro',
]);

let activeCycle = null;
let activeCountry = null;

// One connector agent per book in this process: a recipe is a file, and two
// instances learning the same country would race on the same write.
const connectorAgents = new Map();
function connectorAgent(store) {
  if (!store) return null;
  const key = store.path || 'default';
  if (!connectorAgents.has(key))
    connectorAgents.set(
      key,
      createConnectorSmith({
        root: process.env.GEV_CONNECTOR_DIR || '.gev/connectors',
        store,
        timeoutMs: Number(process.env.GEV_CONNECTOR_MS) || 20_000,
      }),
    );
  return connectorAgents.get(key);
}

/**
 * The roster every faction carries. `weight` is the share of the faction's
 * role progress the role accounts for; `cadenceMs` is how long a successful
 * run keeps it quiet (0 = every visit). `kind` tells the loop what it costs:
 * local reads, supervision of the acquisition army, or outbound requests.
 *
 * A role only exists here because something real answers it. There is no
 * decoration: `veille` reads the unit, `controle` reads the book, `sources`
 * reads the integration team, and the four network roles call the collector
 * that already owns that job.
 */
export const FACTION_ROLES = Object.freeze([
  {
    id: 'veille',
    label: 'Veille',
    weight: 0,
    cadenceMs: 0,
    kind: 'local',
    mission: 'lire l’état réel du pays et de sa file',
    dependsOn: [],
  },
  {
    id: 'recensement',
    label: 'Recensement',
    weight: 30,
    cadenceMs: 0,
    kind: 'supervision',
    mission:
      'surveiller l’import du registre national et relancer un pays parqué',
    dependsOn: ['veille'],
  },
  {
    id: 'collecte',
    label: 'Collecte',
    weight: 20,
    cadenceMs: 30 * 60_000,
    kind: 'network',
    mission: 'récolter les entreprises du pays dans les registres',
    dependsOn: ['recensement', 'sources'],
  },
  {
    id: 'enrichissement',
    label: 'Enrichissement',
    weight: 15,
    cadenceMs: 15 * 60_000,
    kind: 'network',
    mission: 'compléter les fiches du pays (effectifs, chiffre, activité)',
    dependsOn: ['collecte'],
  },
  {
    id: 'juridictions',
    label: 'Juridictions',
    weight: 15,
    cadenceMs: 6 * 3_600_000,
    kind: 'network',
    mission: 'lire ce que publie chaque juridiction du pays',
    dependsOn: ['veille'],
  },
  {
    // The connector role: a faction does not only read a register someone wrote
    // by hand, it *learns* the country's open register and writes the recipe.
    // Local to the country by construction — the agent takes the faction's
    // country code and the book's own companies as specimens.
    id: 'connecteurs',
    label: 'Connecteurs',
    weight: 10,
    cadenceMs: 12 * 3_600_000,
    kind: 'network',
    mission:
      'apprendre le registre ouvert du pays, vérifier la recette sur deux fiches et l’écrire',
    dependsOn: ['veille', 'sources'],
  },
  {
    id: 'sources',
    label: 'Sources',
    weight: 10,
    cadenceMs: 10 * 60_000,
    kind: 'local',
    mission: 'inventorier les sources exploitables du pays',
    dependsOn: ['veille'],
  },
  {
    id: 'macro',
    label: 'Macro',
    weight: 5,
    cadenceMs: 0,
    kind: 'supervision',
    mission: 'surveiller les valeurs macro nationales et infranationales',
    dependsOn: ['veille'],
  },
  {
    id: 'controle',
    label: 'Contrôle',
    weight: 5,
    cadenceMs: 0,
    kind: 'local',
    mission: 'vérifier que les fiches du pays sont localisées et enrichies',
    dependsOn: ['collecte', 'enrichissement'],
  },
]);

const ROLE_BY_ID = Object.freeze(
  Object.fromEntries(FACTION_ROLES.map((role) => [role.id, role])),
);

/** Among Us crew colours, assigned by country code so a faction keeps its own. */
const CREW_COLORS = Object.freeze([
  '#c51111',
  '#132ed1',
  '#117f2d',
  '#ed54ba',
  '#ef7d0d',
  '#f5f557',
  '#6b2fbb',
  '#71491e',
  '#38fedc',
  '#50ef39',
  '#a8a8ff',
  '#ff8b8b',
]);

/** Regional-indicator flag for an ISO 3166-1 alpha-2 code. */
export function flagEmoji(country) {
  const code = String(country || '')
    .toUpperCase()
    .slice(0, 2);
  if (!/^[A-Z]{2}$/.test(code)) return '🏳️';
  return code.replace(/[A-Z]/g, (letter) =>
    String.fromCodePoint(127397 + letter.charCodeAt(0)),
  );
}

/** Stable colour per country: same faction, same crewmate. */
export function factionColor(country) {
  const code = String(country || '')
    .toUpperCase()
    .slice(0, 2);
  let hash = 0;
  for (const letter of code) hash = (hash * 31 + letter.charCodeAt(0)) % 9973;
  return CREW_COLORS[hash % CREW_COLORS.length];
}

function statePath(file) {
  return resolve(
    file || process.env.GEV_FACTIONS_STATE || '.gev/agents/factions.json',
  );
}

/**
 * Put a blocked role back on its own clock, at the request of the night shift.
 *
 * A role that failed waits for a backoff that grows to an hour; the census that
 * failed on a download waits six. Those delays are right for a hostile host and
 * wrong for a transient error, so a repair needs a way to say "retry now"
 * without inventing a second scheduler: it moves the role's clock, and the next
 * faction cycle does the work as usual.
 */
export function reviveRole(country, roleId, { stateFile = null, now = Date.now() } = {}) {
  const code = String(country || '').toUpperCase().slice(0, 2);
  const path = statePath(stateFile);
  const state = readFactionState(path);
  const faction = state.factions?.[code];
  const role = faction?.roles?.[roleId];
  if (!role)
    return {
      country: code,
      role: roleId,
      revived: false,
      reason: `rôle ${roleId} absent du carnet de ${code || 'la faction'}`,
    };
  const before = role.lastError || role.lastResult || role.status;
  role.nextAttemptAt = now;
  role.busy = false;
  writeJson(path, state);
  appendThread(faction.country || code, {
    from: 'mecanicien',
    to: `role:${roleId}`,
    kind: 'repair',
    role: roleId,
    status: role.status,
    text: `remis au travail par le quart : ${String(before).slice(0, 200)}`,
  });
  return { country: code, role: roleId, revived: true, status: role.status };
}

function readJson(path) {
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

function writeJson(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(temporary, path);
}

function emptyRole() {
  return {
    status: 'idle',
    attempts: 0,
    failures: 0,
    streak: 0,
    lastRunAt: null,
    nextAttemptAt: 0,
    lastError: null,
    lastResult: null,
    lastDurationMs: null,
  };
}

function emptyState() {
  return {
    version: FACTIONS_VERSION,
    runs: 0,
    lastRunAt: null,
    revivals: 0,
    factions: {},
    log: [],
  };
}

export function readFactionState(file) {
  const parsed = readJson(statePath(file));
  if (!parsed || typeof parsed !== 'object') return emptyState();
  return {
    ...emptyState(),
    ...parsed,
    factions:
      parsed.factions && typeof parsed.factions === 'object'
        ? parsed.factions
        : {},
    log: Array.isArray(parsed.log) ? parsed.log : [],
  };
}

/**
 * One faction per country in the acquisition plan. The roster is cached for a
 * few minutes: the panel polls it and the country plan is expensive to rebuild,
 * while a country's name and register do not change between two cycles.
 */
let rosterCache = { at: 0, value: null };
export function buildFactionRoster(plan = null) {
  if (!plan && rosterCache.value && Date.now() - rosterCache.at < 5 * 60_000)
    return rosterCache.value;
  const source = plan || buildAcquisitionPlan();
  const roster = source
    .map((entry) => ({
      country: String(entry.country || '').toUpperCase(),
      name: entry.name || entry.country,
      register: entry.register || null,
      registerAccess: entry.registerAccess || null,
      flag: flagEmoji(entry.country),
      color: factionColor(entry.country),
      completePossible: Boolean(entry.completePossible),
    }))
    .filter((entry) => /^[A-Z]{2}$/.test(entry.country))
    .sort((left, right) => left.country.localeCompare(right.country));
  if (!plan) rosterCache = { at: Date.now(), value: roster };
  return roster;
}

/**
 * Every country the book holds a fiche for gets a faction.
 *
 * The acquisition plan only lists countries somebody queued for import, so a
 * country whose rows arrived another way (a GLEIF harvest, a bulk file) had no
 * faction at all — 72 194 Mexican fiches and nobody working on them. A team is
 * now raised from the book itself: same roster shape, no manual list, and the
 * country code stays the only thing anyone passes around.
 */
export function withBookCountries(roster, counts = {}) {
  const known = new Set((roster || []).map((entry) => entry.country));
  const extra = Object.keys(counts || {})
    .map((code) => String(code).toUpperCase().slice(0, 2))
    .filter(
      (code) =>
        /^[A-Z]{2}$/.test(code) &&
        !known.has(code) &&
        (Number(counts[code]?.fiches) || 0) > 0,
    )
    .map((code) => {
      const register = registerFor(code);
      return {
        country: code,
        name: register?.name || code,
        register: register?.register || null,
        registerAccess: register?.access || null,
        flag: flagEmoji(code),
        color: factionColor(code),
        completePossible: false,
        // Raised from the book, not from an import plan: the panel can say so.
        fromBook: true,
      };
    });
  return [...(roster || []), ...extra].sort((left, right) =>
    left.country.localeCompare(right.country),
  );
}

function ensureFaction(state, entry) {
  const current = state.factions[entry.country];
  if (current && typeof current === 'object') {
    current.roles ??= {};
    for (const role of FACTION_ROLES) current.roles[role.id] ??= emptyRole();
    current.log = Array.isArray(current.log) ? current.log : [];
    current.runningRole ??= null;
    ensureJarvis(current);
    return current;
  }
  const created = {
    country: entry.country,
    name: entry.name,
    cycle: 0,
    revivals: 0,
    lastRunAt: null,
    mission: null,
    runningRole: null,
    roles: Object.fromEntries(
      FACTION_ROLES.map((role) => [role.id, emptyRole()]),
    ),
    log: [],
  };
  ensureJarvis(created);
  state.factions[entry.country] = created;
  return created;
}

function logFaction(faction, level, role, message, now) {
  faction.log.push({
    at: now,
    level,
    role,
    message: String(message).slice(0, 300),
  });
  faction.log = faction.log.slice(-16);
}

function logState(state, level, message, now) {
  state.log.push({
    at: now,
    level,
    message: String(message).slice(0, 400),
  });
  state.log = state.log.slice(-120);
}

/** 2 min, 4, 8, 16, 32, then one hour: a failing role is retried, not dropped. */
export function retryDelay(failures) {
  const count = Math.max(1, Math.min(Number(failures) || 1, 6));
  return Math.min(
    FACTION_RETRY_MAX_MS,
    FACTION_RETRY_BASE_MS * 2 ** (count - 1),
  );
}

/**
 * The connector pass keeps its own small budget. Learning one register means
 * two registers and two companies, tens of seconds each: a sweep over 220
 * factions must not spend every visit on it while collection waits behind.
 * Two countries and ninety seconds per pass, then the rest of the crew runs.
 */
export const CONNECTOR_PASS_COUNTRIES = 2;
export const CONNECTOR_PASS_MS = 90_000;

function aging(role) {
  return Number(role?.nextAttemptAt) || 0;
}

/**
 * A role is due when its own clock says so. `idle` roles are due immediately;
 * a role that just finished waits for its cadence; a failed role waits for the
 * backoff its streak earned.
 */
export function roleDue(role, now = Date.now()) {
  if (!role) return true;
  // An agent finishing its task is never relaunched or replaced before it is
  // done: only its own clock, set once the run returned, can make it due.
  if (role.busy === true) return false;
  if (role.status === 'retrying' || role.status === 'open') {
    return aging(role) <= now;
  }
  if (role.status === 'ok') return aging(role) <= now;
  if (role.status === 'blocked') return aging(role) <= now;
  return true;
}

function factionDue(faction, now) {
  return FACTION_ROLES.some((role) => roleDue(faction.roles?.[role.id], now));
}

/** Retrying factions first, then the ones never visited, then the oldest. */
export function selectFactions(
  roster,
  state,
  { limit, now = Date.now(), only = null } = {},
) {
  const wanted = String(only || '')
    .toUpperCase()
    .slice(0, 2);
  const rows = roster
    .filter((entry) => !wanted || entry.country === wanted)
    .map((entry) => ({ entry, faction: ensureFaction(state, entry) }))
    .filter(({ faction }) => factionDue(faction, now));
  rows.sort((left, right) => {
    const rank = (faction) => {
      // A country with no learned register cannot answer level 0, so it goes
      // first — once. After its attempt the connector role is `open` or `ok`,
      // and the country stops taking the front of the queue from the others.
      const connector = faction.roles?.connecteurs;
      if (!connector || connector.status === 'idle') return 0;
      if (
        Object.values(faction.roles).some((role) => role.status === 'retrying')
      )
        return 1;
      if (!faction.lastRunAt) return 2;
      return 3;
    };
    return (
      rank(left.faction) - rank(right.faction) ||
      aging(left.faction) - aging(right.faction) ||
      (left.faction.cycle || 0) - (right.faction.cycle || 0) ||
      left.entry.country.localeCompare(right.entry.country)
    );
  });
  const count = Math.max(1, Math.min(Number(limit) || FACTIONS_PER_CYCLE, 40));
  return rows.slice(0, count);
}

/** Mark a role as answered, waiting or failed — the only writer of its clock. */
function settleRole(
  faction,
  roleId,
  { status, result = null, error = null, now, retry = false, cadenceMs = 0 },
) {
  const definition = ROLE_BY_ID[roleId];
  const role = faction.roles[roleId] || (faction.roles[roleId] = emptyRole());
  // Every settled role leaves its line in the cell's thread: who spoke, what
  // it answered, with the same text the panel shows.
  const speak = (line) => {
    if (faction.country)
      appendThread(faction.country, {
        from: roleId,
        to: 'ultron',
        kind: 'settle',
        role: roleId,
        status: role.status,
        text: line,
      });
  };
  // `open` is a pass that looked and had nothing to do: it is not an attempt,
  // and counting it made the panel show 148 tries for a role that ran twice.
  if (status !== 'open') role.attempts = (role.attempts || 0) + 1;
  role.lastRunAt = now;
  role.lastDurationMs =
    faction.startedAt != null ? Math.max(0, now - faction.startedAt) : null;
  if (status === 'ok') {
    role.status = 'ok';
    role.streak = 0;
    role.lastError = null;
    role.lastResult = result == null ? null : String(result).slice(0, 300);
    role.nextAttemptAt =
      now + Math.max(0, cadenceMs || definition?.cadenceMs || 0);
    speak(role.lastResult);
    return role;
  }
  if (status === 'open') {
    role.status = 'open';
    role.lastResult = result == null ? null : String(result).slice(0, 300);
    role.nextAttemptAt =
      now + Math.max(60_000, cadenceMs || definition?.cadenceMs || 15 * 60_000);
    speak(role.lastResult);
    return role;
  }
  if (status === 'blocked') {
    role.status = 'blocked';
    role.lastError = error ? String(error).slice(0, 300) : role.lastError;
    role.lastResult = result == null ? null : String(result).slice(0, 300);
    // A situation reported by a supervision role is a finding, not a failure:
    // it must not come back two minutes later to report the same finding. It
    // waits for its own cadence (three hours by default) unless a retry was
    // explicitly asked for, and only then does it count as a failure.
    if (!retry) {
      role.nextAttemptAt = now + (cadenceMs || 3 * 3_600_000);
      speak(role.lastError || role.lastResult);
      return role;
    }
    role.nextAttemptAt = now + retryDelay((role.failures || 0) + 1);
    speak(role.lastError || role.lastResult);
  }
  // A relaunch asked of the acquisition army is not a failure of this role:
  // the mission is queued again, the failure count stays where it is.
  if (status === 'retrying' && !retry) {
    role.status = 'retrying';
    role.lastResult = result == null ? null : String(result).slice(0, 300);
    role.lastError = null;
    role.nextAttemptAt = now + Math.max(60_000, cadenceMs || 60_000);
    speak(role.lastResult);
    return role;
  }
  // A failed attempt is a mission the Ultron takes on again: count the
  // revival and move the clock forward instead of leaving the role dead.
  role.status = 'retrying';
  role.failures = (role.failures || 0) + 1;
  role.streak = (role.streak || 0) + 1;
  role.lastError = error ? String(error).slice(0, 300) : 'échec sans message';
  role.lastResult = result == null ? null : String(result).slice(0, 300);
  role.nextAttemptAt = now + retryDelay(role.failures);
  faction.revivals = (faction.revivals || 0) + 1;
  speak(role.lastError || role.lastResult);
  return role;
}

function missionOf(faction, roleId, text, now) {
  faction.mission = {
    role: roleId,
    label: ROLE_BY_ID[roleId]?.label || roleId,
    text: String(text).slice(0, 220),
    at: now,
  };
}

/**
 * Crédite le rôle ET l'orchestrateur de l'étage quand un volume réel a été
 * produit. `units` vient du résultat mesuré du rôle, jamais d'une estimation.
 * Le registre ne lève pas ; une panne d'écriture ne doit pas casser la passe.
 */
function creditProduction(faction, roleId, { units, startedAt, detail, status = 'ok' } = {}) {
  const country = String(faction?.country || '').toUpperCase().slice(0, 2);
  if (!/^[A-Z]{2}$/.test(country)) return null;
  try {
    return recordRoleProduction({
      country,
      role: roleId,
      units,
      startedAt,
      endedAt: Date.now(),
      detail,
      status,
    });
  } catch {
    return null;
  }
}

function errorText(error) {
  return String(error?.message || error || 'échec sans message').slice(0, 300);
}

/** The integration inventory, or nothing when its state file is unreadable. */
function currentIntegration() {
  try {
    return integrationStatus();
  } catch {
    return null;
  }
}

/**
 * The book counted by country. The aggregation itself lives in
 * `countryRollup.js`: it is persisted, because recomputing it on every start
 * scanned 29 million rows and kept the API from answering for two minutes.
 */
export function bookCounts(store, { now = Date.now(), ttlMs = 30_000 } = {}) {
  let value = {};
  try {
    if (store?.query) {
      const rows = countryRollup(store, {
        now,
        ttlMs: Math.max(ttlMs, 10 * 60_000),
      });
      value = Object.fromEntries(
        rows.map((row) => [
          String(row.country || '')
            .toUpperCase()
            .slice(0, 2),
          {
            fiches: Number(row.book) || 0,
            located: Number(row.located) || 0,
            enriched: Number(row.enriched) || 0,
            pending: Number(row.pending) || 0,
          },
        ]),
      );
    }
  } catch {
    value = {};
  }
  return value;
}

function durationLabel(ms) {
  const minutes = Math.max(0, Math.round((Number(ms) || 0) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  return `${Math.round(minutes / 60)} h`;
}

/**
 * Supervise the census half of the faction. The acquisition army owns the
 * import; the Ultron only notices that a country was parked far in the future
 * after a transient failure and asks the army to take it back now. The army
 * itself refuses a relaunch that is too recent or over budget, and that refusal
 * is reported instead of being hidden.
 */
function superviseAcquisition({
  faction,
  country,
  part,
  label,
  completeStates,
  stateFile,
  now,
  requeue,
}) {
  const role = part?.status;
  if (!part)
    return { status: 'error', error: `pays absent de la file ${label}` };
  if (completeStates.includes(role))
    return { status: 'ok', result: `${label} complet` };
  const next = Number(part.nextAttemptAt) || 0;
  const far = next - now > 10 * 60_000;
  const needy =
    role === 'blocked' || role === 'partial' || role === 'active-only';
  if (far && needy) {
    const outcome = requeue(country, { now, stateFile });
    if (outcome?.requeued) {
      faction.revivals = (faction.revivals || 0) + 1;
      return {
        status: 'retrying',
        result: `relance demandée (${(outcome.targets || []).join(', ')})`,
        cadenceMs: 60_000,
      };
    }
    return {
      status: 'open',
      result: `relance refusée — ${outcome?.reason || 'raison inconnue'} ; nouvelle demande dans 30 min`,
      cadenceMs: 30 * 60_000,
    };
  }
  if (next <= now)
    return {
      status: 'open',
      result: `dû au prochain cycle ${label} — en attente`,
    };
  return {
    status: 'open',
    result: `prochaine tentative dans ${durationLabel(next - now)}`,
    cadenceMs: Math.min(Math.max(60_000, next - now), 15 * 60_000),
  };
}

/**
 * One bounded pass over a few factions. Every faction writes its own state
 * after its own pass, so a crash in the middle of the cycle keeps the missions
 * already finished instead of losing the whole cycle.
 */
export async function runFactionCycle({
  agents = null,
  stateFile = null,
  roster = null,
  acquisition = null,
  integration = null,
  book = null,
  limitFactions = Number(process.env.GEV_FACTIONS_PER_CYCLE) ||
    FACTIONS_PER_CYCLE,
  explore = exploreCountry,
  requeue = requeueCountry,
  acquisitionFile = undefined,
  only = null,
  now = Date.now(),
  persist = true,
} = {}) {
  if (activeCycle) {
    // A manual wake is the owner's order: it waits for the pass already in
    // flight instead of being silently dropped as "cycle-running". Automatic
    // ticks still coalesce, and a manual run keeps its own country.
    if (!only)
      return {
        skipped: true,
        reason: 'cycle-running',
        state: readFactionState(stateFile),
        results: [],
        selected: 0,
      };
    return activeCycle
      .catch(() => {})
      .then(() =>
        runFactionCycle({
          agents,
          stateFile,
          roster,
          acquisition,
          integration,
          book,
          limitFactions: 1,
          explore,
          requeue,
          acquisitionFile,
          only,
          now: Date.now(),
          persist,
        }),
      );
  }
  const cycle = executeFactionCycle({
    agents,
    stateFile,
    roster,
    acquisition,
    integration,
    book,
    limitFactions,
    explore,
    requeue,
    acquisitionFile,
    only,
    now,
    persist,
  });
  activeCycle = cycle;
  try {
    return await cycle;
  } finally {
    if (activeCycle === cycle) activeCycle = null;
  }
}

async function executeFactionCycle({
  agents,
  stateFile,
  roster,
  acquisition,
  integration,
  book,
  limitFactions,
  explore,
  requeue,
  acquisitionFile,
  only,
  now,
  persist,
}) {
  const path = statePath(stateFile);
  const state = readFactionState(path);
  const counts = book || bookCounts(agents?.store || null, { now });
  // The roster is the import plan plus every country the book actually holds:
  // a country with fiches and no recipe is exactly what a faction is for.
  const entries = withBookCountries(roster || buildFactionRoster(), counts);
  const acquisitionState = acquisition || readAcquisitionState(acquisitionFile);
  const integrationState =
    integration || factionIntegrationSnapshot() || currentIntegration();
  const selected = selectFactions(entries, state, {
    limit: limitFactions,
    now,
    only,
  });
  const results = [];
  // Connector learning is slow and idempotent: it gets a bounded slice of the
  // pass, never the whole sweep. Countries still waiting for a register keep
  // their front-of-queue rank for the next pass.
  let connectorCountries = 0;
  let connectorSpentMs = 0;

  for (const { entry, faction } of selected) {
    const country = entry.country;
    faction.country = country;
    faction.name = entry.name;
    faction.startedAt = Date.now();
    // The owner's own launch is not part of the automatic batch. Keeping the
    // source on the faction is what lets the city show which runs came from the
    // batch and which came from the owner.
    faction.lastTrigger = only ? 'manual' : 'auto';
    faction.lastTriggerAt = now;
    activeCountry = country;
    const result = { country, name: entry.name, roles: [] };
    const unit = acquisitionState.countries?.[country] || null;

    // 1. Veille — always. It is what turns an absent unit into a visible
    // failure instead of a silently idle faction.
    if (!unit) {
      const role = settleRole(faction, 'veille', {
        status: 'error',
        error: 'pays absent de la file d’acquisition',
        now,
      });
      logFaction(faction, 'error', 'veille', role.lastError, now);
    } else {
      settleRole(faction, 'veille', {
        status: 'ok',
        result: `${unit.census?.status || 'inconnu'} · ${Number(unit.census?.imported) || 0} ligne(s) · registre ${entry.register || 'non catalogué'}`,
        now,
      });
    }

    // 2. Contrôle — the book, not a promise.
    const stats = counts[country] || { fiches: 0, located: 0, enriched: 0 };
    if (!stats.fiches) {
      settleRole(faction, 'controle', {
        status: 'open',
        result: 'aucune fiche au carnet pour ce pays',
        now,
        cadenceMs: 15 * 60_000,
      });
    } else if (!stats.located) {
      settleRole(faction, 'controle', {
        status: 'open',
        result: `${stats.fiches} fiche(s) sans coordonnées`,
        now,
        cadenceMs: 6 * 3_600_000,
      });
    } else {
      settleRole(faction, 'controle', {
        status: 'ok',
        result: `${stats.fiches} fiche(s), ${stats.located} localisée(s), ${stats.enriched} enrichie(s)`,
        now,
      });
    }

    // 3. Sources — the integration team's own candidates for this country.
    const team =
      integrationState?.countryTable?.find((row) => row.country === country) ||
      null;
    if (!team && !entry.register) {
      settleRole(faction, 'sources', {
        status: 'blocked',
        error: 'aucune source cataloguée ni candidat d’intégration',
        now,
        cadenceMs: 6 * 3_600_000,
      });
    } else if (team && (team.candidates || 0) > 0) {
      settleRole(faction, 'sources', {
        status: 'ok',
        result: `${team.candidates} candidat(s) · ${team.integrated || 0} intégrée(s)`,
        now,
      });
    } else {
      settleRole(faction, 'sources', {
        status: 'open',
        result: entry.register
          ? `registre ${entry.register} — aucun candidat machine supplémentaire`
          : 'aucun candidat d’intégration',
        now,
        cadenceMs: 30 * 60_000,
      });
    }

    // 4. Recensement / macro — supervision, with a real relaunch request.
    const censusOutcome = superviseAcquisition({
      faction,
      country,
      part: unit?.census,
      label: 'recensement',
      completeStates: ['complete'],
      stateFile: acquisitionFile,
      now,
      requeue,
    });
    if (censusOutcome.status === 'error') {
      settleRole(faction, 'recensement', {
        status: 'error',
        error: censusOutcome.error,
        now,
      });
    } else {
      settleRole(faction, 'recensement', {
        status: censusOutcome.status,
        result: censusOutcome.result,
        error: censusOutcome.error,
        now,
        retry: false,
        cadenceMs: censusOutcome.cadenceMs,
      });
    }

    const macroOutcome = superviseAcquisition({
      faction,
      country,
      part: unit?.macro,
      label: 'macro',
      completeStates: ['national'],
      stateFile: acquisitionFile,
      now,
      requeue,
    });
    if (macroOutcome.status === 'error') {
      settleRole(faction, 'macro', {
        status: 'error',
        error: macroOutcome.error,
        now,
      });
    } else {
      settleRole(faction, 'macro', {
        status: macroOutcome.status,
        result: macroOutcome.result,
        error: macroOutcome.error,
        now,
        retry: false,
        cadenceMs: macroOutcome.cadenceMs,
      });
    }

    // 5. The roles that go out on the network, at most two per visit, the
    // ones whose clock is the oldest first.
    const networkOrder = ['juridictions', 'collecte', 'enrichissement'];
    const active = networkOrder
      .filter((id) => ROLE_BY_ID[id] && roleDue(faction.roles?.[id], now))
      .sort(
        (left, right) =>
          aging(faction.roles?.[left]) - aging(faction.roles?.[right]) ||
          networkOrder.indexOf(left) - networkOrder.indexOf(right),
      )
      .slice(0, FACTION_ACTIVE_ROLES);
    // Learning a register is one slow, idempotent pass every twelve hours, not a
    // share of the two network slots: a faction that has to choose between its
    // collector and its connector would never learn anything.
    if (
      faction.roles?.connecteurs &&
      roleDue(faction.roles.connecteurs, now) &&
      connectorCountries < CONNECTOR_PASS_COUNTRIES &&
      connectorSpentMs < CONNECTOR_PASS_MS
    ) {
      active.unshift('connecteurs');
      connectorCountries += 1;
    }
    faction.mission = null;

    for (const roleId of active) {
      const startedAt = Date.now();
      const running = faction.roles[roleId];
      if (running) {
        running.busy = true;
        running.startedAt = startedAt;
        faction.runningRole = roleId;
      }
      try {
        if (roleId === 'juridictions') {
          const dossier = await explore(country, {
            limit: FACTION_EXPLORE_LIMIT,
            delayMs: 800,
          });
          settleRole(faction, roleId, {
            status: 'ok',
            result: `${dossier.lastVisited || 0} juridiction(s) lue(s), ${dossier.total || 0} au dossier, ${dossier.counts?.unknown || 0} à explorer`,
            now,
          });
          missionOf(
            faction,
            roleId,
            `${dossier.lastVisited || 0} juridiction(s) lue(s)`,
            now,
          );
          creditProduction(faction, roleId, {
            units: Number(dossier.lastVisited) || 0,
            startedAt,
            detail: `${dossier.lastVisited || 0} juridiction(s) lue(s), ${dossier.total || 0} au dossier`,
          });
          result.roles.push({ role: roleId, ok: true });
        } else if (roleId === 'connecteurs') {
          const smith = connectorAgent(agents?.store);
          const connectorStartedAt = Date.now();
          if (!smith) {
            settleRole(faction, roleId, {
              status: 'open',
              result: 'base indisponible dans ce processus',
              now,
              retry: false,
              cadenceMs: 6 * 3_600_000,
            });
            result.roles.push({ role: roleId, ok: false });
            continue;
          }
          const recipe = await smith.ensure(country);
          connectorSpentMs += Date.now() - connectorStartedAt;
          const chain = recipe
            ? recipe.steps
                .map((step) => step.source + (step.detail ? '→détail' : ''))
                .join(' → ')
            : null;
          if (!recipe) {
            // No open register confirms a fiche of this country: the role stays
            // open and says why, instead of inventing an identity.
            settleRole(faction, roleId, {
              status: 'open',
              result: `aucun registre ouvert sans compte n’a confirmé une fiche de ${country}`,
              now,
              retry: false,
              cadenceMs: 6 * 3_600_000,
            });
            missionOf(faction, roleId, `registre ${country} introuvable`, now);
          } else {
            settleRole(faction, roleId, {
              status: 'ok',
              result: `recette apprise et vérifiée : ${chain}`,
              now,
            });
            missionOf(faction, roleId, `connecteur ${recipe.steps[0].source} appris`, now);
          }
          creditProduction(faction, roleId, {
            units: recipe ? 1 : 0,
            startedAt,
            detail: recipe ? `recette apprise : ${chain}` : 'aucun registre ouvert confirmé',
          });
          result.roles.push({ role: roleId, ok: Boolean(recipe) });
        } else if (roleId === 'collecte') {
          if (!agents?.runHarvestCycle)
            throw new Error('collecteur indisponible dans ce processus');
          // The faction's collection is its country army's harvest. That unit
          // owns the `army:*` tasks; the shared harvester's busy lock is not a
          // missing task. Read its measured book instead of lying to the crew.
          const armyUnit = readCountryArmyState().units?.[country] || null;
          const armyDetail = armyUnit
            ? `armée pays : ${Number(armyUnit.book) || 0} fiche(s) au carnet · récolte ${
                armyUnit.lastHarvest === 'ran'
                  ? 'OK'
                  : armyUnit.lastHarvest === 'partial'
                    ? 'partielle'
                    : armyUnit.lastHarvest === 'skipped'
                      ? 'en file'
                      : armyUnit.lastHarvest === 'error'
                        ? 'en erreur'
                        : 'non datée'
              }`
            : null;
          const harvest = await agents.runHarvestCycle({
            limit: 10,
            country,
          });
          if (harvest?.skipped) {
            if (armyUnit) {
              const retry =
                armyUnit.lastHarvest === 'partial' ||
                armyUnit.lastHarvest === 'error';
              settleRole(faction, roleId, {
                status: retry ? 'retrying' : 'ok',
                result: armyDetail,
                now,
                retry,
                cadenceMs: retry ? 0 : 15 * 60_000,
              });
            } else {
              settleRole(faction, roleId, {
                status: 'open',
                result: 'aucune tâche due pour ce pays',
                now,
                cadenceMs: 15 * 60_000,
              });
            }
          } else if (Array.isArray(harvest?.errors) && harvest.errors.length) {
            settleRole(faction, roleId, {
              status: 'retrying',
              result: `${harvest.written || 0} fiche(s) écrite(s)`,
              error: harvest.errors.join(' · '),
              now,
              retry: true,
            });
          } else {
            settleRole(faction, roleId, {
              status: 'ok',
              result: `${harvest?.written || 0} fiche(s) écrite(s) sur ${harvest?.processed || 0} source(s)`,
              now,
            });
          }
          missionOf(
            faction,
            roleId,
            armyDetail || `${harvest?.written || 0} fiche(s) récoltée(s)`,
            now,
          );
          creditProduction(faction, roleId, {
            units: Number(harvest?.written) || 0,
            startedAt,
            detail:
              armyDetail ||
              `${harvest?.written || 0} fiche(s) écrite(s) sur ${harvest?.processed || 0} source(s)`,
          });
          result.roles.push({ role: roleId, ok: true });
        } else if (readCountryArmyState().units?.[country]?.lastEnrich) {
          // Same rule for enrichment: the country unit already ran it. Report
          // the unit's measured count instead of pausing a second queue.
          const armyUnit = readCountryArmyState().units[country];
          const last = armyUnit.lastEnrich;
          const label =
            last === 'ran' ? 'OK' : last === 'skipped' ? 'en file' : 'en erreur';
          const detail = `armée pays : ${Number(armyUnit.enriched) || 0} fiche(s) enrichie(s) · ${label}`;
          settleRole(faction, roleId, {
            status:
              last === 'error'
                ? 'retrying'
                : last === 'skipped'
                  ? 'open'
                  : 'ok',
            result: detail,
            now,
            retry: last === 'error',
            cadenceMs: last === 'skipped' ? 5 * 60_000 : 0,
          });
          missionOf(faction, roleId, detail, now);
          creditProduction(faction, roleId, { units: 0, startedAt, detail });
          result.roles.push({ role: roleId, ok: last !== 'error' });
        } else {
          if (!agents?.runEnrichCycle)
            throw new Error('enrichisseur indisponible dans ce processus');
          const enrich = await agents.runEnrichCycle({ limit: 10, country });
          if (enrich?.skipped) {
            settleRole(faction, roleId, {
              status: 'open',
              result: enrich.reason || 'file d’enrichissement en pause',
              now,
              cadenceMs: 15 * 60_000,
            });
          } else if (enrich?.error) {
            settleRole(faction, roleId, {
              status: 'retrying',
              error: enrich.error,
              now,
              retry: true,
            });
          } else {
            settleRole(faction, roleId, {
              status: 'ok',
              result: `${enrich?.processed || 0} fiche(s) traitée(s)`,
              now,
            });
          }
          missionOf(
            faction,
            roleId,
            `${enrich?.processed || 0} fiche(s) enrichie(s)`,
            now,
          );
          creditProduction(faction, roleId, {
            units: Number(enrich?.processed) || 0,
            startedAt,
            detail: `${enrich?.processed || 0} fiche(s) traitée(s)`,
          });
          result.roles.push({ role: roleId, ok: true });
        }
      } catch (error) {
        const message = errorText(error);
        settleRole(faction, roleId, {
          status: 'error',
          error: message,
          now,
        });
        logFaction(faction, 'error', roleId, message, now);
        missionOf(
          faction,
          roleId,
          `échec — relance dans ${durationLabel(retryDelay(faction.roles[roleId].failures))}`,
          now,
        );
        result.roles.push({ role: roleId, ok: false, error: message });
      }
      const role = faction.roles[roleId];
      if (role) {
        role.busy = false;
        role.lastFinishedAt = Date.now();
        role.lastDurationMs = Math.max(0, Date.now() - startedAt);
      }
      if (faction.runningRole === roleId) faction.runningRole = null;
    }

    // 6. JARVIS. The pass is over: the roles that ended it with a situation the
    // crew could not clear get extra hands. JARVIS only queues here; the hands
    // run below, one at a time, and each of them finishes before it reports.
    const review = jarvisReview({
      faction,
      country,
      now,
      actionable: JARVIS_ACTIONABLE,
    });
    if (review.queued.length) {
      // JARVIS speaks in the cell before its hands move: which role it is
      // reinforcing, with which method, and why.
      for (const helper of review.queued)
        appendThread(country, {
          from: 'jarvis',
          to: `role:${helper.role}`,
          kind: 'hand',
          role: helper.role,
          status: helper.status,
          text: `${helper.label} → ${helper.role} : ${helper.mission}`,
        });
      logFaction(
        faction,
        'info',
        'jarvis',
        `${review.queued.length} main(s) en plus pour ${review.queued.map((helper) => helper.label).join(', ')} (×${review.multiplier}).`,
        now,
      );
      await runJarvisHelpers({
        faction,
        country,
        now,
        agents,
        explore,
        requeue,
        stateFile: acquisitionFile,
      });
    }

    // Idle factions still show what they are waiting for.
    if (!faction.mission) {
      const pending = FACTION_ROLES.filter((role) => role.weight > 0)
        .map((role) => ({ role, state: faction.roles[role.id] }))
        .filter(({ state }) => state && state.status !== 'ok')
        .sort((a, b) => aging(a.state) - aging(b.state))[0];
      missionOf(
        faction,
        pending?.role.id || 'veille',
        pending
          ? `en attente · ${pending.role.label.toLowerCase()} dans ${durationLabel(Math.max(0, aging(pending.state) - Date.now()))}`
          : 'tous les rôles ont répondu',
        now,
      );
    }

    faction.cycle = (faction.cycle || 0) + 1;
    faction.lastRunAt = now;
    faction.startedAt = null;
    results.push(result);
    if (persist) writeJson(path, state);
  }

  state.runs = (state.runs || 0) + 1;
  state.lastRunAt = now;
  state.revivals = Object.values(state.factions).reduce(
    (total, faction) => total + (Number(faction.revivals) || 0),
    0,
  );
  logState(
    state,
    'info',
    `${selected.length} faction(s) visitée(s) — ${results.reduce((total, row) => total + row.roles.length, 0)} rôle(s) actif(s) exécuté(s).`,
    now,
  );
  if (persist) writeJson(path, state);
  activeCountry = null;
  return {
    state,
    results,
    selected: selected.length,
    factions: selected.length,
  };
}

/** A faction's own progress: share of its weighted roles that answered. */
export function factionProgress(faction) {
  let total = 0;
  let done = 0;
  let answered = 0;
  for (const role of FACTION_ROLES) {
    if (!role.weight) continue;
    total += role.weight;
    const state = faction?.roles?.[role.id];
    if (state?.status === 'ok') {
      done += role.weight;
      answered += 1;
    } else if (state && state.status !== 'idle') {
      answered += 1;
    }
  }
  return {
    progress: total ? Math.round((done / total) * 100) : 0,
    rolesDone: FACTION_ROLES.filter(
      (role) => faction?.roles?.[role.id]?.status === 'ok',
    ).length,
    rolesAnswered: answered,
    rolesTotal: FACTION_ROLES.length,
  };
}

function factionStatus(faction) {
  const roles = Object.values(faction.roles || {});
  if (!faction.lastRunAt) return 'never';
  if (roles.some((role) => role.status === 'retrying')) return 'retrying';
  if (roles.some((role) => role.status === 'blocked')) return 'blocked';
  const meaningful = roles.filter((role) => role.weight !== 0);
  if (meaningful.length && meaningful.every((role) => role.status === 'ok'))
    return 'done';
  return 'idle';
}

function nextAttempt(faction) {
  const pending = FACTION_ROLES.filter((role) => role.weight > 0)
    .map((role) => faction.roles?.[role.id])
    .filter((role) => role && role.status !== 'ok')
    .map((role) => Number(role.nextAttemptAt) || 0)
    .filter((at) => at > 0);
  return pending.length ? Math.min(...pending) : null;
}

/**
 * Everything the screen needs, for all 218 factions. `progress` is the share of
 * roles answered — the note says so, because no collector on this machine can
 * prove that a country is covered 100 %.
 */
export function factionsStatus({
  state = readFactionState(),
  roster = buildFactionRoster(),
  acquisition = null,
  integration = null,
  book = null,
  running = factionUltronRunning(),
  startedAt: startedAtArg = runtime.startedAt,
  intervalMs = runtime.intervalMs || FACTION_INTERVAL_MS,
  now = Date.now(),
} = {}) {
  const merged = {
    ...emptyState(),
    ...state,
    factions: { ...(state.factions || {}) },
    log: [...(state.log || [])],
  };
  const counts = {
    working: 0,
    retrying: 0,
    blocked: 0,
    idle: 0,
    done: 0,
    never: 0,
  };
  let progressSum = 0;
  let revivals = 0;
  const countsByCountry = book || {};
  const rows = withBookCountries(roster || [], countsByCountry).map((entry) => {
    const faction = ensureFaction(merged, entry);
    const status =
      activeCountry === entry.country ? 'working' : factionStatus(faction);
    counts[status] = (counts[status] || 0) + 1;
    const progress = factionProgress(faction);
    progressSum += progress.progress;
    revivals += Number(faction.revivals) || 0;
    const stats = book?.[entry.country] || null;
    const unit = acquisition?.countriesStatus?.find(
      (row) => row.country === entry.country,
    );
    return {
      country: entry.country,
      name: entry.name,
      flag: entry.flag,
      color: entry.color,
      register: entry.register,
      status,
      progress: progress.progress,
      rolesDone: progress.rolesDone,
      rolesAnswered: progress.rolesAnswered,
      rolesTotal: progress.rolesTotal,
      cycle: faction.cycle || 0,
      revivals: faction.revivals || 0,
      lastRunAt: faction.lastRunAt || null,
      mission: faction.mission || null,
      nextAttemptAt: nextAttempt(faction),
      fiches: stats?.fiches || 0,
      located: stats?.located || 0,
      enriched: stats?.enriched || 0,
      census: {
        status:
          unit?.census?.status ||
          faction.roles?.recensement?.status ||
          'inconnu',
        imported: unit?.census?.imported || 0,
        mode: unit?.census?.mode || null,
        lastError: unit?.census?.lastError || null,
      },
      macro: {
        status:
          unit?.macro?.status || faction.roles?.macro?.status || 'inconnu',
        candidates: unit?.macro?.candidates || 0,
      },
      jarvis: jarvisFactionStatus(faction),
      runningRole: faction.runningRole || null,
      roles: FACTION_ROLES.map((definition) => {
        const role = faction.roles?.[definition.id] || emptyRole();
        return {
          id: definition.id,
          label: definition.label,
          kind: definition.kind,
          weight: definition.weight,
          mission: definition.mission,
          dependsOn: definition.dependsOn || [],
          busy: role.busy === true,
          status: role.status,
          attempts: role.attempts || 0,
          failures: role.failures || 0,
          lastRunAt: role.lastRunAt || null,
          nextAttemptAt: role.nextAttemptAt || null,
          lastResult: role.lastResult || null,
          lastError: role.lastError || null,
          lastDurationMs: role.lastDurationMs || null,
        };
      }),
      log: (faction.log || []).slice(-6),
    };
  });
  return {
    version: FACTIONS_VERSION,
    running,
    startedAt: startedAtArg || null,
    intervalMs,
    nextRunAt:
      merged.lastRunAt && intervalMs
        ? new Date(merged.lastRunAt + intervalMs).toISOString()
        : null,
    runs: merged.runs || 0,
    lastRunAt: merged.lastRunAt || null,
    countries: rows.length,
    autoLimit: FACTIONS_PER_CYCLE,
    progress: rows.length ? Math.round(progressSum / rows.length) : 0,
    counts,
    revivals,
    roles: FACTION_ROLES.map((role) => ({ ...role })),
    jarvis: jarvisTotals(Object.values(merged.factions || {})),
    factions: rows,
    log: (merged.log || []).slice(-12),
    note: 'Une faction par pays, dirigée par son Ultron. L’avancement est la part des rôles qui ont répondu — jamais une couverture du pays : aucun registre de cette machine ne prouve 100 % des entreprises. Un rôle en échec est replanifié avec un délai croissant (2 min → 1 h) et l’Ultron redemande au recensement de reprendre un pays parqué.',
  };
}

/** One country's faction, for the detail screen and the “réveiller” button. */
export function factionDetail(country, options = {}) {
  const code = String(country || '')
    .toUpperCase()
    .slice(0, 2);
  const status = factionsStatus(options);
  return status.factions.find((row) => row.country === code) || null;
}

// A single runtime, shared across Vite's module graphs, so a reload cannot start
// a second Ultron writing the same state file.
const RUNTIME = Symbol.for('sextant.factions.runtime');
const runtime = (globalThis[RUNTIME] ??= {
  timer: null,
  interval: null,
  inFlight: null,
  startedAt: null,
  intervalMs: FACTION_INTERVAL_MS,
  agents: null,
});

export function factionUltronRunning() {
  return Boolean(runtime.timer || runtime.interval || runtime.inFlight);
}

/**
 * Start the Ultron loop. It is the supervisor of the country acquisition army,
 * not a second acquisition army: it reads that army's state, relaunches the
 * countries it parked, and runs the bounded roles the army does not own.
 */
export function startFactionUltron({
  agents = null,
  intervalMs: requestedInterval = Number(
    process.env.GEV_FACTIONS_INTERVAL_MS,
  ) || FACTION_INTERVAL_MS,
  initialDelayMs = Number(process.env.GEV_FACTIONS_DELAY_MS) ||
    FACTION_DELAY_MS,
  limitFactions = Number(process.env.GEV_FACTIONS_PER_CYCLE) ||
    FACTIONS_PER_CYCLE,
} = {}) {
  if (process.env.STARNET_LEGACY_LOOPS !== '1')
    return factionsStatus({ running: false, book: bookCounts(agents?.store) });
  if (process.env.GEV_FACTIONS === '0')
    return factionsStatus({ running: false, book: bookCounts(agents?.store) });
  runtime.agents = agents || runtime.agents;
  if (runtime.timer || runtime.interval || runtime.inFlight)
    return factionsStatus({
      running: true,
      book: bookCounts(agents?.store),
    });
  runtime.intervalMs = Math.max(
    60_000,
    Number(requestedInterval) || FACTION_INTERVAL_MS,
  );
  runtime.startedAt = new Date().toISOString();
  const run = () => {
    if (runtime.inFlight) return;
    runtime.inFlight = Promise.resolve()
      .then(() =>
        runFactionCycle({
          agents: runtime.agents,
          limitFactions,
          integration: factionIntegrationSnapshot(),
        }),
      )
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
  return factionsStatus({
    running: true,
    startedAt: runtime.startedAt,
    intervalMs: runtime.intervalMs,
    book: bookCounts(agents?.store),
  });
}

export function stopFactionUltron({ store = null } = {}) {
  if (runtime.timer) clearTimeout(runtime.timer);
  if (runtime.interval) clearInterval(runtime.interval);
  runtime.timer = null;
  runtime.interval = null;
  runtime.inFlight = null;
  runtime.startedAt = null;
  activeCycle = null;
  activeCountry = null;
  return factionsStatus({ running: false, book: bookCounts(store) });
}

/** Inject the integration inventory once, when the provider has it. */
export function setFactionIntegrationSnapshot(integration) {
  runtime.integration = integration || null;
  return runtime.integration;
}

export function factionIntegrationSnapshot() {
  return runtime.integration || null;
}
