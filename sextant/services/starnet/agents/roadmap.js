/**
 * The road map, as data.
 *
 * A road map in a chat, a PDF or a slide is a photograph: it ages the moment it
 * is written and nothing in the app can tell whether an item is done. Here a
 * phase is a file and an item declares **how it is observed** — a file that must
 * exist, or a measurement the app already produces. The status is therefore
 * recomputed at every read, and an item nobody can observe says so instead of
 * pretending to be finished.
 *
 * What this module refuses to do:
 *  - claim a progress it did not measure: an item with no observation is
 *    `unmeasured`, never "done";
 *  - hide a dependency: an item that needs a licence, a key or a human decision
 *    is `blocked`, with the reason written by hand in its file;
 *  - keep a goal unreachable: an item may carry an `intent`, and `adoptItem`
 *    writes it as a real intention for the night shift. The road map drives the
 *    team, not the other way round.
 *
 * Format, in `data/roadmap/` (shipped) or `.gev/roadmap/` (written at runtime):
 *
 *   {
 *     "phase": 1,
 *     "id": "fondation-mondiale",
 *     "label": "Phase 1 — Fondation mondiale",
 *     "window": "0–3 mois",
 *     "gate": "100 questions d'or, 90 % avec source",
 *     "items": [
 *       {
 *         "id": "ingestion-bulk",
 *         "title": "Ingestion bulk avec lineage",
 *         "ask": "un dump ingéré reste rejouable et auditable",
 *         "pillar": "données",
 *         "source": "prompt maître §45.5",
 *         "proof": { "file": "services/starnet/agents/bulkImport.js" }
 *       }
 *     ]
 *   }
 *
 * `proof` is one of:
 *   { "file": "…" }                                   the code exists
 *   { "measure": "withoutRecipe", "op": "==", "value": 0 }   a real count
 *
 * `blocked` is a sentence (licence, key, human decision) and wins over `todo`.
 * `note` explains an item nobody observes yet, instead of letting it look done.
 * `intent` turns the item into an executable goal:
 *   { "measure": "blockedRoles", "op": "==", "value": 0,
 *     "action": "forge-skill",
 *     "skill": { "slug": "…", "description": "…", "module": "…" } }
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export const ROADMAP_VERSION = 1;

/** Shipped road map first, then the one the app writes for itself. */
export const ROADMAP_DIRS = Object.freeze(['data/roadmap', '.gev/roadmap']);

/** Where an adopted item becomes a goal the night shift can serve. */
export const INTENT_DIR = '.gev/intentions';

/**
 * The status ladder, from proved to unknown.
 *
 * `present` and `loaded` are deliberately **not** deliveries: a file in the
 * repository, even one an agent imported, is not a feature that works. Only
 * `shipped` — a measurement the app produces — counts in the progress figure.
 */
export const ROADMAP_STATUSES = Object.freeze([
  'shipped',
  'partial',
  'loaded',
  'present',
  'broken',
  'todo',
  'blocked',
  'unmeasured',
]);

/** The statuses that count as delivered. One. */
const DELIVERED = Object.freeze(['shipped']);

/**
 * Which role of the night shift acts on which kind of act, and what the screen
 * may promise. One table, used by the planner and by the report: an item the
 * road map lets you adopt must name the role that will do something.
 */
export const ACTION_ROLES = Object.freeze({
  'wake-country': {
    role: 'batisseur',
    label: 'réveille la faction d’un pays sans recette',
  },
  'cross-check': {
    role: 'verificateur',
    label: 'recoupe une recette sur une seconde entreprise',
  },
  'repair-role': {
    role: 'mecanicien',
    label: 'répare un rôle bloqué et le remet au travail',
  },
  'probe-roadmap': {
    role: 'sentinelle',
    label: 'charge et exerce les modules déclarés',
  },
  'forge-skill': {
    role: 'forgeron',
    label: 'forge la compétence manquante',
  },
  'build-training-set': {
    role: 'dresseur',
    label: 'écrit le jeu d’entraînement depuis les traces',
  },
  'graph-company': {
    role: 'cartographe',
    label: 'écrit le graphe d’une société du carnet',
  },
});

