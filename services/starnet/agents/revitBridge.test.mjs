import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  FIXTURE_ELEMENTS,
  createRevitBridge,
} from '../../../scripts/revit-mcp-fixture.mjs';
import { probeRevit } from './revitSources.js';
import { buildSourceInventory } from './sourceInventory.js';
import { censusHealth, runSourceCensus } from './sourceCensus.js';

const revitOf = (inventory) =>
  inventory.entries.filter((entry) => entry.family === 'revit');

test('a configured bridge turns the nine revit sources ready with measured rows', async (t) => {
  const bridge = await createRevitBridge();
  t.after(() => bridge.close());
  const env = { GEV_REVIT_MCP_URL: bridge.url };

  const probe = await probeRevit({ env });
  assert.equal(probe.ok, true, probe.detail);
  assert.equal(probe.verdict, 'data');
  assert.equal(probe.tool, 'get_elements');
  assert.equal(probe.records, FIXTURE_ELEMENTS.length);

  const before = revitOf(buildSourceInventory({ env }));
  assert.equal(before.length, 9);
  assert.ok(before.every((entry) => entry.status === 'ready'));
  assert.ok(before.every((entry) => entry.endpoint === bridge.url));
  assert.ok(before.every((entry) => entry.health === null));

  const dir = mkdtempSync(join(tmpdir(), 'revit-bridge-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'census.json');

  const sweep = await runSourceCensus({
    file,
    all: true,
    env,
    inventory: { entries: before },
  });
  assert.equal(sweep.swept, true);
  assert.equal(sweep.checked, 9);
  assert.equal(sweep.ok, 9);
  assert.equal(sweep.failed, 0);
  assert.equal(sweep.records, FIXTURE_ELEMENTS.length * 9);

  // The same catalogue the API serves, now read with the census's health.
  const after = revitOf(buildSourceInventory({ env, health: censusHealth(file) }));
  assert.equal(after.length, 9);
  for (const entry of after) {
    assert.equal(entry.status, 'ready', entry.id);
    assert.equal(entry.health?.ok, true, entry.id);
    assert.equal(entry.health?.records, FIXTURE_ELEMENTS.length, entry.id);
    assert.equal(entry.health?.tool, 'get_elements', entry.id);
    assert.ok(entry.lastCheckedAt, entry.id);
  }
});

test('without GEV_REVIT_MCP_URL the family stays honestly needs-config', async () => {
  const probe = await probeRevit({ env: {} });
  assert.equal(probe.ok, false);
  assert.equal(probe.verdict, 'needs-config');
  assert.equal(probe.records, 0);

  const revit = revitOf(buildSourceInventory({ env: {} }));
  assert.equal(revit.length, 9);
  assert.ok(revit.every((entry) => entry.status === 'needs-config'));
  assert.ok(revit.every((entry) => entry.health === null));
  assert.ok(revit.every((entry) => entry.endpoint === null));
});

test('a bridge with nothing to give is a failure, never a connected source', async (t) => {
  const bridge = await createRevitBridge({ elements: [] });
  t.after(() => bridge.close());
  const env = { GEV_REVIT_MCP_URL: bridge.url };

  const probe = await probeRevit({ env });
  assert.equal(probe.ok, false);
  assert.equal(probe.verdict, 'empty');
  assert.equal(probe.records, 0);

  const dir = mkdtempSync(join(tmpdir(), 'revit-empty-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'census.json');
  const sweep = await runSourceCensus({
    file,
    all: true,
    env,
    inventory: { entries: revitOf(buildSourceInventory({ env })) },
  });
  assert.equal(sweep.ok, 0);
  assert.equal(sweep.failed, 9);
  assert.equal(sweep.records, 0);

  const after = revitOf(buildSourceInventory({ env, health: censusHealth(file) }));
  assert.ok(after.every((entry) => entry.status === 'probe-failed'));
});

test('a loopback bridge is swept, and a configured bridge that never answers fails honestly', async (t) => {
  const bridge = await createRevitBridge();
  t.after(() => bridge.close());
  const env = { GEV_REVIT_MCP_URL: bridge.url };
  const entries = revitOf(buildSourceInventory({ env }));

  const dir = mkdtempSync(join(tmpdir(), 'revit-http-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'census.json');

  const swept = await runSourceCensus({
    file,
    all: true,
    env,
    inventory: { entries },
  });
  assert.equal(swept.checked, 9);
  assert.equal(swept.ok, 9);

  // The same sources pointed at a dead loopback port are still probed, and
  // every one of them is reported as failing rather than silently dropped.
  const dead = entries.map((entry) => ({
    ...entry,
    endpoint: 'http://127.0.0.1:9/mcp',
  }));
  const failed = await runSourceCensus({
    file,
    all: true,
    env,
    inventory: { entries: dead },
  });
  assert.equal(failed.checked, 9);
  assert.equal(failed.ok, 0);
  assert.equal(failed.failed, 9);
  assert.equal(failed.records, 0);
});
