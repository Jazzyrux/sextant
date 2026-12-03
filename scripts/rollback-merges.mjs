#!/usr/bin/env node
/**
 * Restore the rows absorbed by one consolidation backup.
 *
 * `consolidate-business.mjs --apply` writes a JSONL snapshot of every golden and
 * absorbed row *before* deleting anything. This script replays the snapshots in
 * reverse order, restores the rows, and removes the alias links created by the
 * run. It never guesses a row from an alias: the snapshot is the source.
 *
 *   node scripts/rollback-merges.mjs --backup .gev/merge/run-<id>.backup.jsonl
 *   node scripts/rollback-merges.mjs --latest --dry-run
 */

import {
  existsSync,
  readFileSync,
  readdirSync,
} from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { DatabaseSync } from 'node:sqlite';

const { values } = parseArgs({
  options: {
    backup: { type: 'string' },
    latest: { type: 'boolean', default: false },
    db: { type: 'string' },
    'dry-run': { type: 'boolean', default: false },
    help: { type: 'boolean', default: false },
  },
});

if (values.help) {
  console.log(
    'Usage: node scripts/rollback-merges.mjs --backup file.jsonl [--db file] [--dry-run]',
  );
  process.exit(0);
}

function latestBackup() {
  const directory = resolve('.gev/merge');
  if (!existsSync(directory)) return null;
  const files = readdirSync(directory)
    .filter((name) => name.endsWith('.backup.jsonl'))
    .map((name) => resolve(directory, name))
    .sort((left, right) => left.localeCompare(right));
  return files.at(-1) || null;
}

const backupPath = values.backup
  ? resolve(values.backup)
  : values.latest
    ? latestBackup()
    : null;
if (!backupPath || !existsSync(backupPath)) {
  console.error('Backup introuvable. Indiquez --backup ou --latest.');
  process.exit(2);
}

const events = readFileSync(backupPath, 'utf8')
  .split('\n')
  .filter((line) => line.trim())
  .map((line, index) => {
    try {
      return JSON.parse(line);
    } catch (error) {
      throw new Error(`Ligne ${index + 1} illisible: ${error.message}`);
    }
  })
  .reverse();

const dbPath = resolve(
  values.db || process.env.GEV_BUSINESS_DB || '.gev/business.sqlite',
);
const dryRun = Boolean(values['dry-run']);
const db = new DatabaseSync(dbPath);
db.exec('PRAGMA busy_timeout = 120000');

const restored = { golden: 0, aliases: 0, linksRemoved: 0 };
db.exec('BEGIN');
try {
  for (const event of events) {
    const rows = [event.golden, ...(event.aliases || [])].filter(Boolean);
    for (const raw of rows) {
      const columns = Object.keys(raw);
      if (!columns.length) continue;
      const sql = `INSERT OR REPLACE INTO companies (${columns.join(',')}) VALUES (${columns
        .map(() => '?')
        .join(',')})`;
      if (!dryRun) db.prepare(sql).run(...columns.map((column) => raw[column]));
    }
    const ids = (event.aliases || []).map((row) => row?.id).filter(Boolean);
    if (ids.length) {
      if (!dryRun) {
        const placeholders = ids.map(() => '?').join(',');
        const result = db
          .prepare(`DELETE FROM company_aliases WHERE alias_id IN (${placeholders})`)
          .run(...ids);
        restored.linksRemoved += Number(result.changes) || 0;
      }
      restored.aliases += ids.length;
    }
    if (event.golden?.id) restored.golden += 1;
  }
  if (dryRun) db.exec('ROLLBACK');
  else db.exec('COMMIT');
} catch (error) {
  db.exec('ROLLBACK');
  db.close();
  throw error;
}
db.close();

console.log(
  JSON.stringify(
    {
      backupPath,
      events: events.length,
      dryRun,
      restored,
      db: dbPath,
    },
    null,
    2,
  ),
);