/**
 * The measure an act can move. Only what a role really does appears here: an
 * item whose measure is not in this table cannot be adopted, because adopting
 * it would write a file no one acts on — the exact bug that made every button
 * answer "objectif adopté" while nothing happened.
 */
export const MEASURE_ACTIONS = Object.freeze({
  withoutRecipe: { kind: 'wake-country', over: 'withoutRecipe' },
  uncrossChecked: { kind: 'cross-check' },
  blockedRoles: { kind: 'repair-role' },
  blockedRepairable: { kind: 'repair-role' },
  stuckRoles: { kind: 'repair-role' },
});

export function actionForMeasure(measure) {
  const found = MEASURE_ACTIONS[String(measure || '')] || null;
  return found ? { ...found } : null;
}

/** What the screen shows next to an action: the role, in words. */
export function triggerOf(action) {
  const info = ACTION_ROLES[String(action?.kind || '')] || null;
  if (!info) return null;
  return {
    kind: String(action.kind),
    over: action.over ? String(action.over) : null,
    role: info.role,
    label: info.label,
  };
}

const OPS = Object.freeze({
  '==': (left, right) => left === right,
  '>=': (left, right) => left >= right,
  '<=': (left, right) => left <= right,
  '>': (left, right) => left > right,
  '<': (left, right) => left < right,
});

function directories(dirs) {
  if (dirs) return dirs;
  const fromEnv = String(process.env.GEV_ROADMAP_DIRS || '')
    .split(/[;,]/)
    .map((entry) => entry.trim())
    .filter(Boolean);
  return fromEnv.length ? fromEnv : [...ROADMAP_DIRS];
}

function measureOf(facts, name) {
  const value = Number(facts?.[name]);
  return Number.isFinite(value) ? value : null;
}

/**
 * Every phase on disk, in phase order.
 *
 * A file that is not a phase is reported with its reason: a typo in the road
 * map must be visible, not silently dropped from the progress count.
 */
export function readRoadmap({ directories: dirs = null } = {}) {
  const phases = [];
  const rejected = [];
  for (const dir of directories(dirs)) {
    if (!existsSync(dir)) continue;
    let names = [];
    try {
      names = readdirSync(dir)
        .filter((name) => name.endsWith('.json'))
        .sort();
    } catch (error) {
      rejected.push({ file: dir, reason: String(error?.message || error).slice(0, 200) });
      continue;
    }
    for (const name of names) {
      const file = join(dir, name);
      try {
        const raw = JSON.parse(readFileSync(file, 'utf8'));
        if (!raw || typeof raw !== 'object' || !raw.id || !raw.label) {
          rejected.push({ file, reason: 'id et label sont requis' });
          continue;
        }
        if (!Array.isArray(raw.items) || !raw.items.length) {
          rejected.push({ file, reason: 'aucun item : une phase vide n’est pas une phase' });
          continue;
        }
        phases.push({
          ...raw,
          phase: Number(raw.phase) || 0,
          id: String(raw.id),
          label: String(raw.label),
          window: raw.window ? String(raw.window) : null,
          gate: raw.gate ? String(raw.gate) : null,
          items: raw.items.map((item) => ({ ...item, id: String(item.id) })),
          source: file,
        });
      } catch (error) {
        rejected.push({ file, reason: String(error?.message || error).slice(0, 200) });
      }
    }
  }
  phases.sort((left, right) => left.phase - right.phase || left.id.localeCompare(right.id));
  return { phases, rejected };
}

/**
 * One item against the observations the app can really make.
 *
 * `blocked` only applies while the proof is not already verified: a licence that
 * arrived yesterday must not keep an item red forever.
 */
