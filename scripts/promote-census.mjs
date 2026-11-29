#!/usr/bin/env node
/**
 * Promouvoir le recensement (`.gev/census.sqlite`) vers le livre mère lu par
 * Sextant (`.gev/business.sqlite`).
 *
 * Le recensement est le livre d'acquisition complet : 28,8 M de lignes, 33 Go.
 * Jusqu'ici cette passe ne copiait qu'un lot de 50 000 lignes par source
 * (`DEFAULT_PLAN`), ce qui faisait passer huit registres complets pour des
 * registres entiers dans l'application. Le plafond par source a disparu : la
 * passe copie tout ce que le recensement contient.
 *
 * Quatre garde-fous remplacent le plafond :
 *
 *  - **Reprise.** Un curseur `rowid` est écrit après chaque lot dans
 *    `.gev/census-promotion-state.json` ; une passe interrompue reprend au lot
 *    suivant sans réinsérer les lignes déjà copiées.
 *  - **Espace disque.** La passe s'arrête avant de descendre sous
 *    `--min-free-bytes` (4 Go par défaut) et le dit, au lieu de remplir le
 *    disque de l'utilisateur.
 *  - **Idempotence.** `INSERT OR IGNORE` sur la clé primaire : relancer ne
 *    duplique pas. Les quasi-doublons de nom relèvent du moteur de fusion
 *    (`/api/businesses/merge`), pas de la copie.
 *  - **Mode rapide.** Les index secondaires sont supprimés pendant la copie et
 *    reconstruits ensuite : 36 000 lignes/s au lieu de 1 500, mesuré sur cette
 *    machine. `--keep-indexes` garde l'ancien comportement.
 *
 *   node scripts/promote-census.mjs                  # dry-run : plan et volumes
 *   node scripts/promote-census.mjs --apply          # copie tout
 *   node scripts/promote-census.mjs --apply --limit 100000   # lot de mesure
 *   node scripts/promote-census.mjs --apply --source japan-nta
 *   node scripts/promote-census.mjs --reindex        # reconstruire les index seuls
 *
 * Chaque source terminée écrit une ligne `census-promotion` dans `data_loads`
 * et un reçu `.gev/census-promotion.json`.
 */

import {
  existsSync,
  mkdirSync,
  readFileSync,
  statfsSync,
  writeFileSync,
} from 'node:fs';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { DatabaseSync } from 'node:sqlite';

const { values } = parseArgs({
  options: {
    apply: { type: 'boolean', default: false },
    source: { type: 'string' },
    limit: { type: 'string' },
    'batch-size': { type: 'string', default: '50000' },
    'min-free-bytes': { type: 'string', default: String(4 * 1024 ** 3) },
    'keep-indexes': { type: 'boolean', default: false },
    reindex: { type: 'boolean', default: false },
    business: { type: 'string' },
    census: { type: 'string' },
    receipt: { type: 'string' },
    state: { type: 'string' },
    reset: { type: 'boolean', default: false },
    help: { type: 'boolean', default: false },
  },
});

if (values.help) {
  console.log(
    [
      'Usage: node scripts/promote-census.mjs [--apply] [--source id] [--limit n]',
      '       [--batch-size n] [--min-free-bytes n] [--keep-indexes] [--reindex]',
      '       [--business file] [--census file] [--receipt file] [--state file] [--reset]',
      '',
      'Sans --apply : affiche le plan et ne touche à rien.',
      'Sans --limit : copie tout le recensement (aucun plafond par source).',
      'Sans --source : copie toutes les sources.',
    ].join('\n'),
  );
  process.exit(0);
}

const businessPath = resolve(
  values.business || process.env.GEV_BUSINESS_DB || '.gev/business.sqlite',
);
const censusPath = resolve(
  values.census || process.env.GEV_CENSUS_DB || '.gev/census.sqlite',
);
const receiptPath = resolve(values.receipt || '.gev/census-promotion.json');
const statePath = resolve(values.state || '.gev/census-promotion-state.json');
const batchSize = Math.max(
  100,
  Math.min(100_000, Number(values['batch-size']) || 50_000),
);
const minFreeBytes = Math.max(0, Number(values['min-free-bytes']) || 0);

if (!existsSync(businessPath)) {
  console.error(`Livre mère absent : ${businessPath}`);
  process.exit(1);
}
if (!existsSync(censusPath)) {
  console.error(`Recensement absent : ${censusPath}`);
  process.exit(1);
}

