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
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { Worker } from 'node:worker_threads';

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
const SNAPSHOT_TTL_MS = Number(process.env.HUB_SNAPSHOT_TTL_MS || 600_000);
const MAX_ROWS = Number(process.env.HUB_MAX_ROWS || 20_000);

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

function toFeatureCollection(rows) {
  const features = [];
  for (const row of rows) {
    const { geometry, lat, latitude, lon, lng, longitude, ...properties } = row;
    let shape = null;
    if (geometry) {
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
    if (!shape) continue;
    features.push({ type: 'Feature', geometry: shape, properties });
  }
  return { type: 'FeatureCollection', features };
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
  if (layer.kind === 'sql') {
    const connection = connectionById(layer.connection);
    if (!connection) throw new Error(`connexion inconnue : ${layer.connection}`);
    const rows = runSql(connection, layer.sql, layer.params || []);
    return {
      contentType: 'application/geo+json; charset=utf-8',
      body: JSON.stringify(toFeatureCollection(rows)),
    };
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

function cors(req, res) {
  const origin = req.headers.origin;
  if (!origin) return;
  if (ALLOWED_ORIGINS.includes('*') || ALLOWED_ORIGINS.includes(origin)) {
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
          source: layer.kind === 'http' ? layer.path || layer.url : layer.sql || layer.file,
        })),
      });
    }

    if (route.startsWith('/layers/') && req.method === 'GET') {
      const id = decodeURIComponent(route.slice('/layers/'.length));
      const { layers } = registry();
      const layer = layers.find((entry) => entry.id === id);
      if (!layer) return send(res, 404, { error: `couche inconnue : ${id}` });
      const payload = await layerPayload(layer);
      return send(res, 200, payload.body, payload.contentType);
    }

    if (route === '/query' && req.method === 'POST') {
      const body = await readBody(req);
      const connection = connectionById(body.connection);
      if (!connection) return send(res, 400, { error: 'connexion requise' });
      const started = Date.now();
      const rows = runSql(connection, body.sql, Array.isArray(body.params) ? body.params : []);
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
        : registry().connections.filter((connection) => connection.kind === 'sqlite');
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
