/**
 * The programmer: the only role of the night shift that writes code.
 *
 * The other roles read, forge skills, wake a country and prove modules load.
 * None of them can move an item from "a file exists" to "it works", because that
 * needs a file to be written — so this module does exactly that, and nothing
 * else:
 *
 *   planCodeTasks   picks the next item that is neither shipped nor `blocked`
 *                   (a licence or a human decision is not a code problem) and
 *                   that the ledger has not abandoned;
 *   draftPrompt     builds the prompt from the item's own prose, the module it
 *                   replaces and one sibling module as the house style;
 *   extractDrafts   reads back the fenced blocks the model returned, and only
 *                   those that carry their own path;
 *   applyDrafts     the gate: every file goes through an import probe and the
 *                   item's test command, and **every byte is restored** when
 *                   either fails. No test, no code.
 *
 * Why the gate is the whole point: the shift runs unattended, twenty times an
 * hour budget, on a project that must only ever move forward. A draft that
 * compiles but breaks a neighbour is a regression, so nothing is kept on trust:
 * the previous bytes are copied first, the probe and the tests decide, and a
 * refusal puts the repository back exactly as it was (verified by hash).
 *
 * The model is not optional and not emulated: without a key the draft returns
 * `ok: false` with the keys that would unlock it, and the pass records that
 * instead of writing a stub that would look like progress.
 */

import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { exerciseModule, probeModule } from './roadmapProbe.js';

export const CODER_VERSION = 1;
/** Two drafts, then the item is abandoned: a third would be the same dead end. */
export const CODER_ATTEMPTS = 2;
export const CODER_COOLDOWN_MS = 6 * 3_600_000;
/**
 * A failed *draft* is the item's problem; a failed *call* is ours.
 *
 * A provider that refuses (HTTP 410), times out or has no key tells us nothing
 * about whether this item can be written, yet an earlier version counted those
 * as attempts — two configuration hiccups and the item was abandoned for good.
 * Transport failures are therefore logged and retried after a short pause
 * without ever using up the two real attempts.
 */
export const CODER_SOFT_COOLDOWN_MS = 20 * 60_000;
/**
 * A whole file has to fit in one answer. Above this, a draft would arrive
 * truncated — half a module is worse than none — so the item waits for a
 * human to split it rather than burning attempts on a rewrite nobody can emit.
 */
export const CODER_MAX_MODULE_BYTES = 24_000;
/** A draft is a patch, not a vendored dependency. */
const MAX_DRAFT_BYTES = 160_000;
const TEST_TIMEOUT_MS = Number(process.env.GEV_CODER_TEST_TIMEOUT_MS) || 180_000;

/**
 * Where the programmer may write. It can add modules and MCP tools; it cannot
 * rewrite the providers, the UI shell or this gate itself — an agent that can
 * edit its own referee is not supervised.
 */
export const CODER_DIRS = Object.freeze([
  'services/starnet/agents/',
  'server/mcp/',
  'server/tools/',
  'training/',
  'scripts/',
]);

/**
 * Statuses that still need code. `shipped` and `blocked` are excluded.
 *
 * `broken` belongs here: a module that does not load is the one case where a
 * draft is the fix, and it was the only status the programmer never looked at.
 */
export const CODABLE_STATUSES = Object.freeze([
  'broken',
  'partial',
  'loaded',
  'present',
  'todo',
  'unmeasured',
]);

export const CODE_LEDGER = () =>
  process.env.GEV_CODE_LEDGER || '.gev/smith/ledger.json';

/** Where the load proof of the kept modules is written. */
export const CODE_LOADED = () =>
  process.env.GEV_CODE_LOADED || '.gev/smith/loaded.json';

const list = (value) => (Array.isArray(value) ? value : []);

export function sha256(text) {
  return createHash('sha256').update(text).digest('hex');
}

const slugOf = (text) =>
  String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);

/** What each item already tried: one line per draft, with the reason it failed. */
export function readCodeLedger(file = CODE_LEDGER()) {
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8'));
    return {
      version: CODER_VERSION,
      tasks: raw?.tasks && typeof raw.tasks === 'object' ? raw.tasks : {},
      log: list(raw?.log),
    };
  } catch {
    return { version: CODER_VERSION, tasks: {}, log: [] };
  }
}