export function evaluateItem(item, facts = {}, { evidence = null } = {}) {
  const report = {
    id: String(item?.id || ''),
    title: String(item?.title || item?.id || ''),
    ask: String(item?.ask || ''),
    pillar: item?.pillar ? String(item.pillar) : null,
    source: item?.source ? String(item.source) : null,
    proof: item?.proof || null,
    intent: item?.intent || null,
    status: 'unmeasured',
    reason: null,
    measure: null,
  };
  const proof = item?.proof || null;
  // A file in the repository is not a working feature. It is `present` — the
  // code exists, nothing observed it running — and it never counts as delivered.
  if (proof?.file) {
    report.status = existsSync(String(proof.file)) ? 'present' : 'todo';
    report.reason = report.status === 'present'
      ? `${proof.file} est dans le dépôt — comportement non prouvé`
      : `${proof.file} n’existe pas`;
    return report;
  }
  // A probe is an agent loading the module and checking what it exposes. It is
  // stronger than a filename and still not a measure: `loaded` when an agent
  // ran it, `broken` when it does not even import, `present` while nobody ran.
  if (proof?.probe?.module) {
    const module = String(proof.probe.module);
    report.probe = { module, exports: Array.isArray(proof.probe.exports) ? proof.probe.exports : [] };
    if (!existsSync(module)) {
      report.status = 'todo';
      report.reason = `${module} n’existe pas`;
      return report;
    }
    const seen = evidence?.probes?.[report.id] || null;
    if (!seen) {
      report.status = 'present';
      report.reason = `${module} présent, jamais chargé par un agent`;
      return report;
    }
    const exercise = seen.exercised || null;
    report.evidence = {
      at: Number(seen.at) || null,
      loadedAt: Number(seen.loadedAt ?? seen.at) || null,
      ok: Boolean(seen.ok),
      exercise,
    };
    if (!seen.ok) {
      report.status = 'broken';
      report.reason = `le module ne se charge pas : ${String(seen.error || 'erreur inconnue').slice(0, 160)}`;
      return report;
    }
    report.status = 'loaded';
    const when = new Date(seen.at).toISOString().slice(0, 16).replace('T', ' ');
    const proves = `${Number(seen.exports) || 0} export(s) — comportement non mesuré`;
    report.reason = exercise?.ok
      ? `chargé le ${when} · ${Number(seen.exports) || 0} export(s) · exercé par sa propre suite : ${Number(exercise.passed) || 0} test(s) verts le ${new Date(Number(exercise.at) || seen.at).toISOString().slice(0, 16).replace('T', ' ')}`
      : exercise?.ran
        ? `chargé le ${when} · ${Number(seen.exports) || 0} export(s) · sa suite échoue : ${Number(exercise.failed) || 0} échec(s) — ${String(exercise.error || 'sans message').slice(0, 120)}`
        : `chargé le ${when} : ${proves}`;
    return report;
  }
  if (proof?.measure) {
    const value = measureOf(facts, proof.measure);
    if (value === null) {
      report.reason = `mesure inconnue : ${proof.measure}`;
      return report;
    }
    const op = OPS[proof.op || '=='];
    if (!op) {
      report.reason = `opérateur inconnu : ${proof.op}`;
      return report;
    }
    const target = Number(proof.value) || 0;
    report.measure = { name: proof.measure, value, op: proof.op || '==', target };
    const met = op(value, target);
    report.status = met ? 'shipped' : 'partial';
    report.reason = `${proof.measure} = ${value} (attente ${proof.op || '=='} ${target})`;
    return report;
  }
  report.reason = item?.blocked
    ? String(item.blocked)
    : item?.note
      ? String(item.note)
      : 'aucune observation déclarée : rien ne peut affirmer que c’est fait';
  if (item?.blocked) report.status = 'blocked';
  return report;
}

