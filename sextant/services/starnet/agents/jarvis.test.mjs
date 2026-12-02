import test from 'node:test';
import assert from 'node:assert/strict';
import {
  JARVIS_LADDER,
  JARVIS_MAX_PER_ROLE,
  jarvisFactionStatus,
  jarvisMultiplier,
  jarvisReview,
  runJarvisHelpers,
} from './jarvis.js';

const ACTIONABLE = new Set([
  'juridictions',
  'collecte',
  'enrichissement',
  'recensement',
  'macro',
]);

function makeFaction(roles = {}) {
  return {
    country: 'ZZ',
    revivals: 0,
    roles: {
      veille: { status: 'ok', busy: false, failures: 0 },
      recensement: { status: 'ok', busy: false, failures: 0 },
      collecte: { status: 'ok', busy: false, failures: 0 },
      enrichissement: { status: 'ok', busy: false, failures: 0 },
      juridictions: { status: 'ok', busy: false, failures: 0 },
      sources: { status: 'ok', busy: false, failures: 0 },
      macro: { status: 'ok', busy: false, failures: 0 },
      controle: { status: 'ok', busy: false, failures: 0 },
      ...roles,
    },
  };
}

test('one to three hands, from the role’s own failure streak', () => {
  assert.equal(jarvisMultiplier(0), 1);
  assert.equal(jarvisMultiplier(1), 2);
  assert.equal(jarvisMultiplier(4), 3);
});

test('a role still at work is never planned on', () => {
  const faction = makeFaction({
    collecte: {
      status: 'retrying',
      busy: true,
      failures: 2,
      lastError: 'fetch failed',
    },
  });
  const review = jarvisReview({
    faction,
    country: 'ZZ',
    actionable: ACTIONABLE,
  });
  assert.equal(review.queued.length, 0);
  assert.equal(faction.jarvis.helpers.length, 0);
});

test('a role with a situation gets hands, and the cap holds', () => {
  const faction = makeFaction({
    collecte: {
      status: 'retrying',
      busy: false,
      failures: 3,
      lastError: 'fetch failed',
    },
  });
  const first = jarvisReview({
    faction,
    country: 'ZZ',
    actionable: ACTIONABLE,
  });
  assert.equal(first.queued.length, JARVIS_MAX_PER_ROLE);
  assert.equal(first.multiplier, 3);
  assert.ok(first.queued.every((helper) => helper.role === 'collecte'));
  const second = jarvisReview({
    faction,
    country: 'ZZ',
    actionable: ACTIONABLE,
  });
  assert.equal(second.queued.length, 0, 'the queue is already full');
  assert.equal(faction.jarvis.helpers.length, JARVIS_MAX_PER_ROLE);
});

test('local roles are left alone: hands would be theatre', () => {
  const faction = makeFaction({
    controle: { status: 'blocked', busy: false, failures: 3 },
  });
  const review = jarvisReview({
    faction,
    country: 'ZZ',
    actionable: ACTIONABLE,
  });
  assert.equal(review.queued.length, 0);
});

test('a helper runs to completion and records what it read', async () => {
  const faction = makeFaction({
    juridictions: {
      status: 'retrying',
      busy: false,
      failures: 1,
      lastError: 'aucune juridiction lue',
    },
  });
  jarvisReview({ faction, country: 'ZZ', actionable: ACTIONABLE });
  let visited = 0;
  const started = await runJarvisHelpers({
    faction,
    country: 'ZZ',
    explore: async () => {
      visited += 1;
      return { lastVisited: 2, counts: { unknown: 4 } };
    },
  });
  assert.equal(visited, 1);
  assert.equal(started.length, 1);
  const helper = faction.jarvis.helpers[0];
  assert.equal(helper.status, 'done');
  assert.match(helper.result, /2 juridiction/);
  assert.ok(helper.finishedAt >= helper.startedAt);
  assert.equal(
    faction.jarvis.helpers.filter((entry) => entry.status === 'running').length,
    0,
  );
  const status = jarvisFactionStatus(faction);
  assert.equal(status.done, 1);
  // The second hand the multiplier asked for is still queued, not running.
  assert.equal(status.active, 1);
});

test('a failed method escalates to the next rung, never the same one', async () => {
  const faction = makeFaction({
    collecte: {
      status: 'retrying',
      busy: false,
      failures: 2,
      lastError: 'source muette',
    },
  });
  jarvisReview({ faction, country: 'ZZ', actionable: ACTIONABLE });
  await runJarvisHelpers({
    faction,
    country: 'ZZ',
    agents: {
      runHarvestCycle: async () => {
        throw new Error('source muette');
      },
    },
  });
  const failed = faction.jarvis.helpers[0];
  assert.equal(failed.status, 'failed');
  assert.match(failed.error, /source muette/);
  assert.equal(jarvisFactionStatus(faction).failed, 1);
  // The failed method used the first rung; the next hand takes the second.
  assert.equal(failed.kind, JARVIS_LADDER[0].kind);
  // The hand already queued behind it takes a different rung, and a review
  // does not add a fourth hand to the same role.
  assert.equal(faction.jarvis.helpers[1].kind, JARVIS_LADDER[1].kind);
  const review = jarvisReview({
    faction,
    country: 'ZZ',
    actionable: ACTIONABLE,
  });
  assert.equal(review.queued.length, 0);
});

test('a role that went back to work needs no hands', async () => {
  const faction = makeFaction({
    collecte: { status: 'retrying', busy: false, failures: 1 },
  });
  jarvisReview({ faction, country: 'ZZ', actionable: ACTIONABLE });
  faction.roles.collecte.busy = true;
  await runJarvisHelpers({
    faction,
    country: 'ZZ',
    agents: { runHarvestCycle: async () => assert.fail('must not run') },
  });
  assert.equal(faction.jarvis.helpers[0].status, 'noop');
  assert.match(faction.jarvis.helpers[0].result, /aucune main nécessaire/);
});