/** One item's history: attempts, the last one, and whether it is given up. */
export function codesOf(ledger, id) {
  const task = ledger?.tasks?.[String(id || '')] || null;
  const attempts = list(task?.attempts);
  return {
    attempts,
    lastAt: Number(task?.lastAt) || 0,
    lastSoftAt: Number(task?.lastSoftAt) || 0,
    applied: Boolean(task?.applied) || attempts.some((entry) => entry.ok),
    exhausted: Boolean(task?.exhausted) || attempts.length >= CODER_ATTEMPTS,
  };
}

/** Write down a draft's outcome. Kept small: two attempts and forty lines. */
export function recordCode(
  file,
  { id, ok, detail, module: modulePath, tests, passed = null, sha, counted = true } = {},
  { now = Date.now() } = {},
) {
  const ledger = readCodeLedger(file);
  const key = String(id || '');
  const previous = codesOf(ledger, key);
  const attempts = counted
    ? [
        ...previous.attempts,
        {
          at: now,
          ok: Boolean(ok),
          detail: String(detail || '').slice(0, 400),
          module: modulePath || null,
          tests: tests || null,
          passed: passed === null ? null : Number(passed),
          sha: sha || null,
        },
      ].slice(-5)
    : previous.attempts;
  const task = {
    id: key,
    attempts,
    lastAt: counted ? now : previous.lastAt,
    lastSoftAt: counted ? previous.lastSoftAt : now,
    applied: Boolean(ok) || previous.applied,
    exhausted: Boolean(ok) || attempts.length >= CODER_ATTEMPTS,
  };
  const next = {
    version: CODER_VERSION,
    tasks: { ...ledger.tasks, [key]: task },
    log: [
      ...ledger.log,
      {
        at: now,
        id: key,
        ok: Boolean(ok),
        detail: String(detail || '').slice(0, 400),
      },
    ].slice(-40),
  };
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  return { ...task, attempts: attempts.length };
}

/**
 * The load proof of every kept module, as it was last measured.
 *
 * A kept module is not "integrated" because its file exists: it is integrated
 * when something loads it and says what it exposes. This reads the trace
 * `loadKeptModules` writes; an absent file is an empty proof, never a pass.
 */
export function readLoaded(file = CODE_LOADED()) {
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8'));
    return {
      at: Number(raw?.at) || null,
      total: Number(raw?.total) || 0,
      ok: Number(raw?.ok) || 0,
      broken: list(raw?.broken),
      exercised: Number(raw?.exercised) || 0,
      testsPassed: Number(raw?.testsPassed) || 0,
      testsFailed: Number(raw?.testsFailed) || 0,
      failing: list(raw?.failing),
      modules: list(raw?.modules),
    };
  } catch {
    return {
      at: null,
      total: 0,
      ok: 0,
      broken: [],
      exercised: 0,
      testsPassed: 0,
      testsFailed: 0,
      failing: [],
      modules: [],
    };
  }
}

/**
 * Load every module the programmer kept, for real, in a child process.
 *
 * The gate already imports a module once, before keeping it. That proof aged
 * the moment the pass ended: nothing loaded the file again, so the Atelier
 * could only show a count of drafts. This runs the same probe on the whole
 * ledger after each pass and writes what happened, with its date.
 */
