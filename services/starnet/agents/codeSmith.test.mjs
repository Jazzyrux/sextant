import test from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import {
  CODER_ATTEMPTS,
  applyDrafts,
  codeTaskOf,
  codesOf,
  exportedNames,
  extractDrafts,
  loadKeptModules,
  planCodeTasks,
  readLoaded,
  readCodeLedger,
  recordCode,
  sha256,
  writablePath,
} from './codeSmith.js';

const MODULE = 'services/starnet/agents/exemple.mjs';

/** A throwaway repository: the gate writes and restores inside it, never here. */
function scratch() {
  const root = mkdtempSync(join(tmpdir(), 'smith-'));
  mkdirSync(join(root, 'server', 'agents'), { recursive: true });
  return root;
}

const write = (root, file, text) => {
  const absolute = join(root, file);
  mkdirSync(dirname(absolute), { recursive: true });
  writeFileSync(absolute, text, 'utf8');
};

const goodModule = 'export function addition(a, b) {\n  return a + b;\n}\n';
const goodTest = [
  "import test from 'node:test';",
  "import assert from 'node:assert/strict';",
  "import { addition } from './exemple.mjs';",
  "test('additionne', () => { assert.equal(addition(2, 3), 5); });",
  '',
].join('\n');

test('a path outside the writable directories is refused', () => {
  assert.equal(writablePath('services/starnet/agents/x.js'), true);
  assert.equal(writablePath('server/mcp/tool.js'), true);
  assert.equal(writablePath('server/providers/businesses.js'), false);
  assert.equal(writablePath('src/main.js'), false);
  assert.equal(writablePath('../x.js'), false);
  assert.equal(writablePath('/etc/x.js'), false);
  assert.equal(writablePath('services/starnet/agents/readme.md'), false);
});

test('only fenced blocks that carry their path are drafts', () => {
  const text = [
    'voici',
    '```js file=services/starnet/agents/a.js',
    'export const a = 1;',
    '```',
    '```js',
    'export const b = 2;',
    '```',
    '```js file=services/starnet/agents/a.test.mjs',
    "import './a.js';",
    '```',
  ].join('\n');
  const drafts = extractDrafts(text);
  assert.equal(drafts.length, 2);
  assert.deepEqual(
    drafts.map((entry) => entry.file),
    ['services/starnet/agents/a.js', 'services/starnet/agents/a.test.mjs'],
  );
});

test('a draft that passes its test is kept, with its hash', () => {
  const root = scratch();
  const report = applyDrafts(
    { module: MODULE, tests: 'services/starnet/agents/exemple.test.mjs' },
    [
      { file: MODULE, code: goodModule },
      { file: 'services/starnet/agents/exemple.test.mjs', code: goodTest },
    ],
    { root, backupDir: join(root, '.bak') },
  );
  assert.equal(report.ok, true, report.reason);
  assert.equal(report.sha, sha256(goodModule));
  assert.equal(readFileSync(join(root, MODULE), 'utf8'), goodModule);
  assert.equal(report.checks.probe.ok, true);
  // The count the screen shows is the runner's own (`ℹ pass 1` on Node 26),
  // never a placeholder: a kept module used to read "? test(s) verts".
  assert.ok(Number(report.checks.tests.passed) >= 1, String(report.checks.tests.passed));
});

test('a draft written outside the declared module is refused', () => {
  const root = scratch();
  const report = applyDrafts(
    { module: MODULE, tests: 'services/starnet/agents/exemple.test.mjs' },
    [
      { file: 'services/starnet/agents/ailleurs.js', code: goodModule },
      { file: 'services/starnet/agents/exemple.test.mjs', code: goodTest },
    ],
    { root, backupDir: join(root, '.bak') },
  );
  assert.equal(report.ok, false);
  assert.match(report.reason, /hors du chemin déclaré/);
  assert.equal(existsSync(join(root, 'services/starnet/agents/ailleurs.js')), false);
});

