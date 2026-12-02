#!/usr/bin/env node
/**
 * Ingère un agrégat officiel daté dans `reference_aggregates`.
 *
 * La valeur, la période et la date de publication sont lues dans le classeur
 * officiel — jamais recopiées dans le code. Le hub ne fait ensuite qu'un SELECT
 * sur cette table ; si l'ingestion n'a pas eu lieu, l'agrégat revient en erreur
 * explicite au lieu d'afficher un chiffre.
 *
 *   node scripts/ingest-abs-aggregate.mjs \
 *     --file .gev/datasets/au/8165DC01.xlsx \
 *     --db D:/sextant-db/census.sqlite
 */

import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

// `xlsx` est un paquet CommonJS : l'API (readFile, utils) vit sur l'export par
// défaut, absent d'un import d'espace de noms en ESM.
const XLSX = createRequire(import.meta.url)('xlsx');

const args = new Map();
const argv = process.argv.slice(2);
for (let index = 0; index < argv.length; index += 1) {
  if (!argv[index].startsWith('--')) continue;
  const key = argv[index].slice(2);
  const value = argv[index + 1]?.startsWith('--') ? 'true' : argv[index + 1];
  args.set(key, value);
  if (value !== 'true') index += 1;
}

const FILE = resolve(args.get('file') || '.gev/datasets/au/8165DC01.xlsx');
const DB = resolve(args.get('db') || process.env.GEV_CENSUS_DB || 'D:/sextant-db/census.sqlite');
const SHEET = args.get('sheet') || 'Table 4';
const GEOGRAPHY = args.get('geography') || 'Australia';
// 1-based : colonne « Businesses at end of period » du bloc de période.
const VALUE_COLUMN = Number(args.get('value-column') || 10);
const AGGREGATE_ID = args.get('id') || 'abs-8165dc01-table4-australia';
const URL =
  args.get('url') ||
  'https://www.abs.gov.au/statistics/economy/business-indicators/counts-australian-businesses-including-entries-and-exits/jul2022-jun2026/8165DC01.xlsx';
const LICENCE = args.get('licence') || 'CC BY 4.0';
const UNIT = args.get('unit') || 'entreprises actives';

if (!existsSync(FILE)) {
  console.error(`classeur absent : ${FILE}`);
  process.exit(1);
}

const workbook = XLSX.readFile(FILE, { cellDates: true });
const sheet = workbook.Sheets[SHEET];
if (!sheet) {
  console.error(`onglet absent : ${SHEET} (présents : ${workbook.SheetNames.join(', ')})`);
  process.exit(1);
}

const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: null });

/** Période de tête de bloc : « 2025-26 », « 2024-25 », … Les blocs sont
 *  empilés verticalement ; on prend le plus récent, jamais le premier. */
const PERIOD = /^\d{4}-\d{2}$/;
const periods = [];
for (let index = 0; index < rows.length; index += 1) {
  const label = String(rows[index]?.[0] ?? '').trim();
  if (PERIOD.test(label)) periods.push({ label, row: index });
}
if (!periods.length) {
  console.error('aucune période (AAAA-AA) trouvée dans la feuille');
  process.exit(1);
}
periods.sort((left, right) => left.label.localeCompare(right.label));
const latest = periods[periods.length - 1];
const period = latest.label;
const blockStart = latest.row;
const blockEnd = periods.find((entry) => entry.row > blockStart)?.row ?? rows.length;

let geographyRow = null;
for (let index = blockStart; index < blockEnd; index += 1) {
  const label = String(rows[index]?.[0] ?? '').trim();
  if (label.toLowerCase() === GEOGRAPHY.toLowerCase()) {
    geographyRow = rows[index];
    break;
  }
}
if (!geographyRow) {
  console.error(`ligne « ${GEOGRAPHY} » absente du bloc ${period} (lignes ${blockStart}–${blockEnd})`);
  process.exit(1);
}
console.log(`ligne lue [${period}] : ${JSON.stringify(geographyRow.slice(0, VALUE_COLUMN))}`);

const value = Number(geographyRow[VALUE_COLUMN - 1]);
if (!Number.isFinite(value)) {
  console.error(`valeur non numérique en colonne ${VALUE_COLUMN} : ${geographyRow[VALUE_COLUMN - 1]}`);
  process.exit(1);
}

/** Date de publication : lue dans l'onglet Contents, pas devinée. */
const contentsRows = workbook.Sheets.Contents
  ? XLSX.utils.sheet_to_json(workbook.Sheets.Contents, { header: 1, raw: false, defval: null })
  : [];
let publishedAt = null;
for (const row of contentsRows) {
  const text = row.map((cell) => String(cell ?? '')).join(' ');
  // « Released at 11:30am (Canberra time) 18 August 2026 » : l'heure contient
  // des chiffres, donc on traverse la phrase avant de lire la date.
  const match =
    /Released at[\s\S]{0,80}?(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})/i.exec(text);
  if (!match) continue;
  // La date est écrite en toutes lettres et en heure de Canberra : la
  // reconstruire en UTC décalerait le jour. On garde le jour publié.
  const months = [
    'january', 'february', 'march', 'april', 'may', 'june',
    'july', 'august', 'september', 'october', 'november', 'december',
  ];
  const month = months.indexOf(match[2].toLowerCase());
  if (month >= 0) {
    publishedAt = `${match[3]}-${String(month + 1).padStart(2, '0')}-${String(Number(match[1])).padStart(2, '0')}`;
    break;
  }
}
if (!publishedAt) console.warn('date de publication introuvable dans Contents — publiée à null');

/** Fin de période : « 2025-26 » → 30 juin 2026. */
const asOf = `${Number(period.slice(0, 4)) + 1}-06-30`;

const db = new DatabaseSync(DB);
db.exec('PRAGMA busy_timeout = 120000');
db.exec(`
  CREATE TABLE IF NOT EXISTS reference_aggregates (
    id TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    operator TEXT,
    country TEXT,
    unit TEXT,
    value REAL NOT NULL,
    period TEXT,
    as_of TEXT,
    published_at TEXT,
    url TEXT,
    licence TEXT,
    source_file TEXT,
    fetched_at TEXT NOT NULL,
    evidence TEXT
  )
`);
db.prepare(
  `INSERT INTO reference_aggregates
     (id, label, operator, country, unit, value, period, as_of, published_at, url, licence, source_file, fetched_at, evidence)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
   ON CONFLICT(id) DO UPDATE SET
     value = excluded.value,
     period = excluded.period,
     as_of = excluded.as_of,
     published_at = excluded.published_at,
     fetched_at = excluded.fetched_at,
     evidence = excluded.evidence`,
).run(
  AGGREGATE_ID,
  `${SHEET} — ${GEOGRAPHY}, période ${period}`,
  'Australian Bureau of Statistics',
  'AU',
  UNIT,
  value,
  period,
  asOf,
  publishedAt,
  URL,
  LICENCE,
  FILE,
  new Date().toISOString(),
  `lu dans ${SHEET}, bloc ${period}, colonne ${VALUE_COLUMN}`,
);
const stored = db.prepare('SELECT * FROM reference_aggregates WHERE id = ?').get(AGGREGATE_ID);
db.close();

console.log(
  JSON.stringify(
    {
      id: stored.id,
      value: stored.value,
      period: stored.period,
      as_of: stored.as_of,
      published_at: stored.published_at,
      db: DB,
    },
    null,
    2,
  ),
);
