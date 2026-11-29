import test from 'node:test';
import assert from 'node:assert/strict';
import { createRegisterScout } from './registerScout.js';

function fakeStore() {
  const probes = [];
  return {
    probes,
    recordRegisterProbe: (probe) => probes.push(probe),
    registerProbes: () => probes,
  };
}

test('an open register that answers is reachable, and probed by HEAD', async () => {
  const store = fakeStore();
  const calls = [];
  const scout = createRegisterScout({
    store,
    now: () => 42,
    fetchImpl: async (url, options) => {
      calls.push({ url, method: options.method });
      return { ok: true, status: 200 };
    },
  });
  const state = await scout.probe('FR');
  assert.equal(state.status, 'reachable');
  assert.equal(state.checkedAt, 42);
  assert.equal(calls[0].method, 'HEAD');
  assert.equal(store.probes.length, 1);
});

test('no machine access means no request at all', async () => {
  const store = fakeStore();
  let called = false;
  const scout = createRegisterScout({
    store,
    fetchImpl: async () => {
      called = true;
      return { ok: true, status: 200 };
    },
  });
  const state = await scout.probe('DE');
  assert.equal(state.status, 'blocked');
  assert.equal(called, false);
  assert.ok(state.note.includes('Handelsregister'));
});

test('a refused endpoint is blocked with the HTTP status', async () => {
  const store = fakeStore();
  const scout = createRegisterScout({
    store,
    fetchImpl: async () => ({ ok: false, status: 403 }),
  });
  const state = await scout.probe('JP');
  assert.equal(state.status, 'blocked');
  assert.equal(state.httpStatus, 403);
});

test('a network failure is unreachable, not blocked', async () => {
  const store = fakeStore();
  const scout = createRegisterScout({
    store,
    fetchImpl: async () => {
      throw Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND' });
    },
  });
  const state = await scout.probe('NO');
  assert.equal(state.status, 'unreachable');
  assert.ok(state.note.includes('ENOTFOUND'));
});

test('a cycle is bounded and reports what it probed', async () => {
  const store = fakeStore();
  const scout = createRegisterScout({
    store,
    fetchImpl: async () => ({ ok: true, status: 200 }),
  });
  const result = await scout.cycle({ limit: 3, countries: ['FR', 'NO', 'BR'] });
  assert.equal(result.probed, 3);
  assert.equal(store.probes.length, 3);
  assert.equal(scout.status().reachable, 3);
});
