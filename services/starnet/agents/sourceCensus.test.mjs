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
