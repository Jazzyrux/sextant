import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { crewRoster } from './crew.js';

function workspaceFixture() {
  const root = mkdtempSync(join(tmpdir(), 'starnet-crew-'));
  const workspace = join(root, '.starnet-workspace');
  mkdirSync(join(root, '.gev', 'starnet'), { recursive: true });
  mkdirSync(workspace, { recursive: true });
  writeFileSync(
    join(workspace, 'agent.roster.json'),
    JSON.stringify({
      version: 1,
      updatedAt: Date.UTC(2026, 10, 24, 20, 0, 0),
      agents: [
        { agentId: 'agent', name: 'NOVA', role: 'orchestrator' },
        { agentId: 'faction-fr', name: 'FRANCE', role: 'specialist' },
        { agentId: 'faction-de', name: 'GERMANY', role: 'specialist' },
      ],
    }),
  );
  writeFileSync(
    join(root, '.gev', 'starnet', 'migration-factions.json'),
    JSON.stringify({
      createdAt: '2026-11-24T20:00:00.000Z',
      source: '.gev/agents/factions.json',
      sourceAsOf: '2026-11-24T19:00:00.000Z',
      sourceTotal: 220,
      created: 220,
      skipped: 0,
    }),
  );
  return { root, workspace };
}

test('lit la crew réelle et sépare héros, factions et total', () => {
  const { root, workspace } = workspaceFixture();
  try {
    const crew = crewRoster({ root, workspace });
    assert.equal(crew.available, true);
    assert.equal(crew.total, 3);
    assert.equal(crew.heroes, 1);
    assert.equal(crew.factions, 2);
    assert.deepEqual(crew.factionIds, ['faction-fr', 'faction-de']);
    assert.equal(crew.migration.created, 220);
    assert.equal(crew.migration.sourceTotal, 220);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('compte les cellules, rôles, unités, équipes et le quart de nuit', () => {
  const { root, workspace } = workspaceFixture();
  try {
    writeFileSync(
      join(workspace, 'agent.roster.json'),
      JSON.stringify({
        version: 1,
        updatedAt: Date.UTC(2026, 10, 24, 20, 0, 0),
        agents: [
          { agentId: 'agent', name: 'NOVA', role: 'orchestrator' },
          { agentId: 'faction-fr', name: 'FRANCE', role: 'specialist' },
          { agentId: 'faction-fr-role-veille', name: 'FR VEILLE', role: 'specialist' },
          { agentId: 'faction-fr-unit', name: 'FR UNITE', role: 'specialist' },
          { agentId: 'faction-fr-team', name: 'FR EQUIPE', role: 'specialist' },
          { agentId: 'faction-fr-team-veille-sources', name: 'FR EQ VEILLE', role: 'specialist' },
          { agentId: 'integration-global-team', name: 'GLOBAL EQUIPE', role: 'specialist' },
          { agentId: 'night-archiviste', name: 'NUIT ARCHIVISTE', role: 'specialist' },
        ],
      }),
    );
    const crew = crewRoster({ root, workspace });
    assert.equal(crew.total, 8);
    assert.equal(crew.heroes, 1);
    assert.equal(crew.factions, 1);
    assert.equal(crew.roles, 1);
    assert.equal(crew.units, 1);
    assert.equal(crew.teams, 2);
    assert.equal(crew.teamRoles, 1);
    assert.equal(crew.night, 1);
    assert.equal(crew.cells, 3);
    assert.equal(crew.runnable, 0);
    assert.equal(crew.byFaction['faction-fr'].total, 5);
    assert.equal(crew.byFaction['faction-fr'].roles, 1);
    assert.equal(crew.byFaction['faction-fr'].team, true);
    assert.equal(crew.byFaction['nuit'].total, 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('un workspace absent donne null, jamais zéro', () => {
  const missing = join(tmpdir(), 'starnet-crew-missing-' + Date.now());
  const crew = crewRoster({ root: missing, workspace: join(missing, '.starnet-workspace') });
  assert.equal(crew.available, false);
  assert.equal(crew.total, null);
  assert.equal(crew.factions, null);
  assert.deepEqual(crew.factionIds, []);
  assert.equal(crew.migration, null);
});
