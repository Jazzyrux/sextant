/**
 * Launch the CNPJ supervisor detached from the requesting session.
 *
 * The shell that starts this file gets its PID and exits immediately. The
 * supervisor owns the durable lock and the worker lifecycle; its journal is
 * `D:/sextant-db/.gev-logs/cnpj-supervisor.log` and the checkpoint is
 * `D:/sextant-db/downloads/.cnpj-progress.json`.
 */

import { spawn } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const LOG = resolve('D:/sextant-db/.gev-logs/cnpj-supervisor.log');
const PID = resolve('D:/sextant-db/.gev-logs/cnpj-supervisor.launch.json');
const SUPERVISOR = resolve('scripts/cnpj-supervisor.mjs');

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

mkdirSync(resolve('D:/sextant-db/.gev-logs'), { recursive: true });
const args = [
  SUPERVISOR,
  '--batch-size',
  String(arg('batch-size', 25_000)),
  '--retry-seconds',
  String(arg('retry-seconds', 10)),
];
const logFd = openSync(LOG, 'a');
const child = spawn(process.execPath, args, {
  detached: true,
  windowsHide: true,
  stdio: ['ignore', logFd, logFd],
  cwd: resolve('.'),
  env: { ...process.env, GEV_BUSINESS_DB: resolve('D:/sextant-db/census-cnpj.sqlite') },
});
closeSync(logFd);
child.unref();
writeFileSync(
  PID,
  `${JSON.stringify(
    {
      pid: child.pid,
      startedAt: new Date().toISOString(),
      log: LOG,
      args,
      continuous: true,
      state: 'launched',
    },
    null,
    2,
  )}\n`,
);
console.log(JSON.stringify({ pid: child.pid, log: LOG, checkpoint: 'D:/sextant-db/downloads/.cnpj-progress.json' }));
