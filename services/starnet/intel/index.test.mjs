import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { createIntel } from './index.js';

function demoBook() {
  const rows = [
    {
      id: 'demo-1',
      name: 'Chocolaterie DÉMO',
      city: 'Paris',
      country: 'FR',
      sector: 'food',
      lat: 48.8566,
      lon: 2.3522,
      demo: true,
    },
  ];
  return {
    search: ({ sector = null, city = null } = {}) =>
      rows.filter(
        (row) =>
          (!sector || row.sector === sector) && (!city || row.city === city),
      ),
    count: (where = '') =>
      where.includes('demo') ? rows.filter((row) => row.demo).length : rows.length,
    get: (id) => rows.find((row) => row.id === id) || null,
  };
}

test('intel exclut les lignes DÉMO et nomme le blocage du carnet vide', () => {
  const root = mkdtempSync(join(tmpdir(), 'starnet-intel-'));
  const intel = createIntel({
    env: { GEV_INTEL_DB: join(root, 'intel.sqlite') },
    getBook: demoBook,
  });
  try {
    const reference = intel.reference();
    assert.equal(reference.observedRows, 0);
    assert.equal(reference.excludedDemoRows, 1);
    assert.equal(reference.referenceCities, 33);
    assert.equal(reference.locatedReferenceCities, 33);
    assert.equal(reference.rows.length, 33);
    assert.ok(reference.rows.every((row) => row.observed === 0));
    assert.equal(reference.blockers.length, 1);
    assert.equal(reference.blockers[0].count, 0);
    assert.equal(reference.blockers[0].source, '.gev/business.sqlite');
    const territory = intel.territory();
    assert.equal(territory.total, 0);
    assert.equal(territory.excludedDemoRows, 1);
    assert.equal(territory.blockers.length, 1);
    const summary = intel.bookSummary();
    assert.deepEqual(summary, {
      totalRows: 1,
      demoRows: 1,
      realRows: 0,
      source: '.gev/business.sqlite',
    });
  } finally {
    intel.close();
    rmSync(root, { recursive: true, force: true });
  }
});
