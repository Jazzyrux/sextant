/**
 * Mode monde : toutes les entreprises du carnet, dans un format que la carte
 * peut dessiner d'un seul trait.
 *
 * 63 millions de lignes ne tiennent ni dans un GeoJSON ni dans une collection
 * d'objets Cesium. Ce worker les scanne une fois en streaming et écrit deux
 * tampons :
 *
 *  - `positions.bin` : RGBA8, 4 octets par point, latitude sur RG et longitude
 *    sur BA (16 bits chacune, ~0,003°). C'est une texture pour la carte.
 *  - `meta.bin` : 1 octet par point, `precision << 2 | source`.
 *
 * Le point est résolu par le même code que le serveur HTTP
 * (`point-resolver.mjs`) : aucune règle n'est réécrite ici. Le nombre de lignes
 * lues, de points placés et de pays vus est mesuré, jamais estimé.
 */

import { closeSync, mkdirSync, openSync, readFileSync, renameSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { parentPort, workerData } from 'node:worker_threads';
import {
  PRECISION_CODES,
  SOURCE_CODES,
  countryLabelMap,
  createPointResolver,
  gazetteerMap,
  placeMaps,
} from './point-resolver.mjs';
import { postgresRowPages } from './postgres.mjs';

const { connection, layer, dataDir, layerId } = workerData;
const started = Date.now();

/** Largeur de la texture : 8192 texels par ligne, hauteur déduite du compte. */
const WIDTH = 8192;
const CHUNK = 65_536;

const readJson = (file) => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
};

const quoted = (name) => {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(String(name || '')))
    throw new Error(`identifiant refusé : ${name}`);
  return `"${name}"`;
};

const column = (value, fallback) => {
  const text = String(value || '').trim();
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(text) ? text : fallback;
};

function worldFile(suffix) {
  return join(dataDir, 'world', `${layerId}.${suffix}`);
}

