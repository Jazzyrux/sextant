#!/usr/bin/env node
/**
 * SEXTANT HUB — le seul point d'accès aux données de l'observatoire.
 *
 * Ce processus ne contient aucune donnée et aucun pays : il lit un registre de
 * connexions déclaré dans HUB_DATA_DIR (hors du dépôt applicatif), interroge
 * chaque connexion (SQLite, PostgreSQL, MySQL, HTTP) et publie une surface
 * unique. Ajouter un pays, une base ou une API = éditer un fichier de données,
 * jamais ce fichier-ci.
 *
 * Surface (préfixe /api/v1) :
 *   GET  /health                 état du hub et de chaque connexion
 *   GET  /connections            registre déclaré + vivacité
 *   GET  /sources                catalogue de sources + compteurs SQL
 *   GET  /sources/:id            une source : lignes, clés distinctes, statuts
 *   GET  /aggregates             agrégats officiels datés (lus par SQL)
 *   GET  /layers                 catalogue des couches servies
 *   GET  /layers/:id             données d'une couche (GeoJSON / JSON)
 *   GET  /datasets               instantané complet pour les pages publiques
 *   POST /query                  SELECT en lecture seule sur une connexion
 *   POST /refresh                reconstruit l'instantané d'une connexion
 *
 * Aucune valeur n'est écrite ici : tout nombre sort d'un COUNT, d'un GROUP BY
 * ou d'une requête déclarée dans le registre.
 */

import http from 'node:http';
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { Worker } from 'node:worker_threads';
import {
  countryLabelMap,
  createPointResolver,
  foldText,
  gazetteerMap,
  placeMaps,
} from './point-resolver.mjs';
import { postgresRows } from './postgres.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = resolve(
  process.env.HUB_DATA_DIR ||
    process.env.SEXTANT_HUB_DIR ||
    join(process.env.SEXTANT_DATA_ROOT || 'D:/sextant-hub'),
);
const HOST = process.env.HUB_HOST || '127.0.0.1';
const PORT = Number(process.env.HUB_PORT || 4310);
const TOKEN = process.env.HUB_TOKEN || '';
const ALLOWED_ORIGINS = (
  process.env.HUB_ALLOW_ORIGINS ||
  'http://127.0.0.1:4173,http://localhost:4173,http://127.0.0.1:4301,http://localhost:4301'
)
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean);
/* Une mesure de 60 millions de lignes dure plusieurs minutes : un TTL plus
 * court que la mesure relancerait un balayage permanent. L'instantané porte sa
 * date (`builtAt`), et `POST /refresh` le refait à la demande. */
const SNAPSHOT_TTL_MS = Number(process.env.HUB_SNAPSHOT_TTL_MS || 6 * 3_600_000);
const MAX_ROWS = Number(process.env.HUB_MAX_ROWS || 20_000);
const LAYER_PAGE_DEFAULT = Number(process.env.HUB_LAYER_PAGE_SIZE || 100);
const LAYER_PAGE_MAX = Number(process.env.HUB_LAYER_MAX_PAGE || 5000);
const LAYER_TIMEOUT_MS = Number(process.env.HUB_LAYER_TIMEOUT_MS || 45_000);

const FILES = {
  connections: join(DATA_DIR, 'connections.json'),
  sources: join(DATA_DIR, 'sources.json'),
  layers: join(DATA_DIR, 'layers.json'),
  snapshots: join(DATA_DIR, 'snapshots'),
};

mkdirSync(FILES.snapshots, { recursive: true });

/* ------------------------------------------------------------------ files */

const stamps = new Map();
function readJson(file, fallback) {
  try {
    const stat = statSync(file);
    const cached = stamps.get(file);
    if (cached && cached.mtimeMs === stat.mtimeMs) return cached.value;
    const value = JSON.parse(readFileSync(file, 'utf8'));
    stamps.set(file, { mtimeMs: stat.mtimeMs, value });
    return value;
  } catch {
    return fallback;
  }
}

function snapshotFile(connectionId) {
  return join(FILES.snapshots, `${connectionId}.json`);
}

const registry = () => ({
  connections: readJson(FILES.connections, { connections: [] }).connections || [],
  sources: readJson(FILES.sources, { sources: [] }).sources || [],
  layers: readJson(FILES.layers, { layers: [] }).layers || [],
});

/* ------------------------------------------------------------- sqlite pool */

const pools = new Map();

function openSqlite(connection) {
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

const quoted = (name) => {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(String(name || '')))
    throw new Error(`identifiant refusé : ${name}`);
  return `"${name}"`;
};

