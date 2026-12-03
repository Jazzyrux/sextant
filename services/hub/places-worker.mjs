/**
 * Centres mesurés des lignes géolocalisées d'un carnet.
 *
 * Une entreprise qui n'a pas de coordonnées mais une ville se place au centre
 * mesuré de cette ville ; sinon au centre mesuré de son pays. Ces centres sont
 * calculés sur les seules lignes qui portent réellement une coordonnée, ce qui
 * prend quelques secondes en SQLite (index partiel `lat/lon`) et un balayage
 * unique côté PostgreSQL.
 *
 * Rien n'est inventé ici : un centre est la moyenne des coordonnées observées,
 * et la couche qui l'utilise le déclare (`precision: city` ou `country`).
 */

import { DatabaseSync } from 'node:sqlite';
import { parentPort, workerData } from 'node:worker_threads';
import { postgresPool } from './postgres.mjs';

const { connection } = workerData;
const started = Date.now();

const quoted = (name) => {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(String(name || '')))
    throw new Error(`identifiant refusé : ${name}`);
  return `"${name}"`;
};

const finite = (value) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

const PLACES_SQL = (table) =>
  `SELECT country, city, COUNT(*) AS n, AVG(lat) AS lat, AVG(lon) AS lon
     FROM ${table}
    WHERE lat IS NOT NULL AND lon IS NOT NULL
      AND country IS NOT NULL AND city IS NOT NULL AND city <> ''
    GROUP BY country, city`;
const COUNTRIES_SQL = (table) =>
  `SELECT country, COUNT(*) AS n, AVG(lat) AS lat, AVG(lon) AS lon
     FROM ${table}
    WHERE lat IS NOT NULL AND lon IS NOT NULL AND country IS NOT NULL
    GROUP BY country`;

/** SQLite: the partial lat/lon index is forced so the plan reads it, not the book. */
function readSqlite(table, entity) {
  const db = new DatabaseSync(connection.path, { readOnly: true, timeout: 15_000 });
  try {
    db.exec('PRAGMA query_only = 1');
  } catch {
    /* handle déjà en lecture seule */
  }
  db.exec('PRAGMA busy_timeout = 60000');
  const locatedIndex = (() => {
    try {
      const rows = db
        .prepare("SELECT name, sql FROM sqlite_master WHERE type = 'index' AND tbl_name = ?")
        .all(entity);
      const match = rows.find((row) => /\(\s*lat\s*,\s*lon\s*\)/i.test(row.sql || ''));
      return match ? quoted(match.name) : null;
    } catch {
      return null;
    }
  })();
  const located = locatedIndex ? `${table} INDEXED BY ${locatedIndex}` : table;
  try {
    return {
      places: db.prepare(PLACES_SQL(located)).all(),
      centroids: db.prepare(COUNTRIES_SQL(located)).all(),
    };
  } finally {
    db.close?.();
  }
}

/** PostgreSQL: one scan each, grouped by the server, never by the worker. */
async function readPostgres(table) {
  // One scan of a 59 M-row book takes longer than the hub's default query
  // timeout: the measurement is allowed to run to completion.
  const pool = await postgresPool({ ...connection, timeoutMs: 900_000 });
  const places = await pool.query(PLACES_SQL(table));
  const centroids = await pool.query(COUNTRIES_SQL(table));
  return { places: places.rows, centroids: centroids.rows };
}

try {
  const entity = String(connection.entity || 'companies');
  const table = quoted(entity);
  const { places: placeRows, centroids: centroidRows } =
    connection.kind === 'postgres'
      ? await readPostgres(table)
      : readSqlite(table, entity);

  const places = [];
  for (const row of placeRows) {
    const lat = finite(row.lat);
    const lon = finite(row.lon);
    if (lat === null || lon === null) continue;
    places.push({ country: String(row.country), city: String(row.city), n: Number(row.n), lat, lon });
  }
  const centroids = [];
  for (const row of centroidRows) {
    const lat = finite(row.lat);
    const lon = finite(row.lon);
    if (lat === null || lon === null) continue;
    centroids.push({ country: String(row.country), n: Number(row.n), lat, lon });
  }

  parentPort.postMessage({
    ok: true,
    points: {
      schemaVersion: 1,
      connection: connection.id,
      builtAt: new Date().toISOString(),
      durationMs: Date.now() - started,
      places,
      centroids,
    },
  });
} catch (error) {
  parentPort.postMessage({ ok: false, error: String(error?.message || error) });
}
