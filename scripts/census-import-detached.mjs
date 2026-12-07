#!/usr/bin/env node
/**
 * Detached launcher for the long CNPJ import.
 *
 * The coding-session shell is not a durable supervisor: when it closes, a
 * foreground child may receive the termination with it. This launcher starts
 * the importer in its own process group, redirects both streams to a journal,
 * writes the child PID, and exits. Re-running it is safe: the importer's own
 * SQLite lock is the single-writer guard.
 *
 *   node scripts/census-import-detached.mjs -- --product cnpj --db D:/sextant-db/census-cnpj.sqlite
 */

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
const importerArgs =
  separator >= 0 ? args.slice(separator + 1) : args.length ? args : [
    '--product',
    'cnpj',
    '--db',
    'D:/sextant-db/census-cnpj.sqlite',
  ];
const logDir = resolve(root, '.gev-logs');
const logPath = resolve(logDir, 'cnpj-import.log');
const pidPath = resolve(logDir, 'cnpj-import.pid.json');
const lockPath = resolve(root, '.gev/census.lock');
mkdirSync(logDir, { recursive: true });

function pidAlive(pid) {
  try {
    process.kill(Number(pid), 0);
    return true;
  } catch {
    return false;
  }
}

if (existsSync(lockPath)) {
  try {
    const holder = JSON.parse(readFileSync(lockPath, 'utf8'));
    if (holder.pid && pidAlive(holder.pid)) {
      console.error(
        `Import déjà actif (pid ${holder.pid}, produit ${holder.product || '?'}).`,
      );
      process.exit(3);
    }
  } catch {
    // A torn lock is handled by the importer itself; the launcher need not
    // guess whether its holder is alive.
  }
}

const out = openSync(logPath, 'a');
const child = spawn(
  process.execPath,
  ['--env-file=.env', 'scripts/census-import.mjs', ...importerArgs],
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
      args: importerArgs,
      log: logPath,
    },
    null,
    2,
  )}\n`,
);
console.log(
  JSON.stringify(
    { pid: child.pid, log: logPath, pidFile: pidPath, args: importerArgs },
    null,
    2,
  ),
);
