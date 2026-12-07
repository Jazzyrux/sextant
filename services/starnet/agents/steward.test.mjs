import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  STEWARD_MAX_ACTIONS,
  STEWARD_ROLES,
  forgeSkill,
  planSteward,
  readSkills,
  servedFromActions,
  stewardCycle,
  stewardInventory,
  stewardStatus,
} from './steward.js';
import { MAX_LINES, appendThread, readThread } from './factionThread.js';
import { createConnectorSmith, importRecipes } from './connectorSmith.js';
import { evaluateIntents } from './intents.js';
import { createZip, crc32 } from './zipWriter.js';
import { zipMembers } from './zipArchive.js';

const connectors = {
  countries: [
    { country: 'FR', verifiedOn: { name: 'X', score: 100 }, steps: [{ source: 'annuaire' }] },
    { country: 'JE', verifiedOn: null, crossChecked: false, steps: [{ source: 'gleif' }] },
  ],
};

const factions = {
  factions: [
    {
      country: 'FR',
      name: 'France',
      fiches: 4465,
      roles: [{ id: 'collecte', status: 'ok' }],
    },
    {
      country: 'MX',
      name: 'Mexico',
      fiches: 72194,
      roles: [{ id: 'recensement', status: 'open' }],
    },
    {
      country: 'US',
      name: 'United States',
      fiches: 4000,
      roles: [
        {
          id: 'controle',
          status: 'blocked',
          lastError: '2 fiche(s) sans coordonnées',
          failures: 0,
        },
      ],
    },
    {
      country: 'ZZ',
      name: 'Nowhere',
      fiches: 0,
      roles: [],
    },
  ],
};

// An isolated skill root: the real `.agents/skills` of the project must never
// decide what a unit test sees.
const EMPTY = join(tmpdir(), 'steward-empty-skills');

// An isolated road map and evidence ledger: a unit test must not read the
// project's own phases, or what it asserts would change with the data on disk.
const inventoryOf = () =>
  stewardInventory({
    connectors,
    factions,
    skillRoot: EMPTY,
    roadmap: { phases: [] },
    evidence: { probes: {} },
  });

test('the inventory names the gaps it read, not a promise', () => {
  const inventory = inventoryOf();
  assert.deepEqual(inventory.withRecipe, ['FR', 'JE']);
  assert.deepEqual(inventory.uncrossChecked, ['JE']);
  // Only countries that actually hold fiches and have no recipe: MX and US,
  // biggest first. ZZ has nothing to read.
  assert.deepEqual(
    inventory.withoutRecipe.map((row) => row.country),
    ['MX', 'US'],
  );
  assert.equal(inventory.blockedRoles.length, 1);
  assert.equal(inventory.totals.withRecipe, 2);
});

// The two goals the planner serves, as data — the same shape as the shipped
// JSON files, so this test fails if that contract changes.
const intentFixtures = [
  {
    id: 'recette-recoupee',
    priority: 90,
    ask: 'une recette apprise sur un seul spécimen ne remplit rien',
    check: { measure: 'uncrossChecked', op: '==', value: 0 },
    action: { kind: 'forge-skill' },
    skill: {
      slug: 'recouper-une-recette',
      description: 'd',
      module: 'm',
      notes: ['n'],
    },
  },
  {
    id: 'chaque-pays-sa-recette',
    priority: 100,
    ask: 'chaque pays du carnet doit avoir sa recette',
    check: { measure: 'withoutRecipe', op: '==', value: 0 },
    action: { kind: 'wake-country', over: 'withoutRecipe' },
    skill: {
      slug: 'apprendre-un-registre',
      description: 'd',
      module: 'm',
      notes: ['n'],
    },
  },
];

const withIntents = (inventory, skills) => ({
  ...inventory,
  skills,
  intents: evaluateIntents(intentFixtures, inventory),
});

const ALL_SKILLS = [
  { slug: 'apprendre-un-registre' },
  { slug: 'recouper-une-recette' },
  { slug: 'relancer-une-acquisition' },
];

