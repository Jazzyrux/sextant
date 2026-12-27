import test from 'node:test';
import assert from 'node:assert/strict';

import { route } from './router.mjs';

function fakeRes() {
  const out = { status: 0, headers: {}, body: '' };
  out.writeHead = (status, headers) => { out.status = status; out.headers = headers; };
  out.end = (chunk) => { if (chunk) out.body += chunk; };
  out.destroy = () => {};
  return out;
}

test('pipeline · /healthz répond le même état que /health', async () => {
  const healthRes = fakeRes();
  await route({ method: 'GET', url: '/health', headers: {} }, healthRes);
  const healthzRes = fakeRes();
  await route({ method: 'GET', url: '/healthz', headers: {} }, healthzRes);
  assert.equal(healthzRes.status, 200);
  assert.equal(healthzRes.status, healthRes.status);
  const health = JSON.parse(healthRes.body);
  const healthz = JSON.parse(healthzRes.body);
  assert.equal(healthz.ok, true);
  assert.equal(healthz.service, 'pipeline');
  assert.equal(healthz.service, health.service);
  assert.equal(healthz.version, health.version);
  assert.equal(healthz.build?.commit, health.build?.commit);
});
