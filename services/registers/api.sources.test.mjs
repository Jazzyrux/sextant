/**
 * Sources et canaux : état à trois valeurs, filtres, cas réels AO et AU.
 * Données réelles de chain/AO et chain/AU, rien d'inventé.
 *
 * Le cas AU se lit dans `chain/AU/` : le test ne suppose plus qu'aucun
 * maillon 2 n'existe.
 */

import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';

import { SOURCE_STATES, chainFileExists, chainState, startApi } from './test-helpers.mjs';

let api;
before(async () => {
  api = await startApi();
});
after(async () => {
  await api.stop();
});

test('les états de source sont exhaustifs et cohérents entre eux', async () => {
  const { body } = await api.get('/v1/jurisdictions/AO/sources');
  assert.equal(body.total, 27);
  assert.equal(body.count, 27);
  const tally = { proven: 0, partial: 0, untested: 0 };
  for (const source of body.sources) {
    assert.ok(SOURCE_STATES.includes(source.state), `${source.id} : état inconnu`);
    tally[source.state] += 1;
    if (source.state === 'proven') {
      assert.equal(source.usable, true, `${source.id} prouvée doit être usable`);
      assert.ok(source.verdict === 'confirme' || source.verdict === 'corrige');
      assert.ok(source.retested_at, `${source.id} prouvée doit porter une date de re-test`);
      assert.ok(Number.isInteger(source.retest_http_code), `${source.id} : code de re-test manquant`);
    }
    if (source.state === 'untested') {
      assert.ok(
        source.verdict === 'unverifiable' || source.verdict === null,
        `${source.id} untested ne peut pas être confirmée`,
      );
    }
  }
  assert.deepEqual(tally, { proven: 19, partial: 6, untested: 2 });
  const jurisdiction = await api.get('/v1/jurisdictions/AO');
  assert.equal(jurisdiction.body.counts.proven, tally.proven);
  assert.equal(jurisdiction.body.counts.partial, tally.partial);
  assert.equal(jurisdiction.body.counts.untested, tally.untested);
});

test('invariant : aucune source prouvée sans date, code de re-test et usable:true, sur tous les pays', async () => {
  const list = await api.get('/v1/jurisdictions');
  for (const row of list.body.jurisdictions) {
    const { status, body } = await api.get(`/v1/jurisdictions/${row.iso2}/sources`);
    assert.equal(status, 200);
    const tally = { proven: 0, partial: 0, untested: 0 };
    for (const source of body.sources) {
      assert.ok(SOURCE_STATES.includes(source.state), `${source.id} : état hors des trois valeurs`);
      tally[source.state] += 1;
      if (source.state === 'proven') {
        assert.equal(source.usable, true, `${source.id} : proven sans usable:true`);
        assert.ok(source.retested_at, `${source.id} : proven sans date de re-test`);
        assert.ok(Number.isInteger(source.retest_http_code), `${source.id} : proven sans code`);
        assert.ok(['confirme', 'corrige'].includes(source.verdict), `${source.id} : verdict`);
      }
      assert.equal(
        source.absence_proof,
        source.state === 'proven' && source.retest_http_code === 0,
        `${source.id} : absence_proof incohérent`,
      );
    }
    assert.equal(
      tally.proven + tally.partial + tally.untested,
      body.total,
      `${row.iso2} : les compteurs ne somment pas au total`,
    );
    assert.equal(body.count, body.total);
  }
});

test('le filtre ?state=proven ne rend que des preuves re-testées', async () => {
  const { status, body } = await api.get('/v1/jurisdictions/AO/sources?state=proven');
  assert.equal(status, 200);
  assert.equal(body.count, 19);
  assert.ok(body.sources.every((s) => s.state === 'proven'));
  assert.ok(body.sources.every((s) => s.usable === true));
});

test('le filtre ?usable=false rend les 8 sources écartées, aucune utilisable', async () => {
  const { status, body } = await api.get('/v1/jurisdictions/AO/sources?usable=false');
  assert.equal(status, 200);
  assert.equal(body.count, 8);
  assert.ok(body.sources.length === 8);
  assert.ok(body.sources.every((s) => s.usable === false));
  assert.equal(body.filters.usable, false);
  assert.ok(body.sources.some((s) => s.id === 'AO-S12'));
  assert.ok(body.sources.some((s) => s.id === 'AO-S20'));
});

