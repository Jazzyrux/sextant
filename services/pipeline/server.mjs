#!/usr/bin/env node
/**
 * LE PIPELINE DE DONNÉES — source 3.
 *
 * The crawl is orchestration, not another agent runtime: this service asks the
 * StarNet to scan one catalogue page and read the next datasets, then records what
 * it asked and what came back. It owns no agent module, so a restart here can
 * never race the agent state, and StarNet can be restarted without losing the
 * page cursor (that lives on disk, under `.gev/macro/datasets`).
 *
 * Endpoints:
 *   GET  /health
 *   GET  /api/pipeline/status        catalogue, layers, worker state, log tail
 *   GET  /api/pipeline/datasets      a page of the catalogue, via StarNet
 *   GET  /api/pipeline/log?lines=40
 *   POST /api/pipeline/scan          { pages }  -> StarNet dataset scan
 *   POST /api/pipeline/run           { limit, force } -> StarNet dataset read
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  analyzeCkanPortal,
  ckanSiloStatus,
  fetchCkanGeojson,
  inspectPackage,
  readSiloPoints,
  readSiloRows,
  searchCkanCatalog,
} from './ckan.mjs';
import {
  atlasBreakdown,
  atlasCatalog,
  atlasStatus,
  countryAnalysis,
  discoverPortalPoints,
  filterAtlasPoints,
  loadAtlasSnapshot,
} from './atlas.mjs';
import {
  atlasSqlLayer,
  atlasSqlStatus,
  ingestAtlasToSql,
  queryAtlasSql,
} from './atlasSql.mjs';
import { createPipelineMcp } from './mcp.mjs';
import { loadCkanSurvey } from './ckanSurvey.mjs';
import {
  filterGdpPoints,
  gdpStatus,
  loadGdpSnapshot,
} from './indicators.mjs';
import {
  defibrillatorStatus,
  filterDefibrillatorPoints,
  loadDefibrillatorSnapshot,
} from './defibrillators.mjs';
import {
  filterPlacePoints,
  loadPlaceSnapshot,
  placeSource,
  placeStatus,
} from './places.mjs';
import { providerForPrefix, providerPath } from './providers.mjs';

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const STATIC = path.join(ROOT, 'services', 'pipeline', 'static');
const SHARED = path.join(ROOT, 'services', 'shared');
const STATE_DIR = path.join(ROOT, '.gev', 'pipeline');
const LOG = path.join(ROOT, '.gev', 'pipeline.log');
// L'ingestion en bloc vit hors du service : un superviseur détaché écrit sa
// progression sur D:, un worker insère dans SQLite. Cette page ne fait que
// lire ces fichiers — elle ne pilote rien et ne peut donc pas casser la chaîne.
const CENSUS_DIR = path.resolve(process.env.CNPJ_DOWNLOAD_DIR || 'D:/sextant-db/downloads');
const INGEST = {
  db: path.resolve(process.env.CNPJ_DB || 'D:/sextant-db/census-cnpj.sqlite'),
  downloads: CENSUS_DIR,
  progress: path.resolve(
    process.env.CNPJ_PROGRESS || path.join(CENSUS_DIR, '.cnpj-progress.json'),
  ),
  lock: path.resolve(
    process.env.CNPJ_LOCK || path.join(CENSUS_DIR, '.cnpj-supervisor.pid.json'),
  ),
  log: path.resolve(
    process.env.CNPJ_LOG || 'D:/sextant-db/.gev-logs/cnpj-supervisor.log',
  ),
  armyPid: path.resolve(
    process.env.GEV_ACQUISITION_PID ||
      'D:/sextant-db/.gev-logs/acquisition-army.pid.json',
  ),
  armyState: path.join(ROOT, '.gev', 'agents', 'country-acquisition.json'),
  armyLog: path.resolve(
    process.env.GEV_ACQUISITION_LOG ||
      'D:/sextant-db/.gev-logs/acquisition-army.log',
  ),
};
const HOST = process.env.GEV_PIPELINE_HOST || '127.0.0.1';
const PORT = Number(process.env.GEV_PIPELINE_PORT) || 4190;
const STARNET_URL = (
  process.env.GEV_STARNET_URL ||
  process.env.GEV_MINE_URL ||
  'http://127.0.0.1:4180'
).replace(/\/+$/, '');
// The pipeline worker is a legacy autonomous loop. The runtime enqueues
// `pipeline.step` jobs instead; this only comes back with the single legacy
// switch, and can still be disabled explicitly with GEV_PIPELINE_WORKER=0.
const WORKER =
  process.env.STARNET_LEGACY_LOOPS === '1' &&
  process.env.GEV_PIPELINE_WORKER !== '0';
const SEXTANT_URL = (
  process.env.GEV_SEXTANT_URL || 'http://127.0.0.1:4173'
).replace(/\/+$/, '');
// CKAN is a source in this registry; the pipeline is the MCP, not its client.
const mcp = createPipelineMcp({ askStarNet, askSextant });

const MIME = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
});

function sendJson(res, status, body) {
  const json = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(json),
    'Cache-Control': 'no-store',
  });
  res.end(json);
}

function readBody(req) {
  return new Promise((done, fail) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 32 * 1024) {
        fail(new Error('body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        done(JSON.parse(Buffer.concat(chunks).toString() || '{}'));
      } catch {
        done({});
      }
    });
    req.on('error', fail);
  });
}

function readLog(lines = 40) {
  try {
    const text = fs.readFileSync(LOG, 'utf8');
    return text
      .trimEnd()
      .split(/\r?\n/)
      .slice(-Math.max(1, Math.min(lines, 200)))
      .join('\n');
  } catch {
    return '';
  }
}

function readWorkerState() {
  try {
    return JSON.parse(
      fs.readFileSync(path.join(STATE_DIR, 'state.json'), 'utf8'),
    );
  } catch {
    return null;
  }
}

function readJsonFile(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function tailFile(file, lines = 40) {
  try {
    return fs
      .readFileSync(file, 'utf8')
      .trimEnd()
      .split(/\r?\n/)
      .slice(-Math.max(1, Math.min(lines, 200)))
      .join('\n');
  } catch {
    return '';
  }
}

function pidAlive(pid) {
  const numeric = Number(pid);
  if (!Number.isInteger(numeric) || numeric <= 0) return false;
  try {
    process.kill(numeric, 0);
    return true;
  } catch {
    return false;
  }
}

/** Le débit se lit sur les lots réellement commités, pas sur une horloge. */
function batchRate(file) {
  const batches = Array.isArray(file?.batches) ? file.batches : [];
  if (batches.length < 2) return { rowsPerSecond: 0, windowSeconds: 0 };
  const last = batches[batches.length - 1];
  const windowMs = 10 * 60_000;
  const cutoff = Date.parse(last.at || 0) - windowMs;
  const recent = batches.filter((batch) => Date.parse(batch.at || 0) >= cutoff);
  const first = recent[0] || batches[0];
  const seconds = (Date.parse(last.at || 0) - Date.parse(first.at || 0)) / 1000;
  const rows =
    Number(last.sourceRowsAfter || 0) - Number(first.sourceRowsAfter || 0);
  if (!(seconds > 0) || !(rows > 0)) return { rowsPerSecond: 0, windowSeconds: 0 };
  return { rowsPerSecond: rows / seconds, windowSeconds: seconds };
}

