import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { officeStatuses, officeSummary } from './offices.js';

test('offices mesurent les modules du dépôt et nomment les états absents', () => {
  const root = mkdtempSync(join(tmpdir(), 'starnet-offices-'));
  const agents = join(root, 'services', 'starnet', 'agents');
  mkdirSync(agents, { recursive: true });
  mkdirSync(join(root, 'docs'), { recursive: true });
  writeFileSync(join(agents, 'countryArmy.js'), 'export {};\n');
  writeFileSync(
    join(root, 'docs', 'dataset-coverage.json'),
    JSON.stringify({ sources: [{ source: 'a' }, { source: 'b' }] }),
  );
  try {
    const summary = officeSummary({ root });
    assert.equal(summary.total, 6);
    const acquisition = summary.items.find((row) => row.id === 'acquisition');
    assert.equal(acquisition.modulesDeclared, 6);
    assert.equal(acquisition.modulesPresent, 1);
    assert.deepEqual(acquisition.modulesPresent, 1);
    assert.ok(acquisition.modulesMissing.includes('integrationArmy.js'));
    assert.equal(acquisition.codeInstalled, true);
    assert.equal(acquisition.facts.registers, 85);
    assert.equal(acquisition.facts.registersLocated, 85);
    assert.equal(acquisition.facts.openRegisters, 23);
    assert.equal(acquisition.blockers.length, 3);
    assert.equal(acquisition.blockers[0].source, '.gev/agents/country-army.json');
    const source = summary.items.find((row) => row.id === 'source');
    assert.equal(source.facts.datasetCoverageSources, 2);
    assert.equal(source.blockers[0].source, '.gev/pipeline/state.json');
    const marketing = summary.items.find((row) => row.id === 'marketing');
    assert.equal(marketing.codeInstalled, false);
    assert.equal(marketing.blockers[0].source, '.gev/starnet/offices/marketing.json');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('offices avec état persistant ne déclarent pas de blocage d’état', () => {
  const root = mkdtempSync(join(tmpdir(), 'starnet-offices-state-'));
  const write = (rel, value) => {
    const file = join(root, rel);
    mkdirSync(join(file, '..'), { recursive: true });
    writeFileSync(file, JSON.stringify(value));
  };
  write('.gev/agents/country-army.json', { units: { FR: { country: 'FR' } } });
  write('.gev/agents/integration-army.json', { teams: { FR: { country: 'FR' } } });
  write('.gev/agents/factions.json', { factions: { FR: { country: 'FR' } } });
  write('.gev/pipeline/state.json', { scanned: 1 });
  write('.gev/sources/census.json', { sources: [] });
  write('.gev/steward/state.json', { passes: 1 });
  write('.gev/smith/ledger.json', { tasks: {} });
  try {
    const items = officeStatuses({ root });
    for (const id of ['acquisition', 'source', 'nuit']) {
      const office = items.find((row) => row.id === id);
      assert.deepEqual(office.blockers, [], id);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
