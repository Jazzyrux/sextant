import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  levelForXp,
  recordRoleProduction,
  xpForUnits,
} from './productionLedger.js';

test('xpForUnits ne crédite que le volume mesuré, plafonné à 50 XP', () => {
  assert.equal(xpForUnits(0), 0);
  assert.equal(xpForUnits(1), 10);
  assert.equal(xpForUnits(2), 10);
  assert.equal(xpForUnits(3), 20);
  assert.equal(xpForUnits(9), 50);
  assert.equal(xpForUnits(120), 50);
});

test('levelForXp suit la même courbe que le harness', () => {
  assert.equal(levelForXp(0), 1);
  assert.equal(levelForXp(49), 1);
  assert.equal(levelForXp(50), 2);
  assert.equal(levelForXp(300), 4);
});

test('un rôle productif écrit un run et crédite le rôle + son orchestrateur', () => {
  const dir = mkdtempSync(join(tmpdir(), 'starnet-production-'));
  try {
    const result = recordRoleProduction({
      workspace: dir,
      country: 'FR',
      role: 'collecte',
      units: 3,
      startedAt: 1_000,
      endedAt: 2_000,
      detail: '3 fiches écrites',
    });
    assert.equal(result.agentId, 'faction-fr-role-collecte');
    assert.equal(result.orchestratorId, 'faction-fr');
    assert.equal(result.xp, 20);

    const run = JSON.parse(readFileSync(join(dir, 'runs.jsonl'), 'utf8').trim());
    assert.equal(run.agentId, 'faction-fr-role-collecte');
    assert.equal(run.units, 3);
    assert.equal(run.outcome, 'succeeded');
    assert.equal(run.source, 'starnet-city');

    const rating = JSON.parse(readFileSync(join(dir, 'growth-ratings.jsonl'), 'utf8').trim());
    assert.equal(rating.verdict, 'great');
    assert.equal(rating.entries.length, 2);
    assert.equal(rating.entries[0].agentId, 'faction-fr-role-collecte');
    assert.equal(rating.entries[0].delta, 2);
    assert.equal(rating.entries[1].agentId, 'faction-fr');
    assert.equal(rating.entries[1].delta, 1);
    assert.match(rating.entries[0].id, /^work:city-FR-collecte-/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('zéro unité mesurée n’écrit rien et ne crédite aucun XP', () => {
  const dir = mkdtempSync(join(tmpdir(), 'starnet-production-'));
  try {
    const result = recordRoleProduction({
      workspace: dir,
      country: 'FR',
      role: 'enrichissement',
      units: 0,
      endedAt: 2_000,
    });
    assert.equal(result, null);
    assert.throws(() => readFileSync(join(dir, 'runs.jsonl'), 'utf8'));
    assert.throws(() => readFileSync(join(dir, 'growth-ratings.jsonl'), 'utf8'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
