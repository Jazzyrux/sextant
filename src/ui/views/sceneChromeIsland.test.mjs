import '../../testSupport/registerDom.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp, nextTick } from 'vue';
import { createPinia } from 'pinia';
import SceneChromeView from './SceneChromeView.vue';

function mount(t) {
  document.body.replaceChildren();
  const host = document.body.appendChild(document.createElement('div'));
  const app = createApp(SceneChromeView).use(createPinia());
  app.mount(host);
  t.after(() => app.unmount());
  return host;
}

test('scene keeps its globe and a single accessible overlay', (t) => {
  const host = mount(t);
  assert.equal(document.querySelectorAll('#cesiumContainer').length, 1);
  assert.equal(document.querySelector('#cesiumContainer').parentElement, host);
  assert.equal(document.querySelectorAll('#world-overlay-canvas').length, 1);
  assert.equal(host.querySelector('#world-overlay-root').getAttribute('aria-hidden'), 'true');
  const actions = host.querySelector('#world-overlay-actions[role="region"]');
  assert.ok(actions.getAttribute('aria-label'));
  assert.ok(actions.querySelector('#world-overlay-status[role="status"][aria-live="polite"]'));
});

test('scene links to the ATLAS globe without mounting a second shell', (t) => {
  const host = mount(t);
  const link = host.querySelector('a[href="/"]');
  assert.equal(link.textContent.trim(), 'Ouvrir le globe ATLAS');
  assert.equal(host.querySelector('#coquille-react'), null);
});

test('unmount releases the globe, the accessible region and the link', async () => {
  const host = document.createElement('div');
  const app = createApp(SceneChromeView).use(createPinia());
  app.mount(host);
  assert.ok(host.querySelector('#cesiumContainer'));
  app.unmount();
  await nextTick();
  assert.equal(host.querySelector('#cesiumContainer, #world-overlay-actions, a'), null);
});