function freeBytes(path) {
  try {
    const stats = statfsSync(path);
    return Number(stats.bavail) * Number(stats.bsize);
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}

function readState() {
  if (values.reset || !existsSync(statePath))
    return { lastRowid: 0, perSource: {} };
  try {
    const parsed = JSON.parse(readFileSync(statePath, 'utf8'));
    if (!parsed || typeof parsed !== 'object') throw new Error('bad state');
    return {
      lastRowid: Math.max(0, Number(parsed.lastRowid) || 0),
      perSource:
        parsed.perSource && typeof parsed.perSource === 'object'
          ? parsed.perSource
          : {},
    };
  } catch {
    return { lastRowid: 0, perSource: {} };
  }
}

function saveState(state) {
  mkdirSync(dirname(statePath), { recursive: true });
  writeFileSync(
    statePath,
    `${JSON.stringify({ version: 1, ...state }, null, 2)}\n`,
  );
}

function sqlString(value) {
  return String(value).replace(/'/g, "''");
}

const db = new DatabaseSync(businessPath);
db.exec('PRAGMA busy_timeout = 30000');
db.exec('PRAGMA journal_mode = WAL');
db.exec(`ATTACH DATABASE '${sqlString(censusPath)}' AS census`);

const indexDdl = db
  .prepare(
    "SELECT name, sql FROM sqlite_master WHERE type='index' AND tbl_name='companies' AND sql IS NOT NULL",
  )
  .all();

if (values.reindex) {
  const started = Date.now();
  for (const row of indexDdl) db.exec(row.sql);
  console.log(
    JSON.stringify(
      {
        reindexed: indexDdl.map((row) => row.name),
        elapsedMs: Date.now() - started,
      },
      null,
      2,
    ),
  );
  db.close();
  process.exit(0);
}

const businessColumns = db
  .prepare('PRAGMA table_info(companies)')
  .all()
  .map((column) => column.name);
const censusColumns = db
  .prepare('PRAGMA census.table_info(companies)')
  .all()
  .map((column) => column.name);
if (businessColumns.join('|') !== censusColumns.join('|')) {
  console.error('Les schémas companies diffèrent : promotion refusée.');
  console.error({ businessColumns, censusColumns });
  process.exit(1);
}

const totals = db
  .prepare(
    'SELECT source, COUNT(*) AS n FROM census.companies GROUP BY source ORDER BY n DESC',
  )
  .all();
const promoted = Object.fromEntries(
  db
    .prepare('SELECT source, COUNT(*) AS n FROM companies GROUP BY source')
    .all()
    .map((row) => [row.source, row.n]),
);
const maxRowid = db
  .prepare('SELECT COALESCE(MAX(rowid), 0) AS n FROM census.companies')
  .get().n;

const selected = values.source
  ? totals.filter((row) => row.source === values.source)
  : totals;
if (!selected.length) {
  console.error(
    values.source
      ? `Source absente du recensement : ${values.source}`
      : 'Le recensement ne contient aucune entreprise.',
  );
  process.exit(1);
}

const limit = Math.max(0, Number(values.limit) || 0);
const plan = selected.map((row) => ({
  source: row.source,
  totalInCensus: row.n,
  promoted: promoted[row.source] || 0,
}));

if (!values.apply) {
  console.log(
    JSON.stringify(
      {
        applied: false,
        businessPath,
        censusPath,
        maxRowid,
        batchSize,
        limit: limit || null,
        minFreeBytes,
        fast: !values['keep-indexes'],
        plan,
        freeBytes: freeBytes(dirname(businessPath)),
      },
      null,
      2,
    ),
  );
  db.close();
  process.exit(0);
}

const fast = !values['keep-indexes'];
if (fast) {
  const started = Date.now();
  for (const row of indexDdl) db.exec(`DROP INDEX IF EXISTS ${row.name}`);
  console.log(
    `index secondaires supprimés (${indexDdl.length}) en ${Date.now() - started} ms`,
  );
}
db.exec('PRAGMA synchronous = OFF');

const state = readState();
const startedAt = new Date().toISOString();
let lastRowid = state.lastRowid;
let copied = 0;
let written = 0;
const perSource = { ...state.perSource };

const batchCursor = db.prepare(`
  SELECT rowid AS rid FROM census.companies
  WHERE rowid > ? AND (? IS NULL OR source = ?)
  ORDER BY rowid
  LIMIT ?
`);
const insertBatch = db.prepare(`
  INSERT OR IGNORE INTO companies
  SELECT c.* FROM census.companies c
  WHERE c.rowid > ? AND c.rowid <= ?
    AND (? IS NULL OR c.source = ?)
    AND NOT EXISTS (SELECT 1 FROM companies b WHERE b.id = c.id)
  ORDER BY c.rowid
`);
const batchSources = db.prepare(`
  SELECT source, COUNT(*) AS n FROM census.companies
  WHERE rowid > ? AND rowid <= ?
  GROUP BY source
`);

const sourceFilter = values.source || null;
let stopped = null;
let reindexed = false;

function reindex() {
  if (!fast || reindexed) return;
  const started = Date.now();
  for (const row of indexDdl) db.exec(row.sql);
  reindexed = true;
  console.log(
    `index reconstruits (${indexDdl.length}) en ${Date.now() - started} ms`,
  );
}

try {
  // One sequential pass in rowid order: faster than nine per-source scans and
  // resumable to the exact row.
  for (;;) {
    if (limit && copied >= limit) {
      stopped = 'limit';
      break;
    }
    const free = freeBytes(dirname(businessPath));
    if (free < minFreeBytes + batchSize * 2048) {
      stopped = `free-space:${Math.round(free / 1e6)}MB`;
      break;
    }
    const rows = Math.min(batchSize, limit ? limit - copied : batchSize);
    const batch = batchCursor.all(lastRowid, sourceFilter, sourceFilter, rows);
    if (!batch.length) {
      stopped = 'end';
      break;
    }
    const from = lastRowid;
    const to = Number(batch[batch.length - 1].rid);
    // `OR IGNORE` skips rows already in the book, so the cursor always comes
    // from the census rows themselves, never from what the insert wrote.
    const result = insertBatch.run(from, to, sourceFilter, sourceFilter);
    written += Number(result.changes) || 0;
    for (const row of batchSources.all(from, to)) {
      perSource[row.source] = (perSource[row.source] || 0) + row.n;
    }
    copied += batch.length;
    lastRowid = to;
    saveState({
      lastRowid,
      perSource,
      startedAt,
      updatedAt: new Date().toISOString(),
    });
    if (copied % (batchSize * 10) === 0) {
      db.exec('PRAGMA wal_checkpoint(PASSIVE)');
      console.log(
        `progression ${copied.toLocaleString('fr-FR')} lignes · ${Math.round(freeBytes(dirname(businessPath)) / 1e9)} Go libres`,
      );
    }
  }
} finally {
  reindex();
  db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
}

const after = db.prepare('SELECT COUNT(*) AS total FROM companies').get().total;
const finalCounts = db
  .prepare('SELECT source, COUNT(*) AS n FROM companies GROUP BY source ORDER BY n DESC')
  .all();
const now = Date.now();
const recordLoad = db.prepare(`
  INSERT INTO data_loads
    (id, source, label, scope, page, total, extracted, written, status,
     started_at, updated_at, error, page_size, unit)
  VALUES (?, 'census-promotion', ?, ?, 1, NULL, ?, ?, 'done', ?, ?, NULL, NULL, 'companies')
  ON CONFLICT(id) DO UPDATE SET
    label = excluded.label,
    extracted = excluded.extracted,
    written = excluded.written,
    status = 'done',
    updated_at = excluded.updated_at,
    error = NULL
`);
for (const row of finalCounts) {
  if (!perSource[row.source]) continue;
  recordLoad.run(
    `census-promotion:${row.source}`,
    `Recensement → livre mère · ${row.source}`,
    row.source,
    perSource[row.source],
    row.n,
    now,
    Date.now(),
  );
}

const receipt = {
  version: 2,
  applied: true,
  startedAt,
  finishedAt: new Date().toISOString(),
  businessPath,
  censusPath,
  batchSize,
  limit: limit || null,
  fast,
  reindexed,
  stopped,
  lastRowid,
  maxRowid,
  copied,
  written,
  total: after,
  freeBytesAfter: freeBytes(dirname(businessPath)),
  perSource: finalCounts,
};
mkdirSync(dirname(receiptPath), { recursive: true });
writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`, 'utf8');
db.close();

console.log(JSON.stringify(receipt, null, 2));