function runSql(connection, sql, params = []) {
  if (connection?.kind === 'postgres')
    throw new Error(
      `connexion PostgreSQL ${connection.id} : utilise le chemin asynchrone (runRead) — aucun accès synchrone à PostgreSQL.`,
    );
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
function runInWorker(connection, queries, { timeoutMs = 45_000 } = {}) {
  if (!queries.length) return Promise.resolve({ ok: true, results: {} });
  return new Promise((resolve) => {
    let settled = false;
    const worker = new Worker(new URL('./query-worker.mjs', import.meta.url), {
      workerData: { connection, queries },
    });
    const finish = (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      worker.terminate().catch(() => {});
      resolve(value);
    };
    const timer = setTimeout(
      () => finish({ ok: false, error: `mesure interrompue après ${Math.round(timeoutMs / 1000)} s` }),
      timeoutMs,
    );
    worker.once('message', finish);
    worker.once('error', (error) => finish({ ok: false, error: String(error?.message || error) }));
  });
}

function assertReadOnly(sql) {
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

/* --------------------------------------------------------------- snapshots */

const building = new Map();
const memo = new Map();

function cachedSnapshot(connectionId) {
  const fromMemo = memo.get(connectionId);
  if (fromMemo) return fromMemo;
  const fromDisk = readJson(snapshotFile(connectionId), null);
  if (fromDisk) memo.set(connectionId, fromDisk);
  return fromDisk;
}

function writeSnapshot(connectionId, snapshot) {
  mkdirSync(dirname(snapshotFile(connectionId)), { recursive: true });
  writeFileSync(snapshotFile(connectionId), `${JSON.stringify(snapshot, null, 2)}\n`);
  memo.set(connectionId, snapshot);
}

/**
 * La mesure tourne dans un worker : le fil HTTP reste libre pendant qu'un
 * GROUP BY parcourt des dizaines de millions de lignes.
 */
function buildSnapshot(connection) {
  const inFlight = building.get(connection.id);
  if (inFlight) return inFlight;
  const task = new Promise((settle) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      building.delete(connection.id);
      if (value?.total != null || value?.error) writeSnapshot(connection.id, value);
      settle(value);
    };
    let worker;
    try {
      worker = new Worker(new URL('./snapshot-worker.mjs', import.meta.url), {
        workerData: { connection, file: snapshotFile(connection.id) },
      });
    } catch (error) {
      finish({
        connection: connection.id,
        builtAt: new Date().toISOString(),
        total: null,
        sources: [],
        error: String(error?.message || error),
      });
      return;
    }
    worker.on('message', (message) => {
      finish(message?.snapshot ?? {
        connection: connection.id,
        builtAt: new Date().toISOString(),
        total: null,
        sources: [],
        error: 'mesure sans résultat',
      });
      worker.terminate().catch(() => {});
    });
    worker.on('error', (error) => {
      finish({
        connection: connection.id,
        builtAt: new Date().toISOString(),
        total: null,
        sources: [],
        error: String(error?.message || error),
      });
    });
    worker.on('exit', (code) => {
      if (code !== 0)
        finish({
          connection: connection.id,
          builtAt: new Date().toISOString(),
          total: null,
          sources: [],
          error: `worker sorti avec le code ${code}`,
        });
    });
  });
  building.set(connection.id, task);
  return task;
}

function isStale(snapshot) {
  if (!snapshot?.builtAt) return true;
  return Date.now() - Date.parse(snapshot.builtAt) > SNAPSHOT_TTL_MS;
}

/* ---------------------------------------------------------------- centres */

/* Les centres de villes et de pays ne portent que sur les lignes déjà
 * géolocalisées : quelques secondes, contre plusieurs minutes pour le
 * décompte du carnet entier. Ils ont donc leur propre mesure et leur propre
 * durée de vie, et une couche peut se servir avant qu'ils soient prêts. */
const PLACES_TTL_MS = Number(process.env.HUB_PLACES_TTL_MS || 24 * 3_600_000);
const buildingPlaces = new Map();
const placesMemo = new Map();

function placesFile(connectionId) {
  return join(DATA_DIR, 'places', `${connectionId}.json`);
}

function cachedPlaces(connectionId) {
  const fromMemo = placesMemo.get(connectionId);
  if (fromMemo) return fromMemo;
  const fromDisk = readJson(placesFile(connectionId), null);
  if (fromDisk) placesMemo.set(connectionId, fromDisk);
  return fromDisk;
}

function buildPlaces(connection) {
  const inFlight = buildingPlaces.get(connection.id);
  if (inFlight) return inFlight;
  const task = new Promise((settle) => {
    const finish = (value) => {
      buildingPlaces.delete(connection.id);
      if (value?.places) {
        mkdirSync(dirname(placesFile(connection.id)), { recursive: true });
        writeFileSync(placesFile(connection.id), `${JSON.stringify(value, null, 2)}\n`);
        placesMemo.set(connection.id, value);
      }
      settle(value);
    };
    let worker;
    try {
      worker = new Worker(new URL('./places-worker.mjs', import.meta.url), {
        workerData: { connection },
      });
    } catch (error) {
      finish({ error: String(error?.message || error) });
      return;
    }
    worker.once('message', (message) => {
      finish(
        message?.ok ? message.points : { error: message?.error || 'mesure sans résultat' },
      );
      worker.terminate().catch(() => {});
    });
    worker.once('error', (error) => finish({ error: String(error?.message || error) }));
  });
  buildingPlaces.set(connection.id, task);
  return task;
}

/** Centres disponibles ; une mesure est lancée en fond s'ils manquent. */
function ensurePlaces(connection) {
  if (!connection || (connection.kind !== 'sqlite' && connection.kind !== 'postgres'))
    return null;
  const cached = cachedPlaces(connection.id);
  const fresh = cached && Date.now() - Date.parse(cached.builtAt) < PLACES_TTL_MS;
  if (!fresh && !buildingPlaces.has(connection.id)) buildPlaces(connection).catch(() => {});
  return cached;
}

/* Points de libellé des pays (Natural Earth, domaine public), exportés par
 * `scripts/hub-seed-places.mjs`. Dernier recours : un pays dont aucun registre
 * n'a encore de coordonnée reste plaçable. */
/* Villes du pack Natural Earth, exportées par `scripts/hub-seed-gazetteer.mjs`
 * avec leur pays : un nom de commune se résout donc sans réseau. */
function referenceGazetteer() {
  const pack = readJson(join(DATA_DIR, 'places', 'gazetteer.json'), null);
  return { map: gazetteerMap(pack), source: pack?.source || null, licence: pack?.licence || null };
}

function referenceCountries() {
  const pack = readJson(join(DATA_DIR, 'places', 'countries.json'), null);
  return { map: countryLabelMap(pack), source: pack?.source || null, licence: pack?.licence || null };
}

