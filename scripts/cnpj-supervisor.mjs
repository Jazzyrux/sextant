/**
 * Detached CNPJ supervisor with no turn deadline.
 *
 * It owns no SQLite handle while a worker runs. A worker stays attached to one
 * archive until EOF, checkpointing each bounded lot; when a file is validated
 * and removed the supervisor starts the next one from the queue. If a worker
 * dies, the next one reopens the same file at the durable line offset. The
 * supervisor only exits when all ten files are complete or an operator sends a
 * signal; it is launched detached from the requesting session.
 */

import { spawn } from 'node:child_process';
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { resolve } from 'node:path';
import { resolveBulkDownload } from '../services/starnet/agents/bulkDirectories.js';

const DOWNLOADS = resolve(process.env.CNPJ_DOWNLOAD_DIR || 'D:/sextant-db/downloads');
const PROGRESS = resolve(process.env.CNPJ_PROGRESS || resolve(DOWNLOADS, '.cnpj-progress.json'));
const LOCK = resolve(process.env.CNPJ_LOCK || resolve(DOWNLOADS, '.cnpj-supervisor.pid.json'));
const LOG = resolve(process.env.CNPJ_LOG || 'D:/sextant-db/.gev-logs/cnpj-supervisor.log');
const WORKER = resolve('scripts/cnpj-supervised-worker.mjs');

