import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { readScoutState, runSourceScout, scoutStatus } from './sourceScout.js';

const portal = {
  id: 'au',
  label: 'data.gov.au',
  url: 'https://data.gov.au/data/api/3/action/package_search',
};

function response() {
  return {
    ok: true,
    json: async () => ({
      result: {
        results: [
          {
            title: 'ASIC - Company Dataset',
            name: 'asic-company-dataset',
            license_title: 'CC BY 3.0 AU',
            organization: { title: 'ASIC' },
            resources: [
              { url: 'https://example.test/company.csv', format: 'CSV' },
            ],
          },
        ],
      },
    }),
  };
}

test('the scout records a pass, then reports no new candidate on the next', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sextant-scout-'));
  const stateFile = join(dir, 'state.json');
  try {
    const first = await runSourceScout({
      portals: [portal],
      terms: ['company register'],
      fetchImpl: async () => response(),
      stateFile,
    });
    assert.equal(first.state.runs, 1);
    assert.equal(first.state.candidates.length, 1);
    assert.equal(first.state.newCandidates, 1);
    assert.equal(first.state.errors.length, 0);
    const second = await runSourceScout({
      portals: [portal],
      terms: ['company register'],
      fetchImpl: async () => response(),
      stateFile,
    });
    assert.equal(second.state.runs, 2);
    assert.equal(second.state.newCandidates, 0);
    const state = readScoutState(stateFile);
    assert.equal(state.candidates[0].title, 'ASIC - Company Dataset');
    assert.equal(scoutStatus(stateFile).runs, 2);
    assert.equal(scoutStatus(stateFile).candidates, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a failed portal is recorded, not hidden', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sextant-scout-'));
  const stateFile = join(dir, 'state.json');
  try {
    const { state } = await runSourceScout({
      portals: [portal],
      terms: ['company register'],
      fetchImpl: async () => ({ ok: false, status: 503 }),
      stateFile,
    });
    assert.equal(state.errors.length, 1);
    assert.equal(state.errors[0].status, 503);
    assert.equal(state.candidates.length, 0);
    assert.equal(scoutStatus(stateFile).errors, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the scout queues a page-only candidate for the visual agent', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sextant-scout-'));
  const stateFile = join(dir, 'state.json');
  const visualQueueFile = join(dir, 'visual-queue.json');
  try {
    const htmlResponse = {
      ok: true,
      json: async () => ({
        result: {
          results: [
            {
              title: 'Council company register open data',
              name: 'council-open-data',
              license_title: 'CC BY 4.0',
              organization: { title: 'Council' },
              resources: [
                {
                  url: 'https://example.test/council',
                  format: 'HTML',
                },
              ],
            },
          ],
        },
      }),
    };
    const result = await runSourceScout({
      portals: [portal],
      terms: ['company register'],
      fetchImpl: async () => htmlResponse,
      probe: false,
      stateFile,
      visualQueueFile,
    });
    assert.equal(result.visual.queued, 1);
    assert.equal(result.state.visualQueued, 1);
    assert.equal(result.visual.tasks[0].status, 'queued');
    assert.match(result.visual.tasks[0].reason, /Aucune ressource/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
