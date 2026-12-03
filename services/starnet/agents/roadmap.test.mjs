import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  adoptItem,
  adoptability,
  evaluateItem,
  factsFrom,
  intentionFromItem,
  readRoadmap,
  roadmapReport,
} from './roadmap.js';
import {
  probeModule,
  probeRoadmap,
  readEvidence,
  unprovenItems,
} from './roadmapProbe.js';

function phaseFile(dir, name, body) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, name), JSON.stringify(body, null, 2), 'utf8');
}

const PHASE = {
  phase: 1,
  id: 'essai',
  label: 'Phase 1 — Essai',
  window: '0–3 mois',
  gate: 'une question obtient une réponse sourcée',
  items: [
    { id: 'existe', title: 'Fichier présent', ask: 'le socle', proof: { file: 'package.json' } },
    { id: 'absent', title: 'Fichier absent', ask: 'pas encore', proof: { file: 'nope/absent.js' } },
    {
      id: 'tenu',
      title: 'Mesure tenue',
      ask: 'la mesure est tenue',
      proof: { measure: 'withRecipe', op: '>=', value: 2 },
    },
    {
      id: 'court',
      title: 'Mesure courte',
      ask: 'la mesure manque',
      proof: { measure: 'withRecipe', op: '>=', value: 9 },
    },
    { id: 'inconnu', title: 'Mesure inconnue', ask: 'rien ne la produit', proof: { measure: 'nullePart' } },
    { id: 'bloque', title: 'Bloqué', ask: 'attend une licence', blocked: 'licence à obtenir' },
    { id: 'muet', title: 'Sans observation', ask: 'personne ne le mesure' },
    {
      id: 'sonde',
      title: 'Sonde',
      ask: 'le module se charge',
      proof: { probe: { module: 'services/starnet/agents/roadmap.js' } },
    },
  ],
};

test('readRoadmap lit les phases, les trie et signale les fichiers invalides', () => {
  const dir = mkdtempSync(join(tmpdir(), 'roadmap-'));
  phaseFile(dir, 'b.json', PHASE);
  phaseFile(dir, 'a.json', { ...PHASE, phase: 0, id: 'avant', label: 'Phase 0' });
  writeFileSync(join(dir, 'c.json'), '{"label":"sans id"}', 'utf8');
  const { phases, rejected } = readRoadmap({ directories: [dir] });
  assert.equal(phases.length, 2);
  assert.equal(phases[0].id, 'avant');
  assert.equal(rejected.length, 1);
  assert.match(rejected[0].reason, /id et label/);
});

test('une phase sans item est un rejet, pas une phase vide', () => {
  const dir = mkdtempSync(join(tmpdir(), 'roadmap-'));
  phaseFile(dir, 'vide.json', { phase: 2, id: 'vide', label: 'Vide', items: [] });
  const { phases, rejected } = readRoadmap({ directories: [dir] });
  assert.equal(phases.length, 0);
  assert.equal(rejected.length, 1);
});

test('un fichier présent n’est pas un item livré', () => {
  const file = evaluateItem(PHASE.items[0], {});
  assert.equal(file.status, 'present');
  assert.match(file.reason, /comportement non prouvé/);
  // The same item, in a report: it stays out of the delivered count.
  const report = roadmapReport([PHASE], { withRecipe: 3 });
  assert.equal(report.totals.shipped, 1);
  assert.equal(report.totals.present, 2);
  assert.equal(report.phases[0].progress, Math.round((1 / 8) * 100));
});

test('evaluateItem distingue livré, partiel, présent, bloqué et non mesuré', () => {
  const facts = { withRecipe: 3 };
  assert.equal(evaluateItem(PHASE.items[1], facts).status, 'todo');
  const partial = evaluateItem(PHASE.items[3], facts);
  assert.equal(partial.status, 'partial');
  assert.deepEqual(partial.measure, { name: 'withRecipe', value: 3, op: '>=', target: 9 });
  assert.equal(evaluateItem(PHASE.items[4], facts).status, 'unmeasured');
  assert.equal(evaluateItem(PHASE.items[5], facts).status, 'blocked');
  assert.equal(evaluateItem(PHASE.items[5], facts).reason, 'licence à obtenir');
  assert.equal(evaluateItem(PHASE.items[6], facts).status, 'unmeasured');
  assert.match(evaluateItem(PHASE.items[6], facts).reason, /aucune observation/);
});

