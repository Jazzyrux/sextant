#!/usr/bin/env node
/**
 * Finish the SIRENE load, alone, in the background.
 *
 * The full register is ~11 M rows. A run that loses rows to a lock does not say
 * so, so this watcher does not trust the log: it compares what the import says
 * it read with what the book actually holds, repairs the difference by a clean
 * second pass, rebuilds the indexes dropped for the bulk load, promotes the
 * source into the book the app reads, and writes one receipt.
 *
 *   node scripts/census-watch.mjs --business D:/sextant-db/business.sqlite \
 *     --census D:/sextant-db/census.sqlite --file D:/sextant-db/downloads/sirene.zip
 *
 * It waits for `.gev/sirene-full.log` to end, so it can be started while the
 * import is still running. Everything it does is idempotent: re-running it
 * after a failure resumes at the first step that did not complete.
 */

import { execFileSync, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { DatabaseSync } from 'node:sqlite';

const { values } = parseArgs({
  options: {
    business: { type: 'string', default: 'D:/sextant-db/business.sqlite' },
    census: { type: 'string', default: 'D:/sextant-db/census.sqlite' },
    file: { type: 'string', default: 'D:/sextant-db/downloads/sirene.zip' },
    log: { type: 'string', default: '.gev/sirene-full.log' },
    receipt: { type: 'string', default: '.gev/census-sirene.receipt.json' },
    'indexes': { type: 'string', default: '.gev/census-indexes.json' },
    'skip-import': { type: 'boolean', default: false },
  },
});

const census = resolve(values.census);
const logPath = resolve(values.log);
const receiptPath = resolve(values.receipt);
const indexesPath = resolve(values.indexes);
const startedAt = new Date().toISOString();

const say = (message) =>
  console.error(`[watch ${new Date().toISOString().slice(11, 19)}] ${message}`);

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

function openBook(path, readOnly = false) {
  const db = new DatabaseSync(path, { readOnly });
  db.exec('PRAGMA busy_timeout = 300000');
  return db;
}

function countSource(source) {
  const db = openBook(census, true);
  try {
    return db
      .prepare('SELECT COUNT(*) AS n FROM companies WHERE source = ?')
      .get(source).n;
  } finally {
    db.close();
  }
}

function waitForImportToEnd(timeoutMs = 3 * 3600_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (existsSync(logPath)) {
      const log = readFileSync(logPath, 'utf8');
      if (/\nexit=\d+/.test(log)) return log;
    }
    sleep(20_000);
  }
  throw new Error("L'import SIRENE n'a pas rendu la main dans le délai imparti.");
}

/** The final JSON block the importer prints, or null when it failed. */
function finalResult(log) {
  const start = log.lastIndexOf('\n{\n  "product"');
  if (start === -1) return null;
  const end = log.indexOf('\n}', start);
  if (end === -1) return null;
  try {
    return JSON.parse(log.slice(start + 1, end + 2));
  } catch {
    return null;
  }
}

function dropSirene() {
  const db = openBook(census);
  try {
    db.exec('PRAGMA busy_timeout = 300000');
    const removed = db
      .prepare('DELETE FROM companies WHERE source = ?')
      .run('sirene').changes;
    say(`reprise propre : ${removed.toLocaleString('fr-FR')} lignes SIRENE supprimées`);
  } finally {
    db.close();
  }
}

function importSirene() {
  say('reprise complète de l’import SIRENE');
  const result = spawnSync(
    process.execPath,
    [
      'scripts/census-import.mjs',
      '--product',
      'sirene',
      '--batch-size',
      '50000',
      '--file',
      values.file,
      '--db',
      census,
    ],
    {
      stdio: 'inherit',
      env: { ...process.env, GEV_STORE_SKIP_INDEXES: '1' },
    },
  );
  if (result.status !== 0)
    throw new Error(`L'import SIRENE a échoué (code ${result.status}).`);
}

function rebuildIndexes() {
  if (!existsSync(indexesPath)) {
    say('aucun fichier d’index sauvegardé : reconstruction ignorée');
    return 0;
  }
  const defs = JSON.parse(readFileSync(indexesPath, 'utf8'));
  const db = openBook(census);
  try {
    db.exec('PRAGMA busy_timeout = 300000');
    const present = new Set(
      db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'index'")
        .all()
        .map((row) => row.name),
    );
    let built = 0;
    for (const { name, sql } of defs) {
      if (!sql || present.has(name)) continue;
      const begin = Date.now();
      db.exec(sql);
      built += 1;
      say(`index ${name} reconstruit en ${Math.round((Date.now() - begin) / 1000)} s`);
    }
    db.exec('ANALYZE');
    return built;
  } finally {
    db.close();
  }
}

