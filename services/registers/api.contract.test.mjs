/**
 * Entités, erreurs 422 et contrat OpenAPI.
 * Données réelles de chain/AO, rien d'inventé.
 */

import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';

import { assertErrorEnvelope, readChainJson, startApi } from './test-helpers.mjs';

let api;
before(async () => {
  api = await startApi();
});
after(async () => {
  await api.stop();
});

test('AO : une entité réelle, dont les valeurs existent dans le dossier', async () => {
  const list = await api.get('/v1/jurisdictions/AO/entities');
  assert.equal(list.status, 200);
  assert.equal(list.body.count, 1);
  const entity = list.body.entities[0];
  assert.equal(entity.id, 'AO-ENT-01');
  assert.equal(entity.state, 'proven');
  assert.deepEqual(entity.provenance.source_ids, ['AO-S04']);
  assert.equal(entity.provenance.claim_id, 'AF-07');

  const dossier = readChainJson('AO', 'step3-dossier.json');
  const claim = dossier.claims.find((c) => c.id === entity.provenance.claim_id);
  assert.ok(claim, 'l’affirmation citée doit exister dans chain/AO/step3-dossier.json');
  assert.ok(claim.sources.includes('AO-S04'), 'l’affirmation doit citer AO-S04');
  assert.ok(claim.claim.includes(entity.register_number), 'matricula absente du texte de l’affirmation');
  assert.ok(claim.claim.includes(entity.tax_id), 'NIF absent du texte de l’affirmation');
  assert.ok(claim.claim.includes(entity.name), 'nom absent du texte de l’affirmation');
  assert.equal(entity.provenance.tested_at, claim.test);

  const one = await api.get('/v1/entities/AO-ENT-01');
  assert.equal(one.status, 200);
  assert.deepEqual(one.body, entity);

  const filtered = await api.get('/v1/entities?jurisdiction=AO');
  assert.equal(filtered.status, 200);
  assert.equal(filtered.body.count, 1);

  const unknown = await api.get('/v1/entities?jurisdiction=ZZ');
  assert.equal(unknown.status, 200, 'un pays sans entité n’est pas une erreur');
  assert.equal(unknown.body.count, 0);
  assert.deepEqual(unknown.body.entities, []);
});

test('422 : code pays mal formé et paramètre inconnu', async () => {
  assertErrorEnvelope(await api.get('/v1/jurisdictions/ANGL'), 422, 'invalid_iso2');
  const badIso = await api.get('/v1/jurisdictions/ANGL');
  assert.equal(badIso.body.error.details.received, 'ANGL');

  assertErrorEnvelope(
    await api.get('/v1/jurisdictions/AO/sources?state=peut-etre'),
    422,
    'invalid_parameter',
  );
  const badState = await api.get('/v1/jurisdictions/AO/sources?state=peut-etre');
  assert.deepEqual(badState.body.error.details.allowed, ['proven', 'partial', 'untested']);

  assertErrorEnvelope(await api.get('/v1/jurisdictions/AO/sources?usable=oui'), 422, 'invalid_parameter');
  assertErrorEnvelope(await api.get('/v1/jurisdictions/AO/sources?usable=null'), 422, 'invalid_parameter');
  assertErrorEnvelope(await api.get('/v1/jurisdictions?stage=step9'), 422, 'invalid_parameter');
  assertErrorEnvelope(await api.get('/v1/jurisdictions?state=fabrique'), 422, 'invalid_parameter');
  assertErrorEnvelope(await api.get('/v1/entities?jurisdiction=ANGL'), 422, 'invalid_iso2');
});

test('le contrat OpenAPI est servi et ses chemins répondent réellement', async () => {
  const { status, body } = await api.get('/openapi.json');
  assert.equal(status, 200);
  assert.match(body.openapi, /^3\.1/);
  for (const route of [
    '/',
    '/health',
    '/openapi.json',
    '/v1/jurisdictions',
    '/v1/jurisdictions/{iso2}',
    '/v1/jurisdictions/{iso2}/sources',
    '/v1/jurisdictions/{iso2}/sources/{sourceId}',
    '/v1/jurisdictions/{iso2}/channels',
    '/v1/jurisdictions/{iso2}/entities',
    '/v1/entities',
    '/v1/entities/{entityId}',
  ]) {
    assert.ok(body.paths[route], `route absente du contrat : ${route}`);
  }
  assert.deepEqual(body.components.schemas.Source.properties.state.enum, [
    'proven',
    'partial',
    'untested',
  ]);

  const substitutions = { '{iso2}': 'AO', '{sourceId}': 'AO-S04', '{entityId}': 'AO-ENT-01' };
  for (const route of Object.keys(body.paths)) {
    if (!route.startsWith('/v1/')) continue;
    const concrete = route.replace(/\{[^}]+\}/g, (token) => substitutions[token] ?? 'x');
    const response = await api.get(concrete);
    assert.ok(response.status !== 404, `${route} documentée mais ${concrete} rend 404`);
    assert.equal(response.status, 200, `${route} → ${concrete} attendu 200`);
  }
});
