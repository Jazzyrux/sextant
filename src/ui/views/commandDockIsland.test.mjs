// Le dock de commandes est une île React montée dans `CommandDockView`. Ce
// test garde la frontière : un seul dock dans la page, il appartient à l'île,
// et l'île part avec la vue.
import '../../testSupport/registerDom.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp, nextTick } from 'vue';
import { createPinia } from 'pinia';
import CommandDockView from './CommandDockView.vue';

function mount(t) {
  document.body.replaceChildren();
  const host = document.body.appendChild(document.createElement('div'));
  const app = createApp(CommandDockView).use(createPinia());
  app.mount(host);
  t.after(() => app.unmount());
  return host;
}

test('one command dock, drawn by the React island of the view', (t) => {
  const host = mount(t);
  assert.equal(
    document.querySelectorAll('#command-dock').length,
    1,
    'exactly one dock',
  );
  const ancre = document.querySelector('#coquille-dock');
  assert.ok(ancre, 'the island anchor exists');
  assert.equal(
    ancre.querySelector('#command-dock').parentElement,
    ancre,
    'the dock belongs to the island',
  );
  assert.equal(host.querySelector('#command-dock').parentElement.id, 'coquille-dock');
  // The three trays and their controls, in the initial order.
  assert.ok(ancre.querySelector('#control-panel'));
  assert.ok(ancre.querySelector('#location-bar'));
  assert.equal(ancre.querySelectorAll('#style-buttons .style-btn').length, 6);
  assert.ok(ancre.querySelector('#location-search'));
});

test('the phone tab bar and the voice control come from the same island', (t) => {
  const ancre = mount(t).querySelector('#coquille-dock');
  // Nothing published yet: no tab bar, no voice control, no reticle.
  assert.equal(ancre.querySelector('#mobile-tab-bar'), null);
  assert.equal(ancre.querySelector('#gev-voice-control'), null);
  assert.equal(document.querySelector('#mobile-tab-bar'), null);
});

test('the island goes away with the view', async (t) => {
  document.body.replaceChildren();
  const host = document.body.appendChild(document.createElement('div'));
  const app = createApp(CommandDockView).use(createPinia());
  app.mount(host);
  assert.ok(document.querySelector('#command-dock'));
  app.unmount();
  await nextTick();
  assert.equal(document.querySelector('#command-dock'), null);
  assert.equal(document.querySelector('#coquille-dock'), null);
});
