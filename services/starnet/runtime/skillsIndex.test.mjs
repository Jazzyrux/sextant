import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  inventorySkills,
  incidentName,
  parseSkill,
  renderSkill,
  signature,
  summarise,
  MAX_NAME,
} from './skillsIndex.js';

test('le nom d’incident suit la convention du dépôt et se tronque à 64', () => {
  const name = incidentName('ukraine-edr', 'resolve ukraine-edr: HTTP 403');
  assert.equal(name, 'reparer-ukraine-edr-resolve-ukraine-edr-http-403');
  const long = incidentName('a'.repeat(80), 'the operation was aborted due to timeout');
  assert.equal(long.length, MAX_NAME);
  assert.ok(!long.endsWith('-'));
});

test('les skills thématiques ne sont pas des incidents', () => {
  assert.equal(signature('apprendre-un-registre'), 'apprendre-un-registre');
  assert.notEqual(signature('reparer-gleif-fetch-failed'), 'reparer-gleif-fetch-failed');
});

test('la signature regroupe un sujet quelle que soit l’erreur', () => {
  assert.equal(
    signature('reparer-gleif-fetch-failed'),
    signature('reparer-gleif-the-operation-was-aborted-due-to-timeout'),
  );
});

test('les collisions de signature sont détectées', () => {
  const names = [
    'reparer-gleif-fetch-failed',
    'reparer-gleif-the-operation-was-aborted-due-to-timeout',
    'apprendre-un-registre',
  ].map((name) => ({ name, kind: name.startsWith('reparer-') ? 'incident' : 'thematic', signature: signature(name) }));
  const summary = summarise(names);
  assert.equal(summary.collisions.length, 1);
  assert.equal(summary.collisions[0].count, 2);
});

test('un SKILL.md sans en-tête est rejeté', () => {
  assert.throws(() => parseSkill('# sans frontmatter'), /sans en-tête/);
});

test('l’inventaire lit ce qui est réellement sur disque', () => {
  const dir = mkdtempSync(join(tmpdir(), 'skills-'));
  mkdirSync(join(dir, 'reparer-ukraine-edr-http-403'));
  writeFileSync(
    join(dir, 'reparer-ukraine-edr-http-403', 'SKILL.md'),
    renderSkill({ name: 'reparer-ukraine-edr-http-403', description: 'HTTP 403', body: '# étape' }),
  );
  mkdirSync(join(dir, 'dossier-vide'));
  const inventory = inventorySkills(dir);
  assert.equal(inventory.present, true);
  assert.equal(inventory.entries, 2);
  assert.equal(inventory.indexable, 1);
  assert.equal(inventory.unreadable, 1);
});

test('une bibliothèque absente n’est pas un compte nul', () => {
  const inventory = inventorySkills(join(tmpdir(), 'skills-qui-nexiste-pas'));
  assert.equal(inventory.present, false);
  assert.equal(inventory.indexable, 0);
});