/** The facts a road map item may be measured against, from what already exists. */
export function factsFrom({ subjects = null, inventory = null, intents = [] } = {}) {
  const totals = subjects?.totals || {};
  const stew = inventory?.totals || {};
  const facts = {
    subjects: Number(totals.subjects),
    subjectsMeasured: Number(totals.measured),
    subjectUnits: Number(totals.units),
    countries: Number(stew.countries),
    withRecipe: Number(stew.withRecipe),
    withoutRecipe: Number(stew.withoutRecipe),
    uncrossChecked: Number(stew.uncrossChecked),
    blockedRoles: Number(stew.blockedRoles),
    stuckRoles: Number(stew.stuckRoles),
    skills: Number(stew.skills),
    intents: Array.isArray(intents) ? intents.length : Number.NaN,
  };
  for (const [key, value] of Object.entries(facts))
    if (!Number.isFinite(value)) delete facts[key];
  return facts;
}

/**
 * The whole road map, measured. `progress` counts proved items over declared
 * items — a ratio of observations, not an estimate of effort.
 */
export function roadmapReport(
  phases = [],
  facts = {},
  { at = Date.now(), evidence = null, adopted = null } = {},
) {
  const rows = phases.map((phase) => {
    const items = phase.items
      .map((item) => evaluateItem(item, facts, { evidence }))
      .map((item) => ({
        ...item,
        adopted: adopted ? adopted.has(item.id) : false,
        // What the "adopter" button would really trigger, or why it cannot be
        // offered at all. The screen has no other source for that promise.
        adopt: adoptability(item),
      }));
    const count = (status) => items.filter((item) => item.status === status).length;
    return {
      phase: phase.phase,
      id: phase.id,
      label: phase.label,
      window: phase.window,
      gate: phase.gate,
      source: phase.source,
      items,
      totals: {
        items: items.length,
        shipped: count('shipped'),
        partial: count('partial'),
        loaded: count('loaded'),
        present: count('present'),
        broken: count('broken'),
        todo: count('todo'),
        blocked: count('blocked'),
        unmeasured: count('unmeasured'),
        adoptable: items.filter((item) => item.intent && item.status !== 'shipped').length,
      },
      // Only `shipped` counts. Code that exists but was never observed running
      // is `present`, and it stays out of this number on purpose.
      progress: items.length
        ? Math.round((count('shipped') / items.length) * 100)
        : null,
      adopted: items.filter((item) => item.adopted).length,
      adoptedDead: items.filter((item) => item.adopted && !item.adopt?.ok).length,
    };
  });
  const all = rows.flatMap((row) => row.items);
  const count = (status) => all.filter((item) => item.status === status).length;
  // What a proof can even reach: a measure can change state, a probe stops at
  // `loaded`, a filename stops at `present`, and no proof is not a plan. Without
  // this split, an item that can never be proved looked like work in progress.
  const proofs = { measure: 0, probe: 0, file: 0, none: 0 };
  const exercised = all.filter((item) => item.evidence?.exercise?.ok).length;
  const exercising = all.filter(
    (item) => item.evidence?.exercise?.ran && !item.evidence.exercise.ok,
  ).length;
  for (const item of all) {
    proofs[
      item.proof?.measure
        ? 'measure'
        : item.proof?.probe?.module
          ? 'probe'
          : item.proof?.file
            ? 'file'
            : 'none'
    ] += 1;
  }
  return {
    at,
    version: ROADMAP_VERSION,
    phases: rows,
    totals: {
      phases: rows.length,
      items: all.length,
      proofs,
      shipped: count('shipped'),
      partial: count('partial'),
      loaded: count('loaded'),
      present: count('present'),
      broken: count('broken'),
      todo: count('todo'),
      blocked: count('blocked'),
      unmeasured: count('unmeasured'),
      // A module that loads is not a module that works: these two say how many
      // were actually run by their own suite, and how many failed it.
      exercised,
      exercising,
      adopted: all.filter((item) => item.adopted).length,
      adoptedDead: all.filter((item) => item.adopted && !item.adopt?.ok).length,
      adoptable: all.filter((item) => item.adopt?.ok && item.status !== 'shipped').length,
    },
    facts,
    note:
      'Un item est livré seulement si une mesure tenue le prouve. Un fichier dans le dépôt est « présent », un module chargé par un agent est « chargé » : ni l’un ni l’autre ne compte. Aucun pourcentage d’effort, aucun item coché à la main.',
  };
}

