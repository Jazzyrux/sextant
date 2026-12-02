#!/usr/bin/env node
/**
 * Copy a local SQLite book into PostgreSQL, then compare the counts.
 *
 *   DATABASE_URL=postgres://user:pass@host:5432/sextant \
 *     npm run db:migrate -- --from .gev/business.sqlite
 *
 *   npm run db:migrate -- --from .gev/business.sqlite --dry-run   # lit, n'écrit rien
 *   npm run db:migrate -- --from .gev/business.sqlite --only companies
 *   npm run db:migrate -- --from … --reset    # vide la table cible avant copie
 *
 * The local file is opened read-only and is never modified: the migration is a
 * copy, so the old source keeps serving until the new one is verified. Nothing
 * is written to PostgreSQL without `DATABASE_URL` (or `--to`), and the command
 * exits non-zero when a table's row count differs after the copy.
 *
 * ## Le run réel (PostgreSQL 16, serveur local, aucune credential à demander)
 *
 * Le cluster est créé et démarré par l'utilisateur du poste, sans compte ni
 * service système, puis la migration tourne contre lui :
 *
 *   PGBIN="/c/Program Files/PostgreSQL/16/bin"        # ou `apt install postgresql`
 *   "$PGBIN/initdb" -D .gev/pgdata -U postgres --auth=trust --encoding=UTF8 --locale=C
 *   "$PGBIN/pg_ctl" -D .gev/pgdata -l .gev/pg.log \
 *     -o "-p 55432 -c listen_addresses=127.0.0.1" start
 *   "$PGBIN/createdb" -h 127.0.0.1 -p 55432 -U postgres sextant
 *
 *   DATABASE_URL=postgres://postgres@127.0.0.1:55432/sextant \
 *     npm run db:migrate -- --from D:/sextant-db/business.sqlite --reset \
 *       --only agent_log --only company_aliases --only data_loads \
 *       --only data_loads_archive --only harvest_tasks \
 *       --only register_probes --only source_coverage
 *
 *   # deuxième passage : même commande, 0 ligne insérée, code 0 (ON CONFLICT)
 *   "$PGBIN/psql" -h 127.0.0.1 -p 55432 -U postgres -d sextant \
 *     -c 'select count(*) from data_loads'
 *   "$PGBIN/pg_ctl" -D .gev/pgdata stop
 *
 * `companies` (59 454 896 lignes, 63 Go dans le carnet réel) n'est pas dans ce
 * run : la copie réclame la source (63 Go) plus le tas PostgreSQL et son WAL,
 * au-delà des 88 Go libres du poste, et plusieurs heures. Sur une instance
 * distante, la même commande suffit :
 *
 *   DATABASE_URL=… npm run db:migrate -- \
 *     --from D:/sextant-db/business.sqlite --only companies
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
  --reset             vide (TRUNCATE) la table cible avant la copie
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
    reset: { type: 'boolean' },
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
    reset: Boolean(values.reset),
    only: values.only?.length ? values.only : null,
    log: (line) => console.log(`  ${line}`),
  });
  console.log(
    JSON.stringify(
      {
        from: report.from,
        schema: report.schema,
        dryRun: report.dryRun,
        reset: report.reset,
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
