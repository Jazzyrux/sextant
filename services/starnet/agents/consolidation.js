/**
 * Consolidation report — what the book knows about its own duplicates.
 *
 * The merge engine itself must run as a script: reconciling 31 million rows is
 * a batch job, not a request. What the app needs is the opposite — a cheap,
 * honest summary of the last reconciliation and of what is still absorbed:
 * how many alias rows exist, which run produced them, and how many clusters it
 * merged per identifier kind. Everything here is read from files and from the
 * alias table, so opening the panel never scans the book.
 */

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, resolve } from 'node:path';

const STATE = '.gev/consolidation-state.json';
const RUNS = '.gev/merge';

function readJson(path, fallback = null) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return fallback;
  }
}

/** The most recent receipts, newest first, even after a restart. */
export function consolidationRuns({ limit = 10 } = {}) {
  const directory = resolve(RUNS);
  if (!existsSync(directory)) return [];
  return readdirSync(directory)
    .filter((name) => name.endsWith('.json'))
    .map((name) => {
      const path = resolve(directory, name);
      const report = readJson(path);
      return report ? { file: basename(path), ...report } : null;
    })
    .filter(Boolean)
    .sort((left, right) => String(right.startedAt).localeCompare(String(left.startedAt)))
    .slice(0, limit);
}

/**
 * @param {{store?: object}} [options] the business store, when open
 */
export function consolidationReport({ store = null } = {}) {
  const state = readJson(resolve(STATE), {});
  const runs = consolidationRuns({ limit: 5 });
  const last = runs[0] || null;
  const aliases = store?.mergeStats?.().aliases ?? null;
  return {
    aliases,
    lastRun: last
      ? {
          startedAt: last.startedAt,
          finishedAt: last.finishedAt || null,
          mode: last.mode,
          applied: Boolean(last.apply),
          scanned: last.scanned ?? 0,
          clusters: last.clusters ?? 0,
          absorbed: last.absorbed ?? 0,
          byKind: last.byKind || {},
          report: last.report || null,
        }
      : null,
    runs: runs.map((run) => ({
      startedAt: run.startedAt,
      mode: run.mode,
      applied: Boolean(run.apply),
      clusters: run.clusters ?? 0,
      absorbed: run.absorbed ?? 0,
    })),
    keysBuiltTo: state.identity?.after ?? 0,
    countriesDone: Object.keys(state.names || {}),
    note: 'Le rapprochement complet se lance par `node scripts/consolidate-business.mjs --apply`. Chaque fusion conserve la ligne absorbée comme alias réversible.',
  };
}
