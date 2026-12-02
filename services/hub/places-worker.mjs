/**
 * Centres mesurés des lignes géolocalisées d'un carnet.
 *
 * Une entreprise qui n'a pas de coordonnées mais une ville se place au centre
 * mesuré de cette ville ; sinon au centre mesuré de son pays. Ces centres sont
 * calculés sur les seules lignes qui portent réellement une coordonnée (l'index
 * partiel `lat/lon`), ce qui prend quelques secondes — jamais le balayage des
 * dizaines de millions de lignes du carnet entier.
 *
 * Rien n'est inventé ici : un centre est la moyenne des coordonnées observées,
 * et la couche qui l'utilise le déclare (`precision: city` ou `country`).
 */

import { DatabaseSync } from 'node:sqlite';
import { parentPort, workerData } from 'node:worker_threads';

const { connection } = workerData;
const started = Date.now();

const quoted = (name) => {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(String(name || '')))
    throw new Error(`identifiant refusé : ${name}`);
  return `"${name}"`;
};

try {
  const db = new DatabaseSync(connection.path, { readOnly: true, timeout: 15_000 });
  try {
    db.exec('PRAGMA query_only = 1');
  } catch {
    /* handle déjà en lecture seule */
  }
  db.exec('PRAGMA busy_timeout = 60000');

  const table = quoted(connection.entity || 'companies');

  /* Sans cette indication, le planificateur préfère parfois balayer tout le
   * carnet au lieu de lire l'index partiel : plusieurs minutes au lieu de
   * quelques secondes. On l'impose seulement s'il existe. */
  const locatedIndex = (() => {
    try {
      const rows = db
        .prepare(
          "SELECT name, sql FROM sqlite_master WHERE type = 'index' AND tbl_name = ?",
        )
        .all(String(connection.entity || 'companies'));
      const match = rows.find((row) => /\(\s*lat\s*,\s*lon\s*\)/i.test(row.sql || ''));
      return match ? quoted(match.name) : null;
    } catch {
      return null;
    }
  })();
  const located = locatedIndex ? `${table} INDEXED BY ${locatedIndex}` : table;

  const places = [];
  const centroids = [];

  try {
    for (const row of db
      .prepare(
        `SELECT country, city, COUNT(*) AS n, AVG(lat) AS lat, AVG(lon) AS lon
           FROM ${located}
          WHERE lat IS NOT NULL AND lon IS NOT NULL
            AND country IS NOT NULL AND city IS NOT NULL AND city <> ''
          GROUP BY country, city`,
      )
      .all()) {
      const lat = Number(row.lat);
      const lon = Number(row.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      places.push({
        country: String(row.country),
        city: String(row.city),
        n: Number(row.n),
        lat,
        lon,
      });
    }
  } catch {
    /* carnet sans colonne ville : la couche retombera au pays */
  }

  try {
    for (const row of db
      .prepare(
        `SELECT country, COUNT(*) AS n, AVG(lat) AS lat, AVG(lon) AS lon
           FROM ${located}
          WHERE lat IS NOT NULL AND lon IS NOT NULL AND country IS NOT NULL
          GROUP BY country`,
      )
      .all()) {
      const lat = Number(row.lat);
      const lon = Number(row.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      centroids.push({
        country: String(row.country),
        n: Number(row.n),
        lat,
        lon,
      });
    }
  } catch {
    /* pas de centroïdes pays : seules les coordonnées exactes restent */
  }

  db.close?.();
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