test('AO-S04 : une fiche réelle, re-testée, avec sa licence', async () => {
  const { status, body } = await api.get('/v1/jurisdictions/AO/sources/AO-S04');
  assert.equal(status, 200);
  assert.equal(body.state, 'proven');
  assert.equal(body.http_code, 200);
  assert.equal(body.retest_http_code, 200);
  assert.equal(body.retested_at, '2026-12-08T22:43:26Z');
  assert.equal(body.licence.reuse, 'not_stated');
  assert.equal(body.absence_proof, false);
});

test('AO-S18 : preuve d’absence, code 0 et absence_proof', async () => {
  const { body } = await api.get('/v1/jurisdictions/AO/sources/AO-S18');
  assert.equal(body.state, 'proven');
  assert.equal(body.http_code, 0);
  assert.equal(body.absence_proof, true);
  assert.match(body.state_note, /absence|DNS/i);
});

test('AO-S20 : sonde non atteinte, donc untested et non utilisable', async () => {
  const { body } = await api.get('/v1/jurisdictions/AO/sources/AO-S20');
  assert.equal(body.state, 'untested');
  assert.equal(body.verdict, 'unverifiable');
  assert.equal(body.usable, false);
});

test('AO-S12 : re-testée mais écartée, donc partial et non utilisable', async () => {
  const { body } = await api.get('/v1/jurisdictions/AO/sources/AO-S12');
  assert.equal(body.state, 'partial');
  assert.equal(body.verdict, 'confirme');
  assert.equal(body.usable, false);
  assert.match(body.state_note, /paywall/);
});

test('AU : les états des sources suivent le fichier de re-test de la chaîne', async () => {
  const { status, body } = await api.get('/v1/jurisdictions/AU/sources');
  const expected = chainState('AU');
  assert.equal(status, 200);
  assert.ok(body.total >= 6, 'au moins la première partie du maillon 1');
  assert.ok(body.sources.some((s) => s.id === 'AU-S01'));
  for (const source of body.sources) {
    assert.ok(SOURCE_STATES.includes(source.state), `${source.id} : état hors des trois valeurs`);
    if (!expected.hasStep2) {
      // Aucun maillon 2 : rien n'a été re-testé, donc rien ne peut être prouvé.
      assert.notEqual(source.state, 'proven', `${source.id} ne peut pas être prouvée sans maillon 2`);
      assert.equal(source.usable, null, `${source.id} : usable doit rester non tranché`);
      assert.equal(source.verdict, null);
      assert.equal(source.retested_at, null);
    } else if (source.state === 'proven') {
      // Un maillon 2 existe : une preuve porte son re-test, rien n'est inventé.
      assert.equal(source.usable, true, `${source.id} : prouvée sans usable:true`);
      assert.ok(source.retested_at, `${source.id} : prouvée sans date de re-test`);
      assert.ok(Number.isInteger(source.retest_http_code), `${source.id} : proven sans code`);
      assert.ok(['confirme', 'corrige'].includes(source.verdict), `${source.id} : verdict`);
    }
  }
  if (expected.hasStep2) {
    const proven = body.sources.filter((s) => s.state === 'proven').length;
    const view = await api.get('/v1/jurisdictions/AU');
    assert.equal(view.body.counts.proven, proven, 'la vue pays compte les mêmes preuves');
  }
  if (chainFileExists('AU', 'step1-sources-part2.json')) {
    assert.ok(body.sources.some((s) => s.id === 'AU-S07'), 'partie 2 fusionnée');
  }
});

test('AO : les canaux dérivent des sources typées', async () => {
  const { status, body } = await api.get('/v1/jurisdictions/AO/channels');
  assert.equal(status, 200);
  assert.ok(body.count > 0);
  assert.equal(body.count, body.channels.length);
  assert.equal(body.count, body.by_state.proven + body.by_state.partial + body.by_state.untested);
  const accessSum = Object.values(body.by_access).reduce((a, b) => a + b, 0);
  assert.equal(accessSum, body.count);
  for (const channel of body.channels) {
    assert.ok(channel.channel_type, `${channel.source_id} : canal sans type`);
    assert.ok(SOURCE_STATES.includes(channel.state));
    assert.ok('usable' in channel);
  }
});
