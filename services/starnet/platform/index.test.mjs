import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { createPlatform } from './index.js';

test('connectors sans sonde répond sans le réseau et garde les 103 déclarations', async () => {
  const root = mkdtempSync(join(tmpdir(), 'starnet-platform-'));
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    throw new Error('aucune sonde réseau attendue');
  };
  const instance = createPlatform({ env: { GEV_PLATFORM_DB: join(root, 'platform.sqlite') } });
  try {
    await instance.ready();
    const rows = await instance.connectors({ probe: false });
    assert.equal(rows.length, 103);
    assert.ok(rows.every((row) => row.health === null));
    assert.equal(calls, 0);
    assert.deepEqual(
      instance.catalog().kinds.map((kind) => [kind.id, kind.count]),
      [
        ['layer', 25],
        ['agent', 3],
        ['connector', 103],
        ['skill', 8],
        ['use-case', 5],
      ],
    );
  } finally {
    globalThis.fetch = originalFetch;
    instance.close();
    rmSync(root, { recursive: true, force: true });
  }
});