function ingestionSnapshot() {
  const progress = readJsonFile(INGEST.progress, null);
  const text = progress ? JSON.stringify(progress) : '';
  const files = Object.entries(progress?.files || {}).map(([name, file]) => ({
    name,
    ...file,
    index: Number(file.index ?? 0),
  }));
  files.sort((a, b) => a.index - b.index);
  const current = progress?.current
    ? { ...progress.current, rate: undefined }
    : files.find((file) => file.state !== 'validated') || null;
  const completed = Array.isArray(progress?.completed)
    ? progress.completed.map(Number)
    : [];
  const validated = files.filter(
    (file) => file.state === 'validated' || file.state === 'completed',
  );
  // La file connaît les dix archives ; `files` ne contient que celles déjà
  // touchées. On affiche la file, chaque entrée recouverte par son état réel.
  const queue = Array.isArray(progress?.queue) ? progress.queue : [];
  const byName = new Map(files.map((file) => [file.name, file]));
  const rows = queue.length
    ? queue.map((entry, index) => ({
        name: entry.name,
        index,
        state: 'waiting',
        ...(byName.get(entry.name) || {}),
      }))
    : files;
  const sourceRows = validated
    .map((file) => Number(file.sourceRowsAfter))
    .filter(Number.isFinite);
  const beforeRows = files
    .map((file) => Number(file.sourceRowsBefore))
    .filter(Number.isFinite);
  const insertedTotal = files.reduce(
    (sum, file) => sum + (Number(file.rowsInserted) || 0),
    0,
  );
  const errors = [];
  if (!progress) errors.push('progression illisible');
  if (/ENOENT/.test(text)) errors.push('ENOENT dans la progression');
  for (const file of files)
    if (file.state === 'error')
      errors.push(`${file.name}: ${String(file.error || 'erreur').slice(0, 80)}`);
  const supervisor = readJsonFile(INGEST.lock, null);
  return {
    service: 'pipeline-ingestion',
    generatedAt: new Date().toISOString(),
    cnpj: {
      db: INGEST.db,
      downloads: INGEST.downloads,
      progressPath: INGEST.progress,
      total: Number(progress?.queue?.length) || files.length || 10,
      completedCount: completed.length,
      completed,
      currentIndex: Number(progress?.currentIndex ?? 0),
      current: current
        ? {
            index: Number(current.index ?? progress?.currentIndex ?? 0),
            name: current.name,
            state: current.state,
            lineOffset: Number(current.lineOffset) || 0,
            rowsInserted: Number(current.rowsInserted) || 0,
            rowsSkipped: Number(current.rowsSkipped) || 0,
            updatedAt: current.updatedAt || null,
          }
        : null,
      rate: batchRate(
        progress?.current ||
          files.find((file) => file.name === progress?.current?.name),
      ),
      files: rows.map((file) => ({
        index: file.index,
        name: file.name,
        state: file.state || 'waiting',
        lineOffset: Number(file.lineOffset) || 0,
        rowsInserted: Number(file.rowsInserted) || 0,
        rowsSkipped: Number(file.rowsSkipped) || 0,
        sourceRowsBefore: Number(file.sourceRowsBefore) || 0,
        sourceRowsAfter: Number(file.sourceRowsAfter) || 0,
        bytes: Number(file.bytes) || 0,
        sha256: file.sha256 || null,
        archiveRemoved: Boolean(file.archiveRemoved),
        validatedAt: file.validatedAt || file.updatedAt || null,
      })),
      // Le compteur du worker en cours avance lot par lot : c'est la seule
      // attente honnête face à un COUNT qui lit pendant que la chaîne écrit.
      expectedRows:
        Number(progress?.current?.sourceRowsAfter) ||
        (sourceRows.length ? Math.max(...sourceRows) : 0),
      firstSourceRows: beforeRows.length ? Math.min(...beforeRows) : 0,
      insertedTotal,
      errors,
    },
    supervisor: {
      pid: Number(supervisor?.pid) || null,
      alive: pidAlive(supervisor?.pid),
      state: supervisor?.state || null,
      startedAt: supervisor?.startedAt || null,
    },
    armies: (() => {
      const runner = readJsonFile(INGEST.armyPid, null);
      const state = readJsonFile(INGEST.armyState, null);
      const countries = Object.values(state?.countries || {});
      const tally = (key) => {
        const out = { complete: 0, partial: 0, blocked: 0 };
        for (const row of countries) {
          const status = row?.[key]?.status;
          if (status && out[status] !== undefined) out[status] += 1;
        }
        return out;
      };
      const census = tally('census');
      // Le serveur ne démarre l'armée qu'avec le double interrupteur legacy ;
      // seul un lanceur détaché peut donc la faire tourner à côté de l'app.
      const inServer =
        process.env.STARNET_LEGACY_LOOPS === '1' &&
        process.env.GEV_ACQUISITION_ARMY !== '0';
      return {
        enabled: pidAlive(runner?.pid) || inServer,
        inServer,
        runner: {
          pid: Number(runner?.pid) || null,
          alive: pidAlive(runner?.pid),
          cycles: Number(runner?.cycles) || 0,
          lastCycleAt: runner?.lastCycleAt || null,
        },
        countries: { ...census, tracked: countries.length },
      };
    })(),
    disk: (() => {
      try {
        const stats = fs.statfsSync(path.parse(INGEST.db).root);
        return {
          freeBytes: Number(stats.bavail) * Number(stats.bsize),
          totalBytes: Number(stats.blocks) * Number(stats.bsize),
        };
      } catch {
        return null;
      }
    })(),
  };
}

