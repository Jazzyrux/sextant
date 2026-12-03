import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createMicroAgentManager,
  normalizeBrief,
  scoreRow,
} from './micro.js';

const rows = [
  {
    id: 'a',
    name: 'NORDIC EIENDOM AS',
    sector: 'realestate',
    city: 'OSLO',
    country: 'NO',
    website: 'https://nordic.example',
    phone: '+47 1',
    email: 'a@nordic.example',
    employees: 40,
    description: 'Property management',
    completeness: 90,
  },
  {
    id: 'b',
    name: 'OSLO BYGG AS',
    sector: 'construction',
    city: 'OSLO',
    country: 'NO',
    website: null,
    phone: null,
    email: null,
    employees: 12,
    description: 'Construction',
    completeness: 55,
  },
  {
    id: 'c',
    name: 'BERGEN HELSE AS',
    sector: 'health',
    city: 'BERGEN',
    country: 'NO',
    website: 'https://helse.example',
    phone: '+47 2',
    email: null,
    employees: 80,
    description: 'Clinic',
    completeness: 80,
  },
];

const globalStore = {
  search({ q = '', sector = null, country = null, city = null, limit = 500 }) {
    return rows
      .filter((row) => {
        if (sector && row.sector !== sector) return false;
        if (country && row.country !== country) return false;
        if (city && !row.city.includes(city.toUpperCase())) return false;
        if (q) {
          const haystack = `${row.name} ${row.description}`.toLowerCase();
          if (!haystack.includes(q.toLowerCase())) return false;
        }
        return true;
      })
      .slice(0, limit);
  },
};

function manager(plan = 'solo') {
  return createMicroAgentManager({
    globalStore,
    planId: () => plan,
    file: ':memory:',
    now: () => 1_700_000_000_000,
  });
}

test('a micro brief needs a real targeting criterion', () => {
  assert.throws(() => normalizeBrief({}), /au moins un critère/);
  const brief = normalizeBrief({
    sector: 'realestate',
    country: 'no',
    city: 'Oslo',
    minEmployees: 10,
    limit: 999,
  });
  assert.equal(brief.country, 'NO');
  assert.equal(brief.city, 'Oslo');
  assert.equal(brief.limit, 100);
});

test('ranking is deterministic and names the fields that earned it', () => {
  const brief = normalizeBrief({ sector: 'realestate', city: 'Oslo' });
  const ranked = scoreRow(brief, rows[0]);
  assert.ok(ranked.score > 60);
  assert.match(ranked.reason, /secteur exact/);
  assert.match(ranked.reason, /ville/);
  assert.equal(scoreRow(brief, rows[1]).score, 40);
});

test('one account never sees or operates another account’s agent', () => {
  const runtime = manager();
  const a = runtime.create('account-a', {
    name: 'A · immobilier Oslo',
    brief: { sector: 'realestate', city: 'Oslo' },
  });
  assert.equal(runtime.list('account-a').length, 1);
  assert.equal(runtime.list('account-b').length, 0);
  assert.equal(runtime.run('account-b', a.id), null);
  assert.equal(
    runtime.update('account-b', a.id, { name: 'stolen' }),
    null,
  );
  assert.equal(runtime.remove('account-b', a.id), false);
  runtime.close();
});

test('a run writes only ranked findings into the account space, idempotently', () => {
  const runtime = manager();
  const agent = runtime.create('account-a', {
    name: 'A · immobilier Oslo',
    brief: { sector: 'realestate', city: 'Oslo', requireContact: true },
  });
  const first = runtime.run('account-a', agent.id);
  assert.equal(first.scanned, 1);
  assert.equal(first.matched, 1);
  assert.equal(first.created, 1);
  assert.equal(first.findings[0].companyId, 'a');
  assert.ok(first.findings[0].score > 60);
  assert.equal(first.findings[0].status, 'new');

  const second = runtime.run('account-a', agent.id);
  assert.equal(second.created, 0);
  assert.equal(runtime.findings('account-a').length, 1);
  assert.equal(runtime.findings('account-b').length, 0);
  runtime.close();
});

test('plan limits are enforced before a second agent is created', () => {
  const demo = manager('demo');
  demo.create('account-a', {
    name: 'first',
    brief: { sector: 'realestate' },
  });
  assert.throws(
    () =>
      demo.create('account-a', {
        name: 'second',
        brief: { sector: 'health' },
      }),
    (error) => error.code === 'AGENT_LIMIT' && error.status === 402,
  );
  demo.close();

  const solo = manager('solo');
  solo.create('account-a', {
    name: 'first',
    brief: { sector: 'realestate' },
  });
  assert.doesNotThrow(() =>
    solo.create('account-a', {
      name: 'second',
      brief: { sector: 'health' },
    }),
  );
  solo.close();
});

test('a finding status is a workspace decision, scoped by account', () => {
  const runtime = manager();
  const agent = runtime.create('account-a', {
    name: 'A · Oslo',
    brief: { city: 'Oslo' },
  });
  runtime.run('account-a', agent.id);
  const finding = runtime.findings('account-a')[0];
  assert.equal(runtime.setFindingStatus('account-b', finding.id, 'won'), null);
  const updated = runtime.setFindingStatus('account-a', finding.id, 'contacted');
  assert.equal(updated.status, 'contacted');
  runtime.close();
});
