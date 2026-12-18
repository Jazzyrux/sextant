import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  INVENTION_LANGUAGES,
  BUSINESS_CONSTRAINTS,
  FORBIDDEN_ANSWER_FIELDS,
  buildInventionCases,
  catalogueDedupKey,
  inventionKey,
  validateInventionCase,
} from '../scripts/atlas-cases-invention.mjs';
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
  const a = buildInventionCases({ seed: 'test-seed', pass: 1, count: 300, existingKeys: catalogueKeys });
  const b = buildInventionCases({ seed: 'test-seed', pass: 1, count: 300, existingKeys: catalogueKeys });
  assert.deepEqual(a.cases, b.cases);
  assert.equal(a.stats.count, 300);
  const otherSeed = buildInventionCases({ seed: 'autre-seed', pass: 1, count: 20, existingKeys: catalogueKeys });
  const otherPass = buildInventionCases({ seed: 'test-seed', pass: 2, count: 20, existingKeys: catalogueKeys });
  assert.notDeepEqual(otherSeed.cases, a.cases.slice(0, 20));
  assert.notDeepEqual(otherPass.cases, a.cases.slice(0, 20));
});

test('zéro doublon contre les 10 000 cas existants et identifiants distincts', () => {
  const { cases } = buildInventionCases({ seed: 'atlas-invention-v1', pass: 1, count: 3000, existingKeys: catalogueKeys });
  assert.equal(cases.length, 3000);
  const existingIds = new Set(catalogue.cases.map((c) => c.id));
  const keys = new Set();
  const demands = new Set();
  for (const item of cases) {
    assert.match(item.id, /^ATLX-\d{6}$/);
    assert.equal(existingIds.has(item.id), false);
    const key = inventionKey(item);
    assert.equal(catalogueKeys.has(key), false, `clé déjà dans le catalogue : ${key}`);
    assert.equal(keys.has(key), false, `clé en double : ${key}`);
    keys.add(key);
    const demand = item.demande.trim().toLowerCase();
    assert.equal(demands.has(demand), false, `demande en double : ${demand}`);
    demands.add(demand);
    assert.deepEqual(validateInventionCase(item), []);
  }
});

test('stock versionné : ≥ 20 000 cas sur plusieurs passes, format valide et zéro réponse', async () => {
  const report = await verifyInventionStore(ROOT);
  assert.equal(report.ok, true, report.errors.join('\n'));
  assert.ok(report.cases >= 20000, `cas stockés : ${report.cases}`);
  assert.ok(report.passes >= 4, `passes : ${report.passes}`);
  for (const pass of report.perPass) assert.ok(pass.count >= 1000, `passe ${pass.pass} : ${pass.count}`);
  assert.equal(report.duplicateIds, 0);
  assert.equal(report.duplicateKeys, 0);
  assert.equal(report.duplicatesCatalogue, 0);
  assert.equal(report.uniqueIds, report.cases);
  assert.equal(report.uniqueKeys, report.cases);

  const store = await loadInventionStore(ROOT);
  const content = await import('node:fs/promises').then((fs) => fs.readFile(path.join(ROOT, 'data/atlas/invention/index.json'), 'utf8'));
  assert.equal(JSON.parse(content).total, store.cases.length);

  for (const item of store.cases) {
    for (const key of Object.keys(item)) {
      assert.equal(FORBIDDEN_ANSWER_FIELDS.includes(key.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()), false, `champ de réponse : ${key}`);
    }
    for (const source of item.sources) {
      assert.equal(SOURCE_BY_NAME.has(source), true, `source inconnue : ${source}`);
      assert.equal(SOURCE_BY_NAME.get(source).statut, 'présente', `source non branchable : ${source}`);
    }
    for (const constraint of item.contraintes) assert.ok(BUSINESS_CONSTRAINTS.includes(constraint));
  }
  const raw = JSON.stringify(store.cases);
  assert.equal(/"(reponse|réponse|resultat|résultat|answer|result|solution|score|valeur|prix|seuils|livrable)"/.test(raw), false);
});