test('a failing test restores the previous bytes exactly', () => {
  const root = scratch();
  const original = 'export function addition() {\n  return 0;\n}\n';
  write(root, MODULE, original);
  const report = applyDrafts(
    { module: MODULE, tests: 'services/starnet/agents/exemple.test.mjs' },
    [
      { file: MODULE, code: goodModule.replace('a + b', 'a * b') },
      { file: 'services/starnet/agents/exemple.test.mjs', code: goodTest },
    ],
    { root, backupDir: join(root, '.bak') },
  );
  assert.equal(report.ok, false);
  assert.match(report.reason, /test en échec/);
  assert.equal(readFileSync(join(root, MODULE), 'utf8'), original);
  assert.equal(report.clean, true);
  assert.equal(existsSync(join(root, 'services/starnet/agents/exemple.test.mjs')), false);
});

test('a new file that does not pass is removed, not left behind', () => {
  const root = scratch();
  const report = applyDrafts(
    { module: MODULE, tests: 'services/starnet/agents/exemple.test.mjs' },
    [
      { file: MODULE, code: 'export function addition() {\n  return 0;\n}\n' },
      { file: 'services/starnet/agents/exemple.test.mjs', code: goodTest },
    ],
    { root, backupDir: join(root, '.bak') },
  );
  assert.equal(report.ok, false);
  assert.equal(existsSync(join(root, MODULE)), false);
  assert.equal(report.clean, true);
});

test('a module that does not import is refused and nothing is kept', () => {
  const root = scratch();
  const report = applyDrafts(
    { module: MODULE, tests: 'services/starnet/agents/exemple.test.mjs' },
    [
      { file: MODULE, code: "import x from './absent.mjs';\nexport const addition = x;\n" },
      { file: 'services/starnet/agents/exemple.test.mjs', code: goodTest },
    ],
    { root, backupDir: join(root, '.bak') },
  );
  assert.equal(report.ok, false);
  assert.match(report.reason, /module en échec/);
  assert.equal(existsSync(join(root, MODULE)), false);
});

test('no test, no code', () => {
  const root = scratch();
  const report = applyDrafts(
    { module: MODULE },
    [{ file: MODULE, code: goodModule }],
    { root, backupDir: join(root, '.bak') },
  );
  assert.equal(report.ok, false);
  assert.match(report.reason, /aucun test/);
  assert.equal(existsSync(join(root, MODULE)), false);
});

test('the planner drafts only what the road map observes, and what is missing', () => {
  const items = [
    { id: 'livre', title: 'Livre', ask: '…', status: 'shipped' },
    { id: 'licence', title: 'Sous licence', ask: '…', status: 'blocked', blocked: 'CC BY-NC' },
    // Aucune observation : un fichier écrit ne changerait aucun statut.
    { id: 'sans-preuve', title: 'Sans preuve', ask: '…', status: 'unmeasured' },
    // Une mesure ne s’écrit pas : le module serait un orphelin.
    {
      id: 'mesure',
      title: 'Mesure',
      ask: '…',
      status: 'unmeasured',
      proof: { measure: 'countries', op: '>=', value: 1 },
    },
    // Le module déclaré existe déjà : sa preuve a déjà tout donné.
    {
      id: 'en-place',
      title: 'Déjà écrit',
      ask: '…',
      status: 'present',
      proof: { file: 'services/starnet/agents/codeSmith.js' },
    },
    // Celui-ci manque pour de vrai.
    {
      id: 'a-ecrire',
      title: 'À écrire',
      ask: '…',
      status: 'todo',
      proof: { file: 'services/starnet/agents/jamais-ecrit-par-le-quart.js' },
    },
  ];
  const tasks = planCodeTasks(items, { ledger: readCodeLedger('/nonexistent/ledger.json') });
  assert.deepEqual(
    tasks.map((task) => task.id),
    ['a-ecrire'],
  );
  assert.equal(tasks[0].module, 'services/starnet/agents/jamais-ecrit-par-le-quart.js');
});

