import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { SharedMemory } from './sharedMemory.js';
import { gate, propose, retire, runCycle } from './evolutionLoop.js';

const setup = () => {
  const memory = new SharedMemory(':memory:');
  const skillsDir = mkdtempSync(join(tmpdir(), 'starnet-skills-'));
  return { memory, skillsDir };
};

const signal = {
  source: 'ukraine-edr',
  country: 'UA',
  error: 'resolve ukraine-edr: HTTP 403',
  status: 'truncated',
  coverageDelta: 686186,
  evidence: 'docs/DATASET-COVERAGE.md:31',
};

test('un signal mesuré produit un skill promu, avec sa preuve', () => {
  const { memory, skillsDir } = setup();
  const decisions = runCycle({ memory, skillsDir, signals: [signal] });
  assert.equal(decisions.length, 1);
  assert.equal(decisions[0].decision, 'promoted');
  assert.equal(decisions[0].name, 'reparer-ukraine-edr-http-403');
  assert.ok(existsSync(join(skillsDir, decisions[0].name, 'SKILL.md')));
  const fact = memory.active('skills', decisions[0].name);
  assert.equal(fact.source, 'docs/DATASET-COVERAGE.md:31');
  assert.ok(memory.events(10).some((event) => event.kind === 'skill.promoted'));
  memory.close();
});

test('sans preuve, la proposition est rejetée et journalisée', () => {
  const { memory, skillsDir } = setup();
  const decisions = runCycle({ memory, skillsDir, signals: [{ ...signal, evidence: '' }] });
  assert.equal(decisions[0].decision, 'rejected');
  assert.equal(decisions[0].reason, 'preuve absente');
  assert.ok(memory.events(10).some((event) => event.kind === 'skill.rejected'));
  memory.close();
});

test('sans gain mesuré, la proposition est rejetée', () => {
  const { memory, skillsDir } = setup();
  const decisions = runCycle({ memory, skillsDir, signals: [{ ...signal, coverageDelta: 0 }] });
  assert.equal(decisions[0].reason, 'aucun gain mesuré');
  memory.close();
});

test('un signal rejoué ne crée pas de doublon', () => {
  const { memory, skillsDir } = setup();
  runCycle({ memory, skillsDir, signals: [signal] });
  const decisions = runCycle({ memory, skillsDir, signals: [signal] });
  assert.equal(decisions[0].decision, 'rejected');
  assert.match(decisions[0].reason, /doublon/);
  assert.equal(memory.stats().facts, 1);
  memory.close();
});

test('une famille déjà couverte bloque un second skill', () => {
  const { memory, skillsDir } = setup();
  runCycle({ memory, skillsDir, signals: [signal] });
  const verdict = gate(
    propose({ ...signal, error: 'fetch failed', coverageDelta: 12 }),
    memory,
  );
  assert.equal(verdict.pass, false);
});

test('un skill déjà présent sur disque bloque la proposition', () => {
  const { memory, skillsDir } = setup();
  const name = propose(signal).name;
  mkdirSync(join(skillsDir, name), { recursive: true });
  const verdict = gate(propose(signal), memory, { skillsDir });
  assert.equal(verdict.pass, false);
  assert.match(verdict.reason, /déjà présent sur disque/);
  memory.close();
});

test('le retrait désactive le skill sans effacer son histoire', () => {
  const { memory, skillsDir } = setup();
  const name = runCycle({ memory, skillsDir, signals: [signal] })[0].name;
  assert.equal(retire({ memory, skillsDir, name, reason: 'source retirée' }).status, 'retracted');
  assert.equal(memory.active('skills', name), null);
  assert.equal(memory.history('skills', name).length, 1);
  memory.close();
});
