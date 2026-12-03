/**
 * The night shift: an agent team whose job is to grow the project without me.
 *
 * The factual layer already runs 24/7 (the acquisition army, the factions, the
 * connector smith). What it never did was *look at itself*: notice that a
 * hundred countries still have no recipe, that a learned recipe was never
 * cross-checked, that three factions keep reporting the same situation, that
 * the same procedure is being rediscovered by hand every time. This module is
 * that team.
 *
 * Its four roles are real work, not labels:
 *
 *   archiviste  reads the state (recipes, factions, skills) and names the gaps
 *   forgeron    writes the missing skill, in the standard SKILL.md format,
 *               from what was observed — never from a guess
 *   batisseur   puts the biggest country without a recipe back to work, by
 *               waking its own faction (the country keeps its own crew)
 *   greffier    keeps the append-only log and the day book
 *
 * What it will not do: invent a number, write a skill it cannot ground in a
 * file or a function of this repository, or claim that a country is covered.
 * One heavy action per pass; the pass is bounded by `maxActions`.
 */

import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { evaluateIntents, intentSkill, readIntents } from './intents.js';
import { actionForMeasure, readRoadmap } from './roadmap.js';
import {
  probeModule,
  probeRoadmap,
  readEvidence,
  recordProbe,
} from './roadmapProbe.js';
import {
  CODER_ATTEMPTS,
  applyDrafts,
  loadKeptModules,
  planCodeTasks,
  readCodeLedger,
  readLoaded,
  recordCode,
} from './codeSmith.js';
import { countFiles, trainingStatus } from './trainingSet.js';
import {
  REPAIR_COOLDOWN_MS,
  diagnose,
  emptyRepairLedger,
  readRepairLedger,
  recordRepair,
  repairsOf,
  repairSkillBody,
} from './factionRepair.js';

export const STEWARD_VERSION = 1;
export const STEWARD_INTERVAL_MS = 20 * 60_000;
// Three: waking a country is slow, while the dataset/training and the graph are
// file-level work measured in milliseconds. Two slots let the wake and one of
// them run; the third is what keeps the other one from starving.
export const STEWARD_MAX_ACTIONS = 3;
export const STEWARD_LOG_LINES = 300;
// The journal is the shift's only clock, so it is kept long enough for a ten
// role team to still be visible in it at three actions per pass.
export const STEWARD_ACTIONS_KEPT = 120;

// Which role carries which intention. The rotation reads this map to give the
// pass to the role that has waited longest, so a ten-role team is not served by
// the same three roles every time.
const ROLE_OF_INTENT = Object.freeze({
  'cross-check': 'verificateur',
  'build-training-set': 'dresseur',
  'graph-company': 'cartographe',
  'probe-roadmap': 'sentinelle',
  'wake-country': 'batisseur',
  'forge-skill': 'forgeron',
  'repair-role': 'mecanicien',
});

/**
 * The act an intention asks for, from its own declaration or from its measure.
 *
 * An intention written before the measure→action table existed has no `action`
 * field: it was adopted and then ignored by every pass. Deriving the act from
 * the measure makes those files live instead of dead, without rewriting them.
 */
function actionOf(intent) {
  const declared = intent?.action?.kind
    ? {
        kind: String(intent.action.kind),
        ...(intent.action.over ? { over: String(intent.action.over) } : {}),
      }
    : null;
  return declared || actionForMeasure(intent?.check?.measure || intent?.measure?.name);
}

export const STEWARD_ROLES = Object.freeze([
  {
    id: 'archiviste',
    label: 'Archiviste',
    mission: 'lire l’état réel — recettes, factions, compétences — et nommer ce qui manque',
  },
  {
    id: 'forgeron',
    label: 'Forgeron',
    mission: 'écrire la compétence manquante au format SKILL.md, à partir de ce qui a été observé',
  },
  {
    id: 'mecanicien',
    label: 'Mécanicien',
    mission:
      'diagnostiquer un rôle bloqué depuis son message, sonder la capacité du dépôt, écrire la leçon et remettre le rôle au travail',
  },
  {
    id: 'programmeur',
    label: 'Programmeur',
    mission:
      'écrire le module qu’un item réclame, le charger pour de vrai, rejouer son test et ne garder le fichier que si rien ne régresse',
  },
  {
    id: 'batisseur',
    label: 'Bâtisseur',
    mission: 'remettre au travail la faction du plus gros pays sans recette',
  },
  {
    id: 'verificateur',
    label: 'Vérificateur',
    mission:
      'recouper une recette apprise sur un seul spécimen en la rejouant sur une autre entreprise',
  },
  {
    id: 'cartographe',
    label: 'Cartographe',
    mission:
      'écrire le graphe d’une société à partir de ce que le carnet sait déjà, et le garder daté',
  },
  {
    id: 'dresseur',
    label: 'Dresseur',
    mission:
      'écrire le dataset de fine-tuning à partir des traces de collecte, et refuser d’écrire du vide',
  },
  {
    id: 'sentinelle',
    label: 'Sentinelle',
    mission:
      'charger pour de vrai les modules que la feuille de route déclare, et écrire la preuve — un fichier présent n’est pas un item livré',
  },
  {
    id: 'greffier',
    label: 'Greffier',
    mission: 'tenir le journal du quart et le carnet de ce qui a changé',
  },
]);

const SKILL_ROOT = () => process.env.GEV_SKILL_DIR || '.agents/skills';

const slugOf = (name) =>
  String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);

const list = (value) => (Array.isArray(value) ? value : []);

export function emptyStewardState() {
  return {
    version: STEWARD_VERSION,
    passes: 0,
    lastPassAt: null,
    lastPassMs: null,
    lastInventory: null,
    wakes: {},
    actions: [],
    skills: [],
    log: [],
  };
}