test('a broken module is worth a draft, an orphan file never is', () => {
  const items = [
    {
      id: 'casse',
      title: 'Casse',
      ask: '…',
      status: 'broken',
      proof: { probe: { module: 'services/starnet/agents/aucun-pays-sp-cial.js' } },
    },
    { id: 'orphelin', title: 'Orphelin', ask: '…', status: 'unmeasured' },
  ];
  const tasks = planCodeTasks(items, { ledger: readCodeLedger('/nonexistent/ledger.json') });
  assert.deepEqual(tasks.map((task) => task.id), ['casse']);
  assert.equal(tasks[0].observedByProbe, true);
});

test('kept modules are loaded for real, and the trace names the broken ones', () => {
  const root = scratch();
  const file = join(root, 'ledger.json');
  const out = join(root, 'loaded.json');
  try {
    const good = join(root, 'services/starnet/agents/chargeable.js');
    const bad = join(root, 'services/starnet/agents/casse.js');
    mkdirSync(dirname(good), { recursive: true });
    writeFileSync(good, 'export const answer = 42;\n', 'utf8');
    writeFileSync(bad, 'export const = ;\n', 'utf8');
    writeFileSync(
      file,
      JSON.stringify({
        version: 1,
        tasks: {
          bon: { id: 'bon', applied: true, attempts: [{ ok: true, module: good }] },
          mauvais: { id: 'mauvais', applied: true, attempts: [{ ok: true, module: bad }] },
          abandonne: { id: 'abandonne', applied: false, attempts: [{ ok: false, module: bad }] },
        },
        log: [],
      }),
      'utf8',
    );
    const summary = loadKeptModules({ file, out, now: 5 });
    assert.equal(summary.total, 2);
    assert.equal(summary.ok, 1);
    assert.deepEqual(summary.broken.map((row) => row.module), [bad]);
    const read = readLoaded(out);
    assert.equal(read.ok, 1);
    assert.equal(read.at, 5);
    assert.ok(read.modules.some((row) => row.module === good && row.exports === 1));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('two drafts and the item is abandoned', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'ledger-')), 'ledger.json');
  recordCode(file, { id: 'a', ok: false, detail: 'test en échec' }, { now: 1 });
  const first = recordCode(file, { id: 'a', ok: false, detail: 'module en échec' }, { now: 2 });
  assert.equal(first.exhausted, true);
  const ledger = readCodeLedger(file);
  assert.equal(codesOf(ledger, 'a').attempts.length, CODER_ATTEMPTS);
  assert.deepEqual(planCodeTasks([{ id: 'a', status: 'loaded' }], { ledger }), []);
});

test('a task carries the exports the road map promised, and targets its proof module', () => {
  const task = codeTaskOf({
    id: 'x',
    title: 'X',
    ask: '…',
    proof: { probe: { module: 'services/starnet/agents/y.js', exports: ['run'] } },
  });
  // The proof names the module the item is about: that is what gets drafted,
  // not an orphan file named after the title.
  assert.equal(task.module, 'services/starnet/agents/y.js');
  assert.equal(task.dir, 'services/starnet/agents/');
  assert.deepEqual(task.exports, ['run']);
  // An explicit `code.module` still wins, and no module anywhere stays null.
  assert.equal(
    codeTaskOf({
      id: 'x',
      title: 'X',
      code: { module: 'server/mcp/tool.js' },
      proof: { probe: { module: 'services/starnet/agents/y.js' } },
    }).module,
    'server/mcp/tool.js',
  );
  // A file proof names the file to write, too: the draft lands on the path the
  // road map watches instead of a neighbour named after the title.
  assert.equal(
    codeTaskOf({ id: 'f', title: 'F', proof: { file: 'services/starnet/agents/watch.js' } })
      .module,
    'services/starnet/agents/watch.js',
  );
  assert.equal(codeTaskOf({ id: 'z', title: 'Z' }).module, null);
});