function promote() {
  say('promotion vers le livre mère');
  const output = execFileSync(
    process.execPath,
    [
      'scripts/promote-census.mjs',
      '--apply',
      '--source',
      'sirene',
      '--keep-indexes',
      '--business',
      values.business,
      '--census',
      census,
    ],
    { encoding: 'utf8', env: process.env },
  );
  return output;
}

/**
 * The record of the source, read by `/api/businesses/completeness`.
 *
 * A run started before the cap flags were fixed leaves `limit`/`truncated` on
 * the slot; correcting them here is what stops the panel from calling a complete
 * register "plafonné à 2 000 000".
 */
function recordSource(rows) {
  const path = resolve('.gev/agents/census-corps.json');
  if (!existsSync(path)) return false;
  const state = JSON.parse(readFileSync(path, 'utf8'));
  const country = state.countries?.FR;
  if (!country) return false;
  const slot = country.products?.sirene;
  if (!slot) return false;
  slot.status = 'imported';
  slot.imported = rows;
  slot.truncated = false;
  slot.limit = null;
  slot.note = null;
  slot.lastError = null;
  slot.finishedAt = Date.now();
  writeFileSync(path, JSON.stringify(state, null, 2));
  return true;
}

function measure() {
  const censusDb = openBook(census, true);
  const businessDb = openBook(values.business, true);
  try {
    const totalInCensus = censusDb
      .prepare("SELECT COUNT(*) AS n FROM companies WHERE source = 'sirene'")
      .get().n;
    const promoted = businessDb
      .prepare("SELECT COUNT(*) AS n FROM companies WHERE source = 'sirene'")
      .get().n;
    const aliases = businessDb
      .prepare('SELECT COUNT(*) AS n FROM company_aliases')
      .get().n;
    return { totalInCensus, promoted, aliases };
  } finally {
    censusDb.close();
    businessDb.close();
  }
}

const receipt = { startedAt, file: values.file, census, business: values.business };

try {
  if (!values['skip-import']) {
    say('attente de la fin de l’import SIRENE');
    const log = waitForImportToEnd();
    const result = finalResult(log);
    receipt.import = result;
    if (!result)
      throw new Error("Le journal d'import ne contient pas de résultat exploitable.");
    const expected = Math.max(0, Number(result.read) - Number(result.skipped || 0));
    let actual = countSource('sirene');
    say(`import : ${result.read.toLocaleString('fr-FR')} lues, ${actual.toLocaleString('fr-FR')} en base (attendu ${expected.toLocaleString('fr-FR')})`);
    if (actual < expected) {
      say('lignes manquantes : reprise propre');
      dropSirene();
      importSirene();
      actual = countSource('sirene');
      receipt.repairedTo = actual;
      say(`après reprise : ${actual.toLocaleString('fr-FR')} lignes`);
    }
    receipt.rowsInCensus = actual;
  }

  receipt.recorded = recordSource(receipt.repairedTo || receipt.rowsInCensus || 0);
  receipt.indexesRebuilt = rebuildIndexes();
  receipt.promotion = promote();
  Object.assign(receipt, measure());
  receipt.consistent = receipt.totalInCensus === receipt.promoted;
  receipt.finishedAt = new Date().toISOString();
  mkdirSync(resolve(receiptPath, '..'), { recursive: true });
  writeFileSync(receiptPath, JSON.stringify(receipt, null, 2));
  say(
    `terminé : ${receipt.totalInCensus.toLocaleString('fr-FR')} au recensement, ${receipt.promoted.toLocaleString('fr-FR')} promues, cohérent=${receipt.consistent}`,
  );
} catch (error) {
  receipt.error = String(error?.message || error);
  receipt.finishedAt = new Date().toISOString();
  mkdirSync(resolve(receiptPath, '..'), { recursive: true });
  writeFileSync(receiptPath, JSON.stringify(receipt, null, 2));
  say(`échec : ${receipt.error}`);
  process.exit(1);
}
