// The connection console is write-only: the screen can post a credential but
// the fetched payload never contains one. This mounts the real component over
// happy-dom with a stubbed API so the contract stays pinned.
import '../../testSupport/registerDom.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp, h, nextTick } from 'vue';
import AdminConnectionsView from './AdminConnectionsView.vue';

const stripe = {
  id: 'stripe',
  label: 'Stripe',
  vendor: 'Stripe',
  category: 'payment',
  categoryLabel: 'Encaissement',
  description: 'Paiements et abonnements.',
  auth: 'clé API',
  kind: 'payment',
  docs: 'https://dashboard.stripe.com/apikeys',
  fields: [
    {
      name: 'STRIPE_SECRET_KEY',
      required: true,
      secret: true,
      hint: null,
      configured: false,
    },
    {
      name: 'STRIPE_PRICE_SOLO',
      required: false,
      secret: false,
      hint: null,
      configured: false,
    },
  ],
  configured: false,
  complete: false,
  missing: ['STRIPE_SECRET_KEY'],
  missingRecommended: ['STRIPE_PRICE_SOLO'],
  testable: false,
  revision: null,
  updatedAt: null,
  testedAt: null,
  testOk: null,
  testDetail: null,
};

const salesforce = {
  ...stripe,
  id: 'salesforce',
  label: 'Salesforce',
  vendor: 'Salesforce',
  category: 'crm',
  categoryLabel: 'CRM',
  description: 'Comptes et opportunités.',
  kind: 'connector',
  docs: null,
  fields: [
    {
      name: 'SALESFORCE_ACCESS_TOKEN',
      required: true,
      secret: true,
      hint: null,
      configured: false,
    },
  ],
  missing: ['SALESFORCE_ACCESS_TOKEN'],
  missingRecommended: [],
};

function mount(t) {
  document.body.replaceChildren();
  const host = document.body.appendChild(document.createElement('div'));
  const app = createApp({ render: () => h(AdminConnectionsView) });
  app.mount(host);
  t.after(() => app.unmount());
  return host;
}

const json = (body, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
});

test('the console opens from its chip and exposes no stored value', async (t) => {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    return json({
      connections: [stripe, salesforce],
      vault: { keyConfigured: true, keySource: 'file' },
    });
  };
  t.after(() => {
    globalThis.fetch = original;
  });

  const host = mount(t);
  await new Promise((resolve) => setTimeout(resolve, 0));
  await nextTick();
  assert.ok(host.querySelector('#admin-connections-chip'));
  host.querySelector('#admin-connections-chip').click();
  await nextTick();
  assert.ok(host.querySelector('#admin-connections'));
  assert.match(host.textContent, /Stripe/);
  assert.match(host.textContent, /Salesforce/);
  assert.doesNotMatch(host.textContent, /sk_live/);
  assert.ok(calls.length >= 1);
  for (const call of calls)
    assert.match(call.url, /\/api\/admin\/connections$/);
});

const reportPayload = {
  generatedAt: '2026-11-13T12:00:00.000Z',
  book: { total: 10, real: 8, demo: 2, sources: 3 },
  bulk: {
    catalog: { total: 24, countriesCount: 16, blocked: 11 },
    downloads: {
      total: 1,
      present: 1,
      missing: 0,
      bytesOnDisk: 14,
      files: [
        {
          id: 'companieshouse',
          label: 'Companies House',
          present: true,
          bytes: 14,
          bytesOnDisk: 14,
        },
      ],
    },
  },
  census: {
    units: 217,
    visited: 12,
    due: 205,
    withBook: 8,
    withQuantitative: 6,
    withQualitative: 7,
    withSourceRole: 120,
    runs: 3,
    lastRunAt: '2026-11-12T09:00:00.000Z',
    top: [
      {
        country: 'FR',
        name: 'France',
        book: 40,
        quantitative: 30,
        qualitative: 25,
      },
    ],
  },
  coverage: {
    real: 8,
    quantitative: {
      any: { count: 6, rate: 0.75 },
      fields: [{ key: 'employees', label: 'Effectif', rate: 0.5 }],
    },
    qualitative: {
      any: { count: 7, rate: 0.875 },
      fields: [{ key: 'description', label: 'Description', rate: 0.75 }],
    },
    location: { coordinates: { rate: 1 } },
    enrichment: { enriched: { rate: 0.75 } },
  },
  studies: {
    dedicated: true,
    total: 1,
    byType: { quantitative: 1, qualitative: 0 },
    graphs: { total: 1 },
    latestAt: '2026-11-12T08:00:00.000Z',
    recent: [
      {
        subjectKey: 'company:acme',
        name: 'Acme',
        type: 'company',
        revision: 2,
      },
    ],
    sources: { declared: 1, metrics: 4 },
  },
  warnings: [],
  method: {
    bulk: 'Catalogue + manifeste.',
    census: 'Armée par pays.',
    coverage: 'Livre réel.',
    studies: 'Store Intel.',
  },
};

test('the report tab keeps bulk, census, coverage and studies separate', async (t) => {
  const original = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).endsWith('/api/businesses/report'))
      return json(reportPayload);
    return json({
      connections: [stripe, salesforce],
      vault: { keyConfigured: true, keySource: 'file' },
    });
  };
  t.after(() => {
    globalThis.fetch = original;
  });

  const host = mount(t);
  await new Promise((resolve) => setTimeout(resolve, 0));
  await nextTick();
  host.querySelector('#admin-connections-chip').click();
  await nextTick();
  host.querySelector('[data-admin-tab="report"]').click();
  await new Promise((resolve) => setTimeout(resolve, 20));
  await nextTick();

  assert.match(host.textContent, /IMPORT BULK/);
  assert.match(host.textContent, /RECENSEMENT PAR AGENTS/);
  assert.match(host.textContent, /QUANTITATIF/);
  assert.match(host.textContent, /QUALITATIF/);
  assert.match(host.textContent, /ÉTUDES RÉELLES/);
  assert.match(host.textContent, /Acme/);
  assert.match(host.textContent, /75 %/);
  assert.match(host.textContent, /14 o/);
  assert.doesNotMatch(host.textContent, /sk_live/);
});