function placesState(connection) {
  const cached = connection ? cachedPlaces(connection.id) : null;
  return {
    ready: Boolean(cached),
    builtAt: cached?.builtAt || null,
    cities: cached?.places?.length ?? 0,
    countries: cached?.centroids?.length ?? 0,
    reference: referenceCountries().map.size,
    building: connection ? buildingPlaces.has(connection.id) : false,
  };
}

/* ------------------------------------------------------------ connections */

function connectionById(id) {
  return registry().connections.find((connection) => connection.id === id) || null;
}

async function ping(connection) {
  const started = Date.now();
  try {
    if (connection.kind === 'sqlite') {
      const db = openSqlite(connection);
      db.prepare('SELECT 1 AS ok').get();
      return { id: connection.id, kind: 'sqlite', ok: true, ms: Date.now() - started };
    }
    if (connection.kind === 'postgres') {
      const rows = await postgresRows(connection, 'SELECT 1 AS ok', [], process.env, {
        maxRows: 1,
      });
      if (!rows.length) throw new Error('PostgreSQL ne répond pas');
      return { id: connection.id, kind: 'postgres', ok: true, ms: Date.now() - started };
    }
    if (connection.kind === 'http') {
      const response = await fetch(new URL(connection.health || '/health', connection.baseUrl), {
        method: 'GET',
        signal: AbortSignal.timeout(Number(connection.timeoutMs || 4000)),
        headers: { Accept: 'application/json' },
      });
      return {
        id: connection.id,
        kind: 'http',
        ok: response.ok,
        status: response.status,
        ms: Date.now() - started,
      };
    }
    return { id: connection.id, kind: connection.kind, ok: false, error: 'type inconnu' };
  } catch (error) {
    return {
      id: connection.id,
      kind: connection.kind,
      ok: false,
      ms: Date.now() - started,
      error: String(error?.message || error),
    };
  }
}

/* ---------------------------------------------------------------- datasets */

function aggregateValue(entry) {
  const failed = (error) => ({
    id: entry.id,
    label: entry.label,
    country: entry.country || null,
    connection: entry.connection || null,
    unit: entry.unit || null,
    licence: entry.licence || null,
    url: entry.url || null,
    value: null,
    error: String(error?.message || error),
  });
  if (!entry.sql) return failed('aucune requête déclarée');
  const connection = connectionById(entry.connection);
  if (!connection) return failed(`connexion inconnue : ${entry.connection}`);
  try {
    const rows = runSql(connection, entry.sql, entry.params || []);
    const row = rows[0] || {};
    const value = Number(row[entry.valueColumn || 'value']);
    if (!Number.isFinite(value)) return failed('la requête ne renvoie pas de valeur numérique');
    return {
      id: entry.id,
      label: entry.label,
      country: entry.country || null,
      connection: connection.id,
      unit: entry.unit || row.unit || null,
      licence: entry.licence || row.licence || null,
      url: entry.url || row.url || null,
      asOf: row.as_of || row.asOf || null,
      publishedAt: row.published_at || row.publishedAt || null,
      value,
      note: entry.note || row.note || null,
      sql: entry.sql,
    };
  } catch (error) {
    return failed(error);
  }
}

function buildDatasets({ wait = false } = {}) {
  const { connections, sources } = registry();
  const sqlite = connections.filter((connection) => connection.kind === 'sqlite');
  const snapshots = new Map();
  let building_any = false;

  for (const connection of sqlite) {
    const snapshot = cachedSnapshot(connection.id);
    snapshots.set(connection.id, snapshot);
    if (!snapshot || isStale(snapshot)) {
      if (snapshot) {
        buildSnapshot(connection).catch(() => {});
        building_any = true;
      } else if (wait) {
        /* first call may block: the page is not worth a wrong zero */
      } else {
        buildSnapshot(connection).catch(() => {});
        building_any = true;
      }
    }
  }

  const books = sqlite.map((connection) => {
    const snapshot = snapshots.get(connection.id);
    return {
      id: connection.id,
      label: connection.label || connection.id,
      path: connection.path,
      rows: snapshot ? snapshot.total : null,
      sources: snapshot ? snapshot.sources.length : null,
      bytes: snapshot ? snapshot.bytes : null,
      builtAt: snapshot?.builtAt || null,
      building: !snapshot || building_any,
      error: snapshot?.error || null,
      note: connection.note || null,
    };
  });

  const rows = new Map();
  for (const [id, snapshot] of snapshots)
    if (snapshot?.sources) for (const entry of snapshot.sources) rows.set(entry.id, entry.rows);

  const catalog = sources.map((entry) => {
    const base = {
      id: entry.id,
      label: entry.label || entry.id,
      country: entry.country || null,
      operator: entry.operator || null,
      connection: entry.connection || null,
      kind: entry.kind || 'register',
      licence: entry.licence || null,
      url: entry.url || null,
      note: entry.note || null,
      importedAt: entry.importedAt || null,
    };
    if (base.kind !== 'register') return base;
    const present = rows.has(entry.id);
    return {
      ...base,
      rows: present ? rows.get(entry.id) : 0,
      present,
      share: null,
    };
  });

  for (const book of books) {
    const total = book.rows || 0;
    if (!total) continue;
    for (const entry of catalog)
      if (entry.connection === book.id && entry.rows != null)
        entry.share = entry.rows / total;
  }

  const aggregates = sources
    .filter((entry) => (entry.kind || 'register') === 'aggregate')
    .map(aggregateValue);

  const pending = [...building.keys()];
  return {
    schemaVersion: 2,
    generatedAt: new Date().toISOString(),
    ready: building_any === false && books.every((book) => book.rows !== null),
    pending,
    hub: {
      dataDir: DATA_DIR,
      connections: connections.length,
      sources: sources.length,
      layers: registry().layers.length,
      snapshotTtlMs: SNAPSHOT_TTL_MS,
      method:
        'Chaque nombre est un COUNT exécuté par le hub sur la connexion déclarée ; ' +
        'aucune valeur n’est écrite dans le code. Un agrégat officiel est une requête ' +
        'nommée sur une table de référence datée.',
    },
    books,
    sources: catalog,
    aggregates,
  };
}

