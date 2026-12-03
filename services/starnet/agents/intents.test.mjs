import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  evaluateIntent,
  evaluateIntents,
  intentSkill,
  readIntents,
} from './intents.js';
import { stewardInventory } from './steward.js';

const inventory = {
  withoutRecipe: [{ country: 'MX', fiches: 100 }],
  uncrossChecked: ['JE'],
  blockedRoles: [],
  totals: { countries: 220, withoutRecipe: 1, uncrossChecked: 1, stuckRoles: 0 },
  skills: [],
};

const intention = {
  id: 'chaque-pays-sa-recette',
  priority: 100,
  ask: 'chaque pays du carnet doit avoir sa recette',
  check: { measure: 'withoutRecipe', op: '==', value: 0 },
  action: { kind: 'wake-country', over: 'withoutRecipe' },
  skill: {
    slug: 'apprendre-un-registre',
    description: 'Apprendre un registre national inconnu.',
    module: 'services/starnet/agents/connectorSmith.js',
    notes: ['la faction du pays s’en charge seule.'],
  },
};

test('an intention measures a number the inventory already counts', () => {
  const unmet = evaluateIntent(intention, inventory);
  assert.equal(unmet.met, false);
  assert.deepEqual(unmet.measure, {
    name: 'withoutRecipe',
    value: 1,
    op: '==',
    target: 0,
  });
  // A list is measured by its length, a total by its value: same vocabulary.
  const fromTotal = evaluateIntent(
    { ...intention, check: { measure: 'countries', op: '>=', value: 200 } },
    inventory,
  );
  assert.equal(fromTotal.met, true);
  // A measure the project does not produce is unknown, never "done".
  const blind = evaluateIntent(
    { ...intention, check: { measure: 'inventée', op: '==', value: 0 } },
    inventory,
  );
  assert.equal(blind.met, null);
  assert.match(blind.problem, /mesure inconnue/);
  // An operator that does not exist is a broken file, and it says so.
  const broken = evaluateIntent(
    { ...intention, check: { measure: 'withoutRecipe', op: '≈', value: 0 } },
    inventory,
  );
  assert.equal(broken.met, null);
  assert.match(broken.problem, /opérateur inconnu/);
});

test('the forged skill is written from the intention, not from a template', () => {
  const body = intentSkill(intention, inventory);
  assert.match(body, /^# Apprendre un registre national inconnu\./);
  assert.match(body, /`withoutRecipe` vaut 1 aujourd’hui/);
  assert.match(body, /`== 0`/);
  assert.match(body, /services\/starnet\/agents\/connectorSmith\.js/);
  assert.match(body, /la faction du pays s’en charge seule/);
  // The same intention on a satisfied project writes a different number: no
  // prose is baked in.
  const settled = intentSkill(intention, {
    ...inventory,
    withoutRecipe: [],
    totals: { ...inventory.totals, withoutRecipe: 0 },
  });
  assert.match(settled, /`withoutRecipe` vaut 0 aujourd’hui/);
});

test('files are the only thing to add: reading and refusing them', () => {
  const dir = mkdtempSync(join(tmpdir(), 'intents-'));
  const other = join(dir, 'learned');
  mkdirSync(other, { recursive: true });
  try {
    writeFileSync(join(dir, '20-b.json'), JSON.stringify({ ...intention, id: 'b', priority: 20 }));
    writeFileSync(join(dir, '10-a.json'), JSON.stringify({ ...intention, id: 'a', priority: 80 }));
    writeFileSync(join(dir, '30-broken.json'), '{ pas du json');
    writeFileSync(join(dir, '40-noask.json'), JSON.stringify({ id: 'c' }));
    // A second directory holds what the app wrote for itself.
    writeFileSync(join(other, '50-local.json'), JSON.stringify({ ...intention, id: 'local', priority: 5 }));

    const { intents, rejected } = readIntents({ directories: [dir, other] });
    assert.deepEqual(
      intents.map((entry) => entry.id),
      ['a', 'b', 'local'],
    );
    assert.equal(intents[0].source, join(dir, '10-a.json'));
    assert.deepEqual(
      rejected.map((entry) => entry.file.split(/[\\/]/).pop()),
      ['30-broken.json', '40-noask.json'],
    );
    const report = evaluateIntents(intents, inventory);
    assert.ok(report.every((entry) => entry.met === false));
    // A directory that does not exist is not an error: a fresh checkout has no
    // learned intentions yet.
    assert.deepEqual(readIntents({ directories: [join(dir, 'absent')] }), {
      intents: [],
      rejected: [],
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the shipped goals are real, measurable and ordered', () => {
  const { intents, rejected } = readIntents();
  assert.deepEqual(rejected, []);
  const ids = intents.map((entry) => entry.id);
  assert.ok(ids.includes('chaque-pays-sa-recette'));
  assert.ok(ids.includes('recette-recoupee'));
  assert.ok(ids.includes('relance-sans-boucle'));
  // Nothing in the catalogue claims a goal nobody can measure. The check runs
  // against the project's own inventory, not a fixture: a goal that only exists
  // in a test is a goal nobody serves.
  const report = evaluateIntents(intents, stewardInventory());
  for (const entry of report) {
    assert.ok(entry.measure, `${entry.id} doit porter une mesure`);
    assert.equal(typeof entry.met, 'boolean', `${entry.id} doit être mesurable`);
    assert.ok(entry.ask.length > 20, `${entry.id} doit porter la demande`);
  }
});
