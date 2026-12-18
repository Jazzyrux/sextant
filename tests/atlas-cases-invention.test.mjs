import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  INVENTION_DEFAULT_COUNT,
  INVENTION_LANGUAGE,
  INVENTION_VERSION,
  FORBIDDEN_ANSWER_FIELDS,
  buildInventionCases,
  catalogueDedupKey,
  inventionKey,
  inventionProblemKey,
  validateInventionCase,
} from '../scripts/atlas-cases-invention.mjs';
import { METIERS } from '../scripts/atlas-cases-metiers.mjs';
import {
  growInventionPass,
  loadExistingCatalogue,
  loadInventionStore,
  verifyInventionStore,
} from '../scripts/atlas-cases-grow.mjs';
import { METHODS } from '../scripts/atlas-cases-methodes.mjs';
import { SOURCE_BY_NAME } from '../scripts/atlas-cases-sources.mjs';
import { TERRITOIRES } from '../scripts/atlas-cases-territoires.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const catalogue = await loadExistingCatalogue(ROOT);
const catalogueKeys = new Set(catalogue.cases.map(catalogueDedupKey));

test('générateur déterministe : même graine et même passe donnent exactement les mêmes cas', () => {
  const a = buildInventionCases({ seed: 'test-seed', pass: 1, count: 300, catalogueKeys });
  const b = buildInventionCases({ seed: 'test-seed', pass: 1, count: 300, catalogueKeys });
  assert.deepEqual(a.cases, b.cases);
  assert.equal(a.stats.count, 300);
  const otherSeed = buildInventionCases({ seed: 'autre-seed', pass: 1, count: 20, catalogueKeys });
  const otherPass = buildInventionCases({ seed: 'test-seed', pass: 2, count: 20, catalogueKeys });
  assert.notDeepEqual(otherSeed.cases, a.cases.slice(0, 20));
  assert.notDeepEqual(otherPass.cases, a.cases.slice(0, 20));
});

test('une seule version française par situation, sans style ni faute, zéro doublon de fond', () => {
  const { cases } = buildInventionCases({ seed: 'atlas-invention-v2', pass: 1, count: 900, catalogueKeys });
  assert.equal(cases.length, 900);
  const existingIds = new Set(catalogue.cases.map((c) => c.id));
  const keys = new Set();
  const problems = new Set();
  const demands = new Set();
  for (const item of cases) {
    assert.match(item.id, /^ATLX-\d{6}$/);
    assert.equal(existingIds.has(item.id), false);
    assert.equal(item.langue, INVENTION_LANGUAGE);
    assert.equal('style' in item, false);
    assert.equal('fautes' in item, false);
    const problem = inventionProblemKey(item);
    assert.equal(problems.has(problem), false, `problème logique en double : ${problem}`);
    problems.add(problem);
    const key = inventionKey(item);
    assert.equal(keys.has(key), false, `clé en double : ${key}`);
    keys.add(key);
    assert.equal(catalogueKeys.has(catalogueDedupKey(item)), false, `clé déjà dans le catalogue : ${key}`);
    const demand = item.demande.trim().toLowerCase();
    assert.equal(demands.has(demand), false, `demande en double : ${demand}`);
    demands.add(demand);
    assert.deepEqual(validateInventionCase(item), []);
  }
  // Deux cas ne peuvent pas partager le même problème logique en changeant seulement la zone.
  const first = cases[0];
  const cloneOtherZone = { ...first, zone_code: 'FR-DEP-99', zone: 'Département du Finistère (29)' };
  assert.equal(inventionProblemKey(cloneOtherZone), inventionProblemKey(first));
  const reused = buildInventionCases({
    seed: 'atlas-invention-v2',
    pass: 1,
    count: 2,
    catalogueKeys,
    existingProblems: new Set([inventionProblemKey(first)]),
  });
  assert.notEqual(inventionProblemKey(reused.cases[0]), inventionProblemKey(first));
});

test('stock versionné : corpus propre en français, format valide, SHA-256 et zéro doublon', async () => {
  const report = await verifyInventionStore(ROOT);
  assert.equal(report.ok, true, report.errors.join('\n'));
  assert.equal(report.cases, INVENTION_DEFAULT_COUNT);
  assert.equal(report.passes, 1);
  assert.equal(report.language, 'fr');
  assert.equal(report.duplicateIds, 0);
  assert.equal(report.duplicateKeys, 0);
  assert.equal(report.duplicateProblems, 0);
  assert.equal(report.duplicateDemands, 0);
  assert.equal(report.duplicatesCatalogue, 0);
  assert.equal(report.uniqueIds, report.cases);
  assert.equal(report.uniqueKeys, report.cases);
  assert.equal(report.uniqueProblems, report.cases);
  assert.equal(report.uniqueDemands, report.cases);

  const index = JSON.parse(await readFile(path.join(ROOT, 'data/atlas/invention/index.json'), 'utf8'));
  assert.equal(index.version, INVENTION_VERSION);
  assert.equal(index.total, report.cases);
  assert.equal(index.passes.length, 1);
  assert.match(index.passes[0].sha256, /^[0-9a-f]{64}$/);
  const body = await readFile(path.join(ROOT, 'data/atlas/invention', index.passes[0].file), 'utf8');
  assert.equal(body.trim().split('\n').length, report.cases);
  const store = await loadInventionStore(ROOT);
  assert.equal(store.cases.length, report.cases);
  for (const item of store.cases) {
    for (const key of Object.keys(item)) {
      assert.equal(FORBIDDEN_ANSWER_FIELDS.includes(key.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()), false, `champ de réponse : ${key}`);
    }
    for (const source of item.sources) {
      assert.equal(SOURCE_BY_NAME.has(source), true, `source inconnue : ${source}`);
      assert.equal(SOURCE_BY_NAME.get(source).statut, 'présente', `source non branchable : ${source}`);
    }
  }
  const raw = JSON.stringify(store.cases);
  assert.equal(/"(reponse|réponse|resultat|résultat|answer|result|solution|score|valeur|prix|seuils|livrable)"/.test(raw), false);
});