/* ------------------------------------------------------------------ layers */

function toFeatureCollection(rows, resolve = null) {
  const features = [];
  const precisions = { address: 0, exact: 0, city: 0, country: 0 };
  let unplotted = 0;
  for (const row of rows) {
    const { geometry, lat, latitude, lon, lng, longitude, ...properties } = row;
    let shape = null;
    let precision = null;
    const resolved = resolve ? resolve(row) : null;
    if (resolved) {
      shape = { type: 'Point', coordinates: [resolved.lon, resolved.lat] };
      precision = resolved.precision;
    }
    if (!shape && geometry) {
      try {
        shape = typeof geometry === 'string' ? JSON.parse(geometry) : geometry;
      } catch {
        shape = null;
      }
    }
    if (!shape) {
      const latitudeValue = Number(lat ?? latitude);
      const longitudeValue = Number(lon ?? lng ?? longitude);
      if (Number.isFinite(latitudeValue) && Number.isFinite(longitudeValue))
        shape = { type: 'Point', coordinates: [longitudeValue, latitudeValue] };
    }
    if (!shape) {
      unplotted += 1;
      continue;
    }
    if (precision) precisions[precision] += 1;
    features.push({
      type: 'Feature',
      geometry: shape,
      properties: precision
        ? { ...properties, precision, pointSource: resolved.source }
        : properties,
    });
  }
  return {
    type: 'FeatureCollection',
    features,
    properties: { plotted: features.length, unplotted, precisions },
  };
}

/**
 * Résout le point d'une ligne à partir de son adresse, sans jamais inventer :
 * coordonnée du registre (`exact`), sinon centre mesuré de sa ville (`city`),
 * sinon centre mesuré de son pays (`country`), sinon rien — la ligne est
 * comptée comme non placée, jamais posée à (0, 0).
 */
function layerPointResolver(layer, connection) {
  const config = layer.point;
  if (!config || typeof config !== 'object') return null;
  const latColumn = safeColumns([config.lat])[0] || 'lat';
  const lonColumn = safeColumns([config.lon])[0] || 'lon';
  const cityColumn = safeColumns([config.city])[0] || 'city';
  const countryColumn = safeColumns([config.country])[0] || 'country';
  const addressColumn = safeColumns([config.address])[0] || null;
  const points = ensurePlaces(connection);
  const { places, centroids } = placeMaps(points || {});
  return createPointResolver({
    point: config,
    places,
    centroids,
    reference: referenceCountries().map,
    gazetteer: referenceGazetteer().map,
  });
}

/**
 * Une couche tabulaire (`format: "rows"`) sert un extrait paginé d'un carnet
 * mondial. Seules les colonnes que la couche déclare peuvent être filtrées :
 * aucun nom de colonne ne vient de l'URL, et aucune valeur n'est concaténée
 * dans le SQL. La mesure tourne dans un worker, jamais sur le fil HTTP.
 */
const safeColumns = (value) =>
  (Array.isArray(value) ? value : [])
    .map((column) => String(column || '').trim())
    .filter((column) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(column));

function layerPageSize(layer, url) {
  const declared = Number(layer.pageSize) > 0 ? Number(layer.pageSize) : LAYER_PAGE_DEFAULT;
  const ceiling = Math.min(
    Number(layer.maxPageSize) > 0 ? Number(layer.maxPageSize) : LAYER_PAGE_MAX,
    LAYER_PAGE_MAX,
    MAX_ROWS,
  );
  const requested = Number(url.searchParams.get('limit'));
  const size = Number.isFinite(requested) && requested > 0 ? requested : declared;
  return Math.min(Math.max(Math.trunc(size), 1), ceiling);
}

/**
 * Une page par pays présent : la carte du monde entière en une seule requête.
 * Chaque pays garde son filtre et son plafond ; aucune liste de pays n'est
 * écrite ici, elle vient de la couverture mesurée.
 */
function layerPerCountryPlans(layer, url, perCountry) {
  const countryColumn = safeColumns([layer.point?.country])[0] || 'country';
  const countries = layerCoverage(layer)
    .countries.map((entry) => entry.country)
    .filter(Boolean);
  const plans = [];
  for (const country of countries) {
    const scoped = new URL(url.toString());
    scoped.searchParams.set(countryColumn, country);
    scoped.searchParams.set('limit', String(perCountry));
    scoped.searchParams.set('offset', '0');
    scoped.searchParams.delete('perCountry');
    plans.push({ country, plan: layerRowQuery(layer, scoped) });
  }
  return plans;
}

function layerRowQuery(layer, url) {
  const body = String(layer.sql || '').trim().replace(/;+$/, '');
  if (!body) throw new Error('couche sans requête');
  const filters = safeColumns(layer.filters);
  const search = safeColumns(layer.search);
  const where = [];
  const filterParams = [];
  const applied = {};
  for (const column of filters) {
    const value = url.searchParams.get(column);
    if (value === null || value === '') continue;
    where.push(`${quoted(column)} = ?`);
    filterParams.push(value);
    applied[column] = value;
  }
  const text = (url.searchParams.get('q') || '').trim();
  if (text && search.length) {
    where.push(`(${search.map((column) => `${quoted(column)} LIKE ?`).join(' OR ')})`);
    for (const _column of search) filterParams.push(`${text}%`);
    applied.q = text;
  }
  const requestedOffset = Number(url.searchParams.get('offset'));
  const offset = Number.isFinite(requestedOffset) && requestedOffset > 0 ? Math.trunc(requestedOffset) : 0;
  const limit = layerPageSize(layer, url);
  const clause = where.length ? ` WHERE ${where.join(' AND ')}` : '';
  return {
    limit,
    offset,
    filters: applied,
    filterable: filters,
    rowsSql: `SELECT * FROM (${body})${clause} LIMIT ? OFFSET ?`,
    rowsParams: [...filterParams, limit, offset],
    countSql: `SELECT COUNT(*) AS total FROM (${body})${clause}`,
    countParams: filterParams,
  };
}

