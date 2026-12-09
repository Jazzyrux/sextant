/* Couche 1 — comptage CNPJ dans un processus enfant. Aucune décision. */

import { spawn } from 'node:child_process';

import { INGEST } from '../config.mjs';
import { expectedCnpjRows } from './ingestion.mjs';

// Un COUNT sur plusieurs dizaines de millions de lignes gèle l'event loop du
// service s'il tourne ici : la mesure part donc dans un processus enfant, et
// le résultat est gardé pour que la page ne relance pas la lecture à chaque
// rafraîchissement.
const COUNT_CACHE = { at: 0, count: null, running: null };

export function measureCnpjCount() {
  if (COUNT_CACHE.count !== null && Date.now() - COUNT_CACHE.at < 10 * 60_000)
    return Promise.resolve({ ...COUNT_CACHE, cached: true });
  if (COUNT_CACHE.running) return COUNT_CACHE.running;
  const expectedFrom = expectedCnpjRows();
  const code = [
    "import { DatabaseSync } from 'node:sqlite';",
    `const db = new DatabaseSync(${JSON.stringify(INGEST.db)}, { readOnly: true });`,
    "db.exec('PRAGMA busy_timeout = 30000');",
    `const row = db.prepare("SELECT COUNT(*) n FROM companies WHERE source = 'cnpj'").get();`,
    'console.log(JSON.stringify({ count: row.n }));',
  ].join('');
  COUNT_CACHE.running = new Promise((done, fail) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', code], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (chunk) => {
      out += chunk;
    });
    child.stderr.on('data', (chunk) => {
      err += chunk;
    });
    child.on('error', fail);
    child.on('exit', (status) => {
      COUNT_CACHE.running = null;
      if (status !== 0) return fail(new Error(err.trim() || `code ${status}`));
      try {
        const { count: value } = JSON.parse(out.trim().split(/\r?\n/).pop());
        COUNT_CACHE.at = Date.now();
        COUNT_CACHE.count = Number(value);
        done({
          count: COUNT_CACHE.count,
          at: COUNT_CACHE.at,
          expectedFrom,
          // La chaîne a pu insérer pendant la lecture : la fourchette est la
          // seule comparaison qui ne se trompe pas.
          expectedTo: Math.max(expectedFrom, expectedCnpjRows()),
        });
      } catch (error) {
        fail(error);
      }
    });
  });
  return COUNT_CACHE.running;
}
