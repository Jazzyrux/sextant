// La coquille de scène est une île React montée dans `SceneChromeView`. Ce
// test garde la frontière : un seul conteneur Cesium, dans la vue, jamais dans
// l'île ; la coquille est bien rendue par l'île ; et l'île part avec la vue.
import '../../testSupport/registerDom.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp, nextTick } from 'vue';
import { createPinia } from 'pinia';
import SceneChromeView from './SceneChromeView.vue';

const CHROME = [
  'title-bar',
  'style-indicator',
  'top-center-actions',
  'global-loading-status',
  'traffic-sync-chip',
  'cctv-sync-chip',
  'toast',
  'safe-frame-overlay',
];

function mount(t) {
  document.body.replaceChildren();
  const host = document.body.appendChild(document.createElement('div'));
  const app = createApp(SceneChromeView).use(createPinia());
  app.mount(host);
  t.after(() => app.unmount());
  return host;
}

test('one Cesium container, in the view, never in the React island', (t) => {
  const host = mount(t);
  const containers = document.querySelectorAll('#cesiumContainer');
  assert.equal(containers.length, 1, 'exactly one globe container');
  assert.equal(containers[0].parentElement, host, 'it keeps its parent');
  assert.equal(
    document.querySelector('#coquille-react #cesiumContainer'),
    null,
    'the island does not own the globe',
  );
  assert.equal(document.querySelectorAll('#world-overlay-canvas').length, 1);
  assert.equal(
    document.querySelector('#coquille-react #world-overlay-canvas'),
    null,
  );
});

test('the island renders the chrome with its public ids', (t) => {
  mount(t);
  const ancre = document.querySelector('#coquille-react');
  assert.ok(ancre, 'the anchor exists');
  for (const id of CHROME)
    assert.ok(ancre.querySelector(`#${id}`), `#${id} is drawn by the island`);
  for (const id of CHROME)
    assert.equal(
      document.querySelectorAll(`#${id}`).length,
      1,
      `#${id} exists once`,
    );
  assert.equal(
    document.querySelector('#active-style-name').textContent,
    'NORMAL',
  );
  assert.equal(
    document.querySelector('#global-loading-label').textContent,
    'LOADING LIVE DATA',
  );
  assert.equal(
    document.querySelectorAll('#top-center-actions button').length,
    5,
  );
});

test('the island goes away with the view', async (t) => {
  document.body.replaceChildren();
  const host = document.body.appendChild(document.createElement('div'));
  const app = createApp(SceneChromeView).use(createPinia());
  app.mount(host);
  assert.ok(document.querySelector('#title-bar'));
  app.unmount();
  await nextTick();
  assert.equal(document.querySelector('#title-bar'), null);
  assert.equal(document.querySelector('#cesiumContainer'), null);
  assert.equal(document.querySelector('#coquille-react'), null);
});
