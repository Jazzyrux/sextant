import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { syncProductionXp } from './xpSync.js';

function workspace() {
  const dir = mkdtempSync(join(tmpdir(), 'starnet-xp-sync-'));
  writeFileSync(
    join(dir, 'agent.save.json'),
    JSON.stringify({
      doc: {
        agents: [
          { id: 'faction-aa-role-enrichissement', stats: { xp: 0, level: 1 } },
          { id: 'faction-bb-role-enrichissement', stats: null },
          { id: 'faction-cc-role-enrichissement', stats: { xp: 99, level: 3 } },
        ],
        stationStats: { ratingSyncAt: 0, ratingSyncVersion: 1 },
      },
    }),
  );
  writeFileSync(
    join(dir, 'growth-ratings.jsonl'),
    [
      {
        ts: 100,
        source: 'starnet-city-production',
        entries: [{ agentId: 'faction-aa-role-enrichissement', delta: 2 }],
      },
      {
        ts: 200,
        source: 'starnet-city-production',
        entries: [{ agentId: 'faction-bb-role-enrichissement', delta: 5 }],
      },
      {
        ts: 300,
        source: 'starnet-city-production',
        entries: [{ agentId: 'faction-cc-role-enrichissement', delta: 1 }],
      },
    ].map((row) => JSON.stringify(row)).join('\n'),
  );
  return dir;
}

test('crédite l’écart mesuré, y compris un agent sans stats, sans faire reculer un niveau', () => {
  const dir = workspace();
  try {
    const result = syncProductionXp({ root: dir, workspace: dir });
    assert.equal(result.changed, 2);
    const doc = JSON.parse(readFileSync(join(dir, 'agent.save.json'), 'utf8')).doc;
    const aa = doc.agents.find((agent) => agent.id === 'faction-aa-role-enrichissement');
    const bb = doc.agents.find((agent) => agent.id === 'faction-bb-role-enrichissement');
    const cc = doc.agents.find((agent) => agent.id === 'faction-cc-role-enrichissement');
    assert.equal(aa.stats.xp, 20);
    assert.equal(aa.stats.level, 1);
    assert.equal(bb.stats.xp, 50);
    assert.equal(bb.stats.level, 2);
    assert.equal(cc.stats.xp, 99);
    assert.equal(cc.stats.level, 3);
    assert.equal(doc.stationStats.ratingSyncAt, 300);
    assert.equal(doc.stationStats.ratingSyncVersion, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('ne touche à rien quand le registre manque', () => {
  const dir = mkdtempSync(join(tmpdir(), 'starnet-xp-sync-'));
  try {
    assert.equal(syncProductionXp({ root: dir, workspace: dir }), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
