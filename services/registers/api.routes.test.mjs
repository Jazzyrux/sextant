/**
 * Routes générales : catalogue, index, santé, listes, vues pays, 404 et 405.
 * Données réelles de chain/AO et chain/AU, rien d'inventé.
 *
 * Les tests ne figent pas le maillon d'un pays : `chainState(iso2)` lit
 * `chain/<iso2>/` et c'est à ce fichier que la réponse est comparée.
 */

import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';

import { buildCatalog } from './model.mjs';
import {
  REPO_ROOT,
  STAGES,
  assertErrorEnvelope,
  chainState,
  startApi,
} from './test-helpers.mjs';

let api;
before(async () => {
  api = await startApi();
});
after(async () => {
  await api.stop();
});

test('le catalogue se construit sur les fichiers réels de chain/', () => {
  const catalog = buildCatalog(REPO_ROOT);
  assert.ok(catalog.jurisdictions.has('AO'), 'AO doit être présent (chain/AO/step1-sources.json)');
  assert.ok(catalog.jurisdictions.has('AU'), 'AU doit être présent (chain/AU/step1-sources.json)');
  assert.ok(catalog.files.length >= 2, 'au moins deux fichiers de preuve doivent être empreintés');
  for (const file of catalog.files) {
    assert.match(file.sha256, /^[0-9a-f]{64}$/);
    assert.ok(file.bytes > 0);
  }
});

test('GET / rend l’index et la liste des routes', async () => {
  const { status, body } = await api.get('/');
  assert.equal(status, 200);
  assert.equal(body.service, 'sextant-registers-api');
  assert.equal(body.read_only, true);
  assert.deepEqual(body.jurisdictions, ['AO', 'AU'].filter((c) => body.jurisdictions.includes(c)));
  assert.ok(body.endpoints.includes('GET /v1/jurisdictions'));
  assert.ok(body.endpoints.includes('GET /v1/entities/{entityId}'));
  assert.ok(body.data_model.source_state.proven);
});

test('GET /health répond 200 et compte les pays', async () => {
  const { status, body } = await api.get('/health');
  assert.equal(status, 200);
  assert.equal(body.status, 'ok');
  assert.equal(body.read_only, true);
  assert.ok(body.jurisdictions >= 2);
  assert.ok(body.entities >= 1);
  assert.ok(body.files >= 4);
});

test('HEAD /health répond 200 sans corps', async () => {
  const res = await api.head('/health');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'application/json; charset=utf-8');
  assert.equal(res.text, '');
});

test('GET /v1/jurisdictions liste AO et AU avec l’état réel de leur chaîne', async () => {
  const { status, body } = await api.get('/v1/jurisdictions');
  assert.equal(status, 200);
  const iso2 = body.jurisdictions.map((j) => j.iso2);
  assert.ok(iso2.includes('AO'));
  assert.ok(iso2.includes('AU'));
  for (const row of body.jurisdictions) {
    const expected = chainState(row.iso2);
    // Le maillon annoncé est l'un des trois connus, jamais une valeur neuve.
    assert.ok(STAGES.includes(row.stage), `${row.iso2} : maillon inconnu ${row.stage}`);
    // Il est celui que les fichiers de la chaîne déclarent.
    assert.equal(row.stage, expected.reached, `${row.iso2} : maillon déclaré`);
    assert.equal(row.state, expected.state, `${row.iso2} : état atteint`);
    assert.equal(row.ceiling, expected.ceiling, `${row.iso2} : plafond`);
    // Le plafond n'est jamais dépassé en silence : un état atteint a un plafond.
    if (row.state !== null)
      assert.ok(row.ceiling !== null, `${row.iso2} : état atteint sans plafond`);
  }
});

test('filtres de liste : stage et state suivent l’état réel des chaînes', async () => {
  const list = await api.get('/v1/jurisdictions');
  const rows = list.body.jurisdictions;
  const sorted = (values) => [...values].sort();

  for (const stage of STAGES) {
    const expected = sorted(rows.filter((j) => j.stage === stage).map((j) => j.iso2));
    const byStage = await api.get(`/v1/jurisdictions?stage=${stage}`);
    assert.equal(byStage.status, 200);
    assert.deepEqual(sorted(byStage.body.jurisdictions.map((j) => j.iso2)), expected);
    assert.deepEqual(byStage.body.filters, { stage, state: null });
    assert.ok(byStage.body.jurisdictions.every((j) => j.stage === stage));
  }

  const none = await api.get('/v1/jurisdictions?state=none');
  assert.equal(none.status, 200);
  assert.deepEqual(
    sorted(none.body.jurisdictions.map((j) => j.iso2)),
    sorted(rows.filter((j) => j.state === null).map((j) => j.iso2)),
  );
  assert.ok(none.body.jurisdictions.every((j) => j.state === null));

  const reached = rows.filter((j) => j.state !== null);
  for (const state of new Set(reached.map((j) => j.state))) {
    const filtered = await api.get(`/v1/jurisdictions?state=${state}`);
    assert.equal(filtered.status, 200);
    assert.deepEqual(
      sorted(filtered.body.jurisdictions.map((j) => j.iso2)),
      sorted(rows.filter((j) => j.state === state).map((j) => j.iso2)),
    );
    assert.ok(filtered.body.jurisdictions.every((j) => j.state === state));
  }
});

