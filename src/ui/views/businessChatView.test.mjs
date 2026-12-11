// The business chat bar is mounted like the other views: it starts as one line
// over the globe, and a sent message docks it and renders the answer the server
// returned. `fetch` is stubbed, so this pins the component, not the network.
import '../../testSupport/registerDom.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp, h, nextTick } from 'vue';
import { createPinia } from 'pinia';
import BusinessChatView from './BusinessChatView.vue';
import { setLocale } from '../../i18n/index.js';

const STATUS = {
  running: true,
  book: { total: 12, pending: 3, enriched: 4, blocked: 0, located: 12 },
  agents: { harvest: { cycles: 2 }, enrich: { cycles: 5 } },
  searchProvider: null,
};

function mount(t) {
  document.body.replaceChildren();
  const host = document.body.appendChild(document.createElement('div'));
  const app = createApp({ render: () => h(BusinessChatView) }).use(createPinia());
  app.mount(host);
  t.after(() => app.unmount());
  return host;
}

function stubFetch(handler) {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), options });
    return handler(String(url), options);
  };
  return {
    calls,
    restore() {
      globalThis.fetch = original;
    },
  };
}

const json = (body) => ({ ok: true, status: 200, json: async () => body });

test('the bar renders over the globe before any conversation', async (t) => {
  t.after(() => setLocale('en'));
  const stub = stubFetch((url) => json(url.endsWith('/status') ? STATUS : {}));
  t.after(() => stub.restore());
  const host = mount(t);
  await nextTick();
  const root = host.querySelector('#business-chat');
  assert.ok(root);
  assert.equal(root.classList.contains('business-chat--open'), false);
  assert.match(
    host.querySelector('.bc-input').getAttribute('placeholder'),
    /market|targets/,
  );
});

test('the extensions toggle opens the platform console in the same dock', async (t) => {
  const catalog = {
    kinds: [
      { id: 'layer', label: 'Calques', count: 1 },
      { id: 'connector', label: 'Connecteurs', count: 1 },
    ],
    entries: [
      {
        id: 'layer.business-intel',
        kind: 'layer',
        label: 'Business Intelligence',
        requires: [],
        status: 'available',
        description: 'Entreprises collectées',
      },
      {
        id: 'connector.gleif',
        kind: 'connector',
        label: 'GLEIF · LEI',
        requires: [],
        status: 'available',
        description: 'Entités légales',
      },
    ],
    plugins: { loaded: [{ id: 'franchise-network' }], errors: [] },
  };
  const requests = {
    requests: [
      { id: 'r1', kind: 'connector', title: 'Registre italien', status: 'triaged', votes: 3 },
    ],
    stats: [],
    kinds: ['connector'],
    statuses: ['new', 'triaged'],
  };
  const stub = stubFetch((url) => {
    if (url.endsWith('/api/platform/catalog')) return json(catalog);
    if (url.includes('/api/platform/requests')) return json(requests);
    if (url.endsWith('/api/platform/connectors')) return json({ connectors: [] });
    if (url.endsWith('/status')) return json(STATUS);
    return json({});
  });
  t.after(() => stub.restore());
  const host = mount(t);
  await nextTick();
  host.querySelector('.bc-ext').click();
  // The console fills when its catalog answers; wait for the answer, not for a
  // fixed delay, so a loaded machine cannot read the panel half-drawn.
  const until = Date.now() + 2000;
  while (Date.now() < until && !/GLEIF/.test(host.textContent))
    await new Promise((resolve) => setTimeout(resolve, 10));
  await nextTick();

  assert.ok(host.querySelector('.pp-root'));
  assert.equal(host.querySelector('#business-chat').classList.contains('business-chat--open'), true);
  assert.match(host.textContent, /GLEIF/);
  assert.match(host.textContent, /Registre italien/);
  assert.match(host.textContent, /▲ 3/);
});

test('the intelligence toggle opens the study console with its tabs', async (t) => {
  const stub = stubFetch((url) => {
    if (url.endsWith('/api/intel/graphs?limit=8')) return json({ graphs: [] });
    if (url.endsWith('/api/intel/sources')) return json({ sources: [], summary: [] });
    if (url.endsWith('/api/businesses/registries'))
      return json({ legend: [{ id: 'food', label: 'Alimentation & gastronomie' }], sectors: ['food'] });
    if (url.endsWith('/status')) return json(STATUS);
    return json({});
  });
  t.after(() => stub.restore());
  const host = mount(t);
  await nextTick();
  host.querySelector('.bc-intel').click();
  await new Promise((resolve) => setTimeout(resolve, 20));
  await nextTick();

  const panel = host.querySelector('.pi-root');
  assert.ok(panel);
  assert.equal(host.querySelector('#business-chat').classList.contains('business-chat--open'), true);
  assert.match(panel.textContent, /Study/);
  assert.match(panel.textContent, /Territory/);
  assert.match(panel.textContent, /Sources/);
  assert.match(panel.textContent, /Build the context/);
});

test('a sent message docks the bar and shows the returned companies', async (t) => {
  const answer = {
    intent: 'find',
    answer: '2 entreprises « Alimentation & gastronomie » autour de Paris.',
    companies: [
      {
        id: 'x',
        name: 'Chocolaterie Test',
        sector: 'food',
        sectorLabel: 'Alimentation & gastronomie',
        city: 'Paris',
        country: 'FR',
        employees: 12,
        revenue: 1_800_000,
        revenueBasis: 'estimated',
        completeness: 62,
        phone: null,
        email: null,
        website: null,
        demo: false,
        distanceKm: 3,
        score: 74,
        reasons: ['hôtels et restaurants'],
      },
    ],
    view: { lat: 48.85, lon: 2.35, height: 5000 },
    stats: null,
  };
  const stub = stubFetch((url) => {
    if (url.endsWith('/api/businesses/chat')) return json(answer);
    if (url.endsWith('/status')) return json(STATUS);
    return json({});
  });
  t.after(() => stub.restore());
  const host = mount(t);
  await nextTick();
  const input = host.querySelector('.bc-input');
  input.value = 'je cherche les chocolatiers de ma ville';
  input.dispatchEvent(new Event('input'));
  await nextTick();
  host.querySelector('form').dispatchEvent(new Event('submit'));
  await new Promise((resolve) => setTimeout(resolve, 20));
  await nextTick();

  const root = host.querySelector('#business-chat');
  assert.equal(root.classList.contains('business-chat--open'), true);
  assert.match(host.textContent, /Chocolaterie Test/);
  assert.match(host.textContent, /74\/100/);
  const posted = stub.calls.find((call) => call.url.endsWith('/api/businesses/chat'));
  assert.ok(posted);
  assert.match(posted.options.body, /chocolatiers/);
});