// Un COUNT sur plusieurs dizaines de millions de lignes gèle l'event loop du
// service s'il tourne ici : la mesure part donc dans un processus enfant, et
// le résultat est gardé pour que la page ne relance pas la lecture à chaque
// rafraîchissement.
const COUNT_CACHE = { at: 0, count: null, running: null };

/** Le nombre de lignes que les reçus et le lot courant justifient à l'instant. */
function expectedCnpjRows() {
  const progress = readJsonFile(INGEST.progress, null);
  const current = Number(progress?.current?.sourceRowsAfter);
  if (current) return current;
  const values = Object.values(progress?.files || {})
    .map((file) => Number(file.sourceRowsAfter))
    .filter(Number.isFinite);
  return values.length ? Math.max(...values) : 0;
}

function measureCnpjCount() {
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

async function askStarNetOnce(pathname, options = {}) {
  const response = await fetch(`${STARNET_URL}${pathname}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      // These are local server-to-server calls, not browser requests. Sending
      // an Origin makes StarNet's same-site gate compare it with the Host the
      // reverse proxy actually delivers, which is not the URL we dialed.
      ...(options.headers || {}),
    },
    signal: AbortSignal.timeout(options.timeoutMs || 90_000),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error(
      payload.error || `STARNET a répondu HTTP ${response.status}`,
    );
  return payload;
}

async function askStarNet(pathname, options = {}) {
  let lastError;
  // A kept-alive StarNet socket is sometimes reset between two layer reads;
  // one short retry keeps a transient reset from looking like an outage.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await askStarNetOnce(pathname, options);
    } catch (error) {
      lastError = error;
      if (
        attempt === 0 &&
        /fetch failed|socket hang up|ECONNRESET|other side closed/i.test(
          String(error?.message || error),
        )
      ) {
        await new Promise((resolve) => setTimeout(resolve, 150));
        continue;
      }
      throw error;
    }
  }
  throw lastError;
}

async function askSextant(pathname, options = {}) {
  const response = await fetch(`${SEXTANT_URL}${pathname}`, {
    ...options,
    headers: {
      Accept: 'application/json',
      ...(options.headers || {}),
    },
    signal: AbortSignal.timeout(options.timeoutMs || 90_000),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error(
      payload.error || `Sextant a répondu HTTP ${response.status}`,
    );
  return payload;
}

function providerBase(source) {
  return source.transport === 'starnet' ? STARNET_URL : SEXTANT_URL;
}

function providerTarget(source, rest = '', search = '') {
  return new URL(
    `${providerBase(source)}${providerPath(source, rest)}${search}`,
  );
}

function providerUnavailable(res, source, error) {
  const body = JSON.stringify({
    error: String(error?.message || error).slice(0, 300),
    code: 'PROVIDER_UNAVAILABLE',
    provider: source.id,
    transport: source.transport,
  });
  res.writeHead(503, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

/** Une porte unique, en streaming : JSON, images, tuiles et SSE passent. */
function proxyProvider(req, res, source, rest, search) {
  let target;
  try {
    target = providerTarget(source, rest, search);
  } catch (error) {
    return sendJson(res, 400, {
      error: String(error?.message || error).slice(0, 300),
      code: 'PROVIDER_PATH_INVALID',
    });
  }
  const headers = { ...req.headers };
  delete headers.host;
  delete headers.connection;
  delete headers['proxy-connection'];
  delete headers['transfer-encoding'];
  headers.origin = target.origin;
  headers['sec-fetch-site'] = 'same-origin';
  const upstream = http.request(
    {
      protocol: target.protocol,
      hostname: target.hostname,
      port: target.port,
      method: req.method,
      path: `${target.pathname}${target.search}`,
      headers,
      timeout: 180_000,
    },
    (response) => {
      res.writeHead(response.statusCode || 502, response.headers);
      response.pipe(res);
    },
  );
  upstream.on('timeout', () => upstream.destroy(new Error('provider timeout')));
  upstream.on('error', (error) => {
    if (!res.headersSent) providerUnavailable(res, source, error);
    else res.destroy();
  });
  req.pipe(upstream);
}

async function toolPayload(name, args = {}) {
  const result = await mcp.callTool(name, args);
  if (result?.isError)
    throw new Error(result.content?.[0]?.text || `Outil ${name} en erreur`);
  return result.structuredContent;
}

function siloPortal() {
  return ckanSiloStatus().portals?.[0]?.portal || null;
}

/** Un plafond explicite : absent prend le défaut, `0` reste « tout ». */
function limitParam(url, name, fallback) {
  const raw = url.searchParams.get(name);
  if (raw === null || raw === '') return fallback;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

/** Une bbox `west,south,east,north` ; illisible vaut « pas de bbox ». */
function bboxParam(url) {
  const raw = url.searchParams.get('bbox');
  if (!raw) return null;
  const parts = raw.split(',').map((part) => Number(part.trim()));
  return parts.length === 4 && parts.every(Number.isFinite) ? parts : null;
}

function serveStatic(req, res, pathname) {
  const relative =
    pathname === '/' || pathname === '/index.html'
      ? 'index.html'
      : pathname === '/ingestion'
        ? 'ingestion.html'
        : pathname === '/station.css'
          ? '../shared/station.css'
          : pathname.replace(/^\/+/, '');
  const shared = relative.startsWith('../shared/');
  const base = shared ? SHARED : STATIC;
  const name = shared ? relative.slice('../shared/'.length) : relative;
  const file = path.resolve(base, name);
  if (!file.startsWith(`${base}${path.sep}`) && file !== base)
    return notFound(req, res);
  let stat;
  try {
    stat = fs.statSync(file);
  } catch {
    return notFound(req, res);
  }
  if (!stat.isFile()) return notFound(req, res);
  res.writeHead(200, {
    'Content-Type':
      MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
    'Content-Length': stat.size,
    'Cache-Control': file.endsWith('.html')
      ? 'no-store'
      : 'public, max-age=300',
  });
  fs.createReadStream(file).pipe(res);
}

function notFound(req, res) {
  if (String(req.url || '').startsWith('/api/'))
    return sendJson(res, 404, { error: 'Unknown pipeline route' });
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not found');
}

async function route(req, res) {
  const url = new URL(req.url || '/', 'http://localhost');
  const pathname = url.pathname.replace(/\/+$/, '') || '/';

  if (pathname === '/health')
    return sendJson(res, 200, {
      ok: true,
      service: 'pipeline',
      pid: process.pid,
      uptime: Math.round(process.uptime()),
      worker: WORKER,
    });

  if (req.method === 'GET' && pathname === '/api/pipeline/status') {
    let catalog = null;
    let starnetError = null;
    try {
      catalog = await askStarNet('/api/macro/datasets/status', {
        timeoutMs: 20_000,
      });
    } catch (error) {
      starnetError = String(error?.message || error).slice(0, 300);
    }
    return sendJson(res, 200, {
      service: 'pipeline',
      generatedAt: new Date().toISOString(),
      starnet: {
        url: STARNET_URL,
        reachable: !starnetError,
        error: starnetError,
      },
      catalog,
      worker: { enabled: WORKER, ...readWorkerState() },
      log: readLog(1),
    });
  }

  if (req.method === 'GET' && pathname === '/api/pipeline/log')
    return sendJson(res, 200, {
      log: readLog(Number(url.searchParams.get('lines')) || 40),
    });

  /* ---- L'ingestion en bloc, en lecture seule ---- */
  if (req.method === 'GET' && pathname === '/api/pipeline/ingestion')
    return sendJson(res, 200, ingestionSnapshot());

  if (req.method === 'GET' && pathname === '/api/pipeline/ingestion/log')
    return sendJson(res, 200, {
      log: tailFile(INGEST.log, Number(url.searchParams.get('lines')) || 18),
    });

  if (req.method === 'GET' && pathname === '/api/pipeline/ingestion/count') {
    try {
      return sendJson(res, 200, await measureCnpjCount());
    } catch (error) {
      return sendJson(res, 503, {
        error: String(error?.message || error).slice(0, 300),
        code: 'COUNT_FAILED',
      });
    }
  }

  if (req.method === 'GET' && pathname === '/ingestion')
    return serveStatic(req, res, '/ingestion.html');

  if (req.method === 'GET' && pathname === '/api/pipeline/datasets') {
    const limit = Number(url.searchParams.get('limit')) || 25;
    const status = url.searchParams.get('status') || '';
    const query = new URLSearchParams({ limit: String(limit) });
    if (status) query.set('status', status);
    try {
      return sendJson(
        res,
        200,
        await askStarNet(`/api/macro/datasets/list?${query}`, {
          timeoutMs: 20_000,
        }),
      );
    } catch (error) {
      return sendJson(res, 503, {
        error: String(error?.message || error).slice(0, 300),
        code: 'STARNET_UNAVAILABLE',
      });
    }
  }

  if (req.method === 'POST' && pathname === '/api/pipeline/scan') {
    const body = await readBody(req);
    const pages = Math.max(1, Math.min(Number(body.pages) || 1, 20));
    try {
      const result = await askStarNet(
        `/api/macro/datasets/scan?pages=${pages}`,
        {
          method: 'POST',
          body: '{}',
        },
      );
      return sendJson(res, 200, result);
    } catch (error) {
      return sendJson(res, 503, {
        error: String(error?.message || error).slice(0, 300),
        code: 'PIPELINE_SCAN_FAILED',
      });
    }
  }

  if (req.method === 'POST' && pathname === '/api/pipeline/run') {
    const body = await readBody(req);
    const limit = Math.max(1, Math.min(Number(body.limit) || 1, 20));
    const query = new URLSearchParams({ limit: String(limit) });
    if (body.force) query.set('force', '1');
    if (Array.isArray(body.ids) && body.ids.length)
      query.set('ids', body.ids.join(','));
    try {
      const result = await askStarNet(`/api/macro/datasets/run?${query}`, {
        method: 'POST',
        body: '{}',
        timeoutMs: 180_000,
      });
      return sendJson(res, 200, result);
    } catch (error) {
      return sendJson(res, 503, {
        error: String(error?.message || error).slice(0, 300),
        code: 'PIPELINE_RUN_FAILED',
      });
    }
  }

  /* ---- Le MCP maison : CKAN, macro et entreprises sont des sources ---- */
  if (req.method === 'GET' && pathname === '/api/pipeline/mcp') {
    return sendJson(res, 200, {
      ok: true,
      server: mcp.serverInfo,
      tools: mcp.listTools(),
      resources: mcp.listResources(),
      sources: mcp.sources(),
    });
  }

  if (req.method === 'POST' && pathname === '/api/pipeline/mcp') {
    const body = await readBody(req);
    if (body.method) {
      const response = await mcp.handle({
        jsonrpc: '2.0',
        id: body.id ?? 1,
        method: String(body.method),
        params:
          body.params && typeof body.params === 'object' ? body.params : {},
      });
      return sendJson(res, 200, response);
    }
    const tool = String(body.tool || '').trim();
    if (!tool)
      return sendJson(res, 400, {
        error: 'tool requis',
        code: 'PIPELINE_MCP_TOOL_REQUIRED',
      });
    const args =
      body.arguments && typeof body.arguments === 'object'
        ? body.arguments
        : {};
    const result = await mcp.callTool(tool, args);
    return sendJson(res, 200, {
      ok: result?.isError !== true,
      tool,
      result,
    });
  }

  if (req.method === 'GET' && pathname === '/api/pipeline/sources')
    return sendJson(res, 200, { ok: true, sources: mcp.sources() });

  if (pathname.startsWith('/api/pipeline/provider/')) {
    const tail = pathname.slice('/api/pipeline/provider/'.length);
    const slash = tail.indexOf('/');
    const id = slash === -1 ? tail : tail.slice(0, slash);
    const rest = slash === -1 ? '' : tail.slice(slash);
    const source = providerForPrefix(id);
    if (!source)
      return sendJson(res, 404, {
        error: `Fournisseur inconnu : ${id}`,
        code: 'PROVIDER_UNKNOWN',
      });
    return proxyProvider(req, res, source, rest, url.search);
  }

  if (
    req.method === 'GET' &&
    pathname === '/api/pipeline/sources/ckan/analysis'
  ) {
    const portal = url.searchParams.get('portal');
    if (!portal)
      return sendJson(res, 400, {
        error: 'portal requis',
        code: 'CKAN_PORTAL_REQUIRED',
      });
    try {
      return sendJson(
        res,
        200,
        await analyzeCkanPortal({
          target: portal,
          query: url.searchParams.get('q') || '',
          maxPages: limitParam(url, 'maxPages', 3),
          maxPackages: limitParam(url, 'maxPackages', 1000),
          limit: Number(url.searchParams.get('limit')) || 200,
        }),
      );
    } catch (error) {
      return sendJson(res, 400, {
        error: String(error?.message || error).slice(0, 300),
        code: 'CKAN_ANALYSIS_FAILED',
      });
    }
  }

  if (req.method === 'GET' && pathname === '/api/pipeline/atlas') {
    let survey = null;
    try {
      survey = await loadCkanSurvey();
    } catch {
      survey = null;
    }
    return sendJson(res, 200, {
      ok: true,
      schema: 'pipeline-atlas/1',
      generatedAt: new Date().toISOString(),
      layers: atlasCatalog(),
      breakdown: atlasBreakdown(),
      countries: countryAnalysis(survey),
      survey: survey
        ? {
            generatedAt: survey.generatedAt,
            portals: survey.portalCount,
            reachable: survey.reachable,
            failed: survey.failed,
            datasets: survey.datasets,
            formats: survey.formats,
          }
        : null,
    });
  }

  if (req.method === 'GET' && pathname === '/api/pipeline/atlas/sql/status') {
    return sendJson(res, 200, { ...atlasSqlStatus(), schema: undefined });
  }

  if (req.method === 'GET' && pathname === '/api/pipeline/atlas/discover') {
    const portal = url.searchParams.get('portal');
    if (!portal)
      return sendJson(res, 400, {
        error: 'portal requis',
        code: 'ATLAS_PORTAL_REQUIRED',
      });
    try {
      return sendJson(
        res,
        200,
        await discoverPortalPoints({
          portal,
          query: url.searchParams.get('q') || '',
          maxDatasets: limitParam(url, 'maxDatasets', 5),
          maxResources: limitParam(url, 'maxResources', 5),
          maxPages: limitParam(url, 'maxPages', 1),
          start: limitParam(url, 'start', 0),
        }),
      );
    } catch (error) {
      return sendJson(res, 502, {
        ok: false,
        error: String(error?.message || error).slice(0, 300),
        code: 'ATLAS_DISCOVERY_FAILED',
      });
    }
  }

  const atlasRoute = pathname.match(
    /^\/api\/pipeline\/atlas\/([a-z0-9-]+)\/(status|points)$/,
  );
  if (req.method === 'GET' && atlasRoute) {
    const [, layerId, action] = atlasRoute;
    try {
      const snapshot = await loadAtlasSnapshot(layerId, {
        force:
          url.searchParams.get('force') === '1' ||
          url.searchParams.get('force') === 'true',
      });
      if (action === 'status')
        return sendJson(res, 200, { ...atlasStatus(snapshot), points: undefined });
      const limit = Number(url.searchParams.get('limit')) || 5000;
      const offset = Number(url.searchParams.get('offset')) || 0;
      const query = {
        country: url.searchParams.get('country') || null,
        theme: url.searchParams.get('theme') || null,
        category: url.searchParams.get('category') || null,
        bbox: bboxParam(url),
        limit,
        offset,
      };
      // Le tracé lit SQLite quand la couche y est matérialisée avec exactement
      // le comptage publié ; sinon il retombe sur le snapshot JSON. Un cache
      // partiel ne peut donc jamais remplacer la vérité du catalogue.
      const sqlLayer = atlasSqlLayer(layerId);
      const fromSql =
        sqlLayer && Number(sqlLayer.points) === Number(snapshot.count)
          ? queryAtlasSql({ layerId, ...query })
          : null;
      const points = fromSql
        ? fromSql.points
        : filterAtlasPoints(snapshot, query);
      return sendJson(res, 200, {
        ok: true,
        schema: 'layer-point/1',
        layerId,
        label: snapshot.label,
        theme: snapshot.theme,
        country: snapshot.country,
        countryLabel: snapshot.countryLabel,
        total: snapshot.count,
        scanned: snapshot.features,
        georeferenced: snapshot.count,
        matching: snapshot.count,
        plotted: points.length,
        truncated: points.length >= limit,
        storage: fromSql ? 'sqlite' : 'json',
        points,
        status: { ...atlasStatus(snapshot), points: undefined },
      });
    } catch (error) {
      return sendJson(res, 503, {
        ok: false,
        layerId,
        error: String(error?.message || error).slice(0, 300),
        code: 'ATLAS_LAYER_UNAVAILABLE',
      });
    }
  }

  if (req.method === 'GET' && pathname === '/api/pipeline/layers') {
    try {
      return sendJson(
        res,
        200,
        await toolPayload('pipeline_layers', {
          source: url.searchParams.get('source') || undefined,
          portal: url.searchParams.get('portal') || undefined,
          analyze:
            url.searchParams.get('analyze') === '1' ||
            url.searchParams.get('analyze') === 'true',
          query: url.searchParams.get('q') || undefined,
          maxPages: limitParam(url, 'maxPages', 3),
          maxPackages: limitParam(url, 'maxPackages', 300),
        }),
      );
    } catch (error) {
      return sendJson(res, 502, {
        error: String(error?.message || error).slice(0, 300),
        code: 'PIPELINE_LAYERS_FAILED',
      });
    }
  }

  if (req.method === 'GET' && pathname === '/api/pipeline/gdp/status') {
    try {
      const snapshot = await loadGdpSnapshot();
      return sendJson(res, 200, gdpStatus(snapshot));
    } catch (error) {
      return sendJson(res, 503, {
        ok: false,
        layerId: 'gdp',
        error: String(error?.message || error).slice(0, 300),
        code: 'GDP_UNAVAILABLE',
      });
    }
  }

  if (req.method === 'GET' && pathname === '/api/pipeline/gdp/points') {
    try {
      const snapshot = await loadGdpSnapshot({
        force:
          url.searchParams.get('force') === '1' ||
          url.searchParams.get('force') === 'true',
      });
      const points = filterGdpPoints(snapshot, {
        level: url.searchParams.get('level') || null,
        country: url.searchParams.get('country') || null,
        bbox: (() => {
          const raw = url.searchParams.get('bbox');
          if (!raw) return null;
          const parts = raw.split(',').map((part) => Number(part.trim()));
          return parts.length === 4 && parts.every(Number.isFinite)
            ? parts
            : null;
        })(),
        limit: Number(url.searchParams.get('limit')) || 5000,
      });
      return sendJson(res, 200, {
        ok: true,
        schema: 'layer-point/1',
        layerId: 'gdp',
        label: 'PIB',
        total: points.length,
        scanned: snapshot.count || 0,
        georeferenced: points.length,
        matching: points.length,
        plotted: points.length,
        truncated: points.length >= (Number(url.searchParams.get('limit')) || 5000),
        points,
        status: gdpStatus(snapshot),
      });
    } catch (error) {
      return sendJson(res, 503, {
        ok: false,
        layerId: 'gdp',
        error: String(error?.message || error).slice(0, 300),
        code: 'GDP_UNAVAILABLE',
      });
    }
  }

  if (req.method === 'GET' && pathname === '/api/pipeline/defibrillators/status') {
    try {
      const snapshot = await loadDefibrillatorSnapshot();
      return sendJson(res, 200, defibrillatorStatus(snapshot));
    } catch (error) {
      return sendJson(res, 503, {
        ok: false,
        layerId: 'defibrillators',
        error: String(error?.message || error).slice(0, 300),
        code: 'DEFIBRILLATORS_UNAVAILABLE',
      });
    }
  }

  if (req.method === 'GET' && pathname === '/api/pipeline/defibrillators/points') {
    try {
      const snapshot = await loadDefibrillatorSnapshot({
        force:
          url.searchParams.get('force') === '1' ||
          url.searchParams.get('force') === 'true',
      });
      const limit = Number(url.searchParams.get('limit')) || 5000;
      const points = filterDefibrillatorPoints(snapshot, {
        country: url.searchParams.get('country') || null,
        source: url.searchParams.get('source') || null,
        bbox: (() => {
          const raw = url.searchParams.get('bbox');
          if (!raw) return null;
          const parts = raw.split(',').map((part) => Number(part.trim()));
          return parts.length === 4 && parts.every(Number.isFinite)
            ? parts
            : null;
        })(),
        limit,
      });
      return sendJson(res, 200, {
        ok: true,
        schema: 'layer-point/1',
        layerId: 'defibrillators',
        label: 'Défibrillateurs',
        total: points.length,
        scanned: snapshot.count || 0,
        georeferenced: points.length,
        matching: points.length,
        plotted: points.length,
        truncated: points.length >= limit,
        points,
        status: defibrillatorStatus(snapshot),
      });
    } catch (error) {
      return sendJson(res, 503, {
        ok: false,
        layerId: 'defibrillators',
        error: String(error?.message || error).slice(0, 300),
        code: 'DEFIBRILLATORS_UNAVAILABLE',
      });
    }
  }

  for (const theme of ['libraries', 'pharmacies']) {
    if (req.method === 'GET' && pathname === `/api/pipeline/${theme}/status`) {
      try {
        const snapshot = await loadPlaceSnapshot(theme);
        return sendJson(res, 200, placeStatus(snapshot));
      } catch (error) {
        return sendJson(res, 503, {
          ok: false,
          layerId: theme,
          error: String(error?.message || error).slice(0, 300),
          code: 'PLACES_UNAVAILABLE',
        });
      }
    }

    if (req.method === 'GET' && pathname === `/api/pipeline/${theme}/points`) {
      try {
        const snapshot = await loadPlaceSnapshot(theme, {
          force:
            url.searchParams.get('force') === '1' ||
            url.searchParams.get('force') === 'true',
        });
        const limit = Number(url.searchParams.get('limit')) || 5000;
        const points = filterPlacePoints(snapshot, {
          category: url.searchParams.get('category') || null,
          bbox: (() => {
            const raw = url.searchParams.get('bbox');
            if (!raw) return null;
            const parts = raw.split(',').map((part) => Number(part.trim()));
            return parts.length === 4 && parts.every(Number.isFinite)
              ? parts
              : null;
          })(),
          limit,
        });
        return sendJson(res, 200, {
          ok: true,
          schema: 'layer-point/1',
          layerId: theme,
          label: placeSource(theme)?.label || theme,
          total: points.length,
          scanned: snapshot.count || 0,
          georeferenced: points.length,
          matching: points.length,
          plotted: points.length,
          truncated: points.length >= limit,
          points,
          status: placeStatus(snapshot),
        });
      } catch (error) {
        return sendJson(res, 503, {
          ok: false,
          layerId: theme,
          error: String(error?.message || error).slice(0, 300),
          code: 'PLACES_UNAVAILABLE',
        });
      }
    }
  }

  if (req.method === 'GET' && pathname === '/api/pipeline/macro/points') {
    try {
      return sendJson(
        res,
        200,
        await toolPayload('pipeline_points', {
          source: 'macro',
          bbox: url.searchParams.get('bbox') || undefined,
          limit: Number(url.searchParams.get('limit')) || 20_000,
        }),
      );
    } catch (error) {
      return sendJson(res, 503, {
        error: String(error?.message || error).slice(0, 300),
        code: 'MACRO_POINTS_UNAVAILABLE',
      });
    }
  }

  if (req.method === 'GET' && pathname === '/api/pipeline/businesses/points') {
    try {
      return sendJson(
        res,
        200,
        await toolPayload('pipeline_points', {
          source: 'businesses',
          query: url.searchParams.get('q') || undefined,
          bbox: url.searchParams.get('bbox') || undefined,
          limit: Number(url.searchParams.get('limit')) || 5000,
        }),
      );
    } catch (error) {
      return sendJson(res, 503, {
        error: String(error?.message || error).slice(0, 300),
        code: 'BUSINESS_POINTS_UNAVAILABLE',
      });
    }
  }

  /* ---- CKAN : le silo est lu par le pipeline, sans MCP séparé ---- */

  if (req.method === 'GET' && pathname === '/api/pipeline/ckan/status')
    return sendJson(res, 200, ckanSiloStatus());

  if (req.method === 'GET' && pathname === '/api/pipeline/ckan/survey') {
    try {
      return sendJson(
        res,
        200,
        await loadCkanSurvey({
          force:
            url.searchParams.get('force') === '1' ||
            url.searchParams.get('force') === 'true',
        }),
      );
    } catch (error) {
      return sendJson(res, 503, {
        ok: false,
        error: String(error?.message || error).slice(0, 300),
        code: 'CKAN_SURVEY_UNAVAILABLE',
      });
    }
  }

  if (req.method === 'GET' && pathname === '/api/pipeline/ckan/catalog') {
    const portal = url.searchParams.get('portal');
    if (!portal)
      return sendJson(res, 400, {
        error: 'portal requis',
        code: 'CKAN_PORTAL_REQUIRED',
      });
    try {
      return sendJson(
        res,
        200,
        await searchCkanCatalog({
          target: portal,
          query: url.searchParams.get('q') || '',
          limit: Number(url.searchParams.get('limit')) || 50,
          maxPages: limitParam(url, 'maxPages', 3),
          maxPackages: limitParam(url, 'maxPackages', 500),
        }),
      );
    } catch (error) {
      return sendJson(res, 400, {
        error: String(error?.message || error).slice(0, 300),
        code: 'CKAN_CATALOG_FAILED',
      });
    }
  }

  if (req.method === 'GET' && pathname === '/api/pipeline/ckan/inspect') {
    const portal = url.searchParams.get('portal');
    const packageId = url.searchParams.get('package');
    if (!portal || !packageId)
      return sendJson(res, 400, {
        error: 'portal et package requis',
        code: 'CKAN_PACKAGE_REQUIRED',
      });
    try {
      return sendJson(
        res,
        200,
        await inspectPackage({ target: portal, packageId }),
      );
    } catch (error) {
      return sendJson(res, 400, {
        error: String(error?.message || error).slice(0, 300),
        code: 'CKAN_INSPECT_FAILED',
      });
    }
  }

  if (req.method === 'GET' && pathname === '/api/pipeline/ckan/records') {
    try {
      return sendJson(
        res,
        200,
        readSiloRows({
          portal: url.searchParams.get('portal'),
          dataset: url.searchParams.get('dataset'),
          resource: url.searchParams.get('resource'),
          offset: Number(url.searchParams.get('offset')) || 0,
          limit: Number(url.searchParams.get('limit')) || 100,
        }),
      );
    } catch (error) {
      return sendJson(res, 503, {
        error: String(error?.message || error).slice(0, 300),
        code: 'CKAN_SILO_UNAVAILABLE',
      });
    }
  }

  if (req.method === 'GET' && pathname === '/api/pipeline/ckan/points') {
    try {
      const result = readSiloPoints({
        portal: url.searchParams.get('portal'),
        dataset: url.searchParams.get('dataset'),
        resource: url.searchParams.get('resource'),
        limit: Number(url.searchParams.get('limit')) || 20_000,
        scanLimit: Number(url.searchParams.get('scanLimit')) || 50_000,
        bbox: (() => {
          const raw = url.searchParams.get('bbox');
          if (!raw) return null;
          const parts = raw.split(',').map((part) => Number(part.trim()));
          return parts.length === 4 && parts.every(Number.isFinite)
            ? parts
            : null;
        })(),
      });
      return sendJson(res, 200, { available: result.ok, ...result });
    } catch (error) {
      return sendJson(res, 503, {
        available: false,
        error: String(error?.message || error).slice(0, 300),
        code: 'CKAN_POINTS_UNAVAILABLE',
      });
    }
  }

  if (req.method === 'POST' && pathname === '/api/pipeline/ckan/extract') {
    const body = await readBody(req);
    const query = new URLSearchParams();
    query.set(
      'portal',
      String(body.portal || url.searchParams.get('portal') || ''),
    );
    for (const key of ['q', 'package', 'resource', 'country']) {
      const value = body[key] || url.searchParams.get(key);
      if (value) query.set(key, String(value));
    }
    for (const key of ['maxRecords', 'maxPackages']) {
      const value = Number(body[key] ?? url.searchParams.get(key));
      if (Number.isFinite(value) && value > 0) query.set(key, String(value));
    }
    if (body.all || url.searchParams.get('all') === '1') query.set('all', '1');
    if (body.reconcile || url.searchParams.get('reconcile') === '1')
      query.set('reconcile', '1');
    if (!query.get('portal'))
      return sendJson(res, 400, {
        error: 'portal requis',
        code: 'CKAN_PORTAL_REQUIRED',
      });
    try {
      const result = await askStarNet(`/api/macro/ckan/extract?${query}`, {
        method: 'POST',
        body: '{}',
        timeoutMs: 600_000,
      });
      return sendJson(res, 200, result);
    } catch (error) {
      return sendJson(res, 502, {
        error: String(error?.message || error).slice(0, 300),
        code: 'CKAN_EXTRACT_FAILED',
      });
    }
  }

  if (req.method === 'GET' && pathname === '/api/pipeline/ckan/services') {
    const portal = url.searchParams.get('portal') || siloPortal();
    if (!portal)
      return sendJson(res, 400, {
        error: 'portal requis (aucun portail dans le silo)',
        code: 'CKAN_PORTAL_REQUIRED',
      });
    try {
      const payload = await toolPayload('pipeline_services', {
        portal,
        query: url.searchParams.get('q') || '',
        maxPages: limitParam(url, 'maxPages', 3),
        maxPackages: limitParam(url, 'maxPackages', 500),
      });
      return sendJson(res, 200, {
        ...payload,
        schema: 'pipeline-services/1',
        portal,
      });
    } catch (error) {
      return sendJson(res, 502, {
        error: String(error?.message || error).slice(0, 300),
        code: 'CKAN_SERVICES_FAILED',
      });
    }
  }

  if (req.method === 'GET' && pathname === '/api/pipeline/ckan/geojson') {
    const portal = url.searchParams.get('portal') || siloPortal();
    if (!portal)
      return sendJson(res, 400, {
        error: 'portal requis (aucun portail dans le silo)',
        code: 'CKAN_PORTAL_REQUIRED',
      });
    try {
      return sendJson(
        res,
        200,
        await fetchCkanGeojson({
          target: portal,
          query: url.searchParams.get('q') || '',
          maxPages: limitParam(url, 'maxPages', 3),
          maxPackages: limitParam(url, 'maxPackages', 300),
          maxResources: Number(url.searchParams.get('maxResources')) || 3,
        }),
      );
    } catch (error) {
      return sendJson(res, 502, {
        error: String(error?.message || error).slice(0, 300),
        code: 'CKAN_GEOJSON_FAILED',
      });
    }
  }

  // The macro and business layers already exist; the pipeline connects them
  // instead of letting each one call StarNet directly. A new sub-route does
  // not need a second cable here.
  if (
    req.method === 'GET' &&
    (pathname.startsWith('/api/pipeline/macro/') ||
      pathname.startsWith('/api/pipeline/businesses/'))
  ) {
    const suffix = pathname.slice('/api/pipeline'.length);
    const query = url.searchParams.toString();
    try {
      return sendJson(
        res,
        200,
        await askStarNet(`/api${suffix}${query ? `?${query}` : ''}`, {
          timeoutMs: 60_000,
        }),
      );
    } catch (error) {
      return sendJson(res, 503, {
        error: String(error?.message || error).slice(0, 300),
        code: 'STARNET_UNAVAILABLE',
      });
    }
  }

  if (String(req.url || '').startsWith('/api/')) return notFound(req, res);
  return serveStatic(req, res, pathname);
}

const server = http.createServer((req, res) => {
  route(req, res).catch((error) => {
    if (res.headersSent) return res.destroy();
    console.error('[pipeline] route failed:', error?.stack || error);
    sendJson(res, 500, {
      error: 'Le pipeline a échoué sur cette route.',
      detail: String(error?.message || error).slice(0, 300),
    });
  });
});

let worker = null;
function startWorker() {
  if (!WORKER) return;
  worker = spawn(
    process.execPath,
    [path.join(ROOT, 'services', 'pipeline', 'worker.mjs')],
    {
      cwd: ROOT,
      env: { ...process.env, GEV_STARNET_URL: STARNET_URL },
      stdio: ['ignore', 'inherit', 'inherit'],
    },
  );
  worker.on('exit', (code, signal) => {
    console.warn(`[pipeline] worker exit code=${code} signal=${signal || '-'}`);
    worker = null;
  });
}

server.listen(PORT, HOST, () => {
  console.log(
    `[pipeline] écoute sur http://${HOST}:${PORT} — starnet: ${STARNET_URL}`,
  );
  startWorker();
});

let closing = false;
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    if (closing) return;
    closing = true;
    worker?.kill(signal);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 10_000).unref();
  });
}
