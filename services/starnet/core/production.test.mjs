import assert from 'node:assert/strict';
import test from 'node:test';

import { productionDashboard } from './production.js';

function floor(overrides = {}) {
  return {
    id: 'pays-AA',
    building: 'pays',
    index: 1,
    code: 'AA',
    label: 'ÉTAGE 01',
    name: 'Aland',
    status: 'idle',
    statusLabel: 'en veille',
    agents: 16,
    rooms: [{ id: 'r1' }, { id: 'r2' }],
    rolesOk: 9,
    rolesTotal: 9,
    lastRunAt: null,
    production: {
      runs: 0,
      runsDone: 0,
      runsFailed: 0,
      tasksDone: 0,
      deliverables: 0,
      fiches: null,
      enriched: null,
      pending: null,
      measured: 0,
      workLevel: 1,
    },
    ...overrides,
  };
}

test('le dashboard agrège les étages et laisse une mesure absente à null', () => {
  const city = {
    asOf: '2026-11-26T00:00:00.000Z',
    totals: {
      countries: 2,
      floors: 3,
      rooms: 7,
      agents: 20,
      runs: 9,
      runsDone: 8,
      tasksDone: 4,
      deliverables: 3,
      maxWorkLevel: 5,
    },
    note: 'note réelle',
    buildings: [
      {
        id: 'pays',
        label: 'Pays & recherche',
        floors: [
          floor({
            id: 'pays-AA',
            code: 'AA',
            production: {
              runs: 4,
              runsDone: 4,
              runsFailed: 0,
              tasksDone: 2,
              deliverables: 2,
              fiches: 100,
              enriched: 25,
              pending: 75,
              measured: 6,
              workLevel: 4,
            },
            lastRunAt: '2026-11-25T10:00:00.000Z',
          }),
          floor({
            id: 'pays-BB',
            index: 2,
            code: 'BB',
            name: 'Boland',
            production: {
              runs: 1,
              runsDone: 1,
              runsFailed: 0,
              tasksDone: 0,
              deliverables: 1,
              fiches: null,
              enriched: null,
              pending: null,
              measured: 2,
              workLevel: 5,
            },
            lastRunAt: '2026-11-26T10:00:00.000Z',
          }),
        ],
      },
      {
        id: 'document',
        label: 'Document mère',
        floors: [
          {
            id: 'document-01',
            building: 'document',
            index: 1,
            code: 'V01',
            name: 'Volume 01',
            status: 'done',
            statusLabel: 'documenté',
            agents: 0,
            rooms: [],
            pages: 19,
            production: {
              fiches: null,
              enriched: null,
              pending: null,
              runs: 0,
              deliverables: 0,
              measured: 0,
              workLevel: 1,
            },
          },
        ],
      },
    ],
  };
  const dashboard = productionDashboard({ city });
  assert.equal(dashboard.totals.countries, 2);
  assert.equal(dashboard.totals.floors, 3);
  // Fiches: 100 on AA + an absent measure on BB — the absent one is not zero.
  assert.equal(dashboard.totals.fiches, 100);
  assert.equal(dashboard.totals.enriched, 25);
  assert.equal(dashboard.totals.pending, 75);
  assert.equal(dashboard.totals.enrichmentRate, 0.25);
  assert.equal(dashboard.totals.runs, 9);
  assert.equal(dashboard.totals.measured, 8);
  assert.equal(dashboard.totals.lastRunAt, '2026-11-26T10:00:00.000Z');
  assert.equal(dashboard.totals.activeFloors, 2);
  assert.equal(dashboard.buildings[0].fiches, 100);
  assert.equal(dashboard.buildings[0].floors, 2);
  assert.equal(dashboard.floors.find((row) => row.code === 'BB').production.fiches, null);
  assert.equal(dashboard.floors.find((row) => row.code === 'AA').rank, 1);
  assert.equal(dashboard.floors.find((row) => row.code === 'BB').rank, 2);
  assert.equal(dashboard.floors.find((row) => row.id === 'document-01').rank, null);
  assert.equal(dashboard.top.length, 2);
});