test('the plan forges the missing procedures before it wakes anyone', () => {
  const inventory = inventoryOf();
  const plan = planSteward(withIntents(inventory, []));
  assert.ok(plan.length > 0);
  assert.ok(plan.every((action) => action.role === 'forgeron'));
  const forged = plan.map((action) => action.slug);
  assert.deepEqual(forged, ['apprendre-un-registre', 'recouper-une-recette']);
  // The forged body is generated from the intention and the numbers, not from a
  // template per skill: the measurement of the day is in the procedure.
  assert.match(plan[0].body, /`withoutRecipe` vaut 2 aujourd’hui/);
  // Once the skills exist, the team stops rewriting them and goes to work.
  const settled = planSteward(withIntents(inventory, ALL_SKILLS));
  assert.equal(settled[0].kind, 'wake-country');
  assert.equal(settled[0].country, 'MX');
  assert.equal(settled[0].intent, 'chaque-pays-sa-recette');
  // A country woken minutes ago does not take the pass again: the next biggest
  // one gets it. Otherwise one huge country would starve the other 198.
  const next = planSteward(withIntents(inventory, ALL_SKILLS), {
    wakes: { MX: Date.now() - 60_000 },
    now: Date.now(),
  });
  assert.equal(next[0].country, 'US');
  // A forge intention whose procedure already exists has nothing to write: the
  // forgeron must not spend a slot saying "already there".
  const already = planSteward({
    ...inventory,
    skills: ALL_SKILLS,
    intents: evaluateIntents(
      [{ ...intentFixtures[0], action: { kind: 'forge-skill' } }],
      inventory,
    ),
  });
  assert.equal(already.filter((action) => action.kind === 'forge-skill').length, 0);
  // An intention the app cannot measure is not an order: no action comes of it.
  const blind = planSteward({
    ...inventory,
    skills: ALL_SKILLS,
    intents: evaluateIntents(
      [{ ...intentFixtures[1], check: { measure: 'inventée', op: '==', value: 0 } }],
      inventory,
    ),
  });
  assert.deepEqual(
    blind.map((action) => action.country),
    ['MX'],
  );
});

test('un objectif adopté sans action déclarée est servi par sa mesure', () => {
  const inventory = inventoryOf();
  // The intention files written before the measure→action table have no
  // `action`: they were adopted and then ignored by every pass. The act now
  // comes from the measure, so the file becomes live without being rewritten.
  const legacy = {
    id: 'pays-sans-recette',
    priority: 200,
    ask: 'aucun pays sans recette',
    check: { measure: 'withoutRecipe', op: '==', value: 0 },
  };
  const plan = planSteward({
    ...inventory,
    skills: ALL_SKILLS,
    intents: evaluateIntents([legacy], inventory),
  });
  assert.equal(plan[0].kind, 'wake-country');
  assert.equal(plan[0].role, 'batisseur');
  assert.equal(plan[0].country, 'MX');
  // A measure no role can move is not an order either: the planner must not
  // invent an act for it.
  const blind = planSteward({
    ...inventory,
    skills: ALL_SKILLS,
    intents: evaluateIntents(
      [{ ...legacy, check: { measure: 'countries', op: '==', value: 0 } }],
      inventory,
    ),
  });
  assert.equal(blind.some((action) => action.intent === 'pays-sans-recette'), false);
});

test('the programmer drafts code first, and waits instead of spending an item without a model', () => {
  const inventory = withIntents(inventoryOf(), ALL_SKILLS);
  const task = {
    id: 'item-a-coder',
    title: 'Item à coder',
    ask: 'un module qui fait une chose mesurable',
    dir: 'services/starnet/agents/',
    module: null,
    tests: null,
    exports: [],
  };
  const planned = planSteward({ ...inventory, codeTasks: [task] });
  assert.equal(planned[0].kind, 'write-code');
  assert.equal(planned[0].role, 'programmeur');
  assert.equal(planned[0].item, 'item-a-coder');
  // Without a configured model the pass would burn the item's two attempts on
  // a refusal: the task is counted but not drafted.
  const waiting = planSteward({
    ...inventory,
    codeTasks: [task],
    totals: { ...inventory.totals, codeModel: false },
  });
  assert.equal(waiting[0].kind, 'wake-country');
});

