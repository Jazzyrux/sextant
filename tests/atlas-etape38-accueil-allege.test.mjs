import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const boot = await readFile(new URL('../public/atlas/boot-deferred.js', import.meta.url), 'utf8');
const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const taxis = await readFile(new URL('../public/atlas/taxis-live.js', import.meta.url), 'utf8');
const liveLayers = await readFile(new URL('../public/atlas/live-layers.js', import.meta.url), 'utf8');
const buildings = await readFile(new URL('../public/atlas/buildings3d.js', import.meta.url), 'utf8');
const app = await readFile(new URL('../public/atlas/app.js', import.meta.url), 'utf8');

const wait = (ms = 25) => new Promise((resolve) => setTimeout(resolve, ms));

function runBoot() {
  const loadedScripts = [];
  const loadedStyles = [];
  const listeners = new Map();
  const calls = [];
  const scriptPlaceholders = [
    { getAttribute: (name) => (name === 'src' ? '/atlas/app.js?v=20261217c' : null) },
  ];
  const stylePlaceholders = [
    { getAttribute: (name) => (name === 'href' ? '/atlas/studio.css?v=20261216r' : null) },
    { getAttribute: (name) => (name === 'href' ? '/atlas/ai-workspace.css?v=20261224j' : null) },
  ];
  const document = {
    readyState: 'complete',
    head: {
      append(element) {
        if (element.rel === 'stylesheet') {
          loadedStyles.push(element.href);
          return;
        }
        if (element.src) {
          loadedScripts.push(element.src);
          setTimeout(() => {
            if (element.src.includes('/atlas/ai-workspace.js')) {
              window.ATLAS_AI_WORKSPACE = { open: (pref) => calls.push(['open', pref]) };
            }
            element.onload?.();
          }, 0);
        }
      },
    },
    querySelectorAll(selector) {
      if (selector.includes('atlas-stylesheet')) return stylePlaceholders;
      if (selector.includes('script[type="text/plain"]')) return scriptPlaceholders;
      return [];
    },
    createElement(tag) {
      return { tag, rel: '', href: '', src: '', async: false, onload: null, onerror: null };
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      listeners.set(type, (listeners.get(type) || []).filter((entry) => entry !== fn));
    },
  };
  const window = {
    addEventListener() {},
    removeEventListener() {},
    aiPanel: (pref) => calls.push(['orig', pref]),
    ATLAS_EXPERIENCE: { action: (name, payload) => calls.push(['exp', name, payload]) },
  };
  window.window = window;
  const sandbox = {
    window,
    document,
    console,
    setTimeout,
    clearTimeout,
    requestAnimationFrame: (fn) => setTimeout(fn, 0),
    requestIdleCallback: (fn) => setTimeout(fn, 0),
    cancelIdleCallback: clearTimeout,
  };
  vm.runInNewContext(boot, sandbox, { filename: 'boot-deferred.js' });
  return { window, loadedScripts, loadedStyles, listeners, calls };
}

test('étape 38 : le premier lot ne charge ni IA, ni fiche de lieu, ni modules optionnels', async () => {
  const { loadedScripts, loadedStyles } = runBoot();
  await wait(40);
  assert.ok(loadedScripts.includes('/atlas/app.js?v=20261217c'));
  assert.ok(loadedScripts.includes('/atlas/terrain-dem.js?v=20261218a'));
  assert.ok(loadedScripts.includes('/atlas/hub.js?v=r2'));
  assert.ok(loadedScripts.includes('/atlas/infocards.js?v=20261224j'));
  for (const lazy of ['ai-workspace.js', 'place-sheet.js', 'place-engine.js', 'reconstruction.js', 'model3d.js']) {
    assert.equal(loadedScripts.some((src) => src.includes(lazy)), false, `${lazy} ne part pas au premier écran`);
  }
  assert.ok(loadedStyles.includes('/atlas/studio.css?v=20261216r'));
  assert.equal(loadedStyles.includes('/atlas/ai-workspace.css?v=20261224j'), false);
});

test('étape 38 : l’IA se charge à son ouverture, puis s’ouvre normalement', async () => {
  const { window, loadedScripts, loadedStyles, calls } = runBoot();
  await wait(40);
  await window.ATLAS_EXPERIENCE.action('ai', 'chat');
  await wait(40);
  assert.ok(loadedScripts.includes('/atlas/ai-workspace.js?v=20261223b'));
  assert.ok(loadedStyles.includes('/atlas/ai-workspace.css?v=20261224j'));
  assert.deepEqual(calls.find((entry) => entry[0] === 'exp'), ['exp', 'ai', 'chat']);
  await window.aiPanel('chat');
  await wait(10);
  assert.deepEqual(calls.find((entry) => entry[0] === 'open'), ['open', 'chat']);
});

test('étape 38 : fiche de lieu et modules optionnels partent à la demande ou à la première interaction', async () => {
  const { window, loadedScripts, listeners } = runBoot();
  await wait(40);
  await window.ATLAS_LOAD_PLACE();
  assert.ok(loadedScripts.includes('/atlas/place-engine.js?v=20261216i'));
  assert.ok(loadedScripts.includes('/atlas/place-sheet.js?v=20261224j'));
  assert.equal(loadedScripts.some((src) => src.includes('reconstruction.js')), false);
  const trigger = listeners.get('pointerdown')?.[0];
  assert.equal(typeof trigger, 'function');
  trigger();
  await wait(40);
  assert.ok(loadedScripts.includes('/atlas/reconstruction.js?v=2'));
  assert.ok(loadedScripts.includes('/atlas/model3d.js?v=20261215b'));
  assert.equal(listeners.get('pointerdown').length, 0);
});

test('étape 38 : taxis, état PLU et sources bâtiments ne partent plus au boot', () => {
  assert.doesNotMatch(taxis, /function boot\(\) \{\s*mountList\(\);\s*load\(\)/);
  assert.match(taxis, /edge\.addEventListener\('click', warm/);
  assert.doesNotMatch(liveLayers, /await loadPluReadState\(\)/);
  assert.match(liveLayers, /ensurePluReadState\(\)/);
  assert.doesNotMatch(buildings, /function boot\(\) \{[\s\S]*?loadDepartments\(\);/);
  assert.match(buildings, /ensureSources\(\)/);
  assert.match(app, /ATLAS_LOAD_PLACE/);
});

test('étape 38 : le HTML précharge la police, versions à jour', () => {
  assert.ok(html.includes('rel="preload" href="/atlas/assets/fonts/SpaceGrotesk_400Regular.ttf"'));
  assert.equal(html.includes('rel="preload" href="/atlas/assets/globe-texture.jpg"'), false);
  assert.ok(html.includes('/atlas/boot-deferred.js?v=20261224j'));
  assert.ok(html.includes('/atlas/app.js?v=20261217c'));
  assert.ok(html.includes('/atlas/live-layers.js?v=20261224j'));
  assert.ok(html.includes('/atlas/taxis-live.js?v=20261217b'));
  assert.ok(boot.includes('/atlas/buildings3d.js?v=20261224j'));
});
