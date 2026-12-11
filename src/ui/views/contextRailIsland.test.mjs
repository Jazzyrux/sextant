// Le rail droit est une île React montée dans `ContextView`. Ce test garde la
// frontière : un seul rail dans la page, il appartient à l'île, et l'île part
// avec la vue.
import '../../testSupport/registerDom.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp, nextTick } from 'vue';
import { createPinia } from 'pinia';
import ContextView from './ContextView.vue';

function mount(t) {
  document.body.replaceChildren();
  const host = document.body.appendChild(document.createElement('div'));
  const app = createApp(ContextView).use(createPinia());
  app.mount(host);
  t.after(() => app.unmount());
  return host;
}

test('one right rail, drawn by the React island of the view', (t) => {
  const host = mount(t);
  assert.equal(
    document.querySelectorAll('#right-context-rail').length,
    1,
    'exactly one rail',
  );
  const ancre = document.querySelector('#coquille-contexte');
  assert.ok(ancre, 'the island anchor exists');
  assert.equal(
    ancre.querySelector('#right-context-rail').parentElement,
    ancre,
    'the rail belongs to the island',
  );
  assert.equal(
    host.querySelector('#right-context-rail').parentElement.id,
    'coquille-contexte',
  );
  // The four panel slots, the Context panel and the scene runtime chip.
  assert.ok(ancre.querySelector('#weather-panel'));
  assert.ok(ancre.querySelector('#news-panel'));
  assert.ok(ancre.querySelector('#recent-imagery-panel'));
  assert.ok(ancre.querySelector('#global-context-panel'));
  assert.ok(ancre.querySelector('#scene-runtime'));
});

test('the Context switch and the Radio panel come from the same island', (t) => {
  const ancre = mount(t).querySelector('#coquille-contexte');
  assert.ok(ancre.querySelector('#global-context-flights-btn'));
  assert.ok(ancre.querySelector('#global-context-missions-btn'));
  assert.ok(ancre.querySelector('#radio-panel'));
  assert.ok(ancre.querySelector('#military-awareness-panel'));
});

test('the island goes away with the view', async (t) => {
  document.body.replaceChildren();
  const host = document.body.appendChild(document.createElement('div'));
  const app = createApp(ContextView).use(createPinia());
  app.mount(host);
  assert.ok(document.querySelector('#right-context-rail'));
  app.unmount();
  await nextTick();
  assert.equal(document.querySelector('#right-context-rail'), null);
  assert.equal(document.querySelector('#coquille-contexte'), null);
});
