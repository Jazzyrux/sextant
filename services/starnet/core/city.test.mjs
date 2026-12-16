import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { answerCity, citySnapshot, clearCityCache } from './city.js';
import { productionDashboard } from './production.js';

test('une cité sans roster reste lisible et nomme le blocage', () => {
  const root = mkdtempSync(join(tmpdir(), 'starnet-city-empty-'));
  clearCityCache();
  try {
    const city = citySnapshot({ root });
    assert.equal(city.available, false);
    assert.equal(city.blockers.length, 1);
    assert.equal(city.blockers[0].count, 0);
    assert.equal(city.blockers[0].source, '.starnet-workspace/agent.roster.json');
    assert.equal(city.cells.length, 0);
    const answer = answerCity('Quel est le revenu ?', city);
    assert.equal(answer.blocked, true);
    assert.equal(answer.blockers[0].source, '.starnet-workspace/agent.roster.json');
    const dashboard = productionDashboard({ root, city });
    assert.equal(dashboard.available, false);
    assert.equal(dashboard.blockers.length, 1);
    assert.deepEqual(dashboard.floors, []);
    assert.equal(dashboard.totals.fiches, null);
  } finally {
    clearCityCache();
    rmSync(root, { recursive: true, force: true });
  }
});