export function loadKeptModules(
  { file = CODE_LEDGER(), out = CODE_LOADED(), now = Date.now() } = {},
) {
  const ledger = readCodeLedger(file);
  const modules = [];
  for (const [id, task] of Object.entries(ledger.tasks || {})) {
    if (!task?.applied) continue;
    const attempts = list(task.attempts);
    const kept = [...attempts].reverse().find((entry) => entry?.ok) || attempts.at(-1) || null;
    const modulePath = kept?.module || null;
    if (!modulePath) continue;
    const probe = probeModule(modulePath);
    // Importing only proves the file loads. The behaviour is its own suite:
    // every kept module has one, and running it is what turns "chargé" into
    // "exercé, N test(s) verts le …" — or exposes that it no longer passes.
    const exercise = probe.ok ? exerciseModule(modulePath) : null;
    modules.push({
      id,
      module: modulePath,
      ok: Boolean(probe.ok),
      exports: Number(probe.exports) || 0,
      error: probe.error || null,
      ...(exercise ? { exercise } : {}),
    });
  }
  const summary = {
    at: now,
    total: modules.length,
    ok: modules.filter((row) => row.ok).length,
    exercised: modules.filter((row) => row.exercise?.ok).length,
    testsPassed: modules.reduce(
      (sum, row) => sum + (Number(row.exercise?.passed) || 0),
      0,
    ),
    testsFailed: modules.reduce(
      (sum, row) => sum + (Number(row.exercise?.failed) || 0),
      0,
    ),
    failing: modules
      .filter((row) => row.exercise?.ran && !row.exercise.ok)
      .map((row) => ({ module: row.module, error: row.exercise.error })),
    broken: modules
      .filter((row) => !row.ok)
      .map((row) => ({ module: row.module, error: row.error })),
    modules,
  };
  try {
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
  } catch {
    // The load happened; only its trace failed.
  }
  return summary;
}

/**
 * The names a module exports, read from its source.
 *
 * A draft may add an export and may change one; it may not make an API
 * disappear. Nothing else here would notice: the model's own test does not
 * import the export it dropped, and no other file is read.
 */
export function exportedNames(source) {
  const text = String(source || '');
  const names = new Set();
  for (const match of text.matchAll(
    /export\s+(?:async\s+)?(?:function|class|const|let|var)\s+([A-Za-z_$][\w$]*)/g,
  ))
    names.add(match[1]);
  for (const match of text.matchAll(/export\s*\{([^}]*)\}/g)) {
    for (const part of match[1].split(',')) {
      const name = part.trim().split(/\s+as\s+/).pop()?.trim();
      if (name) names.add(name);
    }
  }
  if (/export\s+default\b/.test(text)) names.add('default');
  return [...names].sort();
}

/**
 * A path is writable only inside the directories above, relative, and a module:
 * an absolute path, a `..` or a provider file is refused before anything is
 * written, not after.
 */
export function writablePath(path) {
  const value = String(path || '').trim();
  if (!value || value.startsWith('/') || value.startsWith('\\')) return false;
  if (value.includes('..')) return false;
  if (!/\.m?js$/.test(value)) return false;
  return CODER_DIRS.some((prefix) => value.startsWith(prefix));
}

/** One item, as the programmer needs it: what to build, where, and what it must export. */
export function codeTaskOf(item, { dir = 'services/starnet/agents/' } = {}) {
  if (!item?.id) return null;
  return {
    id: String(item.id),
    title: String(item.title || item.id),
    ask: String(item.ask || ''),
    status: String(item.status || 'unmeasured'),
    dir: String(item.code?.dir || dir),
    // A file nothing calls is not progress. When the road map points its proof
    // at a module, that module is the target — even if the item does not spell
    // it out — so a draft lands on code the app actually uses.
    // The target is the path the road map observes — an explicit `code.module`,
    // then the module its probe loads, then the file its proof names. A draft
    // written anywhere else is a file nobody watches, so the gate refuses it.
    module:
      item.code?.module || item.proof?.probe?.module || item.proof?.file
        ? String(
            item.code?.module || item.proof?.probe?.module || item.proof?.file,
          )
        : null,
    tests: item.code?.tests ? String(item.code.tests) : null,
    exports: list(item.proof?.probe?.exports).map(String),
    // Only a probe item has a place to write a load proof. A file item is
    // judged by its bytes, not by an evidence line nobody reads.
    observedByProbe: Boolean(item.proof?.probe?.module),
  };
}

/**
 * The next items worth a draft, in road-map order.
 *
 * `blocked` is a sentence written by hand (licence, key, human decision): code
 * does not unlock it, so those items are never drafted. An item whose ledger is
 * exhausted or still cooling down is skipped for the same reason a repair is.
 */
