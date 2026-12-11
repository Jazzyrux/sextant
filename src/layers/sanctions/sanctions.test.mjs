import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createSanctionsLayer } from './index.js';

/** A fallen source answers 503 with a reason: never an empty list. */
function fallen(status = 503) {
  return async () => ({
    status,
    ok: false,
    json: async () => ({ ok: false, reason: 'HTTP 503 sur la source' }),
  });
}

test('a fallen sanctions source is a dated error, never a zero', async () => {
  const layer = createSanctionsLayer({ fetchImpl: fallen() });
  layer.init({});
  layer.enable();
  await layer.update();
  const stats = layer.getStats();
  assert.equal(stats.count, null, 'an unread list must not read as 0');
  assert.equal(stats.error, 'HTTP 503 sur la source');
  assert.equal(stats.failedHttp, 503);
  assert.ok(Number.isFinite(stats.failedAt), 'the failure carries its time');
  assert.match(stats.statusMessage, /HTTP 503/);
  assert.match(stats.statusMessage, /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
  assert.deepEqual(layer.getAnalystRecords(), []);
});

test('a ship stays a ship, and the list carries its own date', async () => {
  const layer = createSanctionsLayer({
    fetchImpl: async () => ({
      status: 200,
      ok: true,
      json: async () => ({
        ok: true,
        count: 2,
        attribution:
          'Source : UK Sanctions List (FCDO), Open Government Licence v3',
        license: 'Open Government Licence v3',
        sourceUrl:
          'https://sanctionslist.fcdo.gov.uk/docs/UK-Sanctions-List.csv',
        meta: { 'Report Date': '11-Dec-2026' },
        records: [
          {
            id: 'DPR0075',
            name: 'Petrel 8',
            designation: 'Ship',
            regime: 'DPRK Regulations 2019',
            designatedAt: '03/10/2017',
            updatedAt: '18/12/2021',
            shipType: 'Bulk Carrier',
            imo: 'IMO9562233',
          },
          {
            // An entity named only in a non-latin script keeps that name.
            id: 'BEL0124',
            name: '',
            nonLatin: 'Белинвестинжиниринг',
            designation: 'Entity',
            regime: 'Belarus Regulations 2019',
            designatedAt: '29/06/2012',
            updatedAt: '04/08/2026',
          },
        ],
      }),
    }),
  });
  layer.init({});
  layer.enable();
  await layer.update();
  const stats = layer.getStats();
  assert.equal(stats.count, 2);
  assert.equal(stats.updatedAt, '11-Dec-2026');
  assert.equal(stats.error, null);
  assert.match(stats.attribution, /Open Government Licence v3/);
  const records = layer.getAnalystRecords();
  assert.equal(records[0].type, 'ship');
  assert.equal(records[1].type, 'entity');
  assert.equal(records[1].name, 'Белинвестинжиниринг');
  assert.equal(records[0].updatedAt, '18/12/2021');
  assert.equal(
    records[0].link,
    'https://search-uk-sanctions-list.service.gov.uk/?q=DPR0075',
  );
  // The list publishes no coordinates: nothing is placed on the globe.
  assert.equal(stats.located, 0);
});