try {
  const point = layer?.point || {};
  const latColumn = column(point.lat, 'lat');
  const lonColumn = column(point.lon, 'lon');
  const cityColumn = column(point.city, 'city');
  const countryColumn = column(point.country, 'country');
  const addressColumn = point.address ? column(point.address, 'address') : null;
  const wanted = [
    ...new Set([latColumn, lonColumn, cityColumn, countryColumn, addressColumn].filter(Boolean)),
  ];

  const places = readJson(join(dataDir, 'places', `${connection.id}.json`)) || {};
  const maps = placeMaps(places);
  const resolver = createPointResolver({
    point,
    places: maps.places,
    centroids: maps.centroids,
    reference: countryLabelMap(readJson(join(dataDir, 'places', 'countries.json'))),
    gazetteer: gazetteerMap(readJson(join(dataDir, 'places', 'gazetteer.json'))),
  });
  if (!resolver) throw new Error('couche sans configuration de point');

  mkdirSync(join(dataDir, 'world'), { recursive: true });
  const positionsTemp = worldFile('positions.tmp');
  const metaTemp = worldFile('meta.tmp');
  const positionsFd = openSync(positionsTemp, 'w');
  const metaFd = openSync(metaTemp, 'w');

  const positionsChunk = Buffer.allocUnsafe(CHUNK * 4);
  const metaChunk = Buffer.allocUnsafe(CHUNK);
  let buffered = 0;
  let count = 0;
  let unplotted = 0;
  let rows = 0;
  const countries = new Map();
  let unassigned = 0;
  const precisions = { address: 0, exact: 0, city: 0, country: 0 };

  const flush = () => {
    if (!buffered) return;
    writeSync(positionsFd, positionsChunk, 0, buffered * 4);
    writeSync(metaFd, metaChunk, 0, buffered);
    buffered = 0;
  };

  const push = (latitude, longitude, precision, source) => {
    const v = Math.max(0, Math.min(65_535, Math.round(((latitude + 90) / 180) * 65_535)));
    const w = Math.max(0, Math.min(65_535, Math.round(((longitude + 180) / 360) * 65_535)));
    const offset = buffered * 4;
    positionsChunk[offset] = v >> 8;
    positionsChunk[offset + 1] = v & 255;
    positionsChunk[offset + 2] = w >> 8;
    positionsChunk[offset + 3] = w & 255;
    metaChunk[buffered] = ((PRECISION_CODES[precision] ?? 3) << 2) | (SOURCE_CODES[source] ?? 3);
    buffered += 1;
    count += 1;
    if (buffered === CHUNK) flush();
  };

  /*
   * Un carnet de 63 millions de lignes ne compte que quelques millions de
   * couples pays+ville distincts : mémoriser la résolution évite de replier le
   * même nom des millions de fois. La clé ne vaut que lorsque la ligne n'a pas
   * de coordonnée (le seul cas où ville et pays décident du point).
   */
  const memo = new Map();

  const entity = connection.entity || 'companies';
  const sql = `SELECT ${wanted.map(quoted).join(', ')} FROM ${quoted(entity)}`;
  /* Le carnet vit dans PostgreSQL : on lit par pages ordonnées par clé plutôt
   * que d'ouvrir le fichier SQLite, qui n'est plus la source du hub. */
  let db = null;
  let rowSource;
  if (connection.kind === 'postgres') {
    rowSource = postgresRowPages(connection, { columns: wanted, entity });
  } else {
    db = new DatabaseSync(connection.path, { readOnly: true, timeout: 15_000 });
    try {
      db.exec('PRAGMA query_only = 1');
    } catch {
      /* handle déjà en lecture seule */
    }
    db.exec('PRAGMA busy_timeout = 60000');
    rowSource = db.prepare(sql).iterate();
  }
  const hasCoordinates = (row) =>
    row[latColumn] !== null &&
    row[latColumn] !== undefined &&
    row[lonColumn] !== null &&
    row[lonColumn] !== undefined;

  for await (const row of rowSource) {
    rows += 1;
    const country = row[countryColumn] ? String(row[countryColumn]).toUpperCase() : null;
    if (country) countries.set(country, (countries.get(country) || 0) + 1);
    else unassigned += 1;

    let point2;
    if (hasCoordinates(row)) point2 = resolver(row);
    else {
      const city = row[cityColumn] ? String(row[cityColumn]) : null;
      if (country && city) {
        const key = `${country}\u0000${city}`;
        point2 = memo.get(key);
        if (point2 === undefined) {
          point2 = resolver(row);
          if (memo.size < 3_000_000) memo.set(key, point2);
        }
      } else point2 = resolver(row);
    }

    if (!point2) {
      unplotted += 1;
      continue;
    }
    precisions[point2.precision] += 1;
    push(point2.lat, point2.lon, point2.precision, point2.source);

    if (rows % 1_000_000 === 0)
      parentPort?.postMessage({ type: 'progress', rows, count, unplotted });
  }
  flush();
  db?.close?.();

  /* La texture est rectangulaire : on complète en zéros jusqu'à la dernière
   * ligne. Un texel de remplissage ne porte ni point ni précision. */
  const height = Math.max(1, Math.ceil(count / WIDTH));
  const texels = WIDTH * height;
  const zeroPositions = Buffer.alloc(1_048_576);
  const zeroMeta = Buffer.alloc(262_144);
  for (let written = count; written < texels; ) {
    const step = Math.min(zeroPositions.length / 4, texels - written);
    writeSync(positionsFd, zeroPositions, 0, step * 4);
    written += step;
  }
  for (let written = count; written < texels; ) {
    const step = Math.min(zeroMeta.length, texels - written);
    writeSync(metaFd, zeroMeta, 0, step);
    written += step;
  }
  closeSync(positionsFd);
  closeSync(metaFd);
  renameSync(positionsTemp, worldFile('positions.bin'));
  renameSync(metaTemp, worldFile('meta.bin'));

  const meta = {
    layer: layerId,
    builtAt: new Date().toISOString(),
    buildMs: Date.now() - started,
    total: rows,
    count,
    unplotted,
    width: WIDTH,
    height,
    countries: [...countries.entries()]
      .map(([code, lines]) => ({ code, rows: lines }))
      .sort((a, b) => b.rows - a.rows),
    unassigned,
    precisions,
    bytes: { positions: texels * 4, meta: texels },
    places: { builtAt: places.builtAt || null, cities: places.places?.length ?? 0 },
  };
  const metaJsonTemp = worldFile('json.tmp');
  writeFileSyncJson(metaJsonTemp, meta);
  renameSync(metaJsonTemp, worldFile('json'));
  parentPort?.postMessage({ ok: true, meta });
} catch (error) {
  parentPort?.postMessage({ ok: false, error: String(error?.message || error) });
}

/** Petit utilitaire pour rester lisible plus haut. */
function writeFileSyncJson(file, value) {
  const fd = openSync(file, 'w');
  writeSync(fd, `${JSON.stringify(value, null, 2)}\n`);
  closeSync(fd);
}
