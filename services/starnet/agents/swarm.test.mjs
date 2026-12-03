import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FIELD_MANDATES,
  attributionFor,
  fieldConfidence,
  fieldsForMandate,
  createEnrichmentSwarm,
} from './swarm.js';

function fakeStore(count = 8) {
  const companies = Array.from({ length: count }, (_, index) => ({
    id: `c${index}`,
    name: `Société ${index}`,
    enrichAttempts: 0,
    evidence: {},
  }));
  const updates = [];
  return {
    companies,
    updates,
    pending: (limit) => companies.slice(0, limit),
    update: (id, patch) => updates.push({ id, patch }),
    log: () => {},
  };
}

test('a mandate only claims the fields it owns', () => {
  const patch = {
    phone: '+33100000000',
    email: 'a@b.fr',
    employees: 12,
    evidence: { facts: { url: 'https://example.fr' } },
  };
  assert.deepEqual(fieldsForMandate(patch, 'reachability'), ['phone', 'email']);
  assert.deepEqual(fieldsForMandate(patch, 'footprint'), ['employees']);
  assert.deepEqual(fieldsForMandate(patch, 'identity'), []);
});

test('confidence follows the method, not the plausibility', () => {
  const page = { evidence: { facts: { url: 'https://x.fr' } } };
  assert.equal(fieldConfidence('phone', page), 'high');
  assert.equal(fieldConfidence('phone', {}), 'medium');
  assert.equal(
    fieldConfidence('employees', { evidence: { employees: { method: 'public-text' } } }),
    'high',
  );
  assert.equal(
    fieldConfidence('revenue', { evidence: { revenue: { method: 'estimated' } } }),
    'low',
  );
});

test('attribution names the lane, the mandate, the source and each field', () => {
  const attribution = attributionFor({
    company: { id: 'c1' },
    patch: {
      phone: '+33100000000',
      evidence: { facts: { url: 'https://x.fr' } },
    },
    mandateId: 'reachability',
    laneId: 3,
    at: 1234,
  });
  assert.equal(attribution.lane, 3);
  assert.equal(attribution.mandate, 'reachability');
  assert.equal(attribution.source, 'https://x.fr');
  assert.deepEqual(attribution.fields, { phone: 'high' });
  assert.equal(attribution.at, 1234);
});

test('lanes work distinct companies and write provenance back', async () => {
  const store = fakeStore(6);
  const seen = [];
  const swarm = createEnrichmentSwarm({
    store,
    lanes: 3,
    jitterMs: 0,
    enrich: async (company) => {
      seen.push(company.id);
      return {
        patch: { phone: '+331', evidence: { facts: { url: 'https://x.fr' } } },
        notes: [],
      };
    },
  });
  assert.equal(swarm.status().running, false);
  assert.deepEqual(await swarm.cycle(), { skipped: true, reason: 'not-running' });
  swarm.start();
  const result = await swarm.cycle();
  assert.equal(result.processed, 3);
  assert.equal(new Set(seen).size, 3);
  assert.equal(store.updates.length, 3);
  assert.ok(store.updates.every((entry) => entry.patch.evidence.swarm.lane > 0));
  assert.equal(swarm.status().mandates.length, FIELD_MANDATES.length);
  swarm.stop();
  assert.equal(swarm.status().running, false);
});

test('a failing lane records the error and does not stop the others', async () => {
  const store = fakeStore(4);
  let calls = 0;
  const swarm = createEnrichmentSwarm({
    store,
    lanes: 2,
    jitterMs: 0,
    enrich: async (company) => {
      calls += 1;
      if (company.id === 'c0') throw new Error('site mort');
      return { patch: {}, notes: [] };
    },
  });
  swarm.start();
  await swarm.cycle();
  assert.ok(calls >= 2);
  assert.equal(swarm.status().stats.failures, 1);
  assert.ok(store.updates.some((entry) => entry.id === 'c0'));
});

test('the swarm stands down while the sequential enricher is busy', async () => {
  const swarm = createEnrichmentSwarm({
    store: fakeStore(2),
    jitterMs: 0,
    isBlocked: () => true,
    enrich: async () => ({ patch: {}, notes: [] }),
  });
  swarm.start();
  assert.deepEqual(await swarm.cycle(), {
    skipped: true,
    reason: 'single-agent-enriching',
  });
});
