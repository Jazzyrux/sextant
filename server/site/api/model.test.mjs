import test from 'node:test';
import assert from 'node:assert/strict';

import { classifyPayload, handle, modelPayload, routes } from './model.js';
import { classifySpecialists } from '../../../services/starnet/agents/specialists.js';
import { classifyCompanyName } from '../../../services/starnet/agents/sectorModel.js';

const BASE = 'https://site.test';

async function call(path, init = {}) {
  const url = new URL(`${BASE}${path}`);
  return handle(new Request(url, init), url);
}

test('the model endpoint reports both artifacts and their measured metrics', () => {
  const payload = modelPayload();
  assert.equal(payload.sector.available, true);
  assert.equal(payload.sector.vocabulary, 12000);
  assert.equal(payload.sector.classes, 18);
  assert.ok(payload.sector.rows.train > 900_000);
  assert.ok(payload.sector.rows.validation > 100_000);
  assert.ok(
    payload.sector.metrics.accuracy > payload.sector.metrics.majorityBaseline,
  );
  assert.equal(payload.specialists.verticals, 10);
  assert.ok(payload.specialists.production >= 4);
  assert.match(payload.provenance.licence, /NLOD/);
  assert.equal(payload.inference.runtime, 'in-process, no key, no network');
});

test('a real bank name is classified exactly as the Node edition does', async () => {
  const response = await call('/api/model/classify?name=DNB%20BANK%20ASA');
  assert.equal(response.status, 200);
  const payload = await response.json();
  const nodeSide = classifyCompanyName('DNB BANK ASA');
  assert.equal(payload.sector.sector, 'finance');
  assert.deepEqual(payload.sector, nodeSide);
  assert.equal(payload.sectorModelVersion, payload.sector.modelVersion);
});

test('the vertical detectors answer with the same probabilities as the server', async () => {
  const name = 'NORDIC EIENDOM FORVALTNING AS';
  const response = await call(
    `/api/model/classify?name=${encodeURIComponent(name)}`,
  );
  const payload = await response.json();
  assert.equal(payload.specialists[0].id, 'realestate');
  assert.equal(payload.specialists[0].status, 'production');
  assert.deepEqual(payload.specialists, classifySpecialists(name).slice(0, 5));
});

test('a lab detector is returned with its lab status, never as a product', async () => {
  const response = await call(
    '/api/model/classify?name=OSLO%20FISK%20OG%20SKALLDYR',
  );
  const payload = await response.json();
  for (const entry of payload.specialists) {
    const f1 = Number(entry.metrics?.f1);
    assert.equal(entry.status, f1 >= 0.35 ? 'production' : 'lab');
  }
});

test('the limit keeps the strongest detectors only', async () => {
  const payload = classifyPayload('OSLO BYGG OG ANLEGG AS', { limit: 2 });
  assert.ok(payload.specialists.length <= 2);
  const probabilities = payload.specialists.map((entry) => entry.probability);
  assert.deepEqual(
    probabilities,
    [...probabilities].sort((a, b) => b - a),
  );
});

test('an empty or oversized name is refused, not guessed', async () => {
  assert.equal((await call('/api/model/classify')).status, 400);
  assert.equal((await call('/api/model/classify?name=%20%20')).status, 400);
  const long = await call(`/api/model/classify?name=${'a'.repeat(201)}`);
  assert.equal(long.status, 400);
  assert.equal((await long.json()).error, 'name_too_long');
});

test('the same request twice answers the same bytes', async () => {
  const first = await (
    await call('/api/model/classify?name=Equinor%20ASA')
  ).text();
  const second = await (
    await call('/api/model/classify?name=Equinor%20ASA')
  ).text();
  assert.equal(first, second);
});

test('another route and another method are left to their owners', async () => {
  assert.equal(
    await handle(new Request(`${BASE}/api/wind`), new URL(`${BASE}/api/wind`)),
    null,
  );
  assert.equal(
    (await call('/api/model/classify', { method: 'POST' })).status,
    405,
  );
  assert.equal((await call('/api/model/unknown')).status, 404);
  assert.equal(routes.length, 2);
});
