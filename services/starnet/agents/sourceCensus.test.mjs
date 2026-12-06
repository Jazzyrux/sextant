import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { censusStatus, readCensus, runSourceCensus } from './sourceCensus.js';

function inventory(entries) {
  return { entries };
}

const entry = (id, status = 'bulk-ready', requires = []) => ({
  id,
  family: 'bulk',
  label: id,
  status,
  endpoint: `https://example.test/${id}.csv`,
  requires,
});

test('the census probes a bounded window and persists health', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sextant-census-'));
  const file = join(dir, 'census.json');
  try {
    const result = await runSourceCensus({
      file,
      limit: 2,
      inventory: inventory([
        entry('a'),
        entry('b'),
        entry('c'),
        { ...entry('blocked', 'blocked') },
      ]),
      probe: async (url) => ({
        ok: true,
        status: 200,
        ms: 1,
        detail: 'répond',
        checkedAt: 7,
        url,
      }),
    });
    assert.equal(result.checked, 2);
    assert.equal(result.ok, 2);
    assert.equal(result.candidatePool, 3);
    const state = readCensus(file);
    assert.equal(state.runs, 1);
    assert.equal(Object.keys(state.health).length, 2);
    assert.equal(censusStatus(file).reachable, 2);
    assert.ok(state.health.a);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the cursor wraps and never probes a blocked or keyed source', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sextant-census-'));
  const file = join(dir, 'census.json');
  try {
    const seen = [];
    const rows = [
      entry('a'),
      entry('b'),
      entry('c'),
      entry('needs-key', 'needs-account'),
      entry('paid', 'licensed'),
    ];
    const probe = async (url) => {
      seen.push(url);
      return { ok: true, status: 200, ms: 1, detail: 'répond', checkedAt: 7 };
    };
    await runSourceCensus({
      file,
      limit: 2,
      inventory: inventory(rows),
      probe,
    });
    await runSourceCensus({
      file,
      limit: 2,
      inventory: inventory(rows),
      probe,
    });
    assert.deepEqual(seen, [
      'https://example.test/a.csv',
      'https://example.test/b.csv',
      'https://example.test/c.csv',
      'https://example.test/a.csv',
    ]);
    const state = readCensus(file);
    assert.equal(state.runs, 2);
    assert.equal(state.cursor, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('one failed probe is recorded without stopping the pass', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sextant-census-'));
  const file = join(dir, 'census.json');
  try {
    const result = await runSourceCensus({
      file,
      limit: 2,
      inventory: inventory([entry('a'), entry('b')]),
      probe: async (url) => ({
        ok: !url.endsWith('a.csv'),
        status: url.endsWith('a.csv') ? 503 : 200,
        ms: 1,
        detail: url.endsWith('a.csv') ? 'HTTP 503' : 'répond',
        checkedAt: 8,
      }),
    });
    assert.equal(result.checked, 2);
    assert.equal(result.failed, 1);
    assert.equal(readCensus(file).health.a.status, 503);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a source needing a key is skipped by the anonymous census', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sextant-census-'));
  const file = join(dir, 'census.json');
  try {
    let called = false;
    const result = await runSourceCensus({
      file,
      env: {},
      inventory: inventory([
        entry('keyed', 'api-ready', ['COMPANIES_HOUSE_API_KEY']),
        entry('open'),
      ]),
      probe: async () => {
        called = true;
        return { ok: true, status: 200, ms: 1, detail: 'répond', checkedAt: 9 };
      },
    });
    assert.equal(called, true);
    assert.equal(result.checked, 1);
    assert.equal(result.results[0].id, 'open');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

const BRIDGE = 'http://127.0.0.1:8787/mcp';

const revitEntry = {
  id: 'revit:elements',
  family: 'revit',
  label: 'Éléments du modèle',
  status: 'ready',
  endpoint: BRIDGE,
  requires: ['GEV_REVIT_MCP_URL'],
};

const mcpEntry = {
  id: 'mcp:registry',
  family: 'mcp',
  label: 'Companies MCP',
  status: 'candidate',
  endpoint: 'https://example.test/mcp',
};

test('all: true sweeps every probeable source and keeps the rows each one returned', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sextant-census-'));
  const file = join(dir, 'census.json');
  try {
    const result = await runSourceCensus({
      file,
      all: true,
      inventory: inventory([entry('a'), entry('b'), revitEntry, mcpEntry]),
      env: { GEV_REVIT_MCP_URL: BRIDGE },
      probe: async () => ({
        ok: true,
        status: 200,
        ms: 1,
        detail: 'répond',
        checkedAt: 7,
      }),
      revitProbe: async () => ({
        ok: true,
        status: 200,
        ms: 2,
        detail: '2 ligne(s) via get_elements',
        checkedAt: 8,
        records: 2,
        tools: 1,
        tool: 'get_elements',
      }),
      mcpProbe: async () => ({
        ok: true,
        status: 200,
        ms: 3,
        detail: '4 ligne(s) via search',
        checkedAt: 9,
        records: 4,
        tool: 'search',
      }),
    });
    assert.equal(result.swept, true);
    assert.equal(result.checked, 4);
    assert.equal(result.candidatePool, 4);
    assert.equal(result.records, 6);
    assert.equal(result.cursor, 0);
    assert.equal(result.deferred, 0);
    const state = readCensus(file);
    assert.equal(state.health['revit:elements'].records, 2);
    assert.equal(state.health['revit:elements'].tool, 'get_elements');
    assert.equal(state.health['mcp:registry'].records, 4);
    assert.equal(censusStatus(file).records, 6);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('limit: 0 is the same sweep, and an unconfigured bridge is never probed', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sextant-census-'));
  const file = join(dir, 'census.json');
  try {
    const result = await runSourceCensus({
      file,
      limit: 0,
      env: {},
      inventory: inventory([entry('open'), revitEntry]),
      probe: async () => ({
        ok: true,
        status: 200,
        ms: 1,
        detail: 'répond',
        checkedAt: 7,
      }),
      revitProbe: async () => {
        throw new Error('a bridge without a URL must not be probed');
      },
    });
    assert.equal(result.swept, true);
    assert.equal(result.checked, 1);
    assert.equal(result.candidatePool, 1);
    assert.equal(readCensus(file).health['revit:elements'], undefined);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a sweep that runs out of time names what it did not reach', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sextant-census-'));
  const file = join(dir, 'census.json');
  try {
    let tick = 0;
    const result = await runSourceCensus({
      file,
      all: true,
      deadlineMs: 1,
      // The first read fixes the deadline; every later read is past it.
      now: () => (tick++ === 0 ? 1000 : 2000),
      inventory: inventory([entry('a'), entry('b'), entry('c')]),
      probe: async () => {
        throw new Error('no probe should start past the deadline');
      },
    });
    assert.equal(result.checked, 0);
    assert.equal(result.deferred, 3);
    assert.equal(readCensus(file).runs, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
