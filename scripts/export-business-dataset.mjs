#!/usr/bin/env node
/**
 * Export the book as a commercial dataset with provenance and a quality tier.
 *
 *   node scripts/export-business-dataset.mjs --db .gev/business-norway.sqlite --out .gev/exports
 *   node scripts/export-business-dataset.mjs --db .gev/business-norway.sqlite --limit 50000
 *
 * Two files are written: a CSV for spreadsheets and CRM imports, and a gzipped
 * JSONL with the full record and its provenance. A manifest records the counts,
 * the licences, the model version and the exact rules used for `sellable_tier`.
 *
 * The score is a packaging heuristic, not a claim of legal clearance. A row is
 * exportable only when its source licence permits commercial reuse; the caller
 * still has to honour attribution and personal-data obligations.
 */

import {
  createWriteStream,
  existsSync,
  mkdirSync,
  writeFileSync,
} from 'node:fs';
import { createGzip } from 'node:zlib';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { openBusinessStore } from '../services/starnet/agents/store.js';
import { sectorModelInfo } from '../services/starnet/agents/sectorModel.js';

const { values } = parseArgs({
  options: {
    db: { type: 'string', default: '.gev/business-norway.sqlite' },
    out: { type: 'string', default: '.gev/exports' },
    limit: { type: 'string', default: '0' },
    batch: { type: 'string', default: '5000' },
  },
});

const dbPath = resolve(values.db);
if (!existsSync(dbPath)) {
  console.error(
    `export-business-dataset: missing ${dbPath}; run ingest-register.mjs first`,
  );
  process.exit(1);
}
const outDir = resolve(values.out);
mkdirSync(outDir, { recursive: true });
const limit = Math.max(0, Number(values.limit) || 0);
const batchSize = Math.max(500, Number(values.batch) || 5000);
const store = openBusinessStore({ file: dbPath });

const LICENCES = {
  brreg: {
    name: 'NLOD 2.0',
    commercial: true,
    attribution: 'Brønnøysundregistrene',
  },
  osm: {
    name: 'ODbL 1.0',
    commercial: true,
    attribution: '© OpenStreetMap contributors',
  },
  gleif: { name: 'CC0 1.0', commercial: true, attribution: 'GLEIF' },
  annuaire: {
    name: 'Licence Ouverte 2.0',
    commercial: true,
    attribution: 'DINUM / data.gouv.fr',
  },
  sec: {
    name: 'Public domain (US)',
    commercial: true,
    attribution: 'SEC EDGAR',
  },
};

function licenceFor(source) {
  return (
    LICENCES[source] || {
      name: 'Unknown — review before resale',
      commercial: false,
      attribution: source || 'unknown',
    }
  );
}

function score(row, licence) {
  let points = 0;
  if (row.name) points += 15;
  if (row.sourceId) points += 10;
  if (row.country) points += 10;
  if (row.city) points += 5;
  if (row.address) points += 10;
  if (row.phone || row.email || row.website) points += 10;
  if (row.employees != null) points += 10;
  if (row.sector && row.sector !== 'other') points += 10;
  if (row.founded) points += 5;
  if (row.lat != null && row.lon != null) points += 10;
  if (row.description) points += 5;
  const tier = points >= 80 ? 'A' : points >= 55 ? 'B' : 'C';
  return {
    score: points,
    tier,
    exportable: Boolean(
      licence.commercial && row.name && row.country && row.sourceId,
    ),
  };
}

function csvCell(value) {
  if (value === null || value === undefined) return '';
  const text = String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

const aliases = {
  source_id: 'sourceId',
  legal_name: 'legalName',
  postal_code: 'postalCode',
  revenue_currency: 'revenueCurrency',
};

const columns = [
  'id',
  'source',
  'source_id',
  'registry',
  'name',
  'legal_name',
  'country',
  'city',
  'postal_code',
  'address',
  'lat',
  'lon',
  'sector',
  'subsector',
  'industry',
  'website',
  'phone',
  'email',
  'employees',
  'founded',
  'revenue',
  'revenue_currency',
  'description',
  'completeness',
  'confidence',
  'sellable_score',
  'sellable_tier',
  'exportable',
  'licence',
  'attribution',
];

const csvPath = join(outDir, 'companies.csv');
const jsonlPath = join(outDir, 'companies.jsonl.gz');
const manifestPath = join(outDir, 'manifest.json');
const csv = createWriteStream(csvPath);
const jsonl = createWriteStream(jsonlPath);
const gzip = createGzip({ level: 6 });
gzip.pipe(jsonl);
csv.write(`${columns.join(',')}\n`);

let written = 0;
let exportable = 0;
let bytes = 0;
const byTier = { A: 0, B: 0, C: 0 };
const bySector = {};
const byCountry = {};
const byLicence = {};
const started = Date.now();

for await (const rows of store.iterate({ batchSize })) {
  for (const row of rows) {
    if (limit && written >= limit) break;
    const licence = licenceFor(row.source);
    const quality = score(row, licence);
    const record = {
      ...row,
      sellable_score: quality.score,
      sellable_tier: quality.tier,
      exportable: quality.exportable,
      licence: licence.name,
      attribution: licence.attribution,
    };
    csv.write(
      `${columns
        .map((column) => csvCell(record[aliases[column] || column]))
        .join(',')}\n`,
    );
    const line = `${JSON.stringify(record)}\n`;
    bytes += Buffer.byteLength(line);
    gzip.write(line);
    written += 1;
    if (quality.exportable) exportable += 1;
    byTier[quality.tier] += 1;
    bySector[row.sector || 'other'] =
      (bySector[row.sector || 'other'] || 0) + 1;
    byCountry[row.country || '??'] = (byCountry[row.country || '??'] || 0) + 1;
    byLicence[licence.name] = (byLicence[licence.name] || 0) + 1;
  }
  if (limit && written >= limit) break;
  if (written % 100_000 === 0)
    console.log(`${written.toLocaleString('fr-FR')} lignes exportées…`);
}
csv.end();
gzip.end();
await Promise.all([
  new Promise((resolvePromise) => csv.on('close', resolvePromise)),
  new Promise((resolvePromise) => jsonl.on('close', resolvePromise)),
]);
store.close();

const manifest = {
  generatedAt: new Date().toISOString(),
  database: dbPath,
  files: {
    csv: { path: csvPath, rows: written },
    jsonl: { path: jsonlPath, rows: written, uncompressedBytes: bytes },
  },
  rows: { total: written, exportable },
  byTier,
  bySector,
  byCountry,
  byLicence,
  sectorModel: sectorModelInfo(),
  scoring:
    'name 15, source id 10, country 10, city 5, address 10, one contact 10, employees 10, sector 10, founded 5, coordinates 10, description 5; A ≥ 80, B ≥ 55, C below',
  notes:
    'Exportable means the source licence permits commercial reuse and the row has a name, a country and a source id. Attribution and personal-data duties still apply; coordinates are only present when the source published them.',
};
writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(
  `${written.toLocaleString('fr-FR')} lignes · ${exportable.toLocaleString('fr-FR')} exportables · ${Math.round((Date.now() - started) / 1000)} s`,
);
console.log(`${csvPath}\n${jsonlPath}\n${manifestPath}`);