async function layerRows(layer, connection, url) {
  const perCountry = Math.min(Number(url.searchParams.get('perCountry')) || 0, 500);
  const perPlans = perCountry > 0 ? layerPerCountryPlans(layer, url, perCountry) : [];
  const plans = perPlans.length ? perPlans : null;
  const plan = plans ? plans[0].plan : layerRowQuery(layer, url);
  const queries = plans
    ? plans.map((entry, index) => ({
        key: `c${index}`,
        sql: entry.plan.rowsSql,
        params: entry.plan.rowsParams,
      }))
    : [{ key: 'rows', sql: plan.rowsSql, params: plan.rowsParams }];
  /* Le worker exécute ce qu'on lui donne : la lecture seule se vérifie ici. */
  for (const query of queries) assertReadOnly(query.sql);
  const count = url.searchParams.get('count') === '1' && !plans;
  if (count) {
    assertReadOnly(plan.countSql);
    queries.push({ key: 'total', sql: plan.countSql, params: plan.countParams });
  }
  const started = Date.now();
  const result = await runInWorker(connection, queries, {
    timeoutMs: Number(layer.timeoutMs) > 0 ? Number(layer.timeoutMs) : LAYER_TIMEOUT_MS,
  });
  const answer = {
    layer: layer.id,
    label: layer.label || layer.id,
    connection: connection.id,
    generatedAt: new Date().toISOString(),
    measuredMs: Date.now() - started,
    limit: plan.limit,
    offset: plan.offset,
    filters: plan.filters,
    filterable: plan.filterable,
    count: 0,
    total: null,
    hasMore: false,
    nextOffset: null,
    places: placesState(connection),
    rows: [],
  };
  if (!result.ok) return { status: 504, answer: { ...answer, error: result.error } };
  const rows = plans
    ? plans.flatMap((entry, index) => result.results[`c${index}`] || [])
    : result.results.rows || [];
  const perCountries = plans
    ? Object.fromEntries(
        plans.map((entry, index) => [entry.country, (result.results[`c${index}`] || []).length]),
      )
    : null;
  /* Même en tableau, chaque ligne sait où elle se place. */
  const resolve = layerPointResolver(layer, connection);
  let plotted = null;
  if (resolve) {
    const precisions = { address: 0, exact: 0, city: 0, country: 0 };
    let unplotted = 0;
    for (const row of rows) {
      const point = resolve(row);
      if (!point) {
        unplotted += 1;
        continue;
      }
      row.point = point;
      precisions[point.precision] += 1;
    }
    plotted = { precisions, unplotted };
  }
  return {
    status: 200,
    answer: {
      ...answer,
      rows,
      plotted,
      perCountry: plans ? plan.limit : null,
      countries: perCountries,
      count: rows.length,
      total: count ? Number(result.results.total?.[0]?.total ?? 0) : null,
      hasMore: plans ? false : rows.length === plan.limit,
      nextOffset: plans || rows.length !== plan.limit ? null : plan.offset + rows.length,
    },
  };
}

/**
 * Couverture d'une couche mondiale : les pays servis et leurs lignes mesurées.
 * Rien n'est scanné ici — les compteurs viennent de l'instantané de la
 * connexion, et l'appartenance d'une source à un pays de son catalogue.
 */
function layerCoverage(layer) {
  const { sources } = registry();
  const snapshot = cachedSnapshot(layer.connection);
  const measured = new Map((snapshot?.sources || []).map((entry) => [entry.id, Number(entry.rows)]));
  const countries = new Map();
  const entries = [];
  const unassigned = { rows: 0, sources: [] };
  const declared = new Set();
  let covered = 0;
  for (const source of sources) {
    if ((source.kind || 'register') !== 'register') continue;
    if (source.connection !== layer.connection) continue;
    declared.add(source.id);
    const rows = measured.has(source.id) ? measured.get(source.id) : null;
    const country = source.country || null;
    entries.push({ id: source.id, label: source.label || source.id, country, rows });
    if (!rows || rows <= 0) continue;
    /* Un registre mondial n'a pas de pays : il ne fabrique pas un pays « nul ». */
    if (!country) {
      unassigned.rows += rows;
      unassigned.sources.push(source.id);
      continue;
    }
    covered += rows;
    const bucket = countries.get(country) || { country, rows: 0, sources: [] };
    bucket.rows += rows;
    bucket.sources.push(source.id);
    countries.set(country, bucket);
  }
  /* Ce que la base contient sans que le catalogue le déclare : compté, jamais
   * caché. La couverture ne peut donc pas promettre plus qu'elle ne mesure. */
  const undeclared = [...measured.entries()]
    .filter(([id, rows]) => !declared.has(id) && rows > 0)
    .map(([id, rows]) => ({ id, rows }))
    .sort((a, b) => b.rows - a.rows);
  return {
    layer: layer.id,
    label: layer.label || layer.id,
    connection: layer.connection,
    measuredAt: snapshot?.builtAt || null,
    total: snapshot?.total ?? null,
    covered,
    places: placesState(connectionById(layer.connection)),
    countries: [...countries.values()].sort(
      (a, b) => b.rows - a.rows || String(a.country).localeCompare(String(b.country)),
    ),
    unassigned,
    undeclared,
    sources: entries.sort((a, b) => (b.rows ?? -1) - (a.rows ?? -1)),
  };
}

