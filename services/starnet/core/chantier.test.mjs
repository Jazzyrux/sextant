import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { chantierInventory } from './chantier.js';

function write(path, value) {
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

test('le chantier inventorie une crew complète, dont FORGE, sans inventer un owner', async () => {
  const root = mkdtempSync(join(tmpdir(), 'starnet-chantier-'));
  try {
    const workspace = join(root, '.starnet-workspace');
    mkdirSync(workspace, { recursive: true });
    const rows = [
      'integration-forge-team',
      'integration-forge-team-agent-smith',
      'integration-forge-team-skill-smith',
      'integration-forge-team-soul-smith',
      'integration-forge-team-revue-creation',
    ].map((agentId, index) => ({
      agentId,
      name: agentId,
      provider: 'custom',
      model: 'nvidia/nemotron-3-ultra-550b-a55b',
      role: index === 0 ? 'specialist' : 'specialist',
    }));
    write(join(workspace, 'agent.roster.json'), { agents: rows });
    write(join(workspace, 'agent.save.json'), { doc: { agents: rows } });
    write(join(root, '.gev', 'agents', 'factions.json'), { factions: {} });
    write(join(root, '.gev', 'agents', 'country-army.json'), { units: {} });
    write(join(root, '.gev', 'agents', 'integration-army.json'), {
      teams: {
        FORGE: {
          country: 'FORGE',
          name: 'Forge des agents, skills et souls',
          roles: ['agent-smith', 'skill-smith', 'soul-smith', 'revue-creation'],
        },
      },
    });
    write(join(root, '.gev', 'steward', 'state.json'), { passes: 0 });
    write(join(root, '.gev', 'starnet', 'goal.json'), {
      targetUsd: 10_000_000,
      currency: 'USD',
    });
    mkdirSync(join(root, '.gev'), { recursive: true });
    writeFileSync(join(root, '.gev', 'business.sqlite'), 'sqlite');
    mkdirSync(join(root, 'data', 'roadmap'), { recursive: true });
    write(join(root, 'data', 'roadmap', '0-test.json'), { id: 'test' });

    const result = await chantierInventory({
      root,
      workspace,
      expected: { factions: 0, cells: 1, forgeAgents: 5 },
      probe: async (url) => ({ url, ok: true, status: 200, ms: 1, error: null }),
    });

    assert.equal(result.status, 'pass');
    assert.equal(result.totals.checks, 14);
    assert.equal(result.totals.failed, 0);
    assert.equal(result.counts.agents, 5);
    assert.equal(result.counts.cells, 1);
    assert.equal(result.matrix.find((row) => row.id === 'forge').agents, 5);
    assert.match(result.note, /Aucun owner n’est déclaré staffé/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
