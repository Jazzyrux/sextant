/**
 * The project's intentions, as data.
 *
 * A road map written in a chat is worth nothing at three in the morning: nobody
 * reads it, nothing measures it, and the code that is supposed to advance it is
 * a list of `if` branches somebody has to maintain. Here an intention is a JSON
 * file with three parts — what was asked, what is measured, what the night shift
 * may do about it — and the app reads every file it finds at each pass.
 *
 * Consequences that matter:
 *  - adding a goal is dropping a `.json` in `data/intentions/` (shipped with the
 *    project) or `.gev/intentions/` (written at runtime). No code, no release;
 *  - an intention can only measure something the inventory already counts, so
 *    the board cannot claim a progress it did not observe: an unknown measure is
 *    reported as unknown, never as done or failed;
 *  - an intention with no action is legitimate. It names a procedure the team
 *    can forge, and says so rather than pretending to act.
 *
 * Format, every field but `id` and `ask` optional:
 *
 *   {
 *     "id": "chaque-pays-sa-recette",
 *     "priority": 100,
 *     "ask": "chaque pays du carnet doit avoir sa recette",
 *     "check": { "measure": "withoutRecipe", "op": "==", "value": 0 },
 *     "action": { "kind": "wake-country", "over": "withoutRecipe" },
 *     "skill": {
 *       "slug": "apprendre-un-registre",
 *       "description": "…",
 *       "module": "services/starnet/agents/connectorSmith.js",
 *       "notes": ["…"]
 *     }
 *   }
 *
 * `measure` is a field of `stewardInventory`: a key of its `totals`, or the name
 * of one of its lists (its length is then measured). `op` is one of the five
 * comparison operators. `action.kind` is one of the two things the night shift
 * can actually do: `wake-country` (wake the faction of the first country of the
 * `over` list, biggest first) and `forge-skill` (write the missing SKILL.md).
 */

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export const INTENT_VERSION = 1;

/** Shipped goals, then the ones the app wrote for itself. First file wins. */
export const INTENT_DIRS = Object.freeze(['data/intentions', '.gev/intentions']);

/** Mathematics, not a domain branch: five operators, nothing else. */
const OPS = Object.freeze({
  '==': (left, right) => left === right,
  '>=': (left, right) => left >= right,
  '<=': (left, right) => left <= right,
  '>': (left, right) => left > right,
  '<': (left, right) => left < right,
});

/** The value of a measure, read from the inventory. `null` when it is not one. */
function measureOf(inventory, name) {
  const totals = inventory?.totals || {};
  const total = Number(totals[name]);
  if (Number.isFinite(total)) return total;
  const list = inventory?.[name];
  if (Array.isArray(list)) return list.length;
  return null;
}

function intentDirs(directories) {
  if (directories) return directories;
  const fromEnv = String(process.env.GEV_INTENT_DIRS || '')
    .split(/[;,]/)
    .map((entry) => entry.trim())
    .filter(Boolean);
  return fromEnv.length ? fromEnv : [...INTENT_DIRS];
}

/**
 * Every intention on disk, highest priority first. A file that is not an
 * intention is reported, not silently dropped: a typo in a goal must be visible.
 */
export function readIntents({ directories = null } = {}) {
  const intents = [];
  const rejected = [];
  for (const dir of intentDirs(directories)) {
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
        if (!raw || typeof raw !== 'object' || !raw.id || !raw.ask) {
          rejected.push({ file, reason: 'id et ask sont requis' });
          continue;
        }
        intents.push({
          ...raw,
          id: String(raw.id),
          ask: String(raw.ask),
          priority: Number(raw.priority) || 0,
          source: file,
        });
      } catch (error) {
        rejected.push({ file, reason: String(error?.message || error).slice(0, 200) });
      }
    }
  }
  intents.sort(
    (left, right) => right.priority - left.priority || left.id.localeCompare(right.id),
  );
  return { intents, rejected };
}

/**
 * One intention against the inventory, as the screen and the planner read it.
 *
 * `met` is `true`, `false`, or `null` when the measure is unknown: an intention
 * the app cannot measure is not "done", and saying so is the point.
 */
export function evaluateIntent(intent, inventory, source = null) {
  const report = {
    id: intent.id,
    priority: Number(intent.priority) || 0,
    ask: intent.ask,
    action: intent.action || null,
    skill: intent.skill || null,
    source: source || intent.source || null,
    met: null,
    measure: null,
  };
  const check = intent.check || null;
  if (!check) {
    report.problem = 'aucune mesure déclarée';
    return report;
  }
  const value = measureOf(inventory, check.measure);
  if (value === null) {
    report.problem = `mesure inconnue : ${check.measure}`;
    return report;
  }
  const op = OPS[check.op || '=='];
  if (!op) {
    report.problem = `opérateur inconnu : ${check.op}`;
    return report;
  }
  report.measure = {
    name: check.measure,
    value,
    op: check.op || '==',
    target: Number(check.value) || 0,
  };
  report.met = op(value, report.measure.target);
  return report;
}

export function evaluateIntents(intents = [], inventory = {}) {
  return intents.map((intent) => evaluateIntent(intent, inventory));
}

/**
 * The SKILL.md body, written from the intention and the numbers of the day.
 *
 * Nothing here is written per skill: the title, the procedure and the file it
 * points at all come from the JSON, and the measurement comes from the
 * inventory. A new intention therefore produces a real skill without a line of
 * code, which is the whole point.
 */
export function intentSkill(intent, inventory = {}) {
  const skill = intent.skill || {};
  // Called with a raw intention or with an already evaluated one (the planner
  // reads the report): both carry `measure`, so both produce the same body.
  const report = intent.measure || intent.check
    ? intent.measure
      ? intent
      : evaluateIntent(intent, inventory, intent.source)
    : evaluateIntent(intent, inventory, intent.source);
  const notes = Array.isArray(skill.notes) ? skill.notes.filter(Boolean) : [];
  const measure = report.measure;
  const lines = [
    `# ${String(skill.description || intent.ask).trim()}`,
    '',
    String(intent.ask).trim(),
    '',
    '## Ce que le projet mesure',
    '',
    measure
      ? `\`${measure.name}\` vaut ${measure.value} aujourd’hui ; l’intention \`${intent.id}\` demande \`${measure.op} ${measure.target}\`. Ce chiffre est lu dans l’état du projet, jamais estimé.`
      : `Aucune mesure exploitable pour cette intention (${report.problem || 'pas de contrôle'}).`,
    '',
    '## Où c’est dans le code',
    '',
    skill.module
      ? `\`${skill.module}\``
      : 'à déclarer dans le fichier d’intention, champ `skill.module`.',
    '',
    '## Procédure',
    '',
    ...(notes.length ? notes.map((note) => `- ${note}`) : ['- reste à écrire.']),
    '',
    '## Ce qu’il ne faut pas faire',
    '',
    '- inventer une valeur : une fiche sans source ne vaut pas une fiche.',
    '- réécrire un chiffre pour faire passer l’intention : la mesure est relue à chaque passage.',
    '',
  ];
  return lines.join('\n');
}
