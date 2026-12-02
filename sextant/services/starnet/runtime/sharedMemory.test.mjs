import assert from 'node:assert/strict';
import test from 'node:test';
import { SharedMemory } from './sharedMemory.js';

const fresh = () => new SharedMemory(':memory:');

test('un fait sans preuve est refusé', () => {
  const memory = fresh();
  assert.throws(
    () => memory.remember({ scope: 'sources', key: 'sirene', value: 1, source: '', agent: 'collector' }),
    /preuve manquante/,
  );
  memory.close();
});

test('un fait corrigé est remplacé, jamais effacé', () => {
  const memory = fresh();
  const first = memory.remember({
    scope: 'sources',
    key: 'ukraine-edr',
    value: { missing: 686186 },
    source: 'docs/DATASET-COVERAGE.md:42',
    agent: 'collector',
  });
  const second = memory.remember({
    scope: 'sources',
    key: 'ukraine-edr',
    value: { missing: 0 },
    source: 'docs/DATASET-COVERAGE.md:43',
    agent: 'critic',
  });
  assert.equal(first.status, 'created');
  assert.equal(second.status, 'superseded');
  assert.equal(second.supersedes, first.id);
  assert.equal(memory.history('sources', 'ukraine-edr').length, 2);
  assert.equal(memory.active('sources', 'ukraine-edr').value, '{"missing":0}');
  memory.close();
});

test('deux agents qui écrivent la même chose ne dupliquent pas', () => {
  const memory = fresh();
  const payload = { scope: 'sources', key: 'sirene', value: 30279536, source: 'docs/x.md:3' };
  assert.equal(memory.remember({ ...payload, agent: 'collector' }).status, 'created');
  assert.equal(memory.remember({ ...payload, agent: 'librarian' }).status, 'deduped');
  assert.equal(memory.stats().facts, 1);
  memory.close();
});

test('un fait rétracté cesse d’être actif sans disparaître', () => {
  const memory = fresh();
  memory.remember({ scope: 'skills', key: 'reparer-x', value: 1, source: 'docs/x.md:9', agent: 'evolver' });
  assert.equal(memory.retract('skills', 'reparer-x', 'evolver', 'hors périmètre').status, 'retracted');
  assert.equal(memory.active('skills', 'reparer-x'), null);
  assert.equal(memory.history('skills', 'reparer-x').length, 1);
  memory.close();
});
