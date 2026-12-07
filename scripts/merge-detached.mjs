#!/usr/bin/env node
/** Detached launcher for a consolidation run; the backup is written by the run. */

import { spawn } from 'node:child_process';
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { resolve } from 'node:path';

const root = process.cwd();
const args = process.argv.slice(2);
const separator = args.indexOf('--');
const mergeArgs =
  separator >= 0
    ? args.slice(separator + 1)
    : args.length
      ? args
      : ['--apply', '--mode', 'identity'];
const logDir = resolve(root, '.gev-logs');
const logPath = resolve(logDir, 'consolidate-identity.log');
const pidPath = resolve(logDir, 'consolidate-identity.pid.json');
mkdirSync(logDir, { recursive: true });

function pidAlive(pid) {
  try {
    process.kill(Number(pid), 0);
    return true;
  } catch {
    return false;
  }
}

if (existsSync(pidPath)) {
  try {
    const previous = JSON.parse(readFileSync(pidPath, 'utf8'));
    if (previous.pid && pidAlive(previous.pid)) {
      console.error(`Consolidation déjà active (pid ${previous.pid}).`);
      process.exit(3);
    }
  } catch {
    // A torn PID file is not a lock.
  }
}

const out = openSync(logPath, 'a');
const child = spawn(
  process.execPath,
  ['--env-file=.env', 'scripts/consolidate-business.mjs', ...mergeArgs],
  {
    cwd: root,
    detached: true,
    windowsHide: true,
    stdio: ['ignore', out, out],
    env: process.env,
  },
);
closeSync(out);
child.unref();
writeFileSync(
  pidPath,
  `${JSON.stringify(
    {
      pid: child.pid,
      startedAt: new Date().toISOString(),
      args: mergeArgs,
      log: logPath,
    },
    null,
    2,
  )}\n`,
);
console.log(JSON.stringify({ pid: child.pid, log: logPath, pidFile: pidPath }, null, 2));
