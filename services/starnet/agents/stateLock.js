/**
 * One writer at a time, on disk.
 *
 * Two agents share the integration state, and Vite can serve `server/**` from
 * more than one module graph: "we are the only one writing" is not something
 * the code may assume. A lock file is the only promise the filesystem keeps
 * across graphs and processes.
 *
 * Everything here is synchronous on purpose. The critical section is short
 * (read, mutate, replace) and an `await` inside it would let a second writer
 * land between the read and the replace — which is exactly the lost update this
 * file exists to prevent.
 */

import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import { dirname } from 'node:path';

const PAUSE = new Int32Array(new SharedArrayBuffer(4));
/** A synchronous sleep: `await` is forbidden inside a held lock. */
const sleep = (ms) => Atomics.wait(PAUSE, 0, 0, ms);

let temporary = 0;

/** The file's JSON, or null when it is missing or unreadable. */
export function readJsonFile(path) {
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

/**
 * Atomic replace: a reader never sees half a file, and a crash leaves either
 * the old content or the new one, never a truncated mix.
 */
export function writeJsonFile(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  temporary += 1;
  const name = `${path}.${process.pid}.${temporary}.tmp`;
  writeFileSync(name, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(name, path);
}

/**
 * Take the lock, or give up.
 *
 * `timeoutMs: 0` is a single attempt, for the long-lived cycle lock. A lock
 * older than `staleMs` is stolen: a process killed mid-write must not park every
 * later writer forever.
 */
export function acquireFileLock(
  path,
  { timeoutMs = 0, staleMs = 60_000 } = {},
) {
  const lockPath = `${path}.lock`;
  mkdirSync(dirname(lockPath), { recursive: true });
  const deadline = Date.now() + Math.max(0, Number(timeoutMs) || 0);
  for (;;) {
    let handle = null;
    try {
      handle = openSync(lockPath, 'wx');
      writeSync(handle, `${process.pid} ${new Date().toISOString()}\n`);
      closeSync(handle);
      const owner = process.pid;
      const mine = () => {
        try {
          return Number(String(readFileSync(lockPath, 'utf8')).split(/\s+/)[0]) === owner;
        } catch {
          return false;
        }
      };
      return {
        path: lockPath,
        pid: owner,
        /**
         * Keep a long-held lock fresh, so the age rule tells a working owner
         * from a killed one. Without this, a cycle killed mid-flight parks the
         * army for the whole cycle timeout.
         */
        heartbeat(intervalMs = 15_000) {
          const timer = setInterval(() => {
            try {
              const now = new Date();
              utimesSync(lockPath, now, now);
            } catch {
              // The lock is gone; the owner will notice at its next write.
            }
          }, Math.max(1_000, Number(intervalMs) || 15_000));
          timer.unref?.();
          return () => clearInterval(timer);
        },
        release() {
          // Only the owner may remove it: a lock stolen after a long stall now
          // belongs to somebody else.
          if (!mine()) return;
          try {
            rmSync(lockPath, { force: true });
          } catch {
            // Already gone: another owner stole it, which is its right.
          }
        },
      };
    } catch (error) {
      if (handle !== null) {
        try {
          closeSync(handle);
        } catch {
          // Nothing to close cleanly.
        }
      }
      // Windows reports "someone is holding this file" as EPERM or EBUSY rather
      // than EEXIST: all three mean the same thing here, someone else owns it.
      if (!['EEXIST', 'EPERM', 'EBUSY'].includes(error?.code)) throw error;
      // A lock whose owner is gone is not a lock. The age rule alone would park
      // the army for twenty minutes after a `taskkill`; the pid answer is exact.
      try {
        const owner = Number(String(readFileSync(lockPath, 'utf8')).split(/\s+/)[0]);
        if (Number.isFinite(owner) && owner > 0 && owner !== process.pid) {
          let alive = true;
          try {
            process.kill(owner, 0);
          } catch (probe) {
            if (probe?.code === 'ESRCH') alive = false;
          }
          if (!alive) {
            rmSync(lockPath, { force: true });
            continue;
          }
        }
      } catch {
        // No pid to read: fall through to the age rule.
      }
      try {
        const age = Date.now() - statSync(lockPath).mtimeMs;
        if (age > staleMs) {
          rmSync(lockPath, { force: true });
          continue;
        }
      } catch {
        // The owner released between the failure and the stat: try again.
        continue;
      }
      if (Date.now() >= deadline) return null;
      sleep(5 + Math.floor(Math.random() * 15));
    }
  }
}

/**
 * Read, mutate and replace, with nobody else allowed in between.
 *
 * `mutate` receives the fresh content and its return value is passed through;
 * the file is written only if it did not return `false`.
 */
export function withFileLock(path, mutate, { timeoutMs = 15_000, staleMs = 60_000 } = {}) {
  const lock = acquireFileLock(path, { timeoutMs, staleMs });
  if (!lock) {
    const error = new Error(`verrou occupé : ${path}.lock`);
    error.code = 'LOCK_BUSY';
    error.path = path;
    throw error;
  }
  try {
    const current = readJsonFile(path);
    const result = mutate(current);
    if (result !== false) writeJsonFile(path, result ?? current);
    return result;
  } finally {
    lock.release();
  }
}