test('référentiel métier : 80 secteurs, 5 contraintes chacun, demande et arbitrage explicites', async () => {
  const store = await loadInventionStore(ROOT);
  const cases = store.cases;
  assert.equal(Object.keys(METIERS).length, 80);
  assert.equal(new Set(cases.map((c) => c.secteur)).size, 80);
  assert.equal(new Set(cases.map((c) => c.type_calcul)).size, 42);
  assert.equal(new Set(cases.map((c) => c.pays)).size, 21);
  assert.equal(new Set(cases.map((c) => c.zone_code)).size, TERRITOIRES.length);
  assert.deepEqual([...new Set(cases.map((c) => c.rendu))].sort(), ['carte_choroplethe', 'cercles', 'heatmap', 'isochrones', 'reseau', 'tableau_classe', 'tournee']);
  assert.deepEqual([...new Set(cases.map((c) => c.difficulte))].sort(), ['exigeante', 'facile', 'moyenne']);
  assert.deepEqual([...new Set(cases.map((c) => c.langue))], ['fr']);
  for (const [sector, constraints] of Object.entries(METIERS)) {
    assert.equal(constraints.length, 5, sector);
    for (const c of constraints) {
      assert.ok(c.libelle.length > 8, `${sector}/${c.code} : libellé trop court`);
      assert.ok(c.effet.length > 15, `${sector}/${c.code} : effet trop court`);
      assert.equal(new Set(constraints.map((x) => x.code)).size, 5, `${sector} : code de contrainte en double`);
    }
    const sectorCases = cases.filter((c) => c.secteur === sector);
    assert.equal(sectorCases.length, 40, `${sector} : 5 contraintes × 4 acteurs × 2 décisions`);
    for (const item of sectorCases) {
      const primary = item.contraintes_metier[0];
      assert.ok(item.demande.includes(primary.libelle));
      assert.ok(item.demande.includes('Effet sur l’arbitrage'));
      assert.notEqual(primary.effet.trim(), '');
      assert.ok(METHODS[item.type_calcul]);
      assert.equal(new Set(sectorCases.map((c) => c.acteur)).size, 4);
    }
  }
  const raw = JSON.stringify(cases);
  assert.equal(/["'](style|fautes)["']\s*:/.test(raw), false);
});

test('croissance par passes : chaque passe couvre de nouveaux problèmes et refuse de réécrire une passe', async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'atlas-invention-'));
  try {
    const first = await growInventionPass({ root: tmp, catalogueRoot: ROOT, seed: 'test-croissance', count: 150 });
    assert.equal(first.cases.length, 150);
    assert.equal(first.index.total, 150);
    assert.equal(first.index.passes.length, 1);
    assert.equal(first.cases[0].id, 'ATLX-000001');
    const firstProblems = new Set(first.cases.map(inventionProblemKey));
    const second = await growInventionPass({ root: tmp, catalogueRoot: ROOT, seed: 'test-croissance', count: 150 });
    assert.equal(second.cases.length, 150);
    assert.equal(second.index.total, 300);
    assert.equal(second.index.passes.length, 2);
    assert.equal(second.cases[0].id, 'ATLX-000151');
    for (const item of second.cases) {
      assert.equal(firstProblems.has(inventionProblemKey(item)), false, `problème réutilisé : ${inventionProblemKey(item)}`);
    }
    await assert.rejects(
      growInventionPass({ root: tmp, catalogueRoot: ROOT, pass: 1, count: 10 }),
      /existe déjà/,
    );
    const report = await verifyInventionStore(tmp, ROOT);
    assert.equal(report.ok, true, report.errors.join('\n'));
    assert.equal(report.cases, 300);
    assert.equal(report.duplicateProblems, 0);
    assert.equal(report.duplicatesCatalogue, 0);
    const direct = buildInventionCases({ seed: 'test-croissance', pass: 1, count: 150, catalogueKeys });
    assert.deepEqual(first.cases, direct.cases);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});