export function readStewardState(file) {
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8'));
    if (!raw || typeof raw !== 'object') return emptyStewardState();
    const state = {
      ...emptyStewardState(),
      ...raw,
      actions: list(raw.actions),
      skills: list(raw.skills),
      log: list(raw.log),
    };
    // Older states kept a second clock beside the journal. The journal is the
    // only one now: a copy left behind would disagree with it after a restart.
    delete state.served;
    return state;
  } catch {
    return emptyStewardState();
  }
}

/** When each role last acted, read from the journal the pass already keeps. */
export function servedFromActions(actions = []) {
  const served = {};
  for (const entry of list(actions)) {
    if (!entry?.role) continue;
    const at = Number(entry.at) || 0;
    served[entry.role] = Math.max(Number(served[entry.role]) || 0, at);
  }
  return served;
}

function writeStewardState(file, state) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(state, null, 2), 'utf8');
}

/** The skills already forged, by reading the standard skill folders. */
export function readSkills(root = SKILL_ROOT()) {
  try {
    return readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => {
        const file = join(root, entry.name, 'SKILL.md');
        let description = null;
        try {
          const text = readFileSync(file, 'utf8');
          description =
            /^description:\s*(.+)$/m.exec(text)?.[1]?.trim() || null;
        } catch {
          description = null;
        }
        return { slug: entry.name, description, path: file };
      })
      .sort((left, right) => left.slug.localeCompare(right.slug));
  } catch {
    return [];
  }
}

/**
 * What the project looks like right now, from its own artefacts. No database
 * query, no network: the connector directory and the factions payload are the
 * two things the team needs, and both are already produced by the app.
 */
export function stewardInventory({
  connectors = null,
  factions = null,
  // The book's census state: a blocked census is a role that failed, and its
  // message is the only thing a repair can start from.
  acquisition = null,
  // The book itself, so the freshness of the dataset is measured once, here.
  store = null,
  // The road map's items with their measured status: what is left to build.
  codeItems = null,
  // What the programmer already drafted, so an abandoned item is not retried.
  code = null,
  // Whether a model is configured. `null` means "not measured here", which is
  // not the same as "available": only an explicit false stops a draft.
  codeModel = null,
  skillRoot = SKILL_ROOT(),
  // Read by default: the road map's probes are part of the project's state, and
  // an inventory that forgot them could not measure the goal that asks for proof.
  roadmap = undefined,
  evidence = undefined,
} = {}) {
  const plan = roadmap === undefined ? readRoadmap() : roadmap;
  const ledger = evidence === undefined ? readEvidence() : evidence;
  const recipes = list(connectors?.countries).map((entry) => ({
    country: String(entry.country || '').toUpperCase(),
    crossChecked:
      entry.crossChecked ?? Boolean(entry.verifiedOn),
    steps: list(entry.steps),
  }));
  const withRecipe = recipes
    .filter((entry) => entry.steps.length > 0)
    .map((entry) => entry.country);
  const uncrossChecked = recipes
    .filter((entry) => entry.steps.length > 0 && !entry.crossChecked)
    .map((entry) => entry.country);
  const known = new Set(withRecipe);
  const rows = list(factions?.factions);
  const withoutRecipe = rows
    .filter((row) => !known.has(String(row.country || '').toUpperCase()))
    .map((row) => ({
      country: String(row.country || '').toUpperCase(),
      name: row.name || null,
      fiches: Number(row.fiches) || 0,
    }))
    .filter((row) => row.fiches > 0)
    .sort((left, right) => right.fiches - left.fiches || left.country.localeCompare(right.country));
  // Every role that failed, with what its message actually says. The census is
  // read too: `veille` reports "0 ligne(s)", and the reason lives one level
  // down, in the acquisition unit's own error.
  const stuck = new Map();
  const addStuck = (country, role, status, reason, failures) => {
    const entry = diagnose(reason);
    if (!entry) return;
    const key = `${country}:${role}`;
    if (stuck.has(key)) return;
    stuck.set(key, {
      country,
      role,
      status,
      reason: String(reason).slice(0, 300),
      failures: Number(failures) || 0,
      family: entry.family,
      module: entry.module,
      signature: entry.signature,
      repairable: entry.repairable,
      needsHuman: entry.needsHuman,
    });
  };
  for (const row of rows) {
    const country = String(row.country || '').toUpperCase();
    for (const role of list(row.roles)) {
      if (role.status !== 'blocked' && role.status !== 'retrying') continue;
      addStuck(
        country,
        role.id,
        role.status,
        role.lastError || role.lastResult || null,
        role.failures,
      );
    }
  }
  for (const [code, unit] of Object.entries(acquisition?.countries || {})) {
    const census = unit?.census;
    if (!census?.lastError) continue;
    if (census.status !== 'blocked' && census.status !== 'partial') continue;
    addStuck(code, 'recensement', census.status, census.lastError, census.attempts);
  }
  const blockedRoles = [...stuck.values()];
  const training = trainingStatus({ store });
  const skills = readSkills(skillRoot);
  // The next item worth a draft: neither delivered nor `blocked` (a licence is
  // not a code problem), and not already abandoned by the ledger.
  const codeTasks = planCodeTasks(codeItems, { ledger: code || readCodeLedger() });
  // The road map's probes: what an agent must load before an item can claim to
  // be more than a filename. `roadmapUnproven` is the part the shift can fix.
  const probeItems = list(plan?.phases)
    .flatMap((phase) => list(phase.items))
    .filter((item) => item?.proof?.probe?.module);
  const probedItems = probeItems.filter((item) => ledger?.probes?.[item.id]);
  // A module that loads has not been shown to work: its own suite is what says
  // so. `unexercised` and `stale` keep the sentinelle coming back, instead of a
  // count that froze the day the last import succeeded.
  const EXERCISE_STALE_MS = 24 * 3_600_000;
  const roadmapUnexercised = probedItems.filter(
    (item) => !ledger?.probes?.[item.id]?.exercised?.ran,
  ).length;
  const roadmapExercised = probedItems.filter(
    (item) => ledger?.probes?.[item.id]?.exercised?.ok,
  ).length;
  const roadmapStale =
    probedItems.length > 0 &&
    Date.now() - (Number(ledger?.at) || 0) > EXERCISE_STALE_MS;
  const roadmapBroken = probeItems.filter(
    (item) => ledger?.probes?.[item.id]?.ok === false,
  );
  // A role that waits its turn is not stuck; a role that retries is.
  const stuckRoles = blockedRoles.filter((role) => role.status === 'retrying').length;
  return {
    at: Date.now(),
    skillRoot,
    recipes: recipes.filter((entry) => entry.steps.length > 0),
    withRecipe,
    uncrossChecked,
    withoutRecipe,
    blockedRoles,
    codeTasks,
    training,
    skills,
    totals: {
      countries: rows.length,
      withRecipe: withRecipe.length,
      withoutRecipe: withoutRecipe.length,
      uncrossChecked: uncrossChecked.length,
      blockedRoles: blockedRoles.length,
      // Split on what the shift can actually do about it: a broken download is
      // a repair, a missing licence is a decision. Mixing them hid both.
      blockedRepairable: blockedRoles.filter((role) => role.repairable).length,
      blockedNeedsHuman: blockedRoles.filter((role) => role.needsHuman).length,
      stuckRoles,
      skills: skills.length,
      graphs: countFiles(process.env.GEV_GRAPH_DIR || '.gev/graphs', '.json'),
      trainingStale: training.stale ? 1 : 0,
      datasets: training.datasets,
      roadmapItems: probeItems.length,
      roadmapProbed: probedItems.length,
      roadmapUnproven: probeItems.length - probedItems.length,
      roadmapUnexercised,
      roadmapExercised,
      roadmapStale: roadmapStale ? 1 : 0,
      roadmapBroken: roadmapBroken.length,
      codeTasks: codeTasks.length,
      // Items nothing can observe: no proof at all, and no human decision that
      // would explain it. The programmer cannot make them pass by writing a
      // file, so the screen says so instead of counting a draft as progress.
      codeUnobservable: list(codeItems).filter(
        (item) =>
          !item?.proof &&
          !(typeof item?.blocked === 'string' && item.blocked.trim()),
      ).length,
      codeModel: codeModel === null ? null : Boolean(codeModel),
    },
  };
}

