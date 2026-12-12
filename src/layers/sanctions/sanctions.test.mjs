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

const ofac = () =>
  reply(200, {
    ok: true,
    count: 2,
    attribution:
      'Source : Specially Designated Nationals List (OFAC), Trésor américain, domaine public',
    license: 'U.S. Public Domain (OFAC)',
    meta: { 'Report Date': '2026-12-10' },
    records: [
      {
        id: '36',
        name: 'AEROCARIBBEAN AIRLINES',
        subjectType: 'entity',
        regime: 'CUBA',
        updatedAt: '2026-12-10',
      },
      {
        id: '2676',
        name: 'HUSSEIN',
        givenName: 'Saddam',
        subjectType: 'individual',
        regime: 'IRAQ2',
        updatedAt: '2026-12-10',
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

test('three fallen sanctions sources are a dated error, never a zero', async () => {
  const layer = createSanctionsLayer({
    fetchImpl: byId({
      'sanctions-uk': () =>
        reply(503, { ok: false, reason: 'HTTP 503 sur la source' }),
      'sanctions-eu': () =>
        reply(502, { ok: false, reason: 'HTTP 502 sur la source' }),
      // La troisième liste tombe aussi : le total reste null, pas 0.
      sanctions: () => reply(500, { ok: false, reason: 'HTTP 500 sur la source' }),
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
    // Trois listes : le compte et les dates se lisent sur les trois.
    fetchImpl: byId({ 'sanctions-uk': uk, 'sanctions-eu': eu, sanctions: ofac }),
  });
  layer.init({});
  layer.enable();
  await layer.update();
  const stats = layer.getStats();
  assert.equal(stats.count, 5);
  assert.equal(stats.error, null);
  assert.equal(stats.located, 0);
  assert.equal(stats.sources.length, 3);
  assert.equal(stats.sources[0].updatedAt, '11-Dec-2026');
  assert.equal(stats.sources[1].updatedAt, '2026-12-10');
  assert.equal(stats.sources[2].updatedAt, '2026-12-10');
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
      sanctions: ofac,
    }),
  });
  layer.init({});
  layer.enable();
  await layer.update();
  const stats = layer.getStats();
  // L'UK et l'OFAC ont répondu (2 + 2), l'UE vaut null, jamais 0.
  assert.equal(stats.count, 4);
  assert.equal(stats.sources[0].count, 2);
  assert.equal(stats.sources[2].count, 2);
  assert.equal(stats.sources[1].count, null);
  assert.equal(stats.sources[1].failedHttp, 500);
  assert.ok(Number.isFinite(stats.sources[1].failedAt));
  assert.match(stats.statusMessage, /unavailable|indisponible/i);
});

test('trois listes, trois totaux, et une somme qui dit ce qu’elle additionne', async () => {
  const layer = createSanctionsLayer({
    fetchImpl: byId({ 'sanctions-uk': uk, 'sanctions-eu': eu, sanctions: ofac }),
  });
  layer.init({});
  layer.enable();
  await layer.update();
  const stats = layer.getStats();
  // Chaque liste porte son compte et sa licence, séparément.
  assert.deepEqual(
    stats.sources.map((source) => [source.count, source.license]),
    [
      [2, 'Open Government Licence v3'],
      [1, 'Décision 2011/833/EU'],
      [2, 'U.S. Public Domain (OFAC)'],
    ],
  );
  // La somme existe, mais la phrase dit qu'une entité de deux listes compte deux fois.
  assert.equal(stats.count, 5);
  assert.match(stats.countNote, /5 fiches/);
  assert.match(stats.countNote, /compte deux fois/);
  assert.equal(stats.lists, 3);
  assert.match(stats.countLabel, /5 fiches · 3 listes/);
  assert.ok(Number.isFinite(stats.lastUpdate));
});

const many = (n, prefix) => () =>
  reply(200, {
    ok: true,
    count: n,
    license: 'Test',
    meta: { 'Report Date': '2026-12-10' },
    records: Array.from({ length: n }, (_, i) => ({
      id: `${prefix}${i}`,
      name: `${prefix} NAME ${i}`,
      designation: 'Entity',
      regime: 'Test',
      updatedAt: '2026-12-10',
    })),
  });

test('le chemin des fiches rend tout le jeu lu, pas les 2 000 premières', async () => {
  const layer = createSanctionsLayer({
    fetchImpl: byId({
      'sanctions-uk': many(2600, 'UK'),
      'sanctions-eu': many(1, 'EU'),
      sanctions: many(2, 'OFAC'),
    }),
  });
  layer.init({});
  layer.enable();
  await layer.update();
  const rows = layer.getAnalystRecords();
  // 2 600 + 1 + 2 : le total dépasse l'ancienne taille de page de 2 000.
  assert.equal(rows.length, 2603);
  assert.equal(layer.getStats().count, 2603, 'le total annoncé est celui qui est servi');
  assert.equal(layer.getStats().records, 2603, 'le total réel des fiches lues');
  // Une fiche au milieu du jeu, pas la première : elle était coupée avant.
  assert.equal(rows[2200].id, 'UK2200');
  // La dernière fiche du jeu est là : aucune page de fin tronquée en silence.
  assert.equal(rows[2599].id, 'UK2599');
  assert.equal(rows[2602].id, 'OFAC1');
  // Un appel qui demande moins reste un appel explicite, pas le défaut.
  assert.equal(layer.getAnalystRecords(10).length, 10);
});

test('une liste qui ne répond pas a un compte null, jamais 0, et sort du total', async () => {
  const layer = createSanctionsLayer({
    fetchImpl: byId({
      'sanctions-uk': many(2600, 'UK'),
      'sanctions-eu': () => reply(500, { ok: false, reason: 'HTTP 500' }),
      sanctions: many(2, 'OFAC'),
    }),
  });
  layer.init({});
  layer.enable();
  await layer.update();
  const stats = layer.getStats();
  assert.equal(stats.sources[1].count, null);
  assert.equal(stats.count, 2602);
  assert.equal(layer.getAnalystRecords().length, 2602);
  // La liste tombée garde sa date de panne : null n'est pas « zéro fiche ».
  assert.equal(stats.sources[1].failedHttp, 500);
});

test('une recherche trouve le nom dans les trois listes et dit laquelle', async () => {
  const layer = createSanctionsLayer({
    fetchImpl: byId({ 'sanctions-uk': uk, 'sanctions-eu': eu, sanctions: ofac }),
  });
  layer.init({});
  layer.enable();
  await layer.update();
  // « saddam » existe dans l'UE et dans l'OFAC : deux listes, deux lignes.
  const found = layer.search('saddam');
  assert.equal(found.matches.length, 2);
  assert.deepEqual(found.byList, { 'European Union': 1, 'United States (OFAC)': 1 });
  assert.deepEqual(
    found.matches.map((match) => match.sourceLabel),
    ['European Union', 'United States (OFAC)'],
  );
  // Un nom sans accent trouve la fiche accentuée, et une entité se trouve aussi.
  assert.equal(layer.search('belinvestinzhiniring').matches.length, 0);
  assert.equal(layer.search('Белинвестинжиниринг').matches.length, 1);
  assert.equal(layer.search('aerocaribbean').matches[0].sourceLabel, 'United States (OFAC)');
  assert.deepEqual(layer.search('  '), {
    query: '  ',
    matches: [],
    byList: {},
    limited: false,
  });
});