export function planCodeTasks(
  items = [],
  {
    ledger = null,
    now = Date.now(),
    cooldownMs = CODER_COOLDOWN_MS,
    softCooldownMs = CODER_SOFT_COOLDOWN_MS,
    maxModuleBytes = CODER_MAX_MODULE_BYTES,
  } = {},
) {
  const tasks = [];
  for (const item of list(items)) {
    if (!item?.id) continue;
    if (typeof item.blocked === 'string' && item.blocked.trim()) continue;
    const status = String(item.status || 'unmeasured');
    if (!CODABLE_STATUSES.includes(status)) continue;
    const known = codesOf(ledger, item.id);
    if (known.applied || known.exhausted) continue;
    if (known.lastSoftAt && now - known.lastSoftAt <= softCooldownMs) continue;
    if (known.lastAt && now - known.lastAt <= cooldownMs) continue;
    const task = codeTaskOf(item);
    if (!task) continue;
    // A draft is only worth its cost when the road map watches the file it
    // writes. An item that declares no module at all (no `code.module`, no
    // probe, no file proof) cannot change status whatever is written: it is
    // not a code problem, so it is never drafted. The ledger showed why —
    // eleven modules kept for items no observation could ever turn green.
    if (!task.module) continue;
    task.bytes = 0;
    try {
      task.bytes = existsSync(resolve(task.module))
        ? statSync(resolve(task.module)).size
        : 0;
    } catch {
      task.bytes = 0;
    }
    if (task.bytes > maxModuleBytes) continue;
    // The module is already in place and its proof has already given what a
    // file can give (`present`, `loaded`). Rewriting it changes no status, so
    // it is not a draft either — only a broken module or a partial one.
    if (task.bytes > 0 && status !== 'broken' && status !== 'partial') continue;
    tasks.push(task);
  }
  // What does not exist yet comes first: a new file cannot regress anything,
  // and it is the piece the road map says is missing. Then the smallest
  // module, so a first success is a small one.
  tasks.sort(
    (left, right) =>
      (left.module ? 1 : 0) - (right.module ? 1 : 0) ||
      left.bytes - right.bytes ||
      left.id.localeCompare(right.id),
  );
  return tasks;
}

/** A sibling module, so the draft follows the house style instead of inventing one. */
function siblingOf(dir, root) {
  try {
    const name = readdirSync(join(root, dir))
      .filter((entry) => entry.endsWith('.js') && !entry.endsWith('.test.mjs'))
      .sort()[0];
    if (!name) return null;
    return readFileSync(join(root, dir, name), 'utf8').split('\n').slice(0, 46).join('\n');
  } catch {
    return null;
  }
}

/**
 * The prompt. It carries the item's own sentence — never a paraphrase — the
 * module it replaces, and the conventions of one neighbour. The model is asked
 * for whole files, not a diff: a diff applied blind to a file the model did not
 * fully see is how a regression gets in.
 */
export function draftPrompt(task, { root = '.', part = 'module' } = {}) {
  const existing = task.module && existsSync(resolve(root, task.module))
    ? readFileSync(resolve(root, task.module), 'utf8').slice(0, 24_000)
    : null;
  const sibling = siblingOf(task.dir, root);
  // A file named after the item's id is predictable and can be found again;
  // a file named after its title became `une-proc-dure-pour-chaque-r-le-bloqu.js`,
  // which nothing could ever look for.
  const modulePath = task.module || `${task.dir}${slugOf(task.id)}.js`;
  const testPath = task.tests || `${modulePath.replace(/\.js$/, '')}.test.mjs`;
  const system = [
    'Tu écris du code pour Sextant : Node 24, ESM (`package.json` a `type: module`), zéro dépendance nouvelle.',
    'Tu réponds UNIQUEMENT avec des blocs de code délimités, chacun préfixé de son chemin :',
    '```js file=services/starnet/agents/exemple.js',
    '…',
    '```',
    'Règles absolues :',
    '- Aucun réseau au chargement du module ; aucune IIFE, aucun `process.exit`, aucun `console.log`.',
    '- Exporte exactement les noms demandés, et rien de plus que ce dont le test a besoin.',
    '- Le fichier de test utilise `node:test` et `node:assert/strict` ; il doit échouer si le module est vide ou faux.',
    '- Le lanceur est `node --test` : ni `mock.module`, ni `mock.fn` sur un module importé (c’est l’API de Bun, absente de Node).',
    '- Ne redéfinis ni ne supprimes jamais une propriété d’un module importé (`Object.defineProperty`, `delete`) : Node refuse de réécrire les exports.',
    '- Pour isoler une dépendance, reçois-la en paramètre et donne-lui un objet local dans le test ; ne remplace aucun import.',
    '- Aucun `await` au chargement du module : il doit s’importer sans rien attendre.',
    '- Ne touche à aucun autre fichier : le chemin de chaque bloc est celui du fichier écrit.',
    '- Si la demande est trop vague pour un test qui peut échouer, n’écris aucun bloc : un test complaisant est pire que rien.',
  ].join('\n');
  const user = [
    `Item de feuille de route : ${task.id} — ${task.title}`,
    `Ce qui est demandé : ${task.ask}`,
    `Statut mesuré : ${task.status}`,
    part === 'module'
      ? `Fichier attendu : ${modulePath}. N’écris pas le test : il est demandé séparément, une fois le module connu.`
      : `Fichier(s) attendu(s) : ${modulePath}${testPath !== modulePath ? ` et ${testPath}` : ''}`,
    task.exports.length
      ? `Exports promis par la feuille de route : ${task.exports.join(', ')}`
      : 'Aucune liste d’exports n’est déclarée : choisis le contrat minimal et teste-le.',
    existing
      ? `Contenu actuel de ${modulePath} (à remplacer si tu le réécris) :\n\n${existing}`
      : `${modulePath} n’existe pas encore.`,
    sibling
      ? `Style d’un module voisin (ne le modifie pas, imite-le) :\n\n${sibling}`
      : 'Aucun voisin à imiter.',
  ].join('\n\n');
  return { system, user, module: modulePath, tests: testPath };
}