/**
 * The intention file an item becomes. `null` when the item cannot be a goal.
 *
 * An item that already declares a `proof.measure` is a measurable goal: its
 * own proof is the check, so adopting it needs no second declaration. But a
 * check is not an act: when the measure has no action in `MEASURE_ACTIONS`,
 * this returns `null` and the item is refused, instead of writing an intention
 * file the planner can only skip — which is why every adoption used to change
 * nothing at all.
 */
export function intentionFromItem(item, { priority = 50 } = {}) {
  const intent = item?.intent || null;
  const check = intent?.measure
    ? {
        measure: String(intent.measure),
        op: String(intent.op || '=='),
        value: Number(intent.value) || 0,
      }
    : item?.proof?.measure
      ? {
          measure: String(item.proof.measure),
          op: String(item.proof.op || '=='),
          value: Number(item.proof.value) || 0,
        }
      : null;
  if (!check) return null;
  const action = intent?.action
    ? { kind: String(intent.action), ...(intent.over ? { over: String(intent.over) } : {}) }
    : actionForMeasure(check.measure);
  // A goal nothing acts on is a dead file: refuse it here, and let the screen
  // say why, rather than accepting it and doing nothing at the next pass.
  if (!action) return null;
  return {
    id: `roadmap-${item.id}`,
    priority: Number(intent?.priority) || priority,
    ask: String(item.ask || item.title || item.id),
    check,
    action,
    skill: intent?.skill || null,
    roadmap: {
      item: String(item.id),
      title: String(item.title || item.id),
      source: item.source || null,
    },
  };
}

/** The items that already have an intention on disk, read from its own files. */
export function adoptedIds({ directory = INTENT_DIR } = {}) {
  try {
    return readdirSync(directory)
      .map((name) => /^roadmap-(.+)\.json$/.exec(name)?.[1] || null)
      .filter(Boolean);
  } catch {
    return [];
  }
}

/**
 * Can this item be adopted, and what would happen? One answer, used by the
 * button, the API and the report: no screen may promise an action the planner
 * would not take.
 */
export function adoptability(item) {
  const measurable = Boolean(item?.intent?.measure || item?.proof?.measure);
  if (!measurable)
    return {
      ok: false,
      action: null,
      trigger: null,
      reason:
        'cet item n’a pas d’objectif mesurable : aucune action du quart ne peut le faire avancer',
    };
  const intention = intentionFromItem(item);
  if (!intention)
    return {
      ok: false,
      action: null,
      trigger: null,
      reason: `la mesure « ${
        item?.intent?.measure || item?.proof?.measure
      } » n’a aucune action dans le quart : l’adopter n’écrirait qu’un fichier mort`,
    };
  return {
    ok: true,
    action: intention.action,
    trigger: triggerOf(intention.action),
    reason: null,
  };
}

/**
 * Adopt a road map item: write its intention so the night shift measures it and
 * acts. Refusals are sentences, not silent no-ops — an item with no measurable
 * goal, or one whose measure no role can move, cannot be adopted, and saying so
 * is the point.
 */
export function adoptItem(item, { directory = INTENT_DIR, priority = 50 } = {}) {
  const verdict = adoptability(item);
  if (!verdict.ok) return { ok: false, reason: verdict.reason };
  if (item?.status === 'shipped')
    return { ok: false, reason: 'cet item est déjà vérifié : il n’y a rien à demander' };
  const intention = intentionFromItem(item, { priority });
  const file = join(directory, `${intention.id}.json`);
  if (existsSync(file))
    return { ok: false, file, reason: 'cette intention existe déjà' };
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(intention, null, 2)}\n`, 'utf8');
  return { ok: true, file, intention, trigger: triggerOf(intention.action) };
}
