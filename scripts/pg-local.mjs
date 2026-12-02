#!/usr/bin/env node
/**
 * The local PostgreSQL cluster used for the migrated book.
 *
 *   npm run pg:local -- init     # initdb + tablespace + base, une fois
 *   npm run pg:local -- start    # démarre (wal_level=minimal pour les copies)
 *   npm run pg:local -- status
 *   npm run pg:local -- stop
 *
 * Rien n'est codé en dur de façon fragile : les chemins et le port viennent de
 * l'environnement, avec des défauts relatifs au dépôt.
 *
 *   PG_BIN        dossier des binaires PostgreSQL (sinon le premier trouvé)
 *   PGDATA        répertoire du cluster (défaut .gev/pgdata)
 *   PG_PORT       port (défaut 55432)
 *   PG_USER       superutilisateur local (défaut postgres)
 *   PG_DB         base applicative (défaut sextant_migrated)
 *   PG_TABLESPACE_DIR  tablespace des grosses tables (défaut D:/sextant-pg/gros_volume)
 *
 * Le hub lit ensuite ce cluster via HUB_POSTGRES_URL, par exemple :
 *   HUB_POSTGRES_URL=postgres://postgres@127.0.0.1:55432/sextant_migrated
 */

import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const PGDATA = resolve(process.env.PGDATA || '.gev/pgdata');
const PORT = String(process.env.PG_PORT || 55432);
const USER = process.env.PG_USER || 'postgres';
const DATABASE = process.env.PG_DB || 'sextant_migrated';
const TABLESPACE_DIR = resolve(
  process.env.PG_TABLESPACE_DIR || 'D:/sextant-pg/gros_volume',
);

/** Binaires PostgreSQL : PG_BIN, sinon le premier dossier installé trouvé. */
function pgBin() {
  if (process.env.PG_BIN) return process.env.PG_BIN;
  const candidates = [];
  for (const root of [
    'C:/Program Files/PostgreSQL',
    'C:/Program Files (x86)/PostgreSQL',
    '/usr/lib/postgresql',
    '/usr/local',
  ]) {
    if (!existsSync(root)) continue;
    for (const entry of readdirSync(root)) candidates.push(join(root, entry, 'bin'));
    candidates.push(join(root, 'bin'));
  }
  const found = candidates.find((directory) => existsSync(join(directory, 'pg_ctl.exe')) || existsSync(join(directory, 'pg_ctl')));
  if (!found)
    throw new Error('PostgreSQL introuvable : renseigne PG_BIN (dossier contenant pg_ctl/initdb).');
  return found;
}

const BIN = pgBin();
const exe = (name) => join(BIN, process.platform === 'win32' ? `${name}.exe` : name);
const run = (name, args, { allowFailure = false } = {}) => {
  const result = spawnSync(exe(name), args, { stdio: 'inherit', env: process.env });
  if (result.status !== 0 && !allowFailure)
    process.exit(result.status ?? 1);
  return result.status === 0;
};

const [command = 'status'] = process.argv.slice(2);

if (command === 'init') {
  if (!existsSync(PGDATA)) {
    run('initdb', ['-D', PGDATA, '-U', USER, '--auth=trust', '--encoding=UTF8', '--locale=C']);
  } else {
    console.log(`cluster déjà présent : ${PGDATA}`);
  }
  mkdirSync(TABLESPACE_DIR, { recursive: true });
  start();
  run('psql', ['-h', '127.0.0.1', '-p', PORT, '-U', USER, '-d', 'postgres', '-tAc', `SELECT 1 FROM pg_database WHERE datname = '${DATABASE}'`], { allowFailure: true });
  const exists = spawnSync(
    exe('psql'),
    ['-h', '127.0.0.1', '-p', PORT, '-U', USER, '-d', 'postgres', '-tAc', `SELECT 1 FROM pg_database WHERE datname = '${DATABASE}'`],
    { encoding: 'utf8' },
  );
  if (!String(exists.stdout || '').trim())
    run('createdb', ['-h', '127.0.0.1', '-p', PORT, '-U', USER, DATABASE]);
  console.log(
    `base ${DATABASE} prête · HUB_POSTGRES_URL=postgres://${USER}@127.0.0.1:${PORT}/${DATABASE}`,
  );
} else if (command === 'start') {
  start();
} else if (command === 'stop') {
  run('pg_ctl', ['-D', PGDATA, '-m', 'fast', 'stop'], { allowFailure: true });
} else if (command === 'status') {
  run('pg_ctl', ['-D', PGDATA, 'status'], { allowFailure: true });
} else {
  console.error('usage : npm run pg:local -- init|start|stop|status');
  process.exit(2);
}

function start() {
  if (!existsSync(join(PGDATA, 'PG_VERSION')))
    throw new Error(`cluster absent : ${PGDATA} — lance « npm run pg:local -- init ».`);
  // wal_level=minimal : une table créée et remplie dans la même transaction
  // n'écrit pas de WAL pour ses pages (copie en masse sans saturer le disque).
  run('pg_ctl', [
    '-D',
    PGDATA,
    '-l',
    join(PGDATA, '..', 'pg.log'),
    '-o',
    `-p ${PORT} -c listen_addresses=127.0.0.1 -c wal_level=minimal -c max_wal_senders=0 -c max_wal_size=8GB -c maintenance_work_mem=1GB`,
    'start',
  ]);
  console.log(`PostgreSQL démarré sur 127.0.0.1:${PORT} (données ${PGDATA})`);
}