/**
 * The second call: the test, once the module exists.
 *
 * Asking for a module *and* its test in one answer did not fit: the reply was
 * cut at the token ceiling, the closing fence never came, and the pass recorded
 * "no fenced file" for something that was only too long. Two smaller answers
 * are cheaper than one truncated one, and the test now sees the code it judges.
 */
export function testPrompt(task, moduleDraft, { root = '.' } = {}) {
  const modulePath = task?.module || moduleDraft?.file;
  const testPath =
    task?.tests || `${String(modulePath).replace(/\.m?js$/, '')}.test.mjs`;
  const system = [
    'Tu écris le test d’un module de Sextant : Node 24, ESM, `node:test` et `node:assert/strict`, aucune dépendance nouvelle.',
    'Tu réponds UNIQUEMENT avec un bloc délimité, préfixé de son chemin :',
    `\`\`\`js file=${testPath}`,
    '…',
    '```',
    'Règles absolues :',
    '- Aucune phrase avant ou après le bloc.',
    '- Le test doit échouer si le module est vide, s’il invente une valeur, ou s’il n’exporte pas les noms promis par la feuille de route.',
    '- Teste le comportement demandé, pas les détails internes.',
    '- Aucun réseau, aucun accès disque, aucun `process.exit`, aucun `console.log`.',
    '- Le test importe le module par son chemin relatif exact.',
    '- Aucune simulation de module : pas de `mock.module`, pas de `Object.defineProperty` sur un import. Des données d’entrée locales suffisent.',
    '- Chaque `test(...)` porte au moins une assertion qui échouerait si la fonction renvoyait une valeur inventée.',
  ].join('\n');
  const user = [
    `Item de feuille de route : ${task.id} — ${task.title}`,
    `Ce qui est demandé : ${task.ask}`,
    task.exports.length
      ? `Exports promis par la feuille de route : ${task.exports.join(', ')}`
      : 'Aucune liste d’exports : teste ce que le module expose réellement.',
    `Module à tester (${modulePath}) :\n\n\`\`\`js\n${String(moduleDraft?.code || '').slice(0, 24_000)}\n\`\`\``,
    `Écris ${testPath}.`,
  ].join('\n\n');
  return { system, user, module: modulePath, tests: testPath };
}

/**
 * Read the fenced blocks back. A block without its path is dropped: the path is
 * what makes the verdict auditable, and guessing it would be writing a file
 * nobody asked for.
 */
