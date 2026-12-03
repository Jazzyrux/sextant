#!/usr/bin/env node
/**
 * Detached runner for the country acquisition army.
 *
 * The army normally starts inside the app process (STARNET_LEGACY_LOOPS=1).
 * This launcher runs the same cycles on their own, against the project's
 * census database on D:, and survives the requesting session:
 *
 *   node scripts/acquisition-army-run.mjs --detach
 *   node scripts/acquisition-army-run.mjs --once --countries 5
 *
 * Each cycle is one call to `runAcquisitionCycle`: the arms pick the countries
 * due in `.gev/agents/country-acquisition.json`, import their national register
 * when the catalogue has one, and fall back to administrative subdivisions.
 * The state file is the same one the app uses, so an interrupted run resumes
 * at each country's own cursor instead of starting over.
 */

import { spawn } from 'node:child_process';
import {
  closeSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { resolve } from 'node:path';
import { runAcquisitionCycle } from '../services/starnet/agents/countryAcquisitionArmy.js';

const LOG = resolve(
  process.env.GEV_ACQUISITION_LOG || 'D:/sextant-db/.gev-logs/acquisition-army.log',
);
const PID = resolve('D:/sextant-db/.gev-logs/acquisition-army.pid.json');
const DB = resolve(process.env.GEV_CENSUS_DB || 'D:/sextant-db/census.sqlite');
const SELF = resolve('scripts/acquisition-army-run.mjs');

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}
const has = (name) => process.argv.includes(`--${name}`);
const now = () => new Date().toISOString();
const log = (entry) => console.log(JSON.stringify({ at: now(), ...entry }));
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

function alive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code !== 'ESRCH';
  }
}

function writePid(value) {
  mkdirSync(resolve('D:/sextant-db/.gev-logs'), { recursive: true });
  const temporary = `${PID}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(temporary, PID);
}

function detach() {
  try {
    const previous = JSON.parse(readFileSync(PID, 'utf8'));
    if (alive(Number(previous.pid))) {
      console.log(
        JSON.stringify({ state: 'already-running', pid: previous.pid, log: LOG }),
      );
      return;
    }
  } catch {
    // No previous run, or a torn pid file: start anyway.
  }
  const args = [SELF, ...process.argv.slice(2).filter((value) => value !== '--detach')];
  const out = openSync(LOG, 'a');
  const child = spawn(process.execPath, args, {
    cwd: resolve('.'),
    detached: true,
    windowsHide: true,
    stdio: ['ignore', out, out],
    env: { ...process.env, GEV_CENSUS_DB: DB },
  });
  closeSync(out);
  child.unref();
  writePid({
    pid: child.pid,
    role: 'acquisition-army',
    startedAt: now(),
    db: DB,
    log: LOG,
    args,
  });
  console.log(JSON.stringify({ pid: child.pid, db: DB, log: LOG }));
}

async function main() {
  const intervalMs =
    Math.max(1, Number(arg('interval-minutes', 15)) || 15) * 60_000;
  const limitCountries = Number(arg('countries', 5)) || 5;
  const concurrency = Number(arg('concurrency', 2)) || 2;
  const once = has('once');

  log({ event: 'start', pid: process.pid, db: DB, intervalMs, limitCountries, concurrency });
  let stopping = false;
  const stop = () => {
    stopping = true;
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);

  let cycles = 0;
  while (!stopping) {
    const started = Date.now();
    try {
      const result = await runAcquisitionCycle({
        dbPath: DB,
        limitCountries,
        concurrency,
      });
      cycles += 1;
      log({
        event: 'cycle',
        cycles,
        runs: result.state.runs,
        selected: result.selected,
        countries: result.state.lastCountries,
        durationMs: Date.now() - started,
      });
      writePid({
        pid: process.pid,
        role: 'acquisition-army',
        startedAt: now(),
        db: DB,
        log: LOG,
        cycles,
        lastCycleAt: now(),
      });
    } catch (error) {
      log({
        event: 'error',
        cycles,
        error: String(error?.stack || error).slice(0, 1200),
      });
    }
    if (once || stopping) break;
    // Nothing to await: the next cycle starts even if this one failed, so one
    // unreachable register never stops the other countries.
    await sleep(intervalMs);
  }
  log({ event: 'stop', cycles });
}

if (has('detach')) detach();
else
  main().catch((error) => {
    console.error(`[${now()}] army erreur: ${error?.stack || error}`);
    process.exitCode = 1;
  });