async function layerPayload(layer) {
  if (layer.kind === 'http') {
    const connection = connectionById(layer.connection);
    const base = connection?.baseUrl || '';
    const url = new URL(layer.path || layer.url, base || undefined).toString();
    const response = await fetch(url, {
      headers: { Accept: 'application/json', ...(layer.headers || {}) },
      signal: AbortSignal.timeout(Number(layer.timeoutMs || 20_000)),
    });
    if (!response.ok) throw new Error(`amont ${response.status}`);
    return { contentType: response.headers.get('content-type') || 'application/json', body: await response.text() };
  }
  if (layer.kind === 'file') {
    const file = resolve(DATA_DIR, layer.file);
    if (!file.startsWith(resolve(DATA_DIR))) throw new Error('chemin hors du dossier de données');
    if (!existsSync(file)) throw new Error(`fichier absent : ${layer.file}`);
    return {
      contentType: layer.contentType || 'application/geo+json; charset=utf-8',
      body: readFileSync(file, 'utf8'),
    };
  }
  throw new Error(`type de couche inconnu : ${layer.kind}`);
}

/* ------------------------------------------------------------------ server */

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);

/**
 * Une origine locale est toujours acceptée : le hub est un service de cette
 * machine, et un serveur de développement qui change de port (4173, 4175, …)
 * ne doit pas casser la couche. Une origine distante reste filtrée par
 * HUB_ALLOW_ORIGINS.
 */