test('a draft that rewrites the test cannot hide a regression', () => {
  const root = scratch();
  const original = 'export function addition(a, b) {\n  return a + b;\n}\n';
  write(root, MODULE, original);
  write(root, 'services/starnet/agents/exemple.test.mjs', goodTest);
  // The new module multiplies instead of adding, and a matching new test says
  // 2 * 3 = 6. Both pass on their own; the test that was there before does not.
  const report = applyDrafts(
    { module: MODULE, tests: 'services/starnet/agents/exemple.test.mjs' },
    [
      { file: MODULE, code: goodModule.replace('a + b', 'a * b') },
      {
        file: 'services/starnet/agents/exemple.test.mjs',
        code: goodTest.replace('addition(2, 3), 5', 'addition(2, 3), 6'),
      },
    ],
    { root, backupDir: join(root, '.bak') },
  );
  assert.equal(report.ok, false);
  assert.match(report.reason, /régression/);
  assert.equal(readFileSync(join(root, MODULE), 'utf8'), original);
  assert.equal(readFileSync(join(root, 'services/starnet/agents/exemple.test.mjs'), 'utf8'), goodTest);
  assert.equal(report.clean, true);
});

test('a draft may add exports, never remove one', () => {
  const root = scratch();
  const original = [
    'export function addition(a, b) {',
    '  return a + b;',
    '}',
    '',
    'export function soustraction(a, b) {',
    '  return a - b;',
    '}',
    '',
  ].join('\n');
  write(root, MODULE, original);
  const report = applyDrafts(
    { module: MODULE, tests: 'services/starnet/agents/exemple.test.mjs' },
    [
      { file: MODULE, code: goodModule },
      { file: 'services/starnet/agents/exemple.test.mjs', code: goodTest },
    ],
    { root, backupDir: join(root, '.bak') },
  );
  assert.equal(report.ok, false);
  assert.match(report.reason, /n’exporte plus soustraction/);
  assert.equal(readFileSync(join(root, MODULE), 'utf8'), original);
  assert.equal(report.clean, true);
  assert.deepEqual(exportedNames('export { a as b, c };'), ['b', 'c']);
});

test('a provider outage is logged without using up the item’s attempts', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'soft-')), 'ledger.json');
  const now = 1_000_000;
  recordCode(
    file,
    { id: 'x', ok: false, detail: 'fournisseur HTTP 410', counted: false },
    { now },
  );
  recordCode(
    file,
    { id: 'x', ok: false, detail: 'modèle injoignable', counted: false },
    { now: now + 1_000 },
  );
  const known = codesOf(readCodeLedger(file), 'x');
  assert.equal(known.attempts.length, 0);
  assert.equal(known.exhausted, false);
  assert.equal(known.lastAt, 0);
  // Le module déclaré manque : c’est un vrai travail, pas un orphelin.
  const items = [
    {
      id: 'x',
      title: 'X',
      ask: '…',
      status: 'todo',
      proof: { file: 'services/starnet/agents/jamais-ecrit-x.js' },
    },
  ];
  // Paused, not abandoned: retried later, with both attempts intact.
  assert.deepEqual(
    planCodeTasks(items, { ledger: readCodeLedger(file), now: now + 2_000 }),
    [],
  );
  assert.equal(
    planCodeTasks(items, { ledger: readCodeLedger(file), now: now + 21 * 60_000 })
      .length,
    1,
  );
  // A draft refused on its merits still costs one of the two attempts.
  recordCode(
    file,
    { id: 'x', ok: false, detail: 'test en échec' },
    { now: now + 30 * 60_000 },
  );
  assert.equal(codesOf(readCodeLedger(file), 'x').attempts.length, 1);
});