const money = (value) => new Intl.NumberFormat('fr-FR').format(Number(value) || 0);

const messageOf = (error) => String(error?.message || error).slice(0, 240);

/**
 * A country woken twice in a row would take the whole night shift: the biggest
 * country without a recipe stays the biggest until it has one. A wake is
 * therefore remembered and not repeated for six hours.
 */
export const STEWARD_WAKE_COOLDOWN_MS = 6 * 3_600_000;

/**
 * Where the night shift spends this pass.
 *
 * The intentions — JSON files, not branches — say what is missing and what may
 * be done about it. This function only orders what it is allowed to do: write
 * the missing procedure first (it is cheap and it makes the gap readable), then
 * wake the faction of a country that still has no recipe. The pass is bounded.
 */
export function planSteward(
  inventory,
  {
    wakes = {},
    repairs = null,
    served = {},
    now = Date.now(),
    cooldownMs = STEWARD_WAKE_COOLDOWN_MS,
    repairCooldownMs = REPAIR_COOLDOWN_MS,
  } = {},
) {
  const present = new Set((inventory.skills || []).map((skill) => skill.slug));
  // A planner orders what the state says; it does not read the disk behind the
  // caller's back. The pass hands it the ledger it just read.
  const ledger = repairs || emptyRepairLedger();
  const actions = [];
  // A country this plan already woke is not available for a second intention:
  // two goals naming the same measure used to schedule the same wake twice.
  const plannedWakes = new Set();
  const wokenRecently = (country) =>
    plannedWakes.has(country) ||
    now - (Number(wakes[country]) || 0) <= cooldownMs;
  const wakeAction = (intent, country, fiches) => {
    plannedWakes.add(country);
    return {
      role: 'batisseur',
      kind: 'wake-country',
      country,
      intent: intent?.id || null,
      title: `remet ${country} (${money(fiches)} fiches) au travail`,
      body: null,
    };
  };

  // A role that has never succeeded is the first thing worth a pass: repairing
  // it is what lets the collection, the census and the graph move at all. One
  // repair per pass, and one per signature per six hours, so the shift learns
  // instead of retrying the same dead end every twenty minutes.
  // One shape for a repair, used by the automatic sweep and by an intention
  // that asks for it: an adopted "blockedRoles" item is served by the same
  // mecanicien action, not by a second one.
  const dueForRepair = (role) => {
    if (!role?.repairable || !role.signature) return false;
    const known = repairsOf(ledger, role.signature);
    // `lastAt` is 0 for a signature never repaired: it is due now, whatever
    // the clock says.
    return !known.exhausted && (!known.lastAt || now - known.lastAt > repairCooldownMs);
  };
  const repairAction = (role) => ({
    role: 'mecanicien',
    kind: 'repair-role',
    country: role.country,
    factionRole: role.role,
    signature: role.signature,
    family: role.family,
    module: role.module,
    reason: role.reason,
    slug: `reparer-${role.signature}`,
    attempt: repairsOf(ledger, role.signature).attempts + 1,
    title: `répare ${role.role} de ${role.country} (${role.family})`,
    body: null,
  });
  const repair = (inventory.blockedRoles || []).find(dueForRepair);
  if (repair) {
    actions.push(repairAction(repair));
    if (actions.length >= STEWARD_MAX_ACTIONS) return actions;
  }

  // Writing code is the only gesture that turns "a file is there" into "it
  // works": one draft per pass, ordered before waking a country, and the ledger
  // decides when an item has earned its two attempts and is left alone.
  // A pass that would draft without a model would spend the item's two attempts
  // on a refusal. The tasks are still counted; the draft waits for the key.
  const codeTask =
    inventory.totals?.codeModel === false ? null : (inventory.codeTasks || [])[0];
  if (codeTask) {
    actions.push({
      role: 'programmeur',
      kind: 'write-code',
      item: codeTask.id,
      itemTitle: codeTask.title,
      module: codeTask.module,
      dir: codeTask.dir,
      tests: codeTask.tests,
      exports: codeTask.exports,
      observedByProbe: codeTask.observedByProbe === true,
      ask: codeTask.ask,
      title: `écrit ${codeTask.module || `${codeTask.dir}${codeTask.id}.js`} pour « ${codeTask.title} »`,
      body: null,
    });
    if (actions.length >= STEWARD_MAX_ACTIONS) return actions;
  }

  // Three slots, ten roles: the role that waited longest is served first, and
  // an intention's priority only orders what is left. A role never served has
  // waited since the beginning, so it is due now.
  const servedAt = (role) => Number(served[role]) || 0;
  // A procedure that is not written yet is the forgeron's work, whatever the
  // intention is about. Once it exists, the intention is served by its own role:
  // a forge that would only rewrite an existing file must not take a slot.
  const missingSkill = (intent) =>
    intent.skill?.slug && !present.has(intent.skill.slug)
      ? String(intent.skill.slug)
      : null;
  const roleFor = (intent) =>
    missingSkill(intent) ? 'forgeron' : ROLE_OF_INTENT[actionOf(intent)?.kind] || null;
  const ordered = [...list(inventory.intents)].sort(
    (left, right) =>
      servedAt(roleFor(left)) - servedAt(roleFor(right)) ||
      (Number(right.priority) || 0) - (Number(left.priority) || 0) ||
      String(left.id).localeCompare(String(right.id)),
  );

  // One intention becomes at most one action. A kind with no target yields
  // nothing: an intention is not an order to act regardless.
  const actionFor = (intent) => {
    // The act comes from the intention, or from its measure when the file was
    // written before the measure→action table existed. That is what made an
    // adopted item trigger nothing at all.
    const act = actionOf(intent);
    const kind = act?.kind;
    const slug = missingSkill(intent);
    if (slug) {
      return {
        role: 'forgeron',
        kind: 'forge-skill',
        slug,
        intent: intent.id,
        title: `forge la compétence ${slug} (${intent.id})`,
        body: intentSkill(intent, inventory),
        description: intent.skill.description,
      };
    }
    if (kind === 'cross-check') {
      const country = (inventory.uncrossChecked || [])[0];
      return country
        ? {
            role: 'verificateur',
            kind,
            country,
            intent: intent.id,
            title: `recoupe la recette ${country} sur une seconde entreprise`,
            body: null,
          }
        : null;
    }
    if (kind === 'build-training-set') {
      return {
        role: 'dresseur',
        kind,
        intent: intent.id,
        title: 'écrit le dataset de fine-tuning depuis les traces de collecte',
        body: null,
      };
    }
    if (kind === 'graph-company') {
      return {
        role: 'cartographe',
        kind,
        intent: intent.id,
        title: 'écrit le graphe d’une société du carnet',
        body: null,
      };
    }
    if (kind === 'probe-roadmap') {
      const missing = Number(inventory.totals?.roadmapUnproven) || 0;
      return missing
        ? {
            role: 'sentinelle',
            kind,
            intent: intent.id,
            title: `charge ${missing} module(s) de la feuille de route pour vérifier qu’ils tiennent`,
            body: null,
          }
        : null;
    }
    if (kind === 'wake-country') {
      const rows = inventory[String(act?.over || 'withoutRecipe')];
      const target = list(rows).find(
        (row) => row.country && !wokenRecently(row.country),
      );
      return target ? wakeAction(intent, target.country, target.fiches) : null;
    }
    // The sweep above already planned the first due repair: an intention that
    // asks for one is satisfied by that action, not by a duplicate.
    if (kind === 'repair-role') {
      if (actions.some((entry) => entry.kind === 'repair-role')) return null;
      const role = (inventory.blockedRoles || []).find(dueForRepair);
      return role ? repairAction(role) : null;
    }
    return null;
  };

  // A country without a recipe is the cheapest real progress the shift can
  // make, so its turn is kept even when the intention queue fills every slot.
  // As a fallback for an empty plan only, it was never reached: the intention
  // that wakes a country sorts behind the roles that just worked, so three
  // fresh intentions every pass left the next country waiting forever.
  const dueCountry = (inventory.withoutRecipe || []).find(
    (row) => row.country && !wokenRecently(row.country),
  );
  for (const intent of ordered) {
    // `met` is null when the measure is unknown: an intention the app cannot
    // measure is neither an order nor a success, so it is not acted upon.
    if (intent.met !== false) continue;
    const action = actionFor(intent);
    if (!action) continue;
    actions.push(action);
    if (actions.length >= STEWARD_MAX_ACTIONS) break;
  }

  // A module the road map declares and nobody loads is only a filename.
  // Loading it is a measurement, not a goal to wait for, and it is what lets a
  // module the programmer just kept move from `present` to `loaded`. It comes
  // last, so it never takes the slot a repair or a missing procedure needs.
  const unproven = Number(inventory.totals?.roadmapUnproven) || 0;
  const unexercised = Number(inventory.totals?.roadmapUnexercised) || 0;
  const stale = Number(inventory.totals?.roadmapStale) || 0;
  if ((unproven > 0 || unexercised > 0 || stale) && actions.length < STEWARD_MAX_ACTIONS) {
    actions.push({
      role: 'sentinelle',
      kind: 'probe-roadmap',
      intent: null,
      title: unproven
        ? `charge ${unproven} module(s) de la feuille de route pour vérifier qu’ils tiennent`
        : unexercised
          ? `exerce ${unexercised} module(s) chargé(s) par leur propre suite`
          : 're-exerce les modules chargés : la dernière preuve a plus de 24 h',
      body: null,
    });
    if (actions.length >= STEWARD_MAX_ACTIONS) return actions;
  }

  // The slot the intentions left for it: the country due after the cooldown of
  // the one woken before, in the same order the inventory publishes. When the
  // intentions left none and planned no wake of their own, the rotation takes
  // the last slot: a procedure still being forged, or a country the plan
  // already wakes, is what may legitimately defer it.
  const plansWake = actions.some((entry) => entry.kind === 'wake-country');
  const forging = actions.some(
    (entry) => entry.kind === 'forge-skill' || entry.kind === 'repair-role',
  );
  if (dueCountry && !plansWake && !forging) {
    if (actions.length >= STEWARD_MAX_ACTIONS) actions.pop();
    actions.push(wakeAction(null, dueCountry.country, dueCountry.fiches));
  }
  return actions.slice(0, STEWARD_MAX_ACTIONS);
}

