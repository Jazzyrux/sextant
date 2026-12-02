import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { assertPublicUrl } from './fetchPublic.js';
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
 * The state is a small JSON file because the census is metadata: losing it
 * costs one round of probes, never a company record.
 */

const FILE = '.gev/sources/census.json';
const DEFAULT_LIMIT = 6;
const MAX_LIMIT = 20;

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
  const url = entry.probeUrl || entry.endpoint;
  if (!url || typeof url !== 'string') return false;
  if (!/^https:\/\//i.test(url) || url.includes('{')) return false;
  if ((entry.requires || []).some((name) => !env[name])) return false;
  return [
    'verified',
    'api-ready',
    'bulk-ready',
    'downloadable',
    'ready',
    'probe-ok',
  ].includes(entry.status);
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
        signal: AbortSignal.timeout(8_000),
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
 * One bounded pass. `inventory` and `fetchImpl` are injectable for tests; the
 * production path builds the same catalogue the API serves.
 */
export async function runSourceCensus({
  file,
  limit = DEFAULT_LIMIT,
  inventory,
  fetchImpl = fetch,
  probe = probeUrl,
  env = process.env,
} = {}) {
  const state = readCensus(file);
  const snapshot = inventory || buildSourceInventory({ env });
  const pool = snapshot.entries.filter((entry) => probeable(entry, env));
  const cursor = pool.length ? state.cursor % pool.length : 0;
  const count = Math.max(
    1,
    Math.min(Number(limit) || DEFAULT_LIMIT, MAX_LIMIT),
  );
  const picked = [];
  for (let index = 0; index < Math.min(count, pool.length); index += 1)
    picked.push(pool[(cursor + index) % pool.length]);

  const results = [];
  for (const entry of picked) {
    const url = entry.probeUrl || entry.endpoint;
    const health = await probe(url, fetchImpl);
    state.health[entry.id] = health;
    results.push({
      id: entry.id,
      family: entry.family,
      label: entry.label,
      url,
      ...health,
    });
  }
  state.runs += 1;
  state.lastRunAt = new Date().toISOString();
  state.cursor = pool.length ? (cursor + picked.length) % pool.length : 0;
  state.lastResult = {
    checked: results.length,
    ok: results.filter((result) => result.ok).length,
    failed: results.filter((result) => !result.ok).length,
    candidatePool: pool.length,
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
