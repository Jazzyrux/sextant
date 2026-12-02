/**
 * Read-only runtime status for the StarNet API and the CLI.
 *
 * It opens the file read-only and returns `initialized: false` when the
 * scheduler has never run. A status call must never create a database, lock a
 * writer, or turn an absent file into a zero.
 */

import { existsSync } from 'node:fs';
import path from 'node:path';
import { openRuntimeDb } from './db.mjs';

export function runtimeFile({ root = process.cwd(), file = null } = {}) {
  const requested = file || process.env.GEV_RUNTIME_DB || '.gev/runtime/runtime.sqlite';
  return requested === ':memory:' ? requested : path.resolve(root, requested);
}

export function runtimeStatus({ root = process.cwd(), file = null, limit = 20 } = {}) {
  const target = runtimeFile({ root, file });
  if (target !== ':memory:' && !existsSync(target)) {
    return {
      ok: true,
      initialized: false,
      db: target,
      note: 'Aucune base runtime : `node services/starnet/runtime/cli.mjs seed` puis `start`.',
    };
  }
  const store = openRuntimeDb({ file: target, readOnly: true });
  try {
    const status = store.status();
    return {
      ok: true,
      initialized: true,
      db: target,
      ...status,
      recentRuns: store.runs(Math.max(1, Math.min(Number(limit) || 8, 50))),
      events: store.events(12),
    };
  } catch (error) {
    return {
      ok: false,
      initialized: true,
      db: target,
      error: String(error?.message || error).slice(0, 300),
    };
  } finally {
    store.close();
  }
}
