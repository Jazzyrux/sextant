import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { assertPublicUrl } from './fetchPublic.js';
import { mcpDatasetRecords } from './mcpDataRead.js';
import { probeRevit } from './revitSources.js';
import { buildSourceInventory } from './sourceInventory.js';

/**
 * The continuous source-census agent.
 *
 * It does not download datasets and it does not create accounts. It walks the
 * flattened source inventory a few entries at a time, probes only public
 * endpoints that need no credential, and records what answered. That gives the
 * operator a live map of what is ready, what needs a key, and what is merely a
 * research lead — without pretending that a catalogue entry is an import.
 *
 * Two families are not HTTP documents: an MCP server and a Revit bridge are
 * queried for real, with `tools/list` and one `tools/call`, so the health of
 * such an entry counts the rows that came back instead of guessing from a
 * status code. An entry that cannot be probed is left out, never marked green.
 *
 * The state is a small JSON file because the census is metadata: losing it
 * costs one round of probes, never a company record.
 */

const FILE = '.gev/sources/census.json';
const DEFAULT_LIMIT = 6;
/** A windowed pass stays bounded; `all` is the only way past it. */
const MAX_LIMIT = 500;
/** Probes run side by side; six is enough to finish a sweep without a flood. */
const CONCURRENCY = 6;
/** A sweep gives up after this and reports what it did not reach. */
const DEADLINE_MS = 180_000;
const PROBE_TIMEOUT = 8_000;

export function censusPath(file) {
  if (file) return resolve(file);
  if (process.env.GEV_SOURCE_CENSUS)
    return resolve(process.env.GEV_SOURCE_CENSUS);
  return resolve(FILE);
}

export function readCensus(file) {
  const path = censusPath(file);
  if (!existsSync(path))
    return {
      runs: 0,
      lastRunAt: null,
      cursor: 0,
      health: {},
      lastResult: null,
    };
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'));
    return {
      runs: Number(parsed.runs) || 0,
      lastRunAt: parsed.lastRunAt || null,
      cursor: Number(parsed.cursor) || 0,
      health:
        parsed.health && typeof parsed.health === 'object' ? parsed.health : {},
      lastResult: parsed.lastResult || null,
    };
  } catch {
    return {
      runs: 0,
      lastRunAt: null,
      cursor: 0,
      health: {},
      lastResult: null,
    };
  }
}