test('une sonde jamais exécutée reste présente ; une sonde exécutée devient chargée', () => {
  const item = PHASE.items[7];
  assert.equal(evaluateItem(item, {}).status, 'present');
  assert.match(evaluateItem(item, {}).reason, /jamais chargé/);
  const ok = evaluateItem(item, {}, {
    evidence: { probes: { sonde: { ok: true, at: Date.now(), exports: 12 } } },
  });
  assert.equal(ok.status, 'loaded');
  assert.match(ok.reason, /12 export/);
  const broken = evaluateItem(item, {}, {
    evidence: { probes: { sonde: { ok: false, at: Date.now(), error: 'import cassé' } } },
  });
  assert.equal(broken.status, 'broken');
  assert.match(broken.reason, /import cassé/);
  // `loaded` is not a delivery either.
  const report = roadmapReport([PHASE], { withRecipe: 3 }, {
    evidence: { probes: { sonde: { ok: true, at: Date.now(), exports: 12 } } },
  });
  assert.equal(report.totals.loaded, 1);
  assert.equal(report.totals.shipped, 1);
});

test('un item bloqué mais mesuré n’est pas rouge pour toujours', () => {
  const item = { ...PHASE.items[5], check: undefined, proof: { measure: 'withRecipe', op: '>=', value: 1 } };
  assert.equal(evaluateItem(item, { withRecipe: 3 }).status, 'shipped');
});

test('factsFrom ne garde que les nombres réellement produits', () => {
  const facts = factsFrom({
    subjects: { totals: { subjects: 2, measured: 1, units: 7 } },
    inventory: { totals: { countries: 220, withoutRecipe: 5 } },
    intents: [{ id: 'a' }, { id: 'b' }],
  });
  assert.equal(facts.subjectsMeasured, 1);
  assert.equal(facts.countries, 220);
  assert.equal(facts.intents, 2);
  assert.equal(facts.stuckRoles, undefined);
});

test('intentionFromItem reprend la mesure, l’action et la compétence', () => {
  const item = {
    id: 'debloquer',
    title: 'Débloquer',
    ask: 'chaque rôle bloqué a sa procédure',
    source: 'prompt maître §32.2',
    intent: {
      measure: 'blockedRoles',
      op: '==',
      value: 0,
      action: 'forge-skill',
      priority: 70,
      skill: { slug: 'debloquer-un-role', description: 'x' },
    },
  };
  const intention = intentionFromItem(item);
  assert.equal(intention.id, 'roadmap-debloquer');
  assert.equal(intention.priority, 70);
  assert.deepEqual(intention.check, { measure: 'blockedRoles', op: '==', value: 0 });
  assert.deepEqual(intention.action, { kind: 'forge-skill' });
  assert.equal(intention.roadmap.item, 'debloquer');
  assert.equal(intentionFromItem({ id: 'sans', title: 'sans' }), null);
});

test('adoptItem écrit une intention réelle, et refuse ce qui ne peut pas avancer', () => {
  const dir = mkdtempSync(join(tmpdir(), 'intents-'));
  const item = {
    id: 'debloquer',
    title: 'Débloquer',
    ask: 'chaque rôle bloqué a sa procédure',
    status: 'partial',
    intent: { measure: 'blockedRoles', op: '==', value: 0, action: 'forge-skill' },
  };
  const first = adoptItem(item, { directory: dir });
  assert.equal(first.ok, true);
  const written = JSON.parse(readFileSync(first.file, 'utf8'));
  assert.equal(written.id, 'roadmap-debloquer');
  assert.equal(written.check.measure, 'blockedRoles');
  // Once written, the same adoption is refused instead of overwriting the goal.
  assert.equal(adoptItem(item, { directory: dir }).ok, false);
  // A delivered item has nothing left to ask.
  assert.equal(adoptItem({ ...item, status: 'shipped' }, { directory: dir }).ok, false);
  // An item without a measurable goal is refused with a reason, not silently.
  const refused = adoptItem({ id: 'sans', title: 'sans', ask: 'sans' }, { directory: dir });
  assert.equal(refused.ok, false);
  assert.match(refused.reason, /objectif mesurable/);
});

