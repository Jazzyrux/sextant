import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createSanctionsLayer } from './index.js';

function reply(status, body) {
  // The reader reads the body once, as the page does: a real response answers
  // both `text()` and `json()`.
  const text = JSON.stringify(body);
  return {
    status,
    ok: status >= 200 && status < 300,
    text: async () => text,
    json: async () => body,
  };
}

function byId(answers) {
  return async (url) => {
    const id = /id=([^&]+)/.exec(String(url))?.[1];
    return answers[id]
      ? answers[id]()
      : reply(404, { ok: false, reason: 'HTTP 404' });
  };
}

const uk = () =>
  reply(200, {
    ok: true,
    count: 2,
    attribution:
      'Source : UK Sanctions List (FCDO), Open Government Licence v3',
    license: 'Open Government Licence v3',
    sourceUrl: 'https://sanctionslist.fcdo.gov.uk/docs/UK-Sanctions-List.csv',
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
        id: 'BEL0124',
        name: '',
        nonLatin: 'Белинвестинжиниринг',
        designation: 'Entity',
        regime: 'Belarus Regulations 2019',
        designatedAt: '29/06/2012',
        updatedAt: '04/08/2026',
      },
    ],
  });

const eu = () =>
  reply(200, {
    ok: true,
    count: 1,
    attribution: 'Source : liste consolidée UE, décision 2011/833/EU',
    license: 'Décision 2011/833/EU',
    meta: { 'Report Date': '2026-12-10' },
    records: [
      {
        id: 'EU.27.28',
        name: 'Hussein Al-Tikriti',
        givenName: 'Saddam',
        subjectType: 'person',
        regime: 'IRQ · 1210/2003 (OJ L169)',
        designatedAt: '2002-06-18',
        updatedAt: '2026-12-10',
      },
    ],
  });

test('two fallen sanctions sources are a dated error, never a zero', async () => {
  const layer = createSanctionsLayer({
    fetchImpl: byId({
      'sanctions-uk': () =>
        reply(503, { ok: false, reason: 'HTTP 503 sur la source' }),
      'sanctions-eu': () =>
        reply(502, { ok: false, reason: 'HTTP 502 sur la source' }),
    }),
  });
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

test('a ship stays a ship, a person keeps both names, and each list keeps its date', async () => {
  const layer = createSanctionsLayer({
    fetchImpl: byId({ 'sanctions-uk': uk, 'sanctions-eu': eu }),
  });
  layer.init({});
  layer.enable();
  await layer.update();
  const stats = layer.getStats();
  assert.equal(stats.count, 3);
  assert.equal(stats.error, null);
  assert.equal(stats.located, 0);
  assert.equal(stats.sources.length, 2);
  assert.equal(stats.sources[0].updatedAt, '11-Dec-2026');
  assert.equal(stats.sources[1].updatedAt, '2026-12-10');
  // Each list keeps its own update date; a day on screen is ISO.
  const records = layer.getAnalystRecords();
  assert.equal(records[0].type, 'ship');
  assert.equal(records[0].designatedAt, '2017-10-03');
  assert.equal(records[0].updatedAt, '2021-12-18');
  assert.equal(records[1].type, 'entity');
  assert.equal(records[1].name, 'Белинвестинжиниринг');
  assert.equal(records[2].type, 'person');
  assert.equal(records[2].name, 'Saddam Hussein Al-Tikriti');
  assert.equal(records[2].source, 'sanctions-eu');
  assert.equal(
    records[0].link,
    'https://search-uk-sanctions-list.service.gov.uk/?q=DPR0075',
  );
});

test('one list down is a partial read, with the fallen one dated', async () => {
  const layer = createSanctionsLayer({
    fetchImpl: byId({
      'sanctions-uk': uk,
      'sanctions-eu': () =>
        reply(500, { ok: false, reason: 'HTTP 500 sur la source' }),
    }),
  });
  layer.init({});
  layer.enable();
  await layer.update();
  const stats = layer.getStats();
  // The UK list answered: its 2 records count, the EU one is null, not 0.
  assert.equal(stats.count, 2);
  assert.equal(stats.sources[1].count, null);
  assert.equal(stats.sources[1].failedHttp, 500);
  assert.ok(Number.isFinite(stats.sources[1].failedAt));
  assert.match(stats.statusMessage, /unavailable|indisponible/i);
});
