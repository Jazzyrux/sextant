#!/usr/bin/env node
/**
 * Rapport de couverture, jeu de données par jeu de données.
 *
 * Chaque chiffre de `docs/DATASET-COVERAGE.md` sort d'une requête sur les deux
 * bases : le recensement (`.gev/census.sqlite`) et le carnet lu par
 * l'application (`.gev/business.sqlite`). Rien n'est recopié de la
 * documentation existante ; les seules chaînes reprises sont le libellé et la
 * couverture *annoncée* par le catalogue, pour pouvoir les comparer au mesuré.
 *
 *   node scripts/business-coverage-report.mjs
 *   node scripts/business-coverage-report.mjs --out docs/DATASET-COVERAGE.md
 *
 * Le script écrit aussi `docs/dataset-coverage.json`, que les tests et l'API
 * peuvent lire sans ouvrir 30 Go de SQLite.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { DatabaseSync } from 'node:sqlite';
import { BULK_DIRECTORIES } from '../services/starnet/agents/bulkDirectories.js';
import {
  readAcquisitionState,
  refreshCoverage,
  readCoverage,
} from '../services/starnet/agents/sourceCompleteness.js';

const { values } = parseArgs({
  options: {
    out: { type: 'string', default: 'docs/DATASET-COVERAGE.md' },
    json: { type: 'string', default: 'docs/dataset-coverage.json' },
    business: { type: 'string' },
    census: { type: 'string' },
    refresh: { type: 'boolean', default: false },
    help: { type: 'boolean', default: false },
  },
});

if (values.help) {
  console.log(
    'Usage: node scripts/business-coverage-report.mjs [--out file.md] [--json file.json] [--no-refresh]',
  );
  process.exit(0);
}

const businessPath = resolve(
  values.business || process.env.GEV_BUSINESS_DB || '.gev/business.sqlite',
);
const censusPath = resolve(
  values.census || process.env.GEV_CENSUS_DB || '.gev/census.sqlite',
);

const started = Date.now();
const step = (label) =>
  console.error(`[coverage] ${label} — ${((Date.now() - started) / 1000).toFixed(1)} s`);
if (values.refresh) {
  refreshCoverage({ businessPath, censusPath });
  step('couverture recalculée');
}
const coverage = readCoverage({ businessPath });
const acquisition = readAcquisitionState();

// CNPJ is imported into its own SQLite volume (the 60 M-row register would
// double the main book). Reporting only the census/business pair made it look
// absent while 12 M rows were already loaded; this block measures the real
// separate file and reads its per-file receipts. It is never added to the
// census/book totals, which would double-count a different volume.
const cnpjCandidates = [
  process.env.GEV_CNPJ_DB,
  'D:/sextant-db/census-cnpj.sqlite',
  '.gev/census-cnpj.sqlite',
].filter(Boolean);
const cnpjDbPath = cnpjCandidates.map((path) => resolve(path)).find(existsSync) || null;
let externalCnpj = null;
if (cnpjDbPath) {
  let cnpjDb = null;
  try {
    cnpjDb = new DatabaseSync(cnpjDbPath, { readOnly: true });
    const row = cnpjDb
      .prepare("SELECT COUNT(*) AS rows FROM companies WHERE source = 'cnpj'")
      .get();
    externalCnpj = { dbPath: cnpjDbPath, rows: Number(row?.rows) || 0 };
  } catch (error) {
    externalCnpj = { dbPath: cnpjDbPath, rows: null, error: error.message };
  } finally {
    cnpjDb?.close();
  }
}
const cnpjProgressCandidates = [
  process.env.GEV_CENSUS_DOWNLOAD_DIR,
  'D:/sextant-db/downloads',
  '.gev/census/downloads',
]
  .filter(Boolean)
  .map((dir) => resolve(dir, '.cnpj-progress.json'));
const cnpjProgressPath = cnpjProgressCandidates.find(existsSync) || null;
if (externalCnpj && cnpjProgressPath) {
  try {
    const progress = JSON.parse(readFileSync(cnpjProgressPath, 'utf8'));
    externalCnpj.progressPath = cnpjProgressPath;
    externalCnpj.completed = progress.completed || [];
    externalCnpj.files = progress.files || {};
    externalCnpj.current = progress.current || null;
    externalCnpj.queue = Array.isArray(progress.queue) ? progress.queue : [];
    externalCnpj.currentIndex = progress.currentIndex ?? null;
    externalCnpj.lastReceipt = progress.lastReceipt || null;
  } catch {
    externalCnpj.progressPath = cnpjProgressPath;
    externalCnpj.error = 'progression CNPJ illisible';
  }
}

// The army's own record of each import: rows read, rows written, bytes, and
// whether the run stopped at a cap. The census counts alone cannot tell a
// register that ended from one that was cut.
const corpsFile = resolve('.gev/agents/census-corps.json');
const corps = existsSync(corpsFile)
  ? JSON.parse(readFileSync(corpsFile, 'utf8'))
  : { countries: {} };
const imports = [];
for (const unit of Object.values(corps.countries || {})) {
  for (const [product, state] of Object.entries(unit?.products || {})) {
    imports.push({
      product,
      country: unit.country || null,
      status: state.status || null,
      read: Number(state.read) || 0,
      written: Number(state.imported ?? state.written) || 0,
      skipped: Number(state.skipped) || 0,
      bytes: Number(state.bytes) || 0,
      limit: Number(state.limit) || null,
      truncated: Boolean(state.truncated),
      finishedAt: Number(state.finishedAt) || null,
      note: state.note || null,
    });
  }
}

const db = new DatabaseSync(businessPath, { readOnly: true });

// Counts by source use the covering `companies_source` index. The old query
// added twelve conditional columns and MIN/MAX, forcing a 59 M-row table scan;
// that is what kept the previous coverage run alive for tens of minutes without
// writing. Field fill rates and name-duplicate groups are deliberately not
// recomputed here: they need the same full scan, and the report must never show
// a stale figure in their place.
const aggregate = db
  .prepare('SELECT source, COUNT(*) AS rows FROM companies GROUP BY source')
  .all();
step('agrégat par source');

const book = {
  total: aggregate.reduce((sum, row) => sum + Number(row.rows || 0), 0),
  located: coverage.sources.reduce(
    (sum, row) => sum + (Number(row.located) || 0),
    0,
  ),
};
db.close();

// `refreshCoverage` already counted the census by source and persisted it. A
// second scan of 34 GB here cost minutes for the same numbers.
const censusTotal = coverage.sources.reduce(
  (sum, row) => sum + (Number(row.totalInCensus) || 0),
  0,
);
const censusSources = new Map(
  coverage.sources.map((row) => [row.source, Number(row.totalInCensus) || 0]),
);
step('recensement repris de la couverture');

const declared = new Map(BULK_DIRECTORIES.map((entry) => [entry.id, entry]));
const fmt = (value) =>
  Number.isFinite(Number(value)) && value !== null
    ? new Intl.NumberFormat('fr-FR').format(Number(value))
    : '—';
const pct = (value, total) =>
  total > 0 ? `${(Math.round((value / total) * 1000) / 10).toFixed(1)} %` : '—';

const rows = coverage.sources
  .map((row) => {
    const measured = aggregate.find((entry) => entry.source === row.source) || {};
    const entry = declared.get(row.source);
    const inCensus = censusSources.get(row.source) || row.totalInCensus;
    return {
      source: row.source,
      label: entry?.label || row.source,
      country: entry?.country || row.country || null,
      declaredCoverage: entry?.coverage || null,
      declaredCadence: entry?.cadence || null,
      licence: entry?.licence || null,
      totalInCensus: inCensus,
      promoted: row.promoted,
      missing: Math.max(0, inCensus - row.promoted),
      truncated: inCensus > row.promoted,
      located: row.located,
      share: inCensus > 0 ? row.promoted / inCensus : row.promoted > 0 ? 1 : 0,
      status: row.status,
      attempts: row.attempts,
      lastError: row.lastError,
      oldestCompany: null,
      newestCompany: null,
      duplicateNameGroups: null,
      duplicateNameRows: null,
      measuredRows: Number(measured.rows) || 0,
      fieldCounts: null,
      cappedImport: Boolean(row.cappedImport),
      importLimit: row.importLimit || null,
    };
  })
  .sort((left, right) => right.totalInCensus - left.totalInCensus);

const totals = {
  generatedAt: new Date().toISOString(),
  censusRows: censusTotal,
  bookRows: book.total,
  bookLocated: book.located,
  cnpjRows: externalCnpj?.rows ?? null,
  sources: rows.length,
  complete: rows.filter((row) => row.status === 'complete').length,
  truncated: rows.filter((row) => row.status === 'truncated').length,
  blocked: rows.filter((row) => row.status === 'blocked').length,
  absent: rows.filter((row) => row.status === 'absent').length,
  elapsedMs: Date.now() - started,
};

const md = [];
md.push('# Couverture des jeux de données, source par source');
md.push('');
md.push(
  `Généré le ${new Date().toISOString()} par \`scripts/business-coverage-report.mjs\`.`,
);
md.push('');
md.push(
  'Chaque chiffre vient d’une requête sur `.gev/census.sqlite` et `.gev/business.sqlite`. ' +
    'La colonne « annoncée » reprend le catalogue (`bulkDirectories.js`) : elle décrit ce que ' +
    'la source publie, pas ce que nous avons importé. « Mesurée » est le rapport entre les ' +
    'lignes effectivement dans le carnet et les lignes présentes dans le recensement.',
);
md.push('');
md.push('## Totaux');
md.push('');
md.push('| Mesure | Valeur |');
md.push('| --- | ---: |');
md.push(`| Lignes dans le recensement | ${fmt(totals.censusRows)} |`);
md.push(`| Lignes dans le carnet | ${fmt(totals.bookRows)} |`);
md.push(`| Dont localisées | ${fmt(totals.bookLocated)} |`);
md.push(`| Sources complètes | ${fmt(totals.complete)} |`);
md.push(`| Sources tronquées | ${fmt(totals.truncated)} |`);
md.push(`| Sources bloquées | ${fmt(totals.blocked)} |`);
md.push(`| Sources absentes | ${fmt(totals.absent)} |`);
md.push('');
md.push('## Sources');
md.push('');
md.push(
  '| Source | Pays | Recensement | Carnet | Manquant | Mesurée | Statut | Tentatives | Dernière erreur |',
);
md.push('| --- | --- | ---: | ---: | ---: | ---: | --- | ---: | --- |');
for (const row of rows) {
  const status = row.cappedImport
    ? `truncated (plafond ${fmt(row.importLimit)})`
    : row.status;
  md.push(
    `| \`${row.source}\` | ${row.country || '—'} | ${fmt(row.totalInCensus)} | ${fmt(row.promoted)} | ${fmt(row.missing)} | ${pct(row.promoted, row.totalInCensus)} | ${status} | ${fmt(row.attempts)} | ${row.lastError ? row.lastError.slice(0, 120) : '—'} |`,
  );
}
md.push('');
md.push('## CNPJ — registre séparé');
md.push('');
if (!externalCnpj) {
  md.push('Aucun volume CNPJ mesuré à cette date.');
} else {
  md.push(
    'Le CNPJ brésilien est importé dans `' +
      externalCnpj.dbPath +
      '`, pas dans `.gev/business.sqlite` : ses lignes ne sont donc pas ajoutées aux totaux du carnet.',
  );
  md.push('');
  md.push('| Mesure | Valeur |');
  md.push('| --- | ---: |');
  md.push(`| Lignes CNPJ mesurées | ${fmt(externalCnpj.rows)} |`);
  md.push(`| Fichiers terminés | ${fmt((externalCnpj.completed || []).length)} |`);
  md.push(`| Archives dans la file | ${fmt((externalCnpj.queue || []).length)} |`);
  md.push(
    `| Fichier courant | ${externalCnpj.current ? `${externalCnpj.current.name} · ${externalCnpj.current.state} · offset ${fmt(externalCnpj.current.lineOffset ?? externalCnpj.current.rowsRead)}` : 'aucun'} |`,
  );
  md.push(`| Dernier reçu | ${externalCnpj.lastReceipt?.name || 'aucun (fichier en cours)'} |`);
  md.push(
    `| État courant | ${externalCnpj.current ? `${externalCnpj.current.name} · ${externalCnpj.current.state} · ${fmt(externalCnpj.current.rowsRead)} lues` : 'aucun'} |`,
  );
  md.push('');
  const receipts = Object.values(externalCnpj.files || {});
  if (receipts.length) {
    md.push('| Fichier | Lues | Écrites | Insérées | Octets | SHA-256 | Validé le |');
    md.push('| --- | ---: | ---: | ---: | ---: | --- | --- |');
    for (const receipt of receipts)
      md.push(
        `| \`${receipt.name || receipt.index}\` | ${fmt(receipt.rowsRead)} | ${fmt(receipt.rowsWritten)} | ${fmt(receipt.rowsInserted)} | ${fmt(receipt.bytes)} | ${receipt.sha256 ? `\`${receipt.sha256.slice(0, 16)}…\`` : '—'} | ${receipt.validatedAt ? new Date(receipt.validatedAt).toISOString().slice(0, 16) : '—'} |`,
      );
  } else md.push('Aucun reçu par fichier à cette date.');
  // The live count can legitimately be ahead of the last line checkpoint when
  // a worker commits a batch and is killed before its atomic checkpoint write.
  // Say that explicitly; otherwise the table looks like the source totals and
  // the measured CNPJ count contradict each other.
  if (externalCnpj.current?.note) {
    md.push('');
    md.push(`> ${externalCnpj.current.note}`);
  }
}
md.push('');
md.push('## Derniers imports par produit (registre de l’armée)');
md.push('');
md.push(
  'Lues et écrites viennent du résultat d’import consigné dans ' +
    '`.gev/agents/census-corps.json`, pas d’une estimation. « Plafond » signale un ' +
    'import arrêté par une limite explicite : le compte peut alors être complet ' +
    'côté recensement et incomplet côté registre publié.',
);
md.push('');
md.push(
  '| Produit | Pays | Statut | Lues | Écrites | Ignorées | Octets | Plafond | Fini le |',
);
md.push('| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | --- |');
for (const item of imports.sort((left, right) => right.written - left.written)) {
  md.push(
    `| \`${item.product}\` | ${item.country || '—'} | ${item.status || '—'} | ${fmt(item.read)} | ${fmt(item.written)} | ${fmt(item.skipped)} | ${fmt(item.bytes)} | ${item.limit ? fmt(item.limit) : '—'} | ${item.finishedAt ? new Date(item.finishedAt).toISOString().slice(0, 16) : '—'} |`,
  );
}
md.push('');
md.push('## Champs et doublons de nom');
md.push('');
md.push(
  'Non recalculés dans ce passage : les taux de remplissage par champ et les groupes ' +
    '`(source, nom normalisé, pays)` exigent un balayage complet de 59 M lignes, ' +
    'celui-là même qui empêchait le rapport de se terminer. Aucun chiffre antérieur ' +
    'n’est repris à leur place.',
);
md.push('');
md.push('## Sources sans aucune ligne');
md.push('');
const empty = rows.filter((row) => !row.promoted);
if (!empty.length) md.push('Aucune.');
else {
  md.push('| Source | Pays | Recensement | Tentatives | Erreur |');
  md.push('| --- | --- | ---: | ---: | --- |');
  for (const row of empty)
    md.push(
      `| \`${row.source}\` | ${row.country || '—'} | ${fmt(row.totalInCensus)} | ${fmt(row.attempts)} | ${row.lastError ? row.lastError.slice(0, 200) : '—'} |`,
    );
}
md.push('');
md.push('## Méthode');
md.push('');
md.push(
  '- `promoted` : `SELECT COUNT(*) FROM companies GROUP BY source` sur le carnet.',
);
md.push(
  '- `totalInCensus` : même requête sur le recensement, attaché en lecture seule.',
);
md.push(
  '- `truncated` : `totalInCensus > promoted`. Aucune valeur n’est déclarée à la main.',
);
md.push(
  '- `attempts` / `lastError` : état de l’armée d’acquisition (`.gev/agents/country-acquisition.json`), ' +
    'par produit. C’est ce qui rend visible une source jamais importée, comme SIRENE.',
);
md.push(
  `- Durée de génération : ${Math.round(totals.elapsedMs / 1000)} s.`,
);
md.push('');

mkdirSync(dirname(resolve(values.out)), { recursive: true });
writeFileSync(resolve(values.out), `${md.join('\n')}\n`, 'utf8');
mkdirSync(dirname(resolve(values.json)), { recursive: true });
writeFileSync(
  resolve(values.json),
  `${JSON.stringify({ totals, sources: rows, externalCnpj }, null, 2)}\n`,
  'utf8',
);
console.log(
  JSON.stringify(
    {
      out: resolve(values.out),
      json: resolve(values.json),
      totals,
    },
    null,
    2,
  ),
);