function originAllowed(origin) {
  if (ALLOWED_ORIGINS.includes('*') || ALLOWED_ORIGINS.includes(origin)) return true;
  try {
    const parsed = new URL(origin);
    return LOOPBACK_HOSTS.has(parsed.hostname) && ['http:', 'https:'].includes(parsed.protocol);
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------- mode monde */

/* Toutes les entreprises d'un carnet ne tiennent pas dans un GeoJSON : le mode
 * monde les sert une fois, encodées en deux tampons que la carte dessine d'un
 * seul trait. La construction se fait en fond, une par couche, et son résultat
 * est daté (`HUB_WORLD_TTL_MS`, 24 h par défaut). */
const WORLD_TTL_MS = Number(process.env.HUB_WORLD_TTL_MS || 24 * 3_600_000);
const worldBuilds = new Map();
const worldFailures = new Map();

const worldFile = (layerId, suffix) => join(DATA_DIR, 'world', `${layerId}.${suffix}`);

function worldMeta(layerId) {
  const meta = readJson(worldFile(layerId, 'json'), null);
  return meta?.builtAt ? meta : null;
}

const worldFresh = (meta) =>
  Boolean(meta) && Date.now() - Date.parse(meta.builtAt) < WORLD_TTL_MS;

function buildWorld(layer, connection) {
  const inFlight = worldBuilds.get(layer.id);
  if (inFlight) return inFlight;
  const state = {
    rows: 0,
    count: 0,
    startedAt: new Date().toISOString(),
    promise: null,
  };
  state.promise = new Promise((settle) => {
    let worker;
    const finish = (value) => {
      worldBuilds.delete(layer.id);
      if (value?.error) worldFailures.set(layer.id, { error: value.error, at: Date.now() });
      else worldFailures.delete(layer.id);
      settle(value);
    };
    try {
      worker = new Worker(new URL('./world-worker.mjs', import.meta.url), {
        workerData: { connection, layer, dataDir: DATA_DIR, layerId: layer.id },
      });
    } catch (error) {
      finish({ error: String(error?.message || error) });
      return;
    }
    worker.on('message', (message) => {
      if (message?.type === 'progress') {
        state.rows = Number(message.rows) || 0;
        state.count = Number(message.count) || 0;
        return;
      }
      finish(message?.ok ? message.meta : { error: message?.error || 'monde sans résultat' });
      worker.terminate().catch(() => {});
    });
    worker.once('error', (error) => finish({ error: String(error?.message || error) }));
  });
  worldBuilds.set(layer.id, state);
  return state;
}

/** Un tampon du mode monde, flux direct : 300 Mo ne s'assemblent jamais en RAM. */
function serveWorldFile(res, file) {
  if (!existsSync(file)) return send(res, 404, { error: 'monde non construit' });
  const size = statSync(file).size;
  res.writeHead(200, {
    'Content-Type': 'application/octet-stream',
    'Content-Length': String(size),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  createReadStream(file).pipe(res);
}

function cors(req, res) {
  const origin = req.headers.origin;
  if (!origin) return;
  if (originAllowed(origin)) {
    res.setHeader('Access-Control-Allow-Origin', ALLOWED_ORIGINS.includes('*') ? '*' : origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  }
}

function send(res, status, payload, contentType = 'application/json; charset=utf-8') {
  const body =
    typeof payload === 'string' ? payload : `${JSON.stringify(payload, null, 2)}\n`;
  res.writeHead(status, {
    'Content-Type': contentType,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function authorized(req) {
  if (!TOKEN) return true;
  const header = req.headers.authorization || '';
  return header === `Bearer ${TOKEN}`;
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 500_000) throw new Error('corps trop volumineux');
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

const server = http.createServer(async (req, res) => {
  cors(req, res);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }
  const url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
  const pathname = url.pathname.replace(/\/+$/, '') || '/';

  if (pathname === '/health' && req.method === 'GET') {
    const { connections } = registry();
    return send(res, 200, {
      ok: true,
      service: 'sextant-hub',
      version: 1,
      uptimeSeconds: Math.round(process.uptime()),
      dataDir: DATA_DIR,
      connections: connections.length,
      building: [...building.keys()],
      places: [...buildingPlaces.keys()],
    });
  }

  if (!pathname.startsWith('/api/v1')) return send(res, 404, { error: 'route inconnue' });
  if (!authorized(req)) return send(res, 401, { error: 'jeton requis' });

  const route = pathname.slice('/api/v1'.length) || '/';

  try {
    if (route === '/connections' && req.method === 'GET') {
      const { connections } = registry();
      const statuses = await Promise.all(connections.map(ping));
      return send(res, 200, {
        dataDir: DATA_DIR,
        connections: connections.map((connection) => {
          const state = statuses.find((entry) => entry.id === connection.id);
          return {
            id: connection.id,
            label: connection.label || connection.id,
            kind: connection.kind,
            entity: connection.entity || null,
            path: connection.path || null,
            baseUrl: connection.baseUrl || null,
            licence: connection.licence || null,
            note: connection.note || null,
            live: state || null,
            snapshot: cachedSnapshot(connection.id)?.builtAt || null,
          };
        }),
      });
    }

    if (route === '/sources' && req.method === 'GET') {
      const payload = buildDatasets();
      return send(res, 200, {
        generatedAt: payload.generatedAt,
        ready: payload.ready,
        pending: payload.pending,
        sources: payload.sources,
      });
    }

    if (route.startsWith('/sources/') && req.method === 'GET') {
      const id = decodeURIComponent(route.slice('/sources/'.length));
      const { sources } = registry();
      const entry = sources.find((source) => source.id === id);
      if (!entry) return send(res, 404, { error: `source inconnue : ${id}` });
      const connection = connectionById(entry.connection);
      const answer = { ...entry };
      /* Le détail répond depuis l'instantané ; les mesures lourdes (clés
       * distinctes, statuts) ne tournent que sur demande explicite. */
      const live = url.searchParams.get('live') === '1';
      if (connection?.kind === 'sqlite') {
        const table = quoted(connection.entity || 'companies');
        const column = quoted(connection.sourceColumn || 'source');
        /* Le compteur vient de l'instantané déjà mesuré : pas de second
         * balayage du carnet pour une valeur qu'on possède. */
        const measured = cachedSnapshot(connection.id)?.sources?.find((row) => row.id === id);
        const queries = [];
        if (measured) answer.liveRows = measured.rows;
        else
          queries.push({
            key: 'rows',
            sql: `SELECT COUNT(*) AS rows FROM ${table} WHERE ${column} = ?`,
            params: [id],
          });
        if (entry.distinct && live)
          queries.push({
            key: 'keys',
            sql: `SELECT COUNT(DISTINCT ${quoted(entry.distinct)}) AS keys FROM ${table} WHERE ${column} = ?`,
            params: [id],
          });
        if (entry.statusColumn && live)
          queries.push({
            key: 'statuses',
            sql: `SELECT ${quoted(entry.statusColumn)} AS status, COUNT(*) AS rows FROM ${table} WHERE ${column} = ? GROUP BY 1 ORDER BY rows DESC`,
            params: [id],
          });

        const started = Date.now();
        const result = await runInWorker(connection, queries);
        if (queries.length) answer.measuredMs = Date.now() - started;
        if (!result.ok) answer.error = result.error;
        else {
          if (result.results.rows) answer.liveRows = Number(result.results.rows[0]?.rows ?? 0);
          if (result.results.keys) answer.keyCount = Number(result.results.keys[0]?.keys ?? 0);
          if (result.results.statuses) answer.statuses = result.results.statuses;
        }
      }
      return send(res, 200, answer);
    }

    if (route === '/aggregates' && req.method === 'GET') {
      const { sources } = registry();
      return send(res, 200, {
        generatedAt: new Date().toISOString(),
        aggregates: sources
          .filter((entry) => (entry.kind || 'register') === 'aggregate')
          .map(aggregateValue),
      });
    }

    if (route === '/datasets' && req.method === 'GET') {
      const payload = buildDatasets();
      const wait = url.searchParams.get('wait') === '1';
      if (!payload.ready && !wait)
        return send(res, 202, { ...payload, message: 'mesure en cours' });
      return send(res, 200, payload);
    }

    if (route === '/layers' && req.method === 'GET') {
      const { layers, connections } = registry();
      return send(res, 200, {
        generatedAt: new Date().toISOString(),
        layers: layers.map((layer) => ({
          id: layer.id,
          label: layer.label || layer.id,
          kind: layer.kind,
          connection: layer.connection || null,
          licence: layer.licence || null,
          country: layer.country || null,
          note: layer.note || null,
          available: connections.some((connection) => connection.id === layer.connection),
          format: layer.kind === 'sql' ? layer.format || 'geojson' : null,
          filters: safeColumns(layer.filters),
          search: safeColumns(layer.search),
          countries:
            layer.kind === 'sql' ? layerCoverage(layer).countries.length : null,
          source: layer.kind === 'http' ? layer.path || layer.url : layer.sql || layer.file,
        })),
      });
    }

    if (route.startsWith('/layers/') && req.method === 'GET') {
      const [id, action, file] = decodeURIComponent(route.slice('/layers/'.length)).split('/');
      const { layers } = registry();
      const layer = layers.find((entry) => entry.id === id);
      if (!layer) return send(res, 404, { error: `couche inconnue : ${id}` });
      if (action === 'coverage') return send(res, 200, layerCoverage(layer));
      if (action === 'world') {
        if (layer.kind !== 'sql') return send(res, 400, { error: `couche sans mode monde : ${id}` });
        if (file === 'positions.bin') return serveWorldFile(res, worldFile(layer.id, 'positions.bin'));
        if (file === 'meta.bin') return serveWorldFile(res, worldFile(layer.id, 'meta.bin'));
        if (file) return send(res, 404, { error: `fichier de monde inconnu : ${file}` });
        const meta = worldMeta(layer.id);
        if (worldFresh(meta)) return send(res, 200, meta);
        const failure = worldFailures.get(layer.id);
        if (failure && Date.now() - failure.at < 60_000)
          return send(res, 500, { layer: layer.id, error: failure.error });
        const connection = connectionById(layer.connection);
        if (!connection)
          return send(res, 503, { error: `connexion indisponible : ${layer.connection}` });
        const state = buildWorld(layer, connection);
        return send(res, 202, {
          layer: layer.id,
          status: 'building',
          rows: state.rows,
          count: state.count,
          startedAt: state.startedAt,
          previous: meta?.builtAt || null,
        });
      }
      if (action) return send(res, 404, { error: `route de couche inconnue : ${action}` });
      if (layer.kind === 'sql') {
        const connection = connectionById(layer.connection);
        if (!connection) return send(res, 503, { error: `connexion indisponible : ${layer.connection}` });
        const timeoutMs = Number(layer.timeoutMs) > 0 ? Number(layer.timeoutMs) : LAYER_TIMEOUT_MS;
        const requested = url.searchParams.get('format');
        const format =
          requested === 'rows' || requested === 'geojson'
            ? requested
            : layer.format || 'geojson';
        if (format === 'rows') {
          const { status, answer } = await layerRows(layer, connection, url);
          return send(res, status, answer);
        }
        /* Une couche qui déclare un point se pagine et se filtre ; une couche
         * historique rend sa requête entière, comme avant. */
        const resolve = layerPointResolver(layer, connection);
        const perCountry = Math.min(Number(url.searchParams.get('perCountry')) || 0, 500);
        const perPlans =
          resolve && perCountry > 0 ? layerPerCountryPlans(layer, url, perCountry) : [];
        const plan = perPlans.length
          ? perPlans[0].plan
          : resolve
            ? layerRowQuery(layer, url)
            : null;
        const queries = perPlans.length
          ? perPlans.map((entry, index) => ({
              key: `c${index}`,
              sql: entry.plan.rowsSql,
              params: entry.plan.rowsParams,
            }))
          : [
              plan
                ? { key: 'rows', sql: plan.rowsSql, params: plan.rowsParams }
                : { key: 'rows', sql: layer.sql, params: layer.params || [] },
            ];
        for (const query of queries) assertReadOnly(query.sql);
        const started = Date.now();
        const result = await runInWorker(connection, queries, { timeoutMs });
        if (!result.ok)
          return send(res, 504, { layer: layer.id, connection: connection.id, error: result.error });
        const rows = perPlans.length
          ? perPlans.flatMap((entry, index) => result.results[`c${index}`] || [])
          : result.results.rows || [];
        const collection = toFeatureCollection(rows, resolve);
        if (plan)
          Object.assign(collection.properties, {
            layer: layer.id,
            connection: connection.id,
            limit: plan.limit,
            offset: plan.offset,
            filters: plan.filters,
            perCountry: perPlans.length ? plan.limit : null,
            countries: perPlans.length
              ? Object.fromEntries(
                  perPlans.map((entry, index) => [
                    entry.country,
                    (result.results[`c${index}`] || []).length,
                  ]),
                )
              : null,
            hasMore: perPlans.length ? false : rows.length === plan.limit,
            nextOffset:
              perPlans.length || rows.length !== plan.limit
                ? null
                : plan.offset + rows.length,
            places: placesState(connection),
            measuredMs: Date.now() - started,
          });
        return send(res, 200, JSON.stringify(collection), 'application/geo+json; charset=utf-8');
      }
      const payload = await layerPayload(layer);
      return send(res, 200, payload.body, payload.contentType);
    }

    if (route === '/query' && req.method === 'POST') {
      const body = await readBody(req);
      const connection = connectionById(body.connection);
      if (!connection) return send(res, 400, { error: 'connexion requise' });
      const started = Date.now();
      const rows =
        connection.kind === 'postgres'
          ? await postgresRows(
              connection,
              body.sql,
              Array.isArray(body.params) ? body.params : [],
              process.env,
              { maxRows: MAX_ROWS },
            )
          : runSql(connection, body.sql, Array.isArray(body.params) ? body.params : []);
      return send(res, 200, {
        connection: connection.id,
        rows,
        count: rows.length,
        ms: Date.now() - started,
      });
    }

    if (route === '/refresh' && req.method === 'POST') {
      const body = await readBody(req);
      const targets = body.connection
        ? [connectionById(body.connection)].filter(Boolean)
        : registry().connections.filter(
            (connection) => connection.kind === 'sqlite' || connection.kind === 'postgres',
          );
      const snapshots = await Promise.all(targets.map(buildSnapshot));
      return send(res, 202, {
        refreshed: snapshots.map((snapshot) => ({
          connection: snapshot.connection,
          total: snapshot.total,
          builtAt: snapshot.builtAt,
          durationMs: snapshot.durationMs,
          error: snapshot.error || null,
        })),
      });
    }

    return send(res, 404, { error: 'route inconnue' });
  } catch (error) {
    return send(res, 400, { error: String(error?.message || error) });
  }
});

server.listen(PORT, HOST, () => {
  const { connections } = registry();
  console.log(`sextant-hub ${HOST}:${PORT} · données ${DATA_DIR}`);
  console.log(`connexions déclarées : ${connections.length}`);
  for (const connection of connections) {
    if (connection.kind !== 'sqlite') continue;
    const snapshot = cachedSnapshot(connection.id);
    if (!snapshot || isStale(snapshot)) {
      console.log(`  mesure ${connection.id}…`);
      buildSnapshot(connection).then((result) =>
        console.log(
          `  ${connection.id} : ${result.total ?? '—'} lignes · ${result.sources.length} sources${
            result.error ? ` · ${result.error}` : ''
          }`,
        ),
      );
    }
  }
});