export function extractDrafts(text) {
  const source = String(text || '');
  const drafts = [];
  const pattern = /```(?:js|javascript|mjs)\s+file=([^\s`]+)\s*\n([\s\S]*?)```/g;
  let match;
  while ((match = pattern.exec(source))) {
    const file = match[1].trim();
    const code = match[2].replace(/\s+$/, '');
    if (!file || !code) continue;
    if (code.length > MAX_DRAFT_BYTES) continue;
    if (drafts.some((entry) => entry.file === file)) continue;
    drafts.push({ file, code: `${code}\n` });
  }
  return drafts;
}

/**
 * How many tests the runner reported. The default reporter changed its prefix
 * (`# pass` to `ℹ pass`), and a wrong regex made a green suite read `?`.
 */
function testCount(output, name) {
  const pattern = new RegExp(`(?:#{1,2}|ℹ)\\s*${name}\\s+(\\d+)`, 'g');
  return [...String(output || '').matchAll(pattern)].at(-1)?.[1] || null;
}

/**
 * The gate.
 *
 * 1. every path is writable, and there is at least one module and one test;
 * 2. the current bytes are copied to `.gev/smith/backup/` before anything is
 *    written, so a restore is a copy and not a hope;
 * 3. the module is imported for real (`probeModule`) and the test command runs;
 * 4. on any failure every touched file goes back to its previous bytes — or is
 *    deleted when it did not exist — and the restore is verified by hash.
 */