const sleep = (ms) => new Promise((resolveDelay) => setTimeout(resolveDelay, ms));
const arg = (name, fallback) => {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
};
const now = () => new Date().toISOString();
const readJson = (path, fallback) => {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return fallback;
  }
};
function writeJsonAtomic(path, value) {
  const temporary = `${path}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(temporary, path);
}
const log = (...parts) => console.log(`[${now()}] ${parts.join(' ')}`);
function alive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code !== 'ESRCH';
  }
}

async function main() {
  const retryDelay = Math.max(2, Number(arg('retry-seconds', 10)) || 10) * 1000;
  const previousLock = readJson(LOCK, {});
  if (previousLock.pid && alive(Number(previousLock.pid))) {
    log(`refus: superviseur déjà vivant pid=${previousLock.pid}`);
    process.exitCode = 3;
    return;
  }
  if (existsSync(LOCK)) {
    const { rmSync } = await import('node:fs');
    rmSync(LOCK, { force: true });
  }
  mkdirSync(resolve('D:/sextant-db/.gev-logs'), { recursive: true });
  writeJsonAtomic(LOCK, {
    pid: process.pid,
    startedAt: now(),
    role: 'cnpj-supervisor',
    continuous: true,
  });

  let queue = null;
  let auth = process.env.CNPJ_AUTH || null;
  try {
    if (process.env.CNPJ_SKIP_RESOLVE !== '1') {
      const resolved = await resolveBulkDownload('cnpj');
      queue = (resolved.files || []).map((file) => ({ name: file.name, url: file.url }));
      auth = auth || resolved.auth || null;
      log(`file CNPJ résolue: ${queue.length} archives, mois=${resolved.month || 'inconnu'}`);
    } else {
      log('résolution WebDAV ignorée (mode test borné)');
    }
  } catch (error) {
    log(`attention: résolution WebDAV impossible (${String(error?.message || error)}); reprise depuis le checkpoint`);
  }

  const state = readJson(PROGRESS, {});
  state.version = 4;
  state.supervisor = {
    ...(state.supervisor || {}),
    state: 'running',
    pid: process.pid,
    startedAt: now(),
    continuous: true,
    log: LOG,
    updatedAt: now(),
  };
  if (queue?.length) state.queue = queue;
  writeJsonAtomic(PROGRESS, state);

  let child = null;
  let stopping = false;
  let failures = 0;
  let runs = 0;
  let noProgress = 0;
  let lastKey = '';
  const stop = () => {
    stopping = true;
    if (child && child.exitCode === null) {
      try {
        child.kill('SIGTERM');
      } catch {
        // Child already gone.
      }
    }
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);

  try {
    while (!stopping) {
      const before = readJson(PROGRESS, {});
      const completed = new Set((before.completed || []).map(Number));
      const queueNow = before.queue?.length ? before.queue : queue;
      if (!queueNow?.length) {
        log('arrêt: file CNPJ absente');
        break;
      }
      const pending = queueNow.findIndex((_, index) => !completed.has(index));
      if (pending < 0) {
        log('les 10 archives CNPJ sont terminées');
        break;
      }
      const current = before.files?.[queueNow[pending].name] || {};
      const offset = Number(current.lineOffset ?? current.rowsRead ?? 0) || 0;
      runs += 1;
      log(
        `lot ${runs}: fichier ${queueNow[pending].name} (${pending + 1}/${queueNow.length}) offset=${offset}`,
      );
      const logFd = openSync(LOG, 'a');
      child = spawn(
        process.execPath,
        [
          WORKER,
          '--batch-size',
          String(Number(arg('batch-size', 25_000)) || 25_000),
        ],
        {
          cwd: resolve('.'),
          stdio: ['ignore', logFd, logFd],
          windowsHide: true,
          env: {
            ...process.env,
            GEV_BUSINESS_DB: resolve('D:/sextant-db/census-cnpj.sqlite'),
            ...(auth ? { CNPJ_AUTH: auth } : {}),
          },
        },
      );
      closeSync(logFd);
      log(`lot ${runs}: worker pid=${child.pid}`);
      const outcome = await new Promise((resolveOutcome) => {
        child.once('exit', (code, signal) => resolveOutcome({ code, signal }));
        child.once('error', (error) => resolveOutcome({ error: String(error?.message || error) }));
      });
      child = null;
      const after = readJson(PROGRESS, {});
      const name = queueNow[pending].name;
      const afterFile = after.files?.[name] || {};
      const afterOffset = Number(afterFile.lineOffset ?? afterFile.rowsRead ?? 0) || 0;
      const completedAfter = after.completed?.includes(pending);
      log(
        `lot ${runs}: sortie code=${outcome.code ?? 'null'} signal=${outcome.signal || 'null'} offset=${offset}→${afterOffset}${completedAfter ? ' FICHIER TERMINÉ' : ''}`,
      );
      if (completedAfter) {
        noProgress = 0;
        failures = 0;
        lastKey = '';
        // The worker returns after a validated file; loop starts the next
        // archive immediately, with no operator step.
        await sleep(1000);
        continue;
      }
      const key = `${after.currentIndex ?? pending}:${afterOffset}`;
      if (afterOffset > offset) {
        noProgress = 0;
        failures = 0;
      } else {
        noProgress += 1;
        failures += 1;
      }
      lastKey = key;
      if (noProgress >= 5) {
        log(`arrêt: ${noProgress} workers sans progression (offset=${afterOffset})`);
        break;
      }
      if (failures > 0) {
        // Back off, then retry the same offset. The worker is deliberately
        // restarted on every death; no manual intervention is required.
        const delay = Math.min(120_000, retryDelay * failures);
        log(`reprise dans ${Math.round(delay / 1000)} s`);
        await sleep(delay);
      } else {
        await sleep(1000);
      }
    }
    const final = readJson(PROGRESS, {});
    final.supervisor = {
      ...(final.supervisor || {}),
      state: stopping ? 'stopped' : (final.completed || []).length >= 10 ? 'finished' : 'retrying',
      pid: null,
      stoppedAt: now(),
      runs,
      lastOffset: Number(final.files?.[final.queue?.[final.currentIndex || 0]?.name || 'Empresas0.zip']?.lineOffset) || 0,
      updatedAt: now(),
    };
    final.updatedAt = now();
    writeJsonAtomic(PROGRESS, final);
    log(`superviseur arrêté: state=${final.supervisor.state} runs=${runs}`);
  } finally {
    if (child && child.exitCode === null) {
      try {
        child.kill('SIGTERM');
      } catch {
        // ignored
      }
    }
    const { rmSync } = await import('node:fs');
    try {
      const held = readJson(LOCK, {});
      if (Number(held.pid) === process.pid) rmSync(LOCK, { force: true });
    } catch {
      // A stale lock is harmless once this PID is gone.
    }
  }
}

main().catch((error) => {
  console.error(`[${now()}] superviseur erreur: ${error?.stack || error}`);
  process.exitCode = 1;
});