test('the ecosystem tab launches the agents, shows the mother database and MCP candidates', async (t) => {
  const original = globalThis.fetch;
  const postgres = {
    ...salesforce,
    id: 'postgres',
    label: 'PostgreSQL',
    category: 'database',
    categoryLabel: 'Bases de données',
    configured: true,
    complete: true,
  };
  globalThis.fetch = async (url) => {
    const target = String(url);
    if (target.endsWith('/api/admin/connections'))
      return json({
        connections: [stripe, postgres],
        vault: { keyConfigured: true, keySource: 'file' },
      });
    if (target.endsWith('/api/businesses/platform'))
      return json({
        running: true,
        store: '/tmp/business.sqlite',
        book: { total: 42, located: 40 },
        queue: [],
        sourceWatch: { candidates: 12 },
        sourceCensus: { checked: 6, reachable: 4 },
        acquisition: { countries: 218 },
        integration: {
          teams: 218,
          countries: 217,
          candidates: 42,
          queued: 30,
          reviewing: 9,
          needsConnector: 3,
          topTeams: [
            {
              country: 'FR',
              name: 'France',
              focus: 'data-integration',
              roles: ['veille-sources', 'revue-licence'],
              candidates: 12,
            },
          ],
        },
        sources: {
          counts: { total: 284, actionable: 55, enterpriseOperational: 55 },
        },
      });
    if (target.endsWith('/api/macro/world/status'))
      return json({ countries: 217, running: true });
    if (target.endsWith('/api/intel/sources'))
      return json({ source: { label: 'Douane' } });
    if (target.includes('/api/businesses/sources/mcp'))
      return json({
        status: {
          servers: 2,
          databases: 1,
          remotes: 2,
          packages: 0,
          runs: 1,
        },
        servers: [
          {
            id: 'io.example/companies',
            title: 'Companies MCP',
            tags: ['france', 'companies'],
            kind: 'remote',
            url: 'https://example.test/mcp',
          },
        ],
      });
    return json({});
  };
  t.after(() => {
    globalThis.fetch = original;
  });

  const host = mount(t);
  await new Promise((resolve) => setTimeout(resolve, 0));
  await nextTick();
  host.querySelector('#admin-connections-chip').click();
  await nextTick();
  host.querySelector('[data-admin-tab="ecosystem"]').click();
  await new Promise((resolve) => setTimeout(resolve, 20));
  await nextTick();

  assert.match(host.textContent, /ÉCOSYSTÈME/);
  assert.match(host.textContent, /Le livre des agents/);
  assert.match(host.textContent, /Connecteurs de données/);
  assert.match(host.textContent, /PostgreSQL/);
  assert.match(host.textContent, /Découverte mondiale/);
  assert.match(host.textContent, /Companies MCP/);
  assert.match(host.textContent, /ÉQUIPES PAYS/);
  assert.match(host.textContent, /Intégration des données/);
  assert.match(host.textContent, /France · FR/);
  assert.match(host.textContent, /SCANNER 3 PAGES/);
  assert.doesNotMatch(host.textContent, /SCANNER FRANCE/);
  assert.match(host.textContent, /AJOUTER UNE API/);
  assert.match(host.textContent, /LANCER L’ÉCOSYSTÈME/);
  assert.doesNotMatch(host.textContent, /sk_live/);

  host.querySelector('[data-admin-manual-source]').click();
  await nextTick();
  const label = host.querySelector('[data-manual-source="label"]');
  const location = host.querySelector('[data-manual-source="location"]');
  label.value = 'Douane';
  label.dispatchEvent(new Event('input'));
  location.value = 'https://douane.example/api';
  location.dispatchEvent(new Event('input'));
  await nextTick();
  host.querySelector('.admin-eco-manual-form').dispatchEvent(new Event('submit'));
  await new Promise((resolve) => setTimeout(resolve, 20));
  await nextTick();
  assert.match(host.textContent, /Source « Douane » ajoutée/);
});

test('saving posts only typed values, then clears them from the form', async (t) => {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    if (options.method === 'POST')
      return json({
        connection: {
          ...stripe,
          configured: true,
          complete: true,
          missing: [],
          fields: stripe.fields.map((field) => ({
            ...field,
            configured: true,
          })),
        },
      });
    return json({
      connections: [stripe, salesforce],
      vault: { keyConfigured: true, keySource: 'file' },
    });
  };
  t.after(() => {
    globalThis.fetch = original;
  });

  const host = mount(t);
  await new Promise((resolve) => setTimeout(resolve, 0));
  await nextTick();
  host.querySelector('#admin-connections-chip').click();
  await nextTick();
  const input = host.querySelector('[name="admin-stripe-STRIPE_SECRET_KEY"]');
  assert.ok(input);
  input.value = 'sk_test_from_the_form';
  input.dispatchEvent(new Event('input'));
  await nextTick();
  host.querySelector('form').dispatchEvent(new Event('submit'));
  await new Promise((resolve) => setTimeout(resolve, 20));
  await nextTick();

  const posted = calls.find((call) => call.options.method === 'POST');
  assert.ok(posted);
  assert.match(posted.url, /\/api\/admin\/connections\/stripe$/);
  assert.match(posted.options.body, /sk_test_from_the_form/);
  assert.equal(input.value, '');
  assert.match(host.textContent, /Valeurs chiffrées et enregistrées/);
});
