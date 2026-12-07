#!/usr/bin/env node
/**
 * The small operational surface of the runtime.
 *
 *   node services/starnet/runtime/cli.mjs init
 *   node services/starnet/runtime/cli.mjs seed [--config config/runtime.json]
 *   node services/starnet/runtime/cli.mjs status [--json]
 *   node services/starnet/runtime/cli.mjs enqueue --team acquisition --prompt "..." [--payload '{"agentId":"..."}']
 *   node services/starnet/runtime/cli.mjs start [--once] [--concurrency 4]
 *   node services/starnet/runtime/cli.mjs pause <team>
 *   node services/starnet/runtime/cli.mjs resume <team>
 *
 * No daemon, no supervisor, no second process manager: `start` is a normal
 * foreground process and can be run under the project's existing watchdog.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { openRuntimeDb } from './db.mjs';
import { Runtime } from './scheduler.mjs';
import { runtimeStatus, runtimeFile } from './status.mjs';
import { describeShifts } from './shift.mjs';

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../..',
);

function parse(argv) {
  const args = [...argv];
  const command = args.shift() || 'status';
  const flags = {};
  const positional = [];
  for (let index = 0; index < args.length; index += 1) {
    const value = args[index];
    if (!value.startsWith('--')) {
      positional.push(value);
      continue;
    }
    const key = value.slice(2);
    if (key === 'json' || key === 'once' || key === 'help') {
      flags[key] = true;
      continue;
    }
    const next = args[index + 1];
    if (next === undefined || next.startsWith('--')) {
      flags[key] = true;
      continue;
    }
    flags[key] = next;
    index += 1;
  }
  return { command, flags, positional };
}

function readConfig(file) {
  const target = path.resolve(ROOT, file);
  const config = JSON.parse(fs.readFileSync(target, 'utf8'));
  if (!Array.isArray(config.harnesses) || !Array.isArray(config.teams))
    throw new Error(`${target}: harnesses[] et teams[] requis`);
  return config;
}

function seed(store, config) {
  for (const harness of config.harnesses) store.upsertHarness(harness);
  for (const team of config.teams) store.upsertTeam(team);
  return {
    harnesses: store.harnesses().length,
    teams: store.teams().length,
    shifts: store
      .teams()
      .reduce((total, team) => total + team.shifts.length, 0),
  };
}

function printStatus(status, json) {
  if (json) {
    console.log(JSON.stringify(status, null, 2));
    return;
  }
  if (!status.initialized) {
    console.log(`runtime: non initialisé (${status.db})`);
    return;
  }
  if (!status.ok) {
    console.error(`runtime: illisible (${status.error})`);
    return;
  }
  const jobs = status.jobs || {};
  console.log(`runtime ${status.db}`);
  console.log(
    `  jobs: ${status.queued} queued · ${status.running} running · ${jobs.done || 0} done · ${jobs.failed || 0} failed`,
  );
  console.log(`  next: ${status.nextQueuedAt || '—'}`);
  for (const team of status.teams || []) {
    const shifts = describeShifts(team.shifts).join(' | ');
    console.log(
      `  team ${team.id.padEnd(14)} ${team.paused ? 'PAUSED' : 'active'} · ${team.running}/${team.maxConcurrency} · ${shifts}`,
    );
  }
  if (status.recentRuns?.length) {
    console.log('  recent runs:');
    for (const run of status.recentRuns.slice(0, 5)) {
      console.log(
        `    ${run.status.padEnd(9)} ${run.team_id}/${run.job_kind} ${run.id} ${run.error ? `· ${String(run.error).slice(0, 80)}` : ''}`,
      );
    }
  }
}

async function main() {
  const { command, flags, positional } = parse(process.argv.slice(2));
  if (flags.help || command === 'help') {
    console.log(
      'usage: node services/starnet/runtime/cli.mjs <init|seed|status|enqueue|start|pause|resume> [options]',
    );
    return 0;
  }
  const file =
    flags.db || process.env.GEV_RUNTIME_DB || '.gev/runtime/runtime.sqlite';
  if (command === 'status') {
    printStatus(
      runtimeStatus({ root: ROOT, file, limit: Number(flags.limit) || 20 }),
      Boolean(flags.json),
    );
    return 0;
  }
  if (command === 'init') {
    const store = openRuntimeDb({ file });
    store.close();
    console.log(`runtime: base créée ${runtimeFile({ root: ROOT, file })}`);
    return 0;
  }
  if (command === 'seed') {
    const store = openRuntimeDb({ file });
    try {
      const config = readConfig(flags.config || 'config/runtime.json');
      const counts = seed(store, config);
      console.log(
        `runtime: ${counts.harnesses} harness(es), ${counts.teams} équipe(s), ${counts.shifts} plage(s)`,
      );
    } finally {
      store.close();
    }
    return 0;
  }
  if (command === 'enqueue') {
    const team = flags.team || positional[0];
    if (!team) throw new Error('enqueue: --team requis');
    let payload = {};
    if (flags.payload) payload = JSON.parse(flags.payload);
    if (flags.prompt) payload.prompt = flags.prompt;
    if (flags.model && !payload.model) payload.model = flags.model;
    const runAt = flags.at ? Date.parse(flags.at) : Date.now();
    if (!Number.isFinite(runAt))
      throw new Error(`enqueue: date invalide ${flags.at}`);
    const store = openRuntimeDb({ file });
    try {
      const id = store.enqueue({
        teamId: team,
        kind: flags.kind || 'run',
        payload,
        priority: Number(flags.priority) || 0,
        runAt,
        maxAttempts: Number(flags['max-attempts']) || 1,
      });
      console.log(id);
    } finally {
      store.close();
    }
    return 0;
  }
  if (command === 'pause' || command === 'resume') {
    const team = positional[0] || flags.team;
    if (!team) throw new Error(`${command}: équipe requise`);
    const store = openRuntimeDb({ file });
    try {
      store.pauseTeam(team, command === 'pause');
      console.log(`${team}: ${command === 'pause' ? 'en pause' : 'actif'}`);
    } finally {
      store.close();
    }
    return 0;
  }
  if (command === 'start') {
    const store = openRuntimeDb({ file });
    const runtime = new Runtime({
      store,
      root: ROOT,
      globalConcurrency: Number(flags.concurrency) || 4,
      intervalMs: Number(flags.interval) || 1000,
    });
    const stop = () => runtime.stop();
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    console.log(
      `runtime: démarrage (${runtimeFile({ root: ROOT, file })}) · concurrence ${runtime.globalConcurrency}`,
    );
    try {
      if (flags.once) {
        const result = await runtime.start({ once: true });
        console.log(JSON.stringify(result, null, 2));
      } else {
        await runtime.start();
      }
    } finally {
      store.close();
    }
    return 0;
  }
  throw new Error(`commande inconnue: ${command}`);
}

main().then(
  (code) => process.exit(code),
  (error) => {
    console.error(`runtime: ${String(error?.message || error)}`);
    process.exit(1);
  },
);
