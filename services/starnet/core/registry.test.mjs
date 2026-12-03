import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { armyRoster, factionRoster, systemInventory } from './registry.js';

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'starnet-registry-'));
  mkdirSync(join(root, '.gev', 'agents'), { recursive: true });
  mkdirSync(join(root, 'services', 'starnet', 'agents'), { recursive: true });
  writeFileSync(
    join(root, '.gev', 'agents', 'factions.json'),
    JSON.stringify({
      lastRunAt: 1795535326886,
      factions: {
        FR: {
          country: 'FR',
          name: 'France',
          cycle: 3,
          mission: { role: 'collecte', label: 'Collecte', text: '2 fiches' },
          roles: { veille: { status: 'ok', attempts: 2, lastResult: 'lu' } },
        },
        BR: { country: 'BR', name: 'Brazil', cycle: 1, roles: {} },
      },
    }),
  );
  writeFileSync(
    join(root, '.gev', 'agents', 'country-army.json'),
    JSON.stringify({
      units: { FR: { country: 'FR', name: 'France', sector: 'tech', censusRuns: 1 } },
    }),
  );
  writeFileSync(
    join(root, '.gev', 'agents', 'integration-army.json'),
    JSON.stringify({
      teams: { FR: { country: 'FR', name: 'France', status: 'working', runs: 4 } },
    }),
  );
  writeFileSync(join(root, 'services', 'starnet', 'agents', 'agent.js'), 'export {};\n');
  writeFileSync(join(root, 'services', 'starnet', 'agents', 'agent.test.mjs'), '// test\n');
  return root;
}

test('factionRoster returns every faction and can filter', () => {
  const root = fixture();
  try {
    const all = factionRoster({ root });
    assert.equal(all.total, 2);
    assert.equal(all.shown, 2);
    assert.equal(all.items[0].name, 'Brazil');
    assert.equal(all.items[1].roles[0].status, 'ok');
    assert.equal(factionRoster({ root, query: 'fra' }).matching, 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('armyRoster keeps country units and integration teams separate', () => {
  const root = fixture();
  try {
    const army = armyRoster({ root });
    assert.equal(army.country.total, 1);
    assert.equal(army.integration.total, 1);
    assert.equal(army.integration.teams[0].runs, 4);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('systemInventory counts modules but not tests', () => {
  const root = fixture();
  try {
    const systems = systemInventory({ root });
    assert.equal(systems.modules, 1);
    assert.equal(systems.tests, 1);
    assert.equal(systems.items[0].path, 'agents/agent.js');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('missing files give an empty roster, not invented rows', () => {
  const root = mkdtempSync(join(tmpdir(), 'starnet-empty-'));
  try {
    assert.equal(factionRoster({ root }).total, 0);
    assert.equal(armyRoster({ root }).country.total, 0);
    assert.equal(systemInventory({ root }).modules, 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