function skillFile(root, slug) {
  return join(root, slug, 'SKILL.md');
}

/** Write a skill in the standard format; refuses to overwrite an existing one. */
export function forgeSkill(
  { slug, description, body },
  { root = SKILL_ROOT() } = {},
) {
  const name = slugOf(slug);
  if (!name) throw new TypeError('une compétence a besoin d’un nom');
  const file = skillFile(root, name);
  if (existsSync(file)) return { slug: name, file, created: false };
  mkdirSync(dirname(file), { recursive: true });
  const front = [
    '---',
    `name: ${name}`,
    `description: ${String(description || '').replace(/\n/g, ' ').slice(0, 300)}`,
    '---',
    '',
  ].join('\n');
  writeFileSync(file, `${front}${String(body || '').trim()}\n`, 'utf8');
  return { slug: name, file, created: true };
}

/**
 * Append a dated lesson to an existing skill, never rewriting what it says.
 * A repair that failed is knowledge too: the next pass must not redo it.
 */
export function amendSkill({ slug, section }, { root = SKILL_ROOT() } = {}) {
  const name = slugOf(slug);
  const file = skillFile(root, name);
  if (!existsSync(file)) return { slug: name, file, amended: false };
  const text = readFileSync(file, 'utf8');
  if (text.includes(section)) return { slug: name, file, amended: false };
  writeFileSync(file, `${text.replace(/\s+$/, '')}\n${section}\n`, 'utf8');
  return { slug: name, file, amended: true };
}

