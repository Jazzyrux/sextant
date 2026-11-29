#!/usr/bin/env node
/**
 * The crawl worker.
 *
 * It is deliberately dumb: one catalogue page, one dataset read, a pause, and
 * a line in the log. All the reading and qualifying happens in StarNet, which
 * already owns the page cursor and the attempt ledger; this process may be
 * killed at any point without losing either.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// This loop predates the runtime. A fresh start must not run it: the runtime
// claims `pipeline.step` jobs on the `source` team. The flag is the only way
// back, for an operator who still needs the old cursor while migrating.
if (process.env.STARNET_LEGACY_LOOPS !== '1') {
  console.log(
    '[pipeline] worker autonome désactivé ; utilisez le runtime (STARNET_LEGACY_LOOPS=1 pour l’ancien comportement).',
  );
  process.exit(0);
}

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const STATE_DIR = path.join(ROOT, '.gev', 'pipeline');
const STATE = path.join(STATE_DIR, 'state.json');
const LOG = path.join(ROOT, '.gev', 'pipeline.log');
const STARNET_URL = (
  process.env.GEV_STARNET_URL ||
  process.env.GEV_MINE_URL ||
  'http://127.0.0.1:4180'
).replace(/\/+$/, '');
const PAUSE_MS = Number(process.env.GEV_PIPELINE_PAUSE_MS) || 20_000;
const PAGES_PER_SCAN = Number(process.env.GEV_PIPELINE_PAGES) || 1;
const DATASETS_PER_RUN = Number(process.env.GEV_PIPELINE_DATASETS) || 1;

let stopping = false;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

function log(line) {
  const stamped = `${new Date().toISOString()} ${line}`;
  try {
    fs.mkdirSync(path.dirname(LOG), { recursive: true });
    fs.appendFileSync(LOG, `${stamped}\n`);
  } catch {
    // A log that cannot be written must not stop the crawl.
  }
  console.log(`[pipeline ${stamped}]`);
}

function writeState(patch) {
  try {
    fs.mkdirSync(STATE_DIR, { recursive: true });
    const previous = (() => {
      try {
        return JSON.parse(fs.readFileSync(STATE, 'utf8'));
      } catch {
        return {};
      }
    })();
    const next = { ...previous, ...patch, pid: process.pid, updatedAt: new Date().toISOString() };
    const temporary = `${STATE}.${process.pid}.tmp`;
    fs.writeFileSync(temporary, `${JSON.stringify(next, null, 2)}\n`);
    fs.renameSync(temporary, STATE);
  } catch {
    // State is a convenience for the UI; StarNet owns the real cursor.
  }
}

async function askStarNet(pathname, options = {}) {
  const response = await fetch(`${STARNET_URL}${pathname}`, {
    ...options,
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(options.timeoutMs || 180_000),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error(payload.error || `STARNET a répondu HTTP ${response.status}`);
  return payload;
}

async function loop() {
  log(`start pid=${process.pid} starnet=${STARNET_URL} pause=${PAUSE_MS}ms`);
  let failures = 0;
  while (!stopping) {
    let scanned = 0;
    let read = 0;
    let skipped = 0;
    let staged = 0;
    let readiness = '';
    try {
      const before = await askStarNet('/api/macro/datasets/status', { timeoutMs: 30_000 });
      if (!before.complete) {
        const scan = await askStarNet(`/api/macro/datasets/scan?pages=${PAGES_PER_SCAN}`, {
          method: 'POST',
          body: '{}',
        });
        scanned = scan.scanned || 0;
      }
      const run = await askStarNet(`/api/macro/datasets/run?limit=${DATASETS_PER_RUN}`, {
        method: 'POST',
        body: '{}',
      });
      read = run.run?.attempted || 0;
      skipped = run.run?.skipped || 0;
      staged = run.run?.staged || 0;
      readiness = run.catalog?.readiness || '';
      failures = 0;
      writeState({
        lastLoopAt: new Date().toISOString(),
        lastError: null,
        scanned: run.catalog?.scanned ?? null,
        total: run.catalog?.total ?? null,
        pages: run.catalog?.pages ?? null,
        nextPage: run.catalog?.nextPage ?? null,
        readDatasets: run.catalog?.read ?? null,
        layers: run.catalog?.layers?.length ?? null,
        lastScan: scanned,
        lastRead: read,
        failures,
      });
      log(
        `loop scanned=${scanned} pages=${run.catalog?.nextPage ?? '?'}/${run.catalog?.pages ?? '?'}` +
          ` read=${read} skipped=${skipped} staged=${staged}` +
          (readiness ? ` ${readiness}` : ''),
      );
    } catch (error) {
      failures += 1;
      const message = String(error?.message || error).slice(0, 200);
      writeState({ lastLoopAt: new Date().toISOString(), lastError: message, failures });
      log(`loop failed (${failures}): ${message}`);
    }
    if (stopping) break;
    await sleep(Math.min(PAUSE_MS * Math.max(1, failures), 120_000));
  }
  log('stopped');
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    stopping = true;
  });
}

loop().catch((error) => {
  log(`fatal: ${String(error?.stack || error).slice(0, 400)}`);
  process.exitCode = 1;
});
