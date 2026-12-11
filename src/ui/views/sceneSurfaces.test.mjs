// Les surfaces de scène sont sorties de `SceneChromeView` pour que la coquille
// puisse changer sans emporter le globe. Ce test garde la sortie : les neuf
// téléportations sont nommées, une seule fois, dans l'ordre d'origine, et le
// conteneur du globe reste dans la coquille.
//
// Il casse si une surface est oubliée, dupliquée, déplacée dans la coquille, ou
// si `SceneSurfaces` se met à posséder le conteneur du globe.
import '../../testSupport/registerDom.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createApp, nextTick } from 'vue';
import { createPinia } from 'pinia';
import SceneSurfaces from './SceneSurfaces.vue';

/** Les neuf surfaces, dans l'ordre où la scène les empile. */
const SURFACES = [
  'ImagerySplitView',
  'DataPacks',
  'CelestialRing',
  'SceneInteractions',
  'WindInspectionMarker',
  'MissionReplayOverlay',
  'ScreenAnnotations',
  'AwarenessDirection',
  'WorldTimeline',
];

const read = (name) =>
  readFileSync(new URL(`./${name}`, import.meta.url), 'utf8');

/** Le template d'un composant, sans son script ni son style. */
function templateOf(source) {
  const start = source.indexOf('<template>');
  const end = source.lastIndexOf('</template>');
  assert.ok(start >= 0 && end > start, 'the component has a template');
  return source.slice(start, end);
}

test('SceneSurfaces renders the nine surfaces once each, in the original order', () => {
  const template = templateOf(read('SceneSurfaces.vue'));
  const positions = SURFACES.map((name) => {
    const tag = `<${name}`;
    const first = template.indexOf(tag);
    assert.ok(first >= 0, `${name} is rendered`);
    assert.equal(
      template.indexOf(tag, first + 1),
      -1,
      `${name} is rendered once`,
    );
    return first;
  });
  assert.deepEqual(
    positions,
    [...positions].sort((a, b) => a - b),
    'the surfaces keep the order the scene stacked them in',
  );
});

test('SceneChromeView renders SceneSurfaces and none of the nine itself', () => {
  const source = read('SceneChromeView.vue');
  const template = templateOf(source);
  assert.match(template, /<SceneSurfaces\s*\/>/, 'the shell renders the surfaces');
  for (const name of SURFACES) {
    assert.equal(
      template.includes(`<${name}`),
      false,
      `${name} is not rendered by the shell any more`,
    );
  }
});

test('the globe container and its overlay canvases stay in the shell', () => {
  const shell = templateOf(read('SceneChromeView.vue'));
  for (const id of ['cesiumContainer', 'world-overlay-root', 'world-overlay-canvas'])
    assert.match(shell, new RegExp(`id="${id}"`), `#${id} stays in the shell`);
  const surfaces = templateOf(read('SceneSurfaces.vue'));
  for (const id of ['cesiumContainer', 'world-overlay-root', 'world-overlay-canvas'])
    assert.equal(
      surfaces.includes(id),
      false,
      `SceneSurfaces does not own #${id}`,
    );
});

test('mounting the surfaces adds nothing to the page and unmounts clean', async () => {
  document.body.replaceChildren();
  const host = document.body.appendChild(document.createElement('div'));
  const app = createApp(SceneSurfaces).use(createPinia());
  app.mount(host);
  await nextTick();
  // Every surface is a teleport whose owner has published nothing yet: the
  // component draws no element of its own.
  assert.equal(host.children.length, 0, 'the surfaces draw no wrapper');
  assert.equal(document.getElementById('cesiumContainer'), null);
  assert.equal(document.querySelectorAll('[id]').length, 0, 'no surface id');
  app.unmount();
  await nextTick();
  assert.equal(document.querySelectorAll('[id]').length, 0);
});