/**
 * Run one pass of the night shift. `wake(country)` is the only way it touches
 * the outside world; everything else is reading and writing local files.
 */
async function runStewardPass({
  connectors = null,
  factions = null,
  acquisition = null,
  store = null,
  stateFile = process.env.GEV_STEWARD_FILE || '.gev/steward/state.json',
  logFile = process.env.GEV_STEWARD_LOG || '.gev/steward/log.ndjson',
  repairsFile = process.env.GEV_STEWARD_REPAIRS || '.gev/steward/repairs.json',
  codeFile = process.env.GEV_CODE_LEDGER || '.gev/smith/ledger.json',
  // The road map is read by default; a caller that measures something else (a
  // test) may hand its own, so a pass never probes the real 39 modules by
  // accident.
  roadmap: roadmapPlan = null,
  codeItems = null,
  codeModel = null,
  draft = null,
  skillRoot = SKILL_ROOT(),
  intentDirs = null,
  wake = null,
  revive = null,
  crossCheck = null,
  graphify = null,
  buildTrainingSet = null,
  now = Date.now(),
  persist = true,
} = {}) {
  const started = Date.now();
  const state = readStewardState(stateFile);
  const { intents } = readIntents({ directories: intentDirs });
  const roadmap = roadmapPlan || readRoadmap();
  const evidence = readEvidence();
  const inventory = stewardInventory({
    connectors,
    factions,
    acquisition,
    store,
    codeItems,
    code: readCodeLedger(codeFile),
    codeModel,
    skillRoot,
    roadmap,
    evidence,
  });
  // The board is measured against the state this pass just read, never against
  // the intentions’ own prose.
  inventory.intents = evaluateIntents(intents, inventory);
  const wakes = { ...(state.wakes || {}) };
  // The journal is the only clock: the last time each role acted is already in
  // `actions`, so the rotation holds no state of its own to drift from it.
  const served = servedFromActions(state.actions);
  const actions = planSteward(inventory, {
    wakes,
    repairs: readRepairLedger(repairsFile),
    served,
    now,
  });
  const done = [];
  // `extra` may carry the country or the faction role, never the shift's own
  // role: the journal must say who worked, not whose work was unblocked.
  const record = (action, ok, detail, extra = {}) =>
    done.push({
      ...extra,
      role: action.role,
      kind: action.kind,
      title: action.title,
      ok,
      detail,
      at: now,
    });
  // What other passes claimed, read at wake time: a faction cycle lasts about a
  // minute, so two passes started together would otherwise pick the same
  // biggest country and wake it twice.
  const takenRecently = (country) =>
    now - (Number(readStewardState(stateFile).wakes?.[country]) || 0) <=
    STEWARD_WAKE_COOLDOWN_MS;
  for (const action of actions) {
    if (action.kind === 'forge-skill') {
      try {
        const written = forgeSkill(action, { root: skillRoot });
        record(
          action,
          true,
          written.created
            ? `écrite : ${written.file}`
            : 'déjà présente, rien écrasé',
          { path: written.file, created: written.created },
        );
      } catch (error) {
        record(action, false, messageOf(error));
      }
      continue;
    }
    if (action.kind === 'repair-role') {
      // The capability is loaded for real before anything is written: blaming a
      // module that does not load would be a guess, and a guess is not a repair.
      const probe = action.module ? probeModule(action.module) : null;
      // Re-read the diagnosis from the message rather than trusting a copy:
      // the family and the gesture must come from the same reading.
      const diagnosis = diagnose(action.reason) || {
        signature: action.signature,
        family: action.family,
        module: action.module,
        mechanic: null,
      };
      const body = repairSkillBody({
        country: action.country,
        factionRole: action.factionRole,
        reason: action.reason,
        diagnosis,
        probe,
        attempt: action.attempt,
      });
      const lesson = `- ${new Date(now).toISOString().slice(0, 16).replace('T', ' ')} — tentative ${action.attempt} : ${
        probe
          ? probe.ok
            ? `capacité chargée (${probe.exports} export(s))`
            : `capacité en échec (${String(probe.error || 'sans message').slice(0, 120)})`
          : 'pas de capacité à sonder'
      }`;
      let skill = { file: null, created: false, amended: false };
      try {
        skill = forgeSkill(
          {
            slug: action.slug,
            description: `${action.family} : ${action.reason}`,
            body,
          },
          { root: skillRoot },
        );
        if (!skill.created) {
          const amended = amendSkill(
            { slug: action.slug, section: `\n${lesson}` },
            { root: skillRoot },
          );
          skill = { ...skill, amended: amended.amended };
        }
      } catch (error) {
        record(action, false, messageOf(error), {
          country: action.country,
          factionRole: action.factionRole,
        });
        continue;
      }
      const state = recordRepair(
        repairsFile,
        {
          signature: action.signature,
          family: action.family,
          module: action.module,
          country: action.country,
          factionRole: action.factionRole,
          ok: probe?.ok ?? false,
          detail: lesson.slice(4),
        },
        { now },
      );
      let revived = null;
      try {
        revived = revive
          ? await revive(action.country, action.factionRole)
          : { revived: false, reason: 'aucune faction joignable dans ce processus' };
      } catch (error) {
        revived = { revived: false, reason: messageOf(error) };
      }
      record(
        action,
        probe?.ok !== false,
        [
          `${action.family} · ${action.signature}`,
          skill.created
            ? `leçon écrite : ${skill.file}`
            : skill.amended
              ? 'leçon existante complétée'
              : 'leçon déjà à jour',
          revived?.revived
            ? `${action.factionRole} de ${action.country} remis au travail`
            : String(revived?.reason || 'rôle non relancé'),
          state.exhausted
            ? `après ${state.attempts} tentative(s) : voie épuisée, elle ne sera plus retentée`
            : `tentative ${state.attempts}/${3}`,
        ].join(' · '),
        { country: action.country, factionRole: action.factionRole, skill: skill.file },
      );
      continue;
    }
    if (action.kind === 'write-code') {
      const task = {
        id: action.item,
        title: action.itemTitle || action.item,
        ask: action.ask,
        dir: action.dir,
        module: action.module,
        tests: action.tests,
        exports: action.exports,
        observedByProbe: action.observedByProbe === true,
      };
      if (!draft) {
        record(action, false, 'aucun modèle joignable dans ce processus');
        continue;
      }
      let proposed;
      try {
        proposed = await draft(task);
      } catch (error) {
        proposed = { ok: false, reason: messageOf(error) };
      }
      if (!proposed?.ok) {
        // A refusal that came from the provider — no key, HTTP 410, a timeout —
        // says nothing about whether this item can be written. It is logged,
        // retried after a short pause, and never spends one of the item's two
        // attempts; only a draft that was refused on its merits does.
        const counted = proposed?.transport !== true;
        const given = recordCode(
          codeFile,
          {
            id: task.id,
            ok: false,
            detail: proposed?.reason || 'aucun fichier proposé',
            counted,
          },
          { now },
        );
        record(
          action,
          false,
          `${proposed?.reason || 'aucun fichier proposé'} — ${
            counted
              ? `tentative ${given.attempts}/${CODER_ATTEMPTS}${
                  given.exhausted ? ' : item abandonné' : ''
                }`
              : 'panne de fournisseur, réessai après pause, aucune tentative consommée'
          }`,
          { item: task.id },
        );
        continue;
      }
      // The gate owns the verdict: it probes the module, runs the item's test,
      // and puts every byte back when either fails. A refusal is handed back
      // once, with the real message: an item is worth a second draft, not a
      // second attempt — most refusals here are one detail the model can fix.
      let applied = applyDrafts(task, proposed.files, { now });
      let repaired = false;
      if (!applied.ok) {
        const feedback = [applied.reason, applied.checks?.tests?.error || '']
          .filter(Boolean)
          .join(' — ')
          .slice(0, 800);
        let retry = null;
        try {
          retry = await draft(task, { feedback });
        } catch {
          retry = null;
        }
        if (retry?.ok) {
          const second = applyDrafts(task, retry.files, { now });
          applied = second;
          repaired = second.ok;
        }
      }
      // The gate imported the module once; a probe item's evidence is written
      // in the same pass, so the item moves with its file instead of waiting
      // for a separate probe that nothing scheduled.
      let load = null;
      if (applied.ok) {
        try {
          const probe = applied.checks?.probe ||
            probeModule(applied.module, { exports: task.exports });
          if (task.observedByProbe)
            load = recordProbe(task.id, { ...probe, module: applied.module }, { now });
        } catch {
          load = null;
        }
      }
      const state = recordCode(
        codeFile,
        {
          id: task.id,
          ok: applied.ok,
          detail: applied.ok
            ? `écrit ${applied.module} (${applied.bytes} octets, ${applied.checks?.tests?.passed || '?'} test(s) verts)`
            : applied.reason,
          module: applied.module,
          tests: applied.tests,
          passed: applied.checks?.tests?.passed ?? null,
          sha: applied.sha,
        },
        { now },
      );
      record(
        action,
        applied.ok,
        applied.ok
          ? `${applied.module} écrit · ${applied.bytes} octets · sha ${String(applied.sha).slice(0, 12)} · ${applied.checks?.tests?.passed || '?'} test(s) verts${load ? ` · chargé (${load.exports} export(s))` : ''} · item ${task.id} (${proposed.model || 'modèle'})`
          : `${applied.reason}${
              repaired ? ' — corrigé au second brouillon' : ''
            }${
              applied.clean
                ? ' — fichiers remis à l’identique'
                : ' — ATTENTION : restauration incomplète'
            } — tentative ${state.attempts}/${CODER_ATTEMPTS}${
              state.exhausted ? ' : item abandonné' : ''
            }`,
        { item: task.id, module: applied.module || null },
      );
      continue;
    }
    if (action.kind === 'cross-check') {
      if (!crossCheck) {
        record(action, false, 'aucun connecteur joignable dans ce processus');
        continue;
      }
      try {
        const result = await crossCheck(action.country);
        record(
          action,
          result.status === 'recoupée' || result.status === 'déjà recoupée',
          `${action.country} : ${result.status}`,
          { country: action.country, verifiedOn: result.verifiedOn || null },
        );
      } catch (error) {
        record(action, false, messageOf(error), { country: action.country });
      }
      continue;
    }
    if (action.kind === 'build-training-set') {
      if (!buildTrainingSet) {
        record(action, false, 'aucun carnet joignable dans ce processus');
        continue;
      }
      try {
        const set = await buildTrainingSet();
        const model = !set.model
          ? ''
          : set.model.trained
            ? ` · modèle ${(set.model.accuracy * 100).toFixed(1)} % contre ${(set.model.baseline.share * 100).toFixed(1)} % pour la classe majoritaire « ${set.model.baseline.label} » (${set.model.lift > 0 ? '+' : ''}${(set.model.lift * 100).toFixed(1)} pts)`
            : ` · pas de modèle : ${set.model.reason}`;
        record(
          action,
          set.written === true || set.unchanged === true,
          set.written
            ? `dataset : ${set.train} entraînement + ${set.validation} validation (+${set.added.train}/+${set.added.validation} ce passage ; ${set.traces} traces, ${set.outcomes} résultats)${model}`
            : set.reason,
          set.written ? { datasets: set.files } : {},
        );
      } catch (error) {
        record(action, false, messageOf(error));
      }
      continue;
    }
    if (action.kind === 'graph-company') {
      if (!graphify) {
        record(action, false, 'aucun carnet joignable dans ce processus');
        continue;
      }
      try {
        const graph = await graphify();
        record(
          action,
          !graph.reason,
          graph.reason
            ? graph.reason
            : `graphe écrit : ${graph.file} (${graph.nodes} nœuds, ${graph.edges} liens)`,
          { graph: graph.id || null },
        );
      } catch (error) {
        record(action, false, messageOf(error));
      }
      continue;
    }
    if (action.kind === 'probe-roadmap') {
      try {
        const probe = await probeRoadmap(roadmap.phases);
        record(
          action,
          probe.broken.length === 0,
          `${probe.ok}/${probe.inspected ?? probe.probed} module(s) chargés · ${
            probe.exercised || 0
          } exercés par leur suite${
            probe.exercising?.length
              ? `, ${probe.exercising.length} suite(s) rouge(s)`
              : ''
          }${probe.broken.length ? `, ${probe.broken.length} en échec` : ''}`,
          {
            probed: probe.probed,
            broken: probe.broken.map((row) => ({ id: row.id, error: row.error })),
          },
        );
      } catch (error) {
        record(action, false, messageOf(error));
      }
      continue;
    }
    if (!wake) {
      record(action, false, 'aucune faction joignable dans ce processus');
      continue;
    }
    if (takenRecently(action.country)) {
      record(action, false, 'déjà réveillée par un autre passage', {
        country: action.country,
      });
      continue;
    }
    try {
      await wake(action.country);
      wakes[action.country] = now;
      record(action, true, `faction ${action.country} réveillée`, {
        country: action.country,
      });
    } catch (error) {
      record(action, false, messageOf(error), { country: action.country });
    }
  }
  const next = {
    ...state,
    version: STEWARD_VERSION,
    passes: (state.passes || 0) + 1,
    lastPassAt: now,
    lastPassMs: Date.now() - started,
    lastInventory: inventory,
    wakes: Object.fromEntries(
      Object.entries(wakes)
        .sort((left, right) => right[1] - left[1])
        .slice(0, 60),
    ),
    actions: [...done, ...(state.actions || [])].slice(0, STEWARD_ACTIONS_KEPT),
    skills: readSkills(skillRoot),
    log: [
      ...(state.log || []),
      {
        at: now,
        pass: (state.passes || 0) + 1,
        missing: inventory.totals,
        actions: done.map((entry) => ({
          role: entry.role,
          title: entry.title,
          ok: entry.ok,
        })),
      },
    ].slice(-20),
  };
  if (persist) {
    try {
      writeStewardState(stateFile, next);
      mkdirSync(dirname(logFile), { recursive: true });
      appendFileSync(
        logFile,
        `${JSON.stringify({ at: now, inventory: inventory.totals, actions: done })}\n`,
        'utf8',
      );
    } catch {
      // The pass happened; only its trace failed.
    }
  }
  return { inventory, actions: done, state: next };
}

