/**
 * The scheduler.
 *
 * One loop, one lease table, no per-agent timer. A tick asks the store for due
 * work, keeps only teams whose shift is open, and starts each claimed job on
 * its team's harness. Pauses are real: outside a shift window the store never
 * returns that team's jobs, so idle time costs nothing and cannot race a run.
 */

import { runHarness } from './harness.mjs';
import { isTeamActive } from './shift.mjs';

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

export class Runtime {
  constructor({
    store,
    root = process.cwd(),
    owner = `runtime_${process.pid}`,
    globalConcurrency = 4,
    intervalMs = 1000,
    leaseMs = 120_000,
    retryBaseMs = 30_000,
    reloadMs = 5000,
    logger = console,
  } = {}) {
    if (!store) throw new TypeError('Runtime needs a store');
    this.store = store;
    this.root = root;
    this.owner = owner;
    this.globalConcurrency = Math.max(1, Number(globalConcurrency) || 4);
    this.intervalMs = Math.max(100, Number(intervalMs) || 1000);
    this.leaseMs = Math.max(5000, Number(leaseMs) || 120_000);
    this.retryBaseMs = Math.max(1000, Number(retryBaseMs) || 30_000);
    this.reloadMs = Math.max(1000, Number(reloadMs) || 5000);
    this.logger = logger;
    this.active = new Map();
    this.shiftsByTeam = new Map();
    this.reloadedAt = 0;
    this.stopping = false;
    this.looping = false;
  }

  reload(force = false) {
    if (!force && Date.now() - this.reloadedAt < this.reloadMs) return;
    const teams = this.store.teams();
    this.shiftsByTeam = new Map(teams.map((team) => [team.id, team.shifts]));
    this.reloadedAt = Date.now();
  }

  /** One non-blocking tick: claim work and launch it. */
  async tick() {
    if (this.stopping) return { claimed: 0, running: this.active.size };
    this.reload();
    this.store.recoverExpired(Date.now());
    const slots = this.globalConcurrency - this.active.size;
    if (slots <= 0) return { claimed: 0, running: this.active.size };
    const jobs = this.store.claim({
      owner: this.owner,
      leaseMs: this.leaseMs,
      limit: slots,
      eligible: (teamId, at) => isTeamActive(this.shiftsByTeam.get(teamId), at),
    });
    for (const job of jobs) this.launch(job);
    return { claimed: jobs.length, running: this.active.size };
  }

  launch(job) {
    const controller = new AbortController();
    const startedAt = Date.now();
    const entry = { job, controller, startedAt };
    this.active.set(job.runId, entry);
    const label = `${job.team_id}/${job.kind}/${job.runId}`;
    this.logger.log?.(`[runtime] start ${label} on ${job.harness.id}`);

    Promise.resolve()
      .then(() =>
        runHarness({
          harness: job.harness,
          job,
          run: { id: job.runId },
          root: this.root,
          signal: controller.signal,
        }),
      )
      .then((result) => {
        this.store.finish({
          jobId: job.id,
          runId: job.runId,
          ok: true,
          output: result?.output ?? null,
          exitCode: result?.exitCode ?? 0,
          retryBaseMs: this.retryBaseMs,
        });
        this.logger.log?.(
          `[runtime] done ${label} in ${Date.now() - startedAt} ms (${result?.exitCode ?? 0})`,
        );
      })
      .catch((error) => {
        const message = String(error?.message || error).slice(0, 2000);
        this.store.finish({
          jobId: job.id,
          runId: job.runId,
          ok: false,
          output: error?.output ?? null,
          error: message,
          exitCode: error?.exitCode ?? null,
          retryBaseMs: this.retryBaseMs,
        });
        this.logger.error?.(`[runtime] failed ${label}: ${message}`);
      })
      .finally(() => {
        this.active.delete(job.runId);
      });
  }

  /** Run forever until `stop()`, or one tick when `once` is true. */
  async start({ once = false } = {}) {
    this.stopping = false;
    this.looping = true;
    if (once) {
      const result = await this.tick();
      await this.waitIdle();
      this.looping = false;
      return { ...result, running: this.active.size };
    }
    while (!this.stopping) {
      try {
        await this.tick();
      } catch (error) {
        this.logger.error?.(`[runtime] tick failed: ${String(error?.message || error)}`);
      }
      if (this.stopping) break;
      await sleep(this.intervalMs);
    }
    await this.waitIdle();
    this.looping = false;
    return { stopped: true };
  }

  async waitIdle(timeoutMs = 300_000) {
    const deadline = Date.now() + Math.max(0, timeoutMs);
    while (this.active.size && Date.now() < deadline) await sleep(50);
    return this.active.size === 0;
  }

  /** Abort in-flight harnesses; the lease lets another worker recover them. */
  stop() {
    this.stopping = true;
    for (const entry of this.active.values()) entry.controller.abort();
  }

  status() {
    return {
      owner: this.owner,
      globalConcurrency: this.globalConcurrency,
      active: this.active.size,
      activeRuns: [...this.active.values()].map((entry) => ({
        runId: entry.job.runId,
        jobId: entry.job.id,
        teamId: entry.job.team_id,
        harnessId: entry.job.harness.id,
        startedAt: new Date(entry.startedAt).toISOString(),
      })),
      ...this.store.status(),
    };
  }
}