test('diversité : langues des 21 pays, 80 secteurs, 42 types, 7 rendus, difficultés et fautes légères', async () => {
  const store = await loadInventionStore(ROOT);
  const languages = new Set(store.cases.map((c) => c.langue));
  assert.deepEqual([...languages].sort(), [...INVENTION_LANGUAGES].sort());
  for (const language of INVENTION_LANGUAGES) assert.ok(store.cases.some((c) => c.langue === language), language);
  assert.equal(new Set(store.cases.map((c) => c.secteur)).size, 80);
  assert.equal(new Set(store.cases.map((c) => c.type_calcul)).size, 42);
  assert.equal(new Set(store.cases.map((c) => Object.keys(METHODS).includes(c.type_calcul))).has(true), true);
  assert.equal(new Set(store.cases.map((c) => c.pays)).size, 21);
  assert.equal(new Set(store.cases.map((c) => c.zone_code)).size, TERRITOIRES.length);
  assert.deepEqual([...new Set(store.cases.map((c) => c.rendu))].sort(), ['carte_choroplethe', 'cercles', 'heatmap', 'isochrones', 'reseau', 'tableau_classe', 'tournee']);
  assert.deepEqual([...new Set(store.cases.map((c) => c.difficulte))].sort(), ['exigeante', 'facile', 'moyenne']);
  assert.deepEqual([...new Set(store.cases.map((c) => c.type_demande))].sort(), ['acces', 'allocation', 'ciblage', 'concurrence', 'conformite', 'implantation', 'partenaires', 'prix_foncier', 'renovation', 'reseau', 'ressource', 'risque', 'tournee', 'veille']);
  const fr = store.cases.filter((c) => c.langue === 'fr').length;
  for (const language of INVENTION_LANGUAGES) {
    if (language === 'fr') continue;
    assert.ok(fr > store.cases.filter((c) => c.langue === language).length, `le français doit dominer ${language}`);
  }
  assert.ok(store.cases.some((c) => c.fautes === true), 'fautes légères attendues');
  assert.ok(store.cases.some((c) => c.fautes === false));
  assert.ok(new Set(store.cases.map((c) => c.style)).size >= 5);
});

test('croissance par passes : chaque passe ajoute un lot sans doublon et refuse de réécrire une passe', async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'atlas-invention-'));
  try {
    const first = await growInventionPass({ root: tmp, catalogueRoot: ROOT, seed: 'test-croissance', count: 150 });
    assert.equal(first.cases.length, 150);
    assert.equal(first.index.total, 150);
    assert.equal(first.index.passes.length, 1);
    assert.equal(first.index.passes[0].count, 150);
    assert.equal(first.cases[0].id, 'ATLX-000001');
    const second = await growInventionPass({ root: tmp, catalogueRoot: ROOT, seed: 'test-croissance', count: 150 });
    assert.equal(second.cases.length, 150);
    assert.equal(second.index.total, 300);
    assert.equal(second.index.passes.length, 2);
    assert.equal(second.cases[0].id, 'ATLX-000151');
    const keys = new Set(catalogueKeys);
    for (const item of [...first.cases, ...second.cases]) {
      const key = inventionKey(item);
      assert.equal(keys.has(key), false, `doublon entre passes : ${key}`);
      keys.add(key);
    }
    await assert.rejects(
      growInventionPass({ root: tmp, catalogueRoot: ROOT, pass: 1, count: 10 }),
      /existe déjà/,
    );
    const report = await verifyInventionStore(tmp, ROOT);
    assert.equal(report.cases, 300);
    assert.equal(report.duplicatesCatalogue, 0);
    assert.equal(report.duplicateKeys, 0);
    // Les deux passes sont identiques à une génération directe avec la même graine.
    const direct = buildInventionCases({ seed: 'test-croissance', pass: 1, count: 150, existingKeys: catalogueKeys });
    assert.deepEqual(first.cases, direct.cases);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});
