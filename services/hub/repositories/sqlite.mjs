/**
 * Dépôt SQLite du hub — couche 1 : ouvrir, interroger, mesurer.
 *
 * Ce fichier ne sait pas ce qu'une source signifie. Il applique la lecture
 * seule et rend des lignes ; toute interprétation appartient aux services.
 */

import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Worker } from 'node:worker_threads';

import { MAX_ROWS } from '../config.mjs';

const pools = new Map();

export function openSqlite(connection) {
  const file = resolve(connection.path);
  if (!existsSync(file)) throw new Error(`base absente : ${file}`);
  const key = `${connection.id}:${file}`;
  const pooled = pools.get(key);
  if (pooled) return pooled;
  let db;
  try {
    db = new DatabaseSync(file, { readOnly: connection.readOnly !== false, timeout: 15_000 });
  } catch {
    db = new DatabaseSync(file, { readOnly: true });
  }
  try {
    db.exec('PRAGMA query_only = 1');
  } catch {
    /* a strictly read-only handle already refuses writes */
  }
  db.exec('PRAGMA busy_timeout = 60000');
  pools.set(key, db);
  return db;
}

export const quoted = (name) => {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(String(name || '')))
    throw new Error(`identifiant refusé : ${name}`);
  return `"${name}"`;
};

export function runSql(connection, sql, params = []) {
  if (!connection || connection.kind !== 'sqlite')
    throw new Error(`connexion SQL non disponible : ${connection?.id || '?'}`);
  assertReadOnly(sql);
  const db = openSqlite(connection);
  const statement = db.prepare(sql);
  const rows = /^\s*(select|with)/i.test(sql)
    ? statement.all(...params)
    : statement.run(...params);
  return Array.isArray(rows) ? rows.slice(0, MAX_ROWS) : [rows];
}

/* Une source lente ne doit jamais geler le hub : les requêtes de détail
 * tournent dans un fil dédié, avec un plafond de temps. */
export function runInWorker(connection, queries, { timeoutMs = 45_000 } = {}) {
  if (!queries.length) return Promise.resolve({ ok: true, results: {} });
  return new Promise((resolvePromise) => {
    let settled = false;
    const worker = new Worker(new URL('../query-worker.mjs', import.meta.url), {
      workerData: { connection, queries },
    });
    const finish = (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      worker.terminate().catch(() => {});
      resolvePromise(value);
    };
    const timer = setTimeout(
      () => finish({ ok: false, error: `mesure interrompue après ${Math.round(timeoutMs / 1000)} s` }),
      timeoutMs,
    );
    worker.once('message', finish);
    worker.once('error', (error) => finish({ ok: false, error: String(error?.message || error) }));
  });
}

export function assertReadOnly(sql) {
  const text = String(sql || '').trim().replace(/;+\s*$/, '');
  if (!text) throw new Error('requête vide');
  if (text.includes(';')) throw new Error('une seule instruction par requête');
  if (!/^(select|with)\b/i.test(text))
    throw new Error('lecture seule : SELECT ou WITH uniquement');
  if (
    /\b(attach|detach|pragma|create|drop|alter|insert|update|delete|replace|vacuum|reindex|load_extension)\b/i.test(
      text,
    )
  )
    throw new Error('mot-clé interdit en lecture seule');
  return text;
}