test('GET /v1/jurisdictions/ao (minuscules) rend le même corps que AO', async () => {
  const upper = await api.get('/v1/jurisdictions/AO');
  const lower = await api.get('/v1/jurisdictions/ao');
  assert.equal(lower.status, 200);
  assert.equal(lower.body.iso2, 'AO');
  assert.deepEqual(lower.body, upper.body);
});

test('GET /v1/jurisdictions/AO donne l’état atteint et le plafond du dossier', async () => {
  const { status, body } = await api.get('/v1/jurisdictions/AO');
  assert.equal(status, 200);
  assert.equal(body.iso2, 'AO');
  assert.equal(body.name, 'Angola');
  assert.match(body.operator.label, /Guich/, 'opérateur réel : Guiché Único da Empresa');
  assert.equal(body.stage.reached, 'step3');
  assert.equal(body.stage.complete, true);
  assert.equal(body.state.reached, 'catalogued');
  assert.equal(body.state.ceiling, 'catalogued');
  assert.equal(body.state.declared_in, 'chain/AO/step3-dossier.json');
  assert.match(body.state.basis, /cle de controle|clé de contrôle/);
  assert.equal(body.counts.sources, 27);
  assert.equal(body.counts.proven, 19);
  assert.equal(body.counts.partial, 6);
  assert.equal(body.counts.untested, 2);
  assert.equal(body.counts.claims, 30);
  assert.equal(body.identifiers.nif.check_digit, 'unknown');
  assert.equal(body.identifiers.register_number.check_digit, 'unknown');
  assert.ok(body.provenance.step1.parts.length >= 1);
  assert.equal(body.sources, undefined, 'la vue pays ne duplique pas les sources');
});

test('AU : la vue pays décrit le maillon réellement atteint', async () => {
  const { status, body } = await api.get('/v1/jurisdictions/AU');
  const expected = chainState('AU');
  assert.equal(status, 200);
  assert.ok(STAGES.includes(body.stage.reached), `maillon inconnu ${body.stage.reached}`);
  assert.equal(body.stage.reached, expected.reached);
  assert.deepEqual(body.stage.steps, expected.steps);
  assert.equal(body.stage.complete, expected.complete);
  assert.equal(body.state.reached, expected.state);
  assert.equal(body.state.ceiling, expected.ceiling);
  // Le motif dit ce qui manque, sans affirmer un maillon précis.
  if (body.state.reached === null) assert.match(body.state.basis, /maillon|dossier/);
  // La provenance n'existe que pour un maillon réellement produit.
  assert.equal(body.provenance.step2 === null, !expected.hasStep2);
  assert.equal(body.provenance.step3 === null, !expected.hasStep3);
});

test('404 : pays inconnu, source inconnue, entité inconnue, route inconnue', async () => {
  assertErrorEnvelope(await api.get('/v1/jurisdictions/ZZ'), 404, 'jurisdiction_not_found');
  assertErrorEnvelope(await api.get('/v1/jurisdictions/AO/sources/AO-S99'), 404, 'source_not_found');
  assertErrorEnvelope(await api.get('/v1/entities/AO-ENT-99'), 404, 'entity_not_found');
  assertErrorEnvelope(await api.get('/v1/nope'), 404, 'not_found');

  const known = await api.get('/v1/jurisdictions/ZZ');
  assert.deepEqual(known.body.error.details.known, ['AO', 'AU']);
});

test('405 : l’API est en lecture seule', async () => {
  const res = await api.post('/v1/jurisdictions');
  assert.equal(res.status, 405);
  assert.equal(res.headers.get('allow'), 'GET, HEAD');
  assert.equal(res.body.error.code, 'method_not_allowed');
  assert.deepEqual(res.body.error.details.allowed, ['GET', 'HEAD']);
});
