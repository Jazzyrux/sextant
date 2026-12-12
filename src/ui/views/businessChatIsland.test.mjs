// La barre de chat est une île React montée dans `BusinessChatView`. Ce test
// garde la frontière : une seule barre dans la page, elle appartient à l'île,
// les consoles aussi, et l'île part avec la vue.
import '../../testSupport/registerDom.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp, nextTick } from 'vue';
import { createPinia } from 'pinia';
import BusinessChatView from './BusinessChatView.vue';

const json = (body) => ({ ok: true, status: 200, json: async () => body });

function mount(t) {
  document.body.replaceChildren();
  const host = document.body.appendChild(document.createElement('div'));
  const app = createApp(BusinessChatView).use(createPinia());
  app.mount(host);
  t.after(() => app.unmount());
  return host;
}

function stubFetch() {
  const original = globalThis.fetch;
  globalThis.fetch = async () => json({});
  return () => {
    globalThis.fetch = original;
  };
}

test('one chat bar, drawn by the React island of the view', (t) => {
  const host = mount(t);
  assert.equal(
    document.querySelectorAll('#business-chat').length,
    1,
    'exactly one chat bar',
  );
  const ancre = document.querySelector('#coquille-chat');
  assert.ok(ancre, 'the island anchor exists');
  assert.equal(
    ancre.querySelector('#business-chat').parentElement,
    ancre,
    'the bar belongs to the island',
  );
  assert.equal(host.querySelector('#business-chat').parentElement.id, 'coquille-chat');
  assert.ok(ancre.querySelector('.bc-bar'));
  assert.ok(ancre.querySelector('.bc-input'));
  assert.ok(ancre.querySelector('.bc-send'));
  assert.equal(ancre.querySelectorAll('.ui-bar__action').length, 3);
});

test('the consoles are React too, and open inside the same island', async (t) => {
  const restore = stubFetch();
  t.after(restore);
  const host = mount(t);
  await nextTick();
  host.querySelector('.bc-ext').click();
  await new Promise((resolve) => setTimeout(resolve, 20));
  const ancre = document.querySelector('#coquille-chat');
  assert.ok(ancre.querySelector('.pp-root'), 'the platform console is React');
  assert.equal(document.querySelectorAll('.bc-panel').length, 1);
  host.querySelector('.bc-intel').click();
  await new Promise((resolve) => setTimeout(resolve, 20));
  const panel = ancre.querySelector('.pi-root');
  assert.ok(panel, 'the intelligence console is React');
  assert.match(panel.textContent, /Study/);
  assert.equal(ancre.querySelector('.pp-root'), null);
  // The bar probes the host once before it reads anything: let that chain
  // settle before the teardown checks for pending work.
  await new Promise((resolve) => setTimeout(resolve, 60));
});

test('the island goes away with the view', async (t) => {
  document.body.replaceChildren();
  const host = document.body.appendChild(document.createElement('div'));
  const app = createApp(BusinessChatView).use(createPinia());
  app.mount(host);
  assert.ok(document.querySelector('#business-chat'));
  app.unmount();
  await nextTick();
  assert.equal(document.querySelector('#business-chat'), null);
  assert.equal(document.querySelector('#coquille-chat'), null);
});