function writeCensus(state, file) {
  const path = censusPath(file);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(state, null, 2)}\n`);
  return path;
}

function probeable(entry, env) {
  if ((entry.requires || []).some((name) => !env[name])) return false;
  // A Revit bridge is a configured MCP endpoint: it lives on the operator's
  // machine, so it is not held to the public-HTTPS rule the registers are.
  if (entry.family === 'revit')
    return entry.status === 'ready' && Boolean(entry.endpoint);
  const url = entry.probeUrl || entry.endpoint;
  if (!url || typeof url !== 'string') return false;
  if (!/^https:\/\//i.test(url) || url.includes('{')) return false;
  const statuses =
    entry.family === 'mcp'
      ? ['candidate', 'probe-ok']
      : [
          'verified',
          'api-ready',
          'bulk-ready',
          'downloadable',
          'ready',
          'probe-ok',
        ];
  return statuses.includes(entry.status);
}

async function probeUrl(url, fetchImpl = fetch) {
  const started = Date.now();
  let current = url;
  try {
    for (let hop = 0; hop < 4; hop += 1) {
      await assertPublicUrl(current);
      const response = await fetchImpl(current, {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(PROBE_TIMEOUT),
        headers: {
          Accept: 'application/json,text/html;q=0.9,*/*;q=0.2',
          'User-Agent': 'Sextant source census/1.0',
        },
      });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers?.get?.('location');
        await response.body?.cancel().catch(() => {});
        if (!location) throw new Error('redirect without location');
        current = new URL(location, current).toString();
        continue;
      }
      await response.body?.cancel().catch(() => {});
      return {
        ok: response.ok,
        status: response.status,
        ms: Date.now() - started,
        detail: response.ok ? 'répond' : `HTTP ${response.status}`,
        checkedAt: Date.now(),
      };
    }
    throw new Error('too many redirects');
  } catch (error) {
    return {
      ok: false,
      status: 0,
      ms: Date.now() - started,
      detail: String(error?.message || error).slice(0, 180),
      checkedAt: Date.now(),
    };
  }
}

/**
 * Read one MCP server for real: a session, a tool, and the rows it returned.
 * The count is measured; a server that answers with an empty list is a server
 * that had nothing to give, not a source that works.
 */
export async function probeMcpData(
  entry,
  { fetchImpl = fetch, timeoutMs = PROBE_TIMEOUT, query = null } = {},
) {
  const started = Date.now();
  const endpoint = entry?.endpoint;
  if (!endpoint || !/^https?:\/\//i.test(String(endpoint)))
    return {
      ok: false,
      status: 0,
      ms: 0,
      detail: 'Aucun endpoint MCP HTTP',
      checkedAt: Date.now(),
    };
  const result = await mcpDatasetRecords({
    endpoint,
    fetchImpl,
    timeoutMs,
    pageSize: 50,
    query,
  });
  const records = Array.isArray(result.records) ? result.records.length : 0;
  return {
    ok: Boolean(result.ok) && records > 0,
    status: Number(result.status) || (result.ok ? 200 : 0),
    ms: Date.now() - started,
    detail: result.ok
      ? `${records} ligne(s) via ${result.tool}`
      : String(result.reason || 'aucune ligne lisible').slice(0, 180),
    checkedAt: Date.now(),
    records,
    tool: result.tool || null,
    format: result.format || null,
  };
}

/** One entry, probed the way its family requires. */
async function probeEntry(
  entry,
  { fetchImpl, probe, revitProbe, mcpProbe, env, timeoutMs },
) {
  try {
    if (entry.family === 'revit')
      return await revitProbe({
        env,
        endpoint: entry.endpoint,
        fetchImpl,
        timeoutMs,
      });
    if (entry.family === 'mcp' && /^https?:\/\//i.test(entry.endpoint || ''))
      return await mcpProbe(entry, { fetchImpl, timeoutMs });
    return await probe(entry.probeUrl || entry.endpoint, fetchImpl);
  } catch (error) {
    return {
      ok: false,
      status: 0,
      ms: 0,
      detail: String(error?.message || error).slice(0, 180),
      checkedAt: Date.now(),
    };
  }
}

/** Bounded parallel work with a shared deadline; unreached items are named. */
async function runBounded(items, { concurrency, worker, deadlineAt = 0, now }) {
  const results = new Array(items.length);
  const deferred = [];
  let next = 0;
  const take = async () => {
    for (;;) {
      const index = next;
      next += 1;
      if (index >= items.length) return;
      if (deadlineAt && now() >= deadlineAt) {
        deferred.push(items[index]);
        continue;
      }
      results[index] = await worker(items[index]);
    }
  };
  const lanes = Math.max(1, Math.min(concurrency, items.length || 1));
  await Promise.all(Array.from({ length: lanes }, take));
  return { results, deferred };
}

/**
 * One pass. `inventory`, the probes and the clock are injectable for tests; the
 * production path builds the same catalogue the API serves.
 *
 * `all: true` (or `limit: 0`) sweeps every probeable entry instead of a window
 * of the cursor, so "reconnect every source" is one explicit, bounded action.
 */
export async function runSourceCensus({
  file,
  limit = DEFAULT_LIMIT,
  all = false,
  inventory,
  fetchImpl = fetch,
  probe = probeUrl,
  revitProbe = probeRevit,
  mcpProbe = probeMcpData,
  env = process.env,
  concurrency = CONCURRENCY,
  deadlineMs = DEADLINE_MS,
  now = Date.now,
} = {}) {
  const state = readCensus(file);
  const snapshot = inventory || buildSourceInventory({ env });
  const pool = snapshot.entries.filter((entry) => probeable(entry, env));
  const sweep = Boolean(all) || Number(limit) === 0;
  const cursor = pool.length ? state.cursor % pool.length : 0;

  let picked = [];
  if (sweep) {
    picked = pool.slice();
  } else {
    const count = Math.max(
      1,
      Math.min(Math.trunc(Number(limit) || DEFAULT_LIMIT), MAX_LIMIT),
    );
    for (let index = 0; index < Math.min(count, pool.length); index += 1)
      picked.push(pool[(cursor + index) % pool.length]);
  }

  const worker = (entry) =>
    probeEntry(entry, {
      fetchImpl,
      probe,
      revitProbe,
      mcpProbe,
      env,
      timeoutMs: PROBE_TIMEOUT,
    });

  let health = [];
  let deferred = [];
  // A sweep, or any pass longer than a window, runs side by side; the small
  // default window stays sequential so its answers are easy to read in order.
  if (sweep || picked.length > 20) {
    const bounded = await runBounded(picked, {
      concurrency,
      worker,
      deadlineAt: deadlineMs > 0 ? now() + deadlineMs : 0,
      now,
    });
    health = bounded.results;
    deferred = bounded.deferred;
  } else {
    health = [];
    for (const entry of picked) health.push(await worker(entry));
  }

  const results = [];
  for (let index = 0; index < picked.length; index += 1) {
    const entry = picked[index];
    const entryHealth = health[index];
    if (!entryHealth) continue;
    state.health[entry.id] = entryHealth;
    results.push({
      id: entry.id,
      family: entry.family,
      label: entry.label,
      url: entry.probeUrl || entry.endpoint || null,
      ...entryHealth,
    });
  }

  state.runs += 1;
  state.lastRunAt = new Date().toISOString();
  state.cursor = sweep ? 0 : pool.length ? (cursor + picked.length) % pool.length : 0;
  state.lastResult = {
    checked: results.length,
    ok: results.filter((result) => result.ok).length,
    failed: results.filter((result) => !result.ok).length,
    records: results.reduce((sum, result) => sum + (result.records || 0), 0),
    candidatePool: pool.length,
    swept: sweep,
    deferred: deferred.length,
  };
  writeCensus(state, file);
  return {
    ...state.lastResult,
    runs: state.runs,
    lastRunAt: state.lastRunAt,
    cursor: state.cursor,
    results,
  };
}

export function censusStatus(file) {
  const state = readCensus(file);
  const health = Object.values(state.health || {});
  return {
    runs: state.runs,
    lastRunAt: state.lastRunAt,
    cursor: state.cursor,
    checked: health.length,
    reachable: health.filter((entry) => entry.ok).length,
    failed: health.filter((entry) => !entry.ok).length,
    records: health.reduce((sum, entry) => sum + (entry.records || 0), 0),
    lastResult: state.lastResult,
    path: censusPath(file),
  };
}

export function censusHealth(file) {
  return readCensus(file).health || {};
}

/** Start the in-app loop; no shell process and no work at import time. */
export function startSourceCensus({
  file,
  intervalMs = 30 * 60_000,
  initialDelayMs = 15_000,
} = {}) {
  if (process.env.STARNET_LEGACY_LOOPS !== '1')
    return { status: censusStatus(file), stop() {} };
  let interval = null;
  let initial = null;
  const run = () =>
    runSourceCensus({ file, limit: DEFAULT_LIMIT }).catch(() => {});
  initial = setTimeout(run, initialDelayMs);
  initial.unref?.();
  interval = setInterval(run, intervalMs);
  interval.unref?.();
  return {
    status: censusStatus(file),
    stop() {
      clearTimeout(initial);
      clearInterval(interval);
    },
  };
}