test('un item adopté déclenche l’action de sa mesure, sinon il est refusé', () => {
  const dir = mkdtempSync(join(tmpdir(), 'intents-'));
  const measurable = {
    id: 'pays-sans-recette',
    title: 'Chaque pays sa recette',
    ask: 'aucun pays sans recette',
    status: 'partial',
    proof: { measure: 'withoutRecipe', op: '==', value: 0 },
  };
  // The measure names the act: adoption is not a note, it is the wake of a
  // faction at the next pass.
  const verdict = adoptability(measurable);
  assert.equal(verdict.ok, true);
  assert.deepEqual(verdict.action, { kind: 'wake-country', over: 'withoutRecipe' });
  assert.equal(verdict.trigger.role, 'batisseur');
  const written = adoptItem(measurable, { directory: dir });
  assert.equal(written.ok, true);
  assert.equal(written.intention.action.kind, 'wake-country');
  assert.equal(written.trigger.role, 'batisseur');
  // A measure no role can move is refused with a sentence, so the screen can
  // say why instead of offering a button that changes nothing.
  const dead = adoptItem(
    { id: 'pays', title: 'Pays', ask: 'x', proof: { measure: 'countries' } },
    { directory: dir },
  );
  assert.equal(dead.ok, false);
  assert.match(dead.reason, /aucune action dans le quart/);
  assert.equal(adoptability({ id: 'muet', title: 'muet' }).ok, false);
  // The report carries that answer for every item, and counts the adopted ones
  // whose measure no act serves (an old, dead intention file).
  const report = roadmapReport(
    [{ ...PHASE, items: [measurable, { id: 'muet', title: 'Muet', ask: 'x' }] }],
    { withoutRecipe: 4 },
    { adopted: new Set(['muet']) },
  );
  assert.equal(report.totals.adoptable, 1);
  assert.equal(report.totals.adoptedDead, 1);
});

test('un module chargé qui exerce sa suite est compté exercé, et une suite rouge est dite', () => {
  const item = PHASE.items[7];
  const green = {
    probes: {
      sonde: {
        ok: true,
        at: Date.now(),
        exports: 12,
        exercised: { ran: true, ok: true, passed: 7, failed: 0, at: Date.now() },
      },
    },
  };
  const report = roadmapReport([PHASE], { withRecipe: 3 }, { evidence: green });
  assert.equal(report.totals.loaded, 1);
  assert.equal(report.totals.exercised, 1);
  assert.equal(report.totals.exercising, 0);
  assert.match(
    report.phases[0].items.find((entry) => entry.id === 'sonde').reason,
    /7 test\(s\) verts/,
  );
  const red = {
    probes: {
      sonde: {
        ok: true,
        at: Date.now(),
        exports: 12,
        exercised: { ran: true, ok: false, passed: 2, failed: 1, error: 'boom' },
      },
    },
  };
  const broken = roadmapReport([PHASE], { withRecipe: 3 }, { evidence: red });
  assert.equal(broken.totals.exercised, 0);
  assert.equal(broken.totals.exercising, 1);
  assert.match(
    broken.phases[0].items.find((entry) => entry.id === 'sonde').reason,
    /suite échoue/,
  );
});

test('probeModule charge un vrai module et refuse ce qui ne s’importe pas', () => {
  const good = probeModule('services/starnet/agents/roadmap.js');
  assert.equal(good.ok, true);
  assert.ok(good.exports > 3);
  const missing = probeModule('nope/absent.js');
  assert.equal(missing.ok, false);
  assert.match(missing.error, /n’existe pas/);
  const dir = mkdtempSync(join(tmpdir(), 'probe-'));
  const exiting = join(dir, 'exit.mjs');
  writeFileSync(exiting, 'process.exit(3);\n', 'utf8');
  const killed = probeModule(exiting);
  assert.equal(killed.ok, false);
  assert.match(killed.error, /sorti/);
});

test('probeRoadmap écrit la preuve, et unprovenItems compte ce qui reste à charger', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'probe-'));
  writeFileSync(join(dir, 'ok.mjs'), 'export const a = 1;\nexport const b = 2;\n', 'utf8');
  // A module that refuses to load: the file exists, so the item is not `todo`
  // — it is `broken`, which is a different and louder thing.
  writeFileSync(join(dir, 'bad.mjs'), 'process.exit(2);\n', 'utf8');
  const phases = [
    {
      phase: 1,
      id: 'p',
      label: 'P',
      items: [
        { id: 'bon', proof: { probe: { module: join(dir, 'ok.mjs') } } },
        { id: 'casse', proof: { probe: { module: join(dir, 'bad.mjs') } } },
        { id: 'muet', proof: { file: 'package.json' } },
      ],
    },
  ];
  const file = join(dir, 'evidence.json');
  assert.deepEqual(unprovenItems(phases, readEvidence(file)), ['bon', 'casse']);
  const probe = await probeRoadmap(phases, { file });
  assert.equal(probe.probed, 2);
  assert.equal(probe.ok, 1);
  assert.equal(probe.broken.length, 1);
  const evidence = readEvidence(file);
  assert.equal(evidence.probes.bon.ok, true);
  assert.equal(evidence.probes.casse.ok, false);
  assert.deepEqual(unprovenItems(phases, evidence), []);
  // The ledger is read back, not guessed: the item is now `loaded`.
  assert.equal(evaluateItem(phases[0].items[0], {}, { evidence }).status, 'loaded');
  assert.equal(evaluateItem(phases[0].items[1], {}, { evidence }).status, 'broken');
});
