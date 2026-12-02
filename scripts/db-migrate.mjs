#!/usr/bin/env node
/**
 * Copy a local SQLite book into PostgreSQL, then compare the counts.
 *
 *   DATABASE_URL=postgres://user:pass@host:5432/sextant \
 *     npm run db:migrate -- --from .gev/business.sqlite
 *
 *   npm run db:migrate -- --from .gev/business.sqlite --dry-run   # lit, n'écrit rien
 *   npm run db:migrate -- --from .gev/business.sqlite --only companies
 *
 * The local file is opened read-only and is never modified: the migration is a
 * copy, so the old source keeps serving until the new one is verified. Nothing
 * is written to PostgreSQL without `DATABASE_URL` (or `--to`), and the command
 * exits non-zero when a table's row count differs after the copy.
 */

import { resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { migrateSqliteToPostgres } from '../services/starnet/agents/dbMigrate.mjs';

const USAGE = `Usage : node scripts/db-migrate.mjs --from <fichier.sqlite> [options]

  --from <fichier>    base SQLite source (défaut : GEV_BUSINESS_DB, sinon .gev/business.sqlite)
  --to <url>          URL PostgreSQL (défaut : DATABASE_URL)
  --schema <nom>      schéma cible (défaut : public)
  --batch-size <n>    lignes par INSERT (défaut : 500)
  --only <table>      ne migre que cette table (répétable)
  --dry-run           lit la source et n'écrit rien
  --help              affiche cette aide
`;

const { values } = parseArgs({
  options: {
    from: { type: 'string' },
    to: { type: 'string' },
    schema: { type: 'string' },
    'batch-size': { type: 'string' },
    only: { type: 'string', multiple: true },
    'dry-run': { type: 'boolean' },
    help: { type: 'boolean' },
  },
  allowPositionals: false,
});

if (values.help) {
  process.stdout.write(USAGE);
  process.exit(0);
}

const from = resolve(
  values.from || process.env.GEV_BUSINESS_DB || '.gev/business.sqlite',
);
const target = values.to || process.env.DATABASE_URL || '';
const dryRun = Boolean(values['dry-run']);
if (!dryRun && !target) {
  console.error(
    'Aucune cible : renseigne DATABASE_URL ou --to (ou lance avec --dry-run pour vérifier la lecture).',
  );
  process.exit(2);
}
if (/^mysql:/i.test(target)) {
  console.error('Cible MySQL non prise en charge par cette commande : utilise une URL PostgreSQL.');
  process.exit(2);
}

const { default: pg } = await import('pg');
const client = dryRun ? null : new pg.Client({ connectionString: target });
if (client) await client.connect();

try {
  const report = await migrateSqliteToPostgres({
    from,
    client: client || { query: async () => ({ rows: [] }) },
    schema: values.schema || 'public',
    batchSize: Math.max(1, Number(values['batch-size']) || 500),
    dryRun,
    only: values.only?.length ? values.only : null,
    log: (line) => console.log(`  ${line}`),
  });
  console.log(
    JSON.stringify(
      {
        from: report.from,
        schema: report.schema,
        dryRun: report.dryRun,
        tables: report.tables.length,
        rows: report.tables.reduce((total, table) => total + table.rows, 0),
        mismatches: report.mismatches,
      },
      null,
      2,
    ),
  );
  if (report.mismatches.length) {
    console.error(
      `Comptes différents après copie : ${report.mismatches.join(', ')} — la source reste la référence.`,
    );
    process.exitCode = 1;
  }
} finally {
  if (client) await client.end().catch(() => {});
}
