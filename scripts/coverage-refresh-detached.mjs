#!/usr/bin/env node
/** Detached launcher for the coverage refresh (survives the tool session). */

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
const logDir = resolve(root, '.gev-logs');
const logPath = resolve(logDir, 'coverage-refresh.log');
const pidPath = resolve(logDir, 'coverage-refresh.pid.json');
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
      console.error(`Couverture déjà active (pid ${previous.pid}).`);
      process.exit(3);
    }
  } catch {
    // A torn PID file does not block a fresh detached run.
  }
}

const out = openSync(logPath, 'a');
const child = spawn(
  process.execPath,
  ['--env-file=.env', 'scripts/business-coverage-report.mjs', '--refresh'],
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
      log: logPath,
    },
    null,
    2,
  )}\n`,
);
console.log(JSON.stringify({ pid: child.pid, log: logPath, pidFile: pidPath }, null, 2));