// One pass at a time in this process: a hot reload, a manual run and the timer
// must not start three shifts that each wake the same country.
let passing = false;

export async function stewardCycle(options = {}) {
  if (passing) {
    const state = readStewardState(
      options.stateFile ||
        process.env.GEV_STEWARD_FILE ||
        '.gev/steward/state.json',
    );
    return {
      skipped: 'un passage est déjà en cours',
      actions: [],
      inventory: state.lastInventory,
      state,
    };
  }
  passing = true;
  try {
    return await runStewardPass(options);
  } finally {
    passing = false;
  }
}

/** What the dedicated screen reads. */
export function stewardStatus({
  stateFile = process.env.GEV_STEWARD_FILE || '.gev/steward/state.json',
  skillRoot = SKILL_ROOT(),
  intentDirs = null,
  running = false,
  intervalMs = STEWARD_INTERVAL_MS,
} = {}) {
  const state = readStewardState(stateFile);
  const skills = readSkills(skillRoot);
  const { intents } = readIntents({ directories: intentDirs });
  // What the programmer actually kept, read from its ledger rather than from
  // the shift's own prose: a draft, a green suite and its hash are the only
  // things that count as a module written.
  const ledger = readCodeLedger();
  const tasks = Object.values(ledger.tasks || {});
  const kept = tasks.filter((task) => task.applied);
  const lastKept = [...ledger.log].reverse().find((entry) => entry.ok) || null;
  // The green test count is read from the attempt that was kept, never
  // defaulted to zero: four modules written before the field existed showed
  // thirty passing tests as nothing at all. What has no count is counted as
  // unknown, not as zero — and it is displayed as such.
  const passedOf = (task) => {
    const rows = list(task.attempts).filter(
      (entry) =>
        entry?.passed !== null &&
        entry?.passed !== undefined &&
        Number.isFinite(Number(entry.passed)),
    );
    return rows.length ? Number(rows.at(-1).passed) : null;
  };
  const output = {
    kept: kept.length,
    attempts: tasks.reduce((sum, task) => sum + list(task.attempts).length, 0),
    testsPassed: kept.reduce((sum, task) => sum + (passedOf(task) || 0), 0),
    testsUncounted: kept.filter((task) => passedOf(task) === null).length,
    // What is kept is loaded for real after each pass; this is that trace, not
    // a count of files.
    loaded: readLoaded(),
    lastAt: Number(lastKept?.at) || null,
    lastDetail: lastKept?.detail || null,
  };
  return {
    version: STEWARD_VERSION,
    running,
    intervalMs,
    nextPassAt: state.lastPassAt ? state.lastPassAt + intervalMs : null,
    passes: state.passes || 0,
    lastPassAt: state.lastPassAt || null,
    lastPassMs: state.lastPassMs || null,
    roles: STEWARD_ROLES.map((role) => ({ ...role })),
    inventory: state.lastInventory || null,
    // The screen shows what each goal will trigger, including for the files
    // written before the measure→action table: a goal that names no act gets
    // its act from its own measure.
    intents: evaluateIntents(intents, state.lastInventory || {}).map((intent) => ({
      ...intent,
      act: actionOf(intent),
    })),
    wakes: state.wakes || {},
    served: servedFromActions(state.actions),
    output,
    // Who worked, and when, straight from the journal: the screen shows the
    // shift's real activity instead of its intentions.
    roster: STEWARD_ROLES.map((role) => {
      const last = (state.actions || []).find((entry) => entry.role === role.id);
      return {
        id: role.id,
        label: role.label,
        lastAt: last ? Number(last.at) || null : null,
        lastTitle: last?.title || null,
        lastOk: last ? Boolean(last.ok) : null,
      };
    }),
    actions: (state.actions || []).slice(0, 24),
    log: (state.log || []).slice(-10).reverse(),
    skills,
    skillRoot,
    note:
      'Quart de nuit : dix rôles lisent l’état du projet, écrivent ce qui manque, chargent les modules et recoupent les recettes. Le journal ne retient que ce qui a réellement eu lieu, et aucun chiffre n’y entre s’il n’existe pas dans un fichier.',
  };
}

