import assert from 'node:assert/strict';
import test from 'node:test';

import { openRuntimeDb } from './db.mjs';
import { runHarness } from './harness.mjs';
import { Runtime } from './scheduler.mjs';
import { isShiftActive } from './shift.mjs';

const NODE = process.execPath;

function makeStore({
  teamMax = 1,
  harnessMax = 1,
  shifts = [{ days: [1, 2, 3, 4, 5, 6, 7], start: 0, end: 1440 }],
  kind = 'command',
  config = { command: NODE, args: ['-e', 'process.stdout.write("ok")'] },
} = {}) {
  const store = openRuntimeDb({ file: ':memory:' });
  store.upsertHarness({
    id: 'echo',
    label: 'Echo',
    kind,
    maxConcurrency: harnessMax,
    config,
  });
  store.upsertTeam({
    id: 'day',
    label: 'Day',
    harnessId: 'echo',
    maxConcurrency: teamMax,
    shifts,
  });
  return store;
}

function claim(store, extra = {}) {
  return store.claim({ owner: 'test', now: Date.now(), leaseMs: 60_000, limit: 10, ...extra });
}

test('claim leases exactly one job and exposes its harness', () => {
  const store = makeStore();
  const jobId = store.enqueue({ teamId: 'day', payload: { prompt: 'hello' }, runAt: 0 });
  const claimed = claim(store);
  assert.equal(claimed.length, 1);
  assert.equal(claimed[0].id, jobId);
  assert.equal(claimed[0].harness.kind, 'command');
  assert.equal(claimed[0].payload.prompt, 'hello');
  assert.equal(store.job(jobId).status, 'running');
  assert.equal(store.job(jobId).attempts, 1);
  store.close();
});

test('team concurrency is enforced from live runs, not process memory', () => {
  const store = makeStore({ teamMax: 1 });
  for (let index = 0; index < 3; index += 1)
    store.enqueue({ teamId: 'day', payload: { prompt: String(index) }, runAt: 0 });
  const first = claim(store);
  assert.equal(first.length, 1);
  assert.equal(claim(store).length, 0);
  store.finish({ jobId: first[0].id, runId: first[0].runId, ok: true, output: 'ok' });
  const second = claim(store);
  assert.equal(second.length, 1);
  assert.notEqual(second[0].id, first[0].id);
  store.close();
});

test('an off-shift backlog cannot starve an active team', () => {
  const store = makeStore();
  store.upsertTeam({
    id: 'night',
    label: 'Night',
    harnessId: 'echo',
    maxConcurrency: 1,
    shifts: [{ days: [1, 2, 3, 4, 5, 6, 7], start: 0, end: 1440 }],
  });
  for (let index = 0; index < 250; index += 1)
    store.enqueue({ teamId: 'night', payload: { prompt: String(index) }, runAt: 0 });
  const activeJob = store.enqueue({ teamId: 'day', payload: { prompt: 'active' }, runAt: 0 });
  const claimed = store.claim({
    owner: 'test',
    now: Date.now(),
    leaseMs: 60_000,
    limit: 1,
    eligible: (teamId) => teamId === 'day',
  });
  assert.equal(claimed.length, 1);
  assert.equal(claimed[0].id, activeJob);
  store.close();
});

test('a paused team is not claimed and resumes cleanly', () => {
  const store = makeStore();
  store.enqueue({ teamId: 'day', runAt: 0 });
  store.pauseTeam('day', true);
  assert.equal(claim(store).length, 0);
  store.pauseTeam('day', false);
  assert.equal(claim(store).length, 1);
  store.close();
});

test('re-seeding a definition preserves a manual pause', () => {
  const store = makeStore();
  store.pauseTeam('day', true);
  store.upsertTeam({
    id: 'day',
    label: 'Day',
    harnessId: 'echo',
    maxConcurrency: 1,
    shifts: [{ days: [1, 2, 3, 4, 5, 6, 7], start: 0, end: 1440 }],
  });
  assert.equal(store.teams().find((team) => team.id === 'day').paused, true);
  store.close();
});

test('a failed run is requeued with backoff, then becomes terminal', () => {
  const store = makeStore();
  const jobId = store.enqueue({ teamId: 'day', runAt: 0, maxAttempts: 2 });
  const first = claim(store)[0];
  const before = Date.now();
  const result = store.finish({
    jobId,
    runId: first.runId,
    ok: false,
    error: 'boom',
    retryBaseMs: 5000,
  });
  assert.equal(result.job.status, 'queued');
  assert.ok(result.job.run_at >= before + 4000);
  assert.equal(result.retryInMs, 5000);
  const second = claim(store, { now: result.job.run_at })[0];
  assert.equal(second.id, jobId);
  store.finish({ jobId, runId: second.runId, ok: false, error: 'again' });
  assert.equal(store.job(jobId).status, 'failed');
  store.close();
});

test('an expired lease requeues the job and records the orphaned run', () => {
  const store = makeStore();
  const jobId = store.enqueue({ teamId: 'day', runAt: 0, maxAttempts: 2 });
  const first = claim(store)[0];
  const recovered = store.recoverExpired(Date.now() + 120_000);
  assert.equal(recovered, 1);
  assert.equal(store.job(jobId).status, 'queued');
  const run = store.runs(1)[0];
  assert.equal(run.status, 'failed');
  assert.match(String(run.error), /lease/);
  assert.equal(claim(store)[0].id, jobId);
  store.close();
});

test('shift windows are timezone-aware and cross midnight', () => {
  const mondayLate = Date.parse('2026-11-30T23:00:00Z');
  const tuesdayEarly = Date.parse('2026-12-01T07:00:00Z');
  const tuesdayLate = Date.parse('2026-12-01T09:00:00Z');
  const night = { days: [1], start: '20:00', end: '08:00', timeZone: 'UTC' };
  assert.equal(isShiftActive(night, mondayLate), true);
  assert.equal(isShiftActive(night, tuesdayEarly), true);
  assert.equal(isShiftActive(night, tuesdayLate), false);

  const daytime = { days: [1], start: '09:00', end: '10:00', timeZone: 'UTC' };
  assert.equal(isShiftActive(daytime, Date.parse('2026-11-30T09:30:00Z')), true);
  assert.equal(isShiftActive(daytime, Date.parse('2026-11-30T10:00:00Z')), false);
});

test('the command adapter renders args and captures output', async () => {
  const result = await runHarness({
    harness: {
      id: 'echo',
      kind: 'command',
      config: {
        command: NODE,
        args: ['-e', 'process.stdout.write(process.env.RUNTIME_TEST || "missing")'],
        env: { RUNTIME_TEST: '{{prompt}}' },
      },
    },
    job: { id: 'job1', payload: { prompt: 'hello-runtime' } },
    run: { id: 'run1' },
    root: process.cwd(),
  });
  assert.equal(result.output, 'hello-runtime');
  assert.equal(result.exitCode, 0);
});

test('the scheduler runs a real command job once inside an open shift', async () => {
  const store = makeStore();
  const jobId = store.enqueue({ teamId: 'day', payload: { prompt: '' }, runAt: 0 });
  const runtime = new Runtime({
    store,
    root: process.cwd(),
    globalConcurrency: 1,
    intervalMs: 100,
    logger: { log() {}, error() {} },
  });
  const result = await runtime.start({ once: true });
  assert.equal(result.claimed, 1);
  assert.equal(store.job(jobId).status, 'done');
  assert.equal(store.runs(1)[0].status, 'succeeded');
  store.close();
});