test('le compteur de tests lit le ledger et ne compte jamais un module pour zéro', () => {
  const dir = mkdtempSync(join(tmpdir(), 'steward-output-'));
  const ledger = join(dir, 'ledger.json');
  const loaded = join(dir, 'loaded.json');
  const previous = {
    ledger: process.env.GEV_CODE_LEDGER,
    loaded: process.env.GEV_CODE_LOADED,
  };
  try {
    writeFileSync(
      ledger,
      JSON.stringify({
        version: 1,
        tasks: {
          garde: {
            id: 'garde',
            applied: true,
            attempts: [{ at: 2, ok: true, module: 'm.js', passed: 30 }],
          },
          // Écrit avant que le champ existe : sa suite n’est pas chiffrée.
          ancien: {
            id: 'ancien',
            applied: true,
            attempts: [{ at: 1, ok: true, module: 'n.js' }],
          },
          // Un refus ne compte pas dans le produit.
          rate: {
            id: 'rate',
            applied: false,
            attempts: [{ at: 3, ok: false, module: 'o.js', passed: 4 }],
          },
        },
        log: [{ at: 2, id: 'garde', ok: true, detail: 'écrit' }],
      }),
      'utf8',
    );
    writeFileSync(
      loaded,
      JSON.stringify({ at: 5, total: 2, ok: 1, broken: [{ module: 'n.js' }] }),
      'utf8',
    );
    process.env.GEV_CODE_LEDGER = ledger;
    process.env.GEV_CODE_LOADED = loaded;
    const status = stewardStatus({
      stateFile: join(dir, 'state.json'),
      skillRoot: join(dir, 'skills'),
      intentDirs: [join(dir, 'aucune')],
    });
    assert.equal(status.output.kept, 2);
    assert.equal(status.output.testsPassed, 30);
    // Ce qui n’a pas de compte est affiché comme inconnu, pas comme zéro.
    assert.equal(status.output.testsUncounted, 1);
    assert.equal(status.output.loaded.ok, 1);
    assert.equal(status.output.loaded.total, 2);
  } finally {
    if (previous.ledger === undefined) delete process.env.GEV_CODE_LEDGER;
    else process.env.GEV_CODE_LEDGER = previous.ledger;
    if (previous.loaded === undefined) delete process.env.GEV_CODE_LOADED;
    else process.env.GEV_CODE_LOADED = previous.loaded;
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the three slots rotate, so a ten-role team is not served by three roles', () => {
  const base = { ...inventoryOf(), skills: ALL_SKILLS };
  const intent = (id, priority, kind, extra = {}) => ({
    id,
    priority,
    met: false,
    action: { kind, ...extra },
  });
  const intents = [
    intent('chaque-pays-sa-recette', 100, 'wake-country', { over: 'withoutRecipe' }),
    intent('recette-recoupee', 90, 'cross-check'),
    intent('dataset-finetune', 80, 'build-training-set'),
    intent('graphify-societes', 70, 'graph-company'),
  ];
  const roles = (plan) => plan.map((action) => action.role);
  // With no history, priority decides: the cartographer is the role left out.
  assert.deepEqual(roles(planSteward({ ...base, intents })), [
    'batisseur',
    'verificateur',
    'dresseur',
  ]);
  // The three roles that just worked wait behind the one that never did, even
  // though its intention has the lowest priority.
  // A clock at 1e6 would read the empty wake ledger as "just woken": the
  // cooldown compares against 0. Use a real instant, as the shift does.
  const now = Date.now();
  const next = planSteward(
    { ...base, intents },
    {
      now,
      served: {
        batisseur: now - 60_000,
        verificateur: now - 60_000,
        dresseur: now - 60_000,
      },
    },
  );
  assert.deepEqual(roles(next), ['cartographe', 'batisseur', 'verificateur']);
  // The journal already holds who worked when: the rotation invents nothing.
  assert.deepEqual(
    servedFromActions([
      { role: 'batisseur', at: 500 },
      { role: 'batisseur', at: 900 },
      { role: 'dresseur', at: 700 },
    ]),
    { batisseur: 900, dresseur: 700 },
  );
});

test('a forged skill is a real SKILL.md and is never overwritten', () => {
  const root = mkdtempSync(join(tmpdir(), 'steward-skills-'));
  try {
    const first = forgeSkill(
      { slug: 'apprendre-un-registre', description: 'd', body: '# A\n' },
      { root },
    );
    assert.equal(first.created, true);
    const text = readFileSync(first.file, 'utf8');
    assert.match(text, /^---\nname: apprendre-un-registre\n/);
    const listed = readSkills(root);
    assert.equal(listed.length, 1);
    assert.equal(listed[0].slug, 'apprendre-un-registre');
    const again = forgeSkill(
      { slug: 'apprendre-un-registre', description: 'autre', body: '# B\n' },
      { root },
    );
    assert.equal(again.created, false);
    assert.match(readFileSync(first.file, 'utf8'), /# A/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a pass writes what it did, and a kind word for the missing skills', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'steward-pass-'));
  const woken = [];
  try {
    // A goal shipped as data, exactly as `data/intentions` ships them.
    const intentDir = join(dir, 'intentions');
    mkdirSync(intentDir, { recursive: true });
    writeFileSync(
      join(intentDir, '10-test.json'),
      JSON.stringify(intentFixtures[1]),
      'utf8',
    );
    const pass = await stewardCycle({
      connectors,
      factions,
      stateFile: join(dir, 'state.json'),
      logFile: join(dir, 'log.ndjson'),
      skillRoot: join(dir, 'skills'),
      intentDirs: [intentDir],
      wake: async (country) => woken.push(country),
      now: 1_000,
    });
    assert.equal(pass.state.passes, 1);
    assert.ok(pass.actions.length > 0);
    assert.ok(pass.actions.every((action) => action.ok));
    // The pass is bounded: two actions at most, so the waking of a country
    // happens once the local writing is done (a later pass).
    assert.ok(pass.actions.length <= STEWARD_MAX_ACTIONS);
    const status = stewardStatus({
      stateFile: join(dir, 'state.json'),
      skillRoot: join(dir, 'skills'),
      intentDirs: [intentDir],
    });
    assert.equal(status.passes, 1);
    assert.ok(status.skills.length >= 1);
    assert.equal(status.roles.length, STEWARD_ROLES.length);
    // The roster is the journal read per role: a role that worked has a date,
    // a role that did not has none, and no role is invented.
    assert.equal(status.roster.length, STEWARD_ROLES.length);
    assert.ok(status.roster.some((row) => row.lastAt));
    assert.equal(status.roster.find((row) => row.id === 'greffier').lastAt, null);
    assert.equal(status.intents.length, 1);
    assert.equal(status.intents[0].met, false);
    assert.ok(existsSync(join(dir, 'log.ndjson')));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('two passes started together wake one country, then the next one', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'steward-once-'));
  const woken = [];
  try {
    const skillRoot = join(dir, 'skills');
    for (const slug of [
      'apprendre-un-registre',
      'recouper-une-recette',
      'relancer-une-acquisition',
    ])
      forgeSkill({ slug, description: 'd', body: '# x\n' }, { root: skillRoot });
    const run = () =>
      stewardCycle({
        connectors,
        factions,
        stateFile: join(dir, 'state.json'),
        logFile: join(dir, 'log.ndjson'),
        skillRoot,
        wake: async (country) => {
          woken.push(country);
          // A faction cycle is not instant: that delay is what let five passes
          // wake MX in the same minute before this guard existed.
          await new Promise((resolve) => setTimeout(resolve, 25));
        },
      });
    const passes = await Promise.all([run(), run()]);
    assert.deepEqual(woken, ['MX']);
    assert.equal(passes.filter((pass) => pass.skipped).length, 1);
    // The next pass does not take MX again either: the wake is remembered.
    await run();
    assert.deepEqual(woken, ['MX', 'US']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the cell thread keeps the order and the resumable tail', () => {
  const root = mkdtempSync(join(tmpdir(), 'thread-'));
  try {
    appendThread(
      'fr',
      { from: 'veille', role: 'veille', status: 'ok', text: '4465 fiches' },
      { root, now: 10 },
    );
    appendThread(
      'FR',
      { from: 'jarvis', to: 'role:collecte', kind: 'hand', text: 'Petite main' },
      { root, now: 20 },
    );
    const messages = readThread('FR', { root });
    assert.equal(messages.length, 2);
    assert.equal(messages[0].from, 'veille');
    assert.equal(messages[1].kind, 'hand');
    assert.deepEqual(readThread('MX', { root }), []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a downloaded archive imports back into the connector directory', () => {
  const root = mkdtempSync(join(tmpdir(), 'zip-import-'));
  try {
    const archive = createZip([
      {
        name: 'connectors/FR.json',
        data: JSON.stringify({
          country: 'FR',
          steps: [{ source: 'annuaire' }],
          verifiedOn: { score: 100 },
        }),
      },
      {
        name: 'connectors/JE.json',
        data: JSON.stringify({
          country: 'JE',
          steps: [{ source: 'gleif' }],
          verifiedOn: null,
        }),
      },
      // The file name is what files a recipe: an MX recipe named US.json is
      // refused instead of quietly overwriting the United States one.
      {
        name: 'connectors/US.json',
        data: JSON.stringify({ country: 'MX', steps: [{ source: 'x' }] }),
      },
      { name: 'connectors/XX.json', data: '{pas du json' },
      { name: 'LISEZ-MOI.txt', data: 'rien à importer ici' },
    ]);
    const result = importRecipes(archive, { root });
    assert.deepEqual(result.imported, [
      { country: 'FR', crossChecked: true },
      { country: 'JE', crossChecked: false },
    ]);
    assert.deepEqual(
      result.rejected.map((entry) => entry.file),
      ['connectors/US.json', 'connectors/XX.json'],
    );
    assert.equal(existsSync(join(root, 'US.json')), false);
    const fr = JSON.parse(readFileSync(join(root, 'FR.json'), 'utf8'));
    assert.equal(fr.country, 'FR');
    assert.deepEqual(fr.steps, [{ source: 'annuaire' }]);
    // Anything that is not a ZIP is an error the route turns into a 400.
    assert.throws(() => importRecipes(Buffer.from('pas une archive'), { root }));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('the thread stays bounded when a cell talks for days', () => {
  const root = mkdtempSync(join(tmpdir(), 'thread-trim-'));
  try {
    const long = 'x'.repeat(400);
    const total = MAX_LINES + 200;
    for (let index = 0; index < total; index += 1)
      appendThread('FR', { from: 'veille', text: `${index} ${long}` }, { root, now: index });
    const file = join(root, 'FR', 'thread.ndjson');
    const lines = readFileSync(file, 'utf8').split('\n').filter(Boolean);
    assert.ok(lines.length <= MAX_LINES, `${lines.length} lignes gardées`);
    const messages = readThread('FR', { root, limit: MAX_LINES });
    assert.equal(messages.length, lines.length);
    // The oldest lines went, the newest stayed, and the order is intact.
    assert.match(messages.at(-1).text, new RegExp(`^${total - 1} x+$`));
    assert.ok(messages[0].at > 0);
    assert.ok(messages[0].at < messages.at(-1).at);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('the smith confirms a recipe on another company, and writes the proof', async () => {
  const root = mkdtempSync(join(tmpdir(), 'crosscheck-'));
  try {
    const recipe = {
      version: 1,
      country: 'JE',
      learnedAt: 1,
      learnedFrom: { id: 'a', name: 'ALPHA LTD' },
      crossChecked: false,
      verifiedOn: null,
      steps: [
        {
          source: 'annuaire',
          url: 'https://registre.example/search?q={name}',
          fields: { name: 'company.name', registration: 'company.number' },
        },
      ],
      attempts: [],
    };
    writeFileSync(join(root, 'JE.json'), JSON.stringify(recipe), 'utf8');
    const store = {
      search: () => [
        { id: 'a', name: 'ALPHA LTD', country: 'JE', demo: false },
        { id: 'b', name: 'BETA SARL', country: 'JE', demo: false },
      ],
    };
    const fetchImpl = async () => ({
      ok: true,
      text: async () =>
        JSON.stringify({ company: { name: 'BETA SARL', number: '12345' } }),
    });
    const smith = createConnectorSmith({ root, store, fetchImpl, countries: ['JE'] });
    const result = await smith.crossCheck('JE');
    assert.equal(result.status, 'recoupée');
    assert.equal(result.verifiedOn.name, 'BETA SARL');
    const saved = JSON.parse(readFileSync(join(root, 'JE.json'), 'utf8'));
    assert.equal(saved.crossChecked, true);
    assert.equal(saved.verifiedOn.name, 'BETA SARL');
    // The proof is on disk: a second ask costs no request.
    assert.equal((await smith.crossCheck('JE')).status, 'déjà recoupée');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a cross-check intention is carried out, and reports what the smith said', async () => {
  const inventory = inventoryOf();
  const intent = {
    id: 'recette-recoupee',
    priority: 120,
    ask: 'une recette apprise sur un seul spécimen ne remplit rien',
    check: { measure: 'uncrossChecked', op: '==', value: 0 },
    action: { kind: 'cross-check' },
  };
  const plan = planSteward({
    ...inventory,
    skills: ALL_SKILLS,
    intents: evaluateIntents([intent], inventory),
  });
  assert.equal(plan[0].kind, 'cross-check');
  assert.equal(plan[0].country, 'JE');
  assert.equal(plan[0].role, 'verificateur');

  const dir = mkdtempSync(join(tmpdir(), 'steward-check-'));
  try {
    const intentDir = join(dir, 'intentions');
    mkdirSync(intentDir, { recursive: true });
    writeFileSync(join(intentDir, '20-check.json'), JSON.stringify(intent), 'utf8');
    const pass = await stewardCycle({
      connectors,
      factions,
      stateFile: join(dir, 'state.json'),
      logFile: join(dir, 'log.ndjson'),
      skillRoot: join(dir, 'skills'),
      intentDirs: [intentDir],
      // The pass must not probe the project's real road map here: this test is
      // about the cross-check, not about 39 modules' suites.
      roadmap: { phases: [] },
      crossCheck: async () => ({ status: 'aucun second spécimen dans le carnet' }),
      now: 1_000,
    });
    assert.equal(pass.actions.length, 1);
    assert.equal(pass.actions[0].kind, 'cross-check');
    // A refusal is not a success: the pass says exactly what came back.
    assert.equal(pass.actions[0].ok, false);
    assert.match(pass.actions[0].detail, /aucun second spécimen/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a ZIP of the recipes opens in the project own reader', () => {
  const archive = createZip([
    { name: 'LISEZ-MOI.txt', data: 'Sextant' },
    { name: 'connectors/FR.json', data: '{"country":"FR"}' },
    { name: 'connectors/../evil.json', data: 'x' },
  ]);
  const members = zipMembers(archive);
  assert.deepEqual(
    members.map((member) => member.name),
    ['LISEZ-MOI.txt', 'connectors/FR.json'],
  );
  assert.equal(members[0].data.toString('utf8'), 'Sextant');
  assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926);
});

// A blocked census is a role that failed. The shift must diagnose it from the
// message, prove the capability, write the lesson and put the role back on its
// clock — for any country, without a rule per register.
const stuckFactions = {
  factions: [
    {
      country: 'FR',
      name: 'France',
      fiches: 4465,
      roles: [
        { id: 'veille', status: 'ok', lastResult: 'blocked · 0 ligne(s) · registre SIRENE' },
        { id: 'controle', status: 'retrying', lastError: '2 fiche(s) sans coordonnées' },
      ],
    },
  ],
};

const stuckAcquisition = {
  countries: {
    FR: {
      census: { status: 'blocked', imported: 0, attempts: 12, lastError: 'fetch failed' },
    },
  },
};

test('un rôle bloqué est diagnostiqué, pas seulement décrit', () => {
  const inventory = stewardInventory({
    connectors: { countries: [] },
    factions: stuckFactions,
    acquisition: stuckAcquisition,
    skillRoot: EMPTY,
    roadmap: { phases: [] },
    evidence: { probes: {} },
  });
  // Deux rôles en échec : un constat humain (« 2 fiches sans coordonnées »)
  // et une panne mécanique (le recensement). Le second est réparable, pas le
  // premier, et l'inventaire les sépare.
  assert.equal(inventory.blockedRoles.length, 2);
  const stuck = inventory.blockedRoles.find((role) => role.role === 'recensement');
  assert.equal(stuck.country, 'FR');
  assert.equal(stuck.role, 'recensement');
  assert.equal(stuck.family, 'reseau');
  assert.equal(stuck.module, 'services/starnet/agents/fetchPublic.js');
  assert.equal(stuck.signature, 'fetch-failed');
  assert.equal(stuck.repairable, true);
  assert.equal(inventory.totals.blockedRepairable, 1);
  assert.equal(inventory.totals.blockedNeedsHuman, 1);

  const plan = planSteward({ ...inventory, skills: [], intents: [] }, { now: 2_000_000 });
  assert.equal(plan[0].kind, 'repair-role');
  assert.equal(plan[0].role, 'mecanicien');
  assert.equal(plan[0].factionRole, 'recensement');
  assert.equal(plan[0].slug, 'reparer-fetch-failed');

  // Trois tentatives sans effet : la voie est nommée comme épuisée et le quart
  // arrête de la retenter à chaque passage.
  const exhausted = {
    version: 1,
    signatures: {
      'fetch-failed': { attempts: [{}, {}, {}], lastAt: 0, family: 'reseau' },
    },
  };
  const after = planSteward(
    { ...inventory, skills: [], intents: [] },
    { repairs: exhausted, now: 2_000_000 },
  );
  assert.equal(after.some((action) => action.kind === 'repair-role'), false);
});

test('un passage répare : leçon écrite, journal tenu, rôle relancé', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'steward-repair-'));
  const revived = [];
  try {
    const pass = await stewardCycle({
      connectors: { countries: [] },
      factions: stuckFactions,
      acquisition: stuckAcquisition,
      stateFile: join(dir, 'state.json'),
      logFile: join(dir, 'log.ndjson'),
      repairsFile: join(dir, 'repairs.json'),
      skillRoot: join(dir, 'skills'),
      intentDirs: [join(dir, 'aucune')],
      revive: async (country, role) => {
        revived.push([country, role]);
        return { revived: true };
      },
      now: 5_000_000,
    });
    assert.equal(pass.actions[0].kind, 'repair-role');
    // The journal names who worked in the shift, not whose role was revived:
    // a faction role in that column made the roster credit a role that is not
    // part of the team.
    assert.equal(pass.actions[0].role, 'mecanicien');
    assert.equal(pass.actions[0].factionRole, 'recensement');
    assert.equal(pass.actions[0].ok, true);
    assert.match(pass.actions[0].detail, /reseau · fetch-failed/);
    assert.match(pass.actions[0].detail, /leçon écrite/);
    assert.match(pass.actions[0].detail, /remis au travail/);
    assert.deepEqual(revived, [['FR', 'recensement']]);

    const ledger = JSON.parse(readFileSync(join(dir, 'repairs.json'), 'utf8'));
    assert.equal(ledger.signatures['fetch-failed'].attempts.length, 1);
    const skill = readFileSync(
      join(dir, 'skills', 'reparer-fetch-failed', 'SKILL.md'),
      'utf8',
    );
    assert.match(skill, /^---\nname: reparer-fetch-failed/);
    assert.match(skill, /fetchPublic\.js/);
    assert.match(skill, /rejouer la requête par le transport/);
    assert.match(skill, /Ce qui a été observé/);
    assert.match(skill, /Journal des tentatives/);

    // Le passage suivant ajoute au journal au lieu d'écraser la leçon.
    const again = await stewardCycle({
      connectors: { countries: [] },
      factions: stuckFactions,
      acquisition: stuckAcquisition,
      stateFile: join(dir, 'state.json'),
      logFile: join(dir, 'log.ndjson'),
      repairsFile: join(dir, 'repairs.json'),
      skillRoot: join(dir, 'skills'),
      intentDirs: [join(dir, 'aucune')],
      revive: async () => ({ revived: true }),
      now: 5_000_000 + 7 * 3_600_000,
    });
    assert.equal(again.actions[0].kind, 'repair-role');
    const grown = readFileSync(join(dir, 'skills', 'reparer-fetch-failed', 'SKILL.md'), 'utf8');
    assert.equal((grown.match(/tentative/g) || []).length > 1, true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