let timer = null;
let running = false;
let lastContext = null;

/**
 * Start the shift. `context` is a function returning `{connectors, factions,
 * wake}`; it is called at each pass so the team reads fresh data without this
 * module depending on the providers.
 */
export function startSteward({
  context,
  intervalMs = Number(process.env.GEV_STEWARD_INTERVAL_MS) ||
    STEWARD_INTERVAL_MS,
} = {}) {
  lastContext = context || null;
  if (process.env.STARNET_LEGACY_LOOPS !== '1')
    return stewardStatus({ running: false });
  if (timer) return stewardStatus({ running });
  const tick = async () => {
    if (running || !lastContext) return;
    running = true;
    try {
      const data = await lastContext();
      await stewardCycle(data || {});
      // Load what was kept, for real, after every pass: a module nobody imports
      // is a file, and the screen must not call it produced.
      try {
        loadKeptModules();
      } catch {
        // The next pass tries again; the load is a proof, not a requirement.
      }
    } catch {
      // A pass that cannot read the state leaves the next one to try again.
    } finally {
      running = false;
    }
  };
  timer = setInterval(tick, intervalMs);
  timer.unref?.();
  // One pass soon after the server starts, so the screen is not empty.
  setTimeout(tick, 8_000).unref?.();
  return stewardStatus({ running: true, intervalMs });
}

export function stopSteward() {
  if (timer) clearInterval(timer);
  timer = null;
  return stewardStatus({ running: false });
}

export function stewardRunning() {
  return Boolean(timer);
}

export { SKILL_ROOT };