export function applyDrafts(
  task,
  drafts,
  { root = '.', now = Date.now(), timeoutMs = TEST_TIMEOUT_MS, backupDir = null } = {},
) {
  const files = list(drafts);
  if (!files.length) return { ok: false, reason: 'aucun fichier proposé', restored: null };
  const refused = files.find((entry) => !writablePath(entry.file));
  if (refused)
    return {
      ok: false,
      reason: `chemin refusé : ${refused.file}`,
      restored: null,
    };
  const module = files.find((entry) => !/\.test\.m?js$/.test(entry.file));
  if (!module) return { ok: false, reason: 'aucun module (un test seul ne prouve rien)', restored: null };
  const test = files.find((entry) => /\.test\.m?js$/.test(entry.file));
  const testPath = task?.tests || test?.file || null;
  if (!testPath) return { ok: false, reason: 'aucun test : pas de code sans preuve', restored: null };
  // The item is measured at one path. A draft that lands elsewhere is a file
  // nothing observes: it would look like progress and change no status.
  if (task?.module && module.file !== task.module)
    return {
      ok: false,
      reason: `module hors du chemin déclaré : ${module.file} (attendu ${task.module})`,
      restored: null,
    };

  const backups = new Map();
  const backupRoot = backupDir || join(root, '.gev', 'smith', 'backup');
  const modulePath = task?.module || module.file;

  const remember = (file) => {
    if (backups.has(file)) return;
    const absolute = resolve(root, file);
    const before = existsSync(absolute) ? readFileSync(absolute) : null;
    if (before) {
      const saved = join(backupRoot, `${slugOf(file)}-${now}.bak`);
      mkdirSync(dirname(saved), { recursive: true });
      copyFileSync(absolute, saved);
      backups.set(file, { before, saved, sha: sha256(before) });
    } else {
      backups.set(file, { before: null, saved: null, sha: null });
    }
  };

  const restore = () => {
    const rows = [];
    for (const [file, entry] of backups) {
      const absolute = resolve(root, file);
      if (entry.before) {
        writeFileSync(absolute, entry.before);
        rows.push({
          file,
          restored: existsSync(absolute) && sha256(readFileSync(absolute)) === entry.sha,
          from: entry.saved,
        });
      } else {
        if (existsSync(absolute)) unlinkSync(absolute);
        rows.push({ file, restored: !existsSync(absolute), from: null });
      }
    }
    return rows;
  };

  const before = new Map();
  for (const entry of files) {
    remember(entry.file);
    const absolute = resolve(root, entry.file);
    mkdirSync(dirname(absolute), { recursive: true });
    if (!before.has(entry.file)) before.set(entry.file, backups.get(entry.file)?.sha || null);
    writeFileSync(absolute, entry.code, 'utf8');
  }

  // An export that existed before must still exist: adding is an evolution,
  // dropping is a silent break for every caller.
  const shrunk = [];
  for (const entry of files) {
    if (/\.test\.m?js$/.test(entry.file)) continue;
    const known = backups.get(entry.file);
    if (!known?.before) continue;
    const after = new Set(exportedNames(entry.code));
    const missing = exportedNames(known.before.toString()).filter(
      (name) => !after.has(name),
    );
    if (missing.length) shrunk.push({ file: entry.file, missing });
  }

  const probe = probeModule(resolve(root, modulePath), {
    exports: list(task?.exports),
  });
  // The test command runs as a plain process. Inheriting the test-runner's own
  // context would make the child report its failures over IPC and exit 0, which
  // is exactly how a broken draft would get kept.
  const childEnv = { ...process.env };
  delete childEnv.NODE_TEST_CONTEXT;
  delete childEnv.NODE_TEST_REPORTER;
  delete childEnv.NODE_V8_COVERAGE;
  delete childEnv.NODE_OPTIONS;
  const runTests = (paths) =>
    spawnSync(
      process.execPath,
      ['--test', ...paths.map((path) => resolve(root, path))],
      { cwd: root, encoding: 'utf8', timeout: timeoutMs, env: childEnv },
    );
  // Stack frames say nothing about what broke: keep the lines that name the
  // failure, and fall back to the last lines when none does.
  const tail = (run) => {
    const lines = String(run.stderr || run.stdout || '')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line && !/^at\s/.test(line) && !/^[ℹ✖✔]/.test(line));
    const named = lines.filter((line) =>
      /not ok|error|assert|expected|actual|échec|fail/i.test(line),
    );
    return (named.length ? named : lines).slice(-3).join(' | ').slice(0, 300);
  };
  // The drafted test is not the only witness: a module that already has a test
  // keeps it running, whether the draft touched it or not.
  const suites = [
    ...new Set([
      testPath,
      ...files
        .map((entry) => entry.file)
        .filter((file) => !/\.test\.m?js$/.test(file))
        .map((file) => file.replace(/\.m?js$/, '.test.mjs'))
        .filter((file) => existsSync(resolve(root, file))),
    ]),
  ];
  const tests = runTests(suites);
  const testsOk = tests.status === 0;
  // A model that rewrites the module's test proves its own homework. The test
  // as it was before the draft is what proves the behaviour did not change: it
  // is put back on disk, run against the new module, and the draft's version is
  // restored afterwards. A failure here is a regression, whatever the new test
  // says.
  const regressions = [];
  if (testsOk) {
    for (const [file, entry] of backups) {
      if (!/\.test\.m?js$/.test(file) || !entry.before) continue;
      const draftedTest = files.find((candidate) => candidate.file === file);
      if (!draftedTest) continue;
      writeFileSync(resolve(root, file), entry.before);
      const previous = runTests([file]);
      writeFileSync(resolve(root, file), draftedTest.code, 'utf8');
      regressions.push({
        file,
        ok: previous.status === 0,
        error: previous.status === 0 ? null : tail(previous),
      });
    }
  }
  const broken = regressions.find((row) => !row.ok);
  const lost = shrunk[0] || null;
  const ok = probe.ok && testsOk && !broken && !lost;
  const checks = {
    probe,
    suites,
    regressions,
    removedExports: shrunk,
    tests: {
      ok: testsOk,
      status: tests.status,
      // Node 26's default reporter prints `ℹ pass 5`; older ones `# pass 5`.
      // Parsing only one of them is why a kept module used to read "? test(s)".
      passed: testCount(tests.stdout, 'pass'),
      failed: testCount(tests.stdout, 'fail'),
      error: testsOk ? null : tail(tests),
    },
  };
  if (ok) {
    const written = readFileSync(resolve(root, modulePath), 'utf8');
    return {
      ok: true,
      reason: null,
      module: modulePath,
      tests: testPath,
      sha: sha256(written),
      bytes: Buffer.byteLength(written),
      checks,
      restored: null,
    };
  }
  const restored = restore();
  return {
    ok: false,
    reason: lost
      ? `régression : ${lost.file} n’exporte plus ${lost.missing.join(', ')}`
      : broken
        ? `régression : le test d’origine de ${broken.file} échoue sur le nouveau module (${broken.error})`
        : probe.ok
        ? `test en échec : ${checks.tests.error || 'sans message'}`
        : `module en échec : ${probe.error}`,
    module: modulePath,
    tests: testPath,
    sha: null,
    checks,
    restored,
    clean: restored.every((row) => row.restored),
  };
}
