#!/usr/bin/env node
/**
 * Run the census corps from the command line.
 *
 *   node scripts/census-import.mjs --product ireland-cro
 *   node scripts/census-import.mjs --cycle --limit 1
 *   node scripts/census-import.mjs --status
 *
 * The default database is the isolated census book (`.gev/census.sqlite`), not
 * the demo/mother book. A product import is complete only when the product's
 * coverage says so; the output records that label.
 */

import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import {
  censusCorpsPath,
  censusCorpsStatus,
  censusDbPath,
  readCensusCorpsState,
  recordCensusImport,
  runCensusCycle,
} from '../services/starnet/agents/censusCorps.js';
import { importBulkProduct } from '../services/starnet/agents/censusImporters.js';

const { values } = parseArgs({
  options: {
    product: { type: 'string' },
    file: { type: 'string' },
    cycle: { type: 'boolean', default: false },
    status: { type: 'boolean', default: false },
    db: { type: 'string' },
    limit: { type: 'string' },
    skip: { type: 'string' },
    'only-missing': { type: 'boolean', default: false },
    'batch-size': { type: 'string' },
    'max-files': { type: 'string' },
    state: { type: 'string' },
    maxBytes: { type: 'string' },
    maxRecords: { type: 'string' },
  },
});

const dbPath = values.db || censusDbPath();
const limit = Math.max(0, Number(values.limit) || 0);

/**
 * One writer per book. Two importers on the same SQLite file do not go faster:
 * one of them silently loses every row it cannot lock, which is how a full
 * SIRENE run lost 950 000 lines without a single error.
 */
const lockPath = process.env.GEV_CENSUS_LOCK || '.gev/census.lock';
const pidAlive = (pid) => {
  try {
    process.kill(Number(pid), 0);
    return true;
  } catch {
    return false;
  }
};
function acquireLock(label) {
  if (existsSync(lockPath)) {
    let holder = {};
    try {
      holder = JSON.parse(readFileSync(lockPath, 'utf8'));
    } catch {
      holder = {};
    }
    const age = Date.now() - Number(holder.at || 0);
    if (holder.pid && pidAlive(holder.pid) && age < 6 * 3600_000)
      throw new Error(
        `Un import tient déjà le verrou (pid ${holder.pid}, ${Math.round(age / 60000)} min, produit ${holder.product || '?'}).`,
      );
    unlinkSync(lockPath);
  }
  mkdirSync(dirname(lockPath), { recursive: true });
  writeFileSync(
    lockPath,
    JSON.stringify(
      { pid: process.pid, at: Date.now(), product: label, db: dbPath },
      null,
      2,
    ),
  );
}
function releaseLock() {
  try {
    const holder = JSON.parse(readFileSync(lockPath, 'utf8'));
    if (Number(holder.pid) === process.pid) unlinkSync(lockPath);
  } catch {
    // No lock of ours: nothing to release.
  }
}
const maxBytes = Number(values.maxBytes) || undefined;
const maxRecords = Number(values.maxRecords) || undefined;

try {
  if (values.status) {
    console.log(
      JSON.stringify(
        censusCorpsStatus({ state: readCensusCorpsState(values.state) }),
        null,
        2,
      ),
    );
  } else if (values.product) {
    acquireLock(values.product);
    const result = await importBulkProduct(values.product, {
      dbPath,
      limit,
      skip: Math.max(0, Number(values.skip) || 0),
      onlyMissing: Boolean(values['only-missing']),
      ...(Number(values['batch-size'])
        ? { batchSize: Number(values['batch-size']) }
        : {}),
      ...(Number(values['max-files'])
        ? { maxFiles: Number(values['max-files']) }
        : {}),
      ...(values.file ? { download: values.file } : {}),
      ...(maxBytes ? { maxBytes } : {}),
      ...(maxRecords ? { maxRecords } : {}),
    });
    recordCensusImport({
      stateFile: values.state || censusCorpsPath(),
      productId: values.product,
      result,
    });
    console.log(JSON.stringify({ ...result, dbPath }, null, 2));
  } else if (values.cycle) {
    acquireLock('cycle');
    const result = await runCensusCycle({
      dbPath,
      stateFile: values.state,
      limitCountries: Number(values.limit) || 1,
      ...(maxBytes ? { maxBytes } : {}),
      ...(maxRecords ? { maxRecords } : {}),
    });
    console.log(
      JSON.stringify(
        {
          selected: result.selected,
          results: result.results,
          status: censusCorpsStatus({ state: result.state }),
        },
        null,
        2,
      ),
    );
  } else {
    console.error(
      'Usage: --product <id> | --cycle [--limit n] | --status [--state file]',
    );
    process.exit(2);
  }
} catch (error) {
  console.error(
    JSON.stringify(
      {
        error: String(error?.message || error),
        code: error?.code || null,
      },
      null,
      2,
    ),
  );
  process.exit(1);
} finally {
  releaseLock();
}
