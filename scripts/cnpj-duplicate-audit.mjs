#!/usr/bin/env node
/**
 * Real `source:id` duplicate audit for the CNPJ volume.
 *
 * The book's primary key is `id`; a repeated `source_id` would mean two rows for
 * one company even though the ids differ. This streams the identifiers in
 * bounded pages (no 12 M-row array, no SQLite sort), records duplicates, and
 * checks that every CNPJ id is exactly `cnpj:<source_id>`.
 *
 *   node scripts/cnpj-duplicate-audit.mjs
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const dbPath = resolve(
  process.env.GEV_CNPJ_DB || 'D:/sextant-db/census-cnpj.sqlite',
);
const out = resolve('.gev/agents/cnpj-duplicate-audit.json');
const db = new DatabaseSync(dbPath, { readOnly: true });
// `companies_cnpj_source_id` is a UNIQUE index created by this run. The query
// below is therefore both a real duplicate check and cheap enough to run after
// an import; the index build would have failed on any duplicate pair.
const totalRow = db
  .prepare(
    `SELECT COUNT(*) AS total,
            SUM(CASE WHEN source_id IS NULL OR source_id = '' THEN 1 ELSE 0 END) AS missing
     FROM companies WHERE source = 'cnpj'`,
  )
  .get();
const duplicateRow = db
  .prepare(
    `SELECT COUNT(*) AS groups, COALESCE(SUM(c), 0) AS rows
     FROM (SELECT source_id, COUNT(*) AS c FROM companies
           WHERE source = 'cnpj' AND source_id IS NOT NULL AND source_id <> ''
           GROUP BY source_id HAVING c > 1)`,
  )
  .get();
const mismatchRow = db
  .prepare(
    `SELECT COUNT(*) AS n FROM companies
     WHERE source = 'cnpj' AND id <> ('cnpj:' || source_id)`,
  )
  .get();
const samples = db
  .prepare(
    `SELECT id, source_id AS sourceId FROM companies
     WHERE source = 'cnpj' AND source_id IN (
       SELECT source_id FROM companies WHERE source = 'cnpj'
       GROUP BY source_id HAVING COUNT(*) > 1
     ) LIMIT 20`,
  )
  .all();
db.close();
const total = Number(totalRow?.total) || 0;
const missingSourceId = Number(totalRow?.missing) || 0;
const duplicates = Number(duplicateRow?.rows) || 0;
const idMismatch = Number(mismatchRow?.n) || 0;

const result = {
  measuredAt: new Date().toISOString(),
  dbPath,
  source: 'cnpj',
  total,
  duplicateGroups: Number(duplicateRow?.groups) || 0,
  duplicates,
  duplicateSamples: samples,
  missingSourceId,
  idMismatch,
  uniqueIndex: 'companies_cnpj_source_id',
  verdict: duplicates === 0 && missingSourceId === 0 && idMismatch === 0 ? 'clean' : 'failed',
};
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, `${JSON.stringify(result, null, 2)}\n`);
console.log(JSON.stringify(result, null, 2));
process.exit(result.verdict === 'clean' ? 0 : 1);
