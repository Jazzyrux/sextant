import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSourceInventory, inventorySummary } from './sourceInventory.js';

const options = {
  env: {},
  scoutState: {
    candidates: [
      {
        portal: 'au',
        portalLabel: 'data.gov.au',
        title: 'ASIC - Company Dataset',
        name: 'asic-company-dataset',
        url: 'https://data.gov.au/dataset/asic-company-dataset',
        licence: 'CC BY 3.0 AU',
        resources: [{ format: 'CSV', url: 'https://example.test/asic.csv' }],
        probe: { ok: true, contentType: 'text/csv' },
      },
    ],
  },
  mcpState: {
    servers: [
      {
        id: 'io.example/companies',
        name: 'io.example/companies',
        title: 'Companies MCP',
        description: 'French company registry',
        kind: 'remote',
        url: 'https://example.test/mcp',
        tags: ['france', 'companies'],
      },
    ],
  },
  visual: {
    tasks: [
      {
        id: 'visual:test',
        type: 'visual_extract',
        title: 'Test visual page',
        portal: 'test',
        pageUrl: 'https://example.test/page',
        status: 'done',
        extracted: { rows: 2 },
        licence: 'CC BY',
      },
    ],
  },
  health: {},
};

test('the inventory gathers every catalog with a source file and a doc', () => {
  const inventory = buildSourceInventory(options);
  assert.ok(inventory.counts.total >= 240);
  for (const family of [
    'registers',
    'keyless',
    'accounts',
    'bulk',
    'research',
    'discovered',
    'mcp',
    'visual',
    'enterprise',
    'macro',
  ])
    assert.ok(inventory.counts.byFamily[family] > 0, family);
  const ids = inventory.entries.map((entry) => entry.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const entry of inventory.entries) {
    assert.ok(entry.sourceFile, entry.id);
    assert.ok(entry.docs, entry.id);
    assert.ok(entry.status, entry.id);
    assert.ok(
      [
        'registers',
        'keyless',
        'accounts',
        'bulk',
        'research',
        'discovered',
        'mcp',
        'visual',
        'enterprise',
        'macro',
      ].includes(entry.family),
    );
  }
});

test('the inventory keeps blocked and account-required sources visible', () => {
  const inventory = buildSourceInventory(options);
  assert.ok(inventory.counts.byStatus.blocked > 0);
  assert.ok(inventory.counts.byStatus['needs-account'] > 0);
  assert.ok(inventory.counts.byStatus.licensed > 0);
  assert.ok(inventory.counts.gaps > 0);
  assert.ok(inventory.counts.actionable > 0);
});

test('the inventory includes the research sources from the previous audit', () => {
  const inventory = buildSourceInventory(options);
  const research = inventory.entries.filter(
    (entry) => entry.family === 'research',
  );
  assert.ok(research.length >= 35);
  assert.ok(
    research.some((entry) => entry.label === 'TED — appels d’offres UE'),
  );
  assert.ok(
    research.every((entry) => entry.docs === 'docs/SOURCE-CANDIDATES.md'),
  );
});

test('a known health failure is exposed without hiding the catalogue status', () => {
  const inventory = buildSourceInventory({
    ...options,
    health: {
      'keyless:gleif': {
        ok: false,
        status: 503,
        detail: 'HTTP 503',
        checkedAt: 123,
      },
    },
  });
  const gleif = inventory.entries.find((entry) => entry.id === 'keyless:gleif');
  assert.equal(gleif.status, 'probe-failed');
  assert.equal(gleif.health.status, 503);
});

test('the summary is small enough for the status endpoint', () => {
  const summary = inventorySummary(options);
  assert.ok(summary.counts.total >= 240);
  assert.ok(!('entries' in summary));
  assert.equal(summary.families.length, 10);
});
