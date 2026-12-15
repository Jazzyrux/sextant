// The active command surface is the native ATLAS tools dialog.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const code = readFileSync(new URL('../../public/atlas/hub.js', import.meta.url), 'utf8');

function fixture() {
  let launch, hub, keydown;
  const events = [];
  const title = {}, summary = {}, intersection = { scrollIntoView: () => events.push('scroll') };
  const assistant = {
    before(button) { launch = button; },
    click() { events.push('assistant'); },
  };
  const results = { classList: { remove: (name) => events.push('remove-' + name) } };
  const document = {
    body: { append(node) { hub = node; } },
    createElement(tag) {
      return {
        tag,
        setAttribute(key, value) { this[key] = value; },
        querySelector(selector) { return { h2: title, p: summary }[selector]; },
        showModal() { this.open = true; events.push('open'); },
        close() { this.open = false; events.push('close'); },
        addEventListener(name, fn) { this[name] = fn; },
      };
    },
    addEventListener(name, fn) { assert.equal(name, 'keydown'); keydown = fn; },
    querySelector(selector) {
      if (selector === 'dialog[open]') return hub.open ? hub : null;
      if (selector === '#atlasNav button:nth-child(4)') return { click: () => events.push('sources') };
      if (selector === '#atlasDirectory .intersection') return intersection;
      throw Error(selector);
    },
  };
  const context = {
    document, selected: null, pins: [], lat: -37.8, lon: 144.9,
    $: (id) => ({ searchAI: assistant, results })[id],
    openImport: () => events.push('sales'),
    window: { ATLAS_LIVE: { enabledIds: () => ['rain'] } },
  };
  vm.runInNewContext(code, context);
  const click = (atlasTool) => {
    if (atlasTool) assert.ok(hub.innerHTML.includes('data-atlas-tool="' + atlasTool + '"'));
    hub.onclick({ target: { closest: () => ({ dataset: { atlasTool } }) } });
  };
  return { launch, hub, keydown, click, context, title, summary, intersection, assistant, events };
}

test('the single visible launcher identifies the modal and hides the old assistant shortcut', () => {
  const { launch, hub, assistant } = fixture();
  assert.equal(launch.tag, 'button');
  assert.equal(launch['aria-controls'], hub.id);
  assert.equal(launch['aria-haspopup'], hub.tag);
  assert.equal(assistant.hidden, true);
  launch.onclick();
  assert.ok(hub.innerHTML.includes('id="' + hub['aria-labelledby'] + '"'));
  const ids = [...hub.innerHTML.matchAll(/data-atlas-tool="([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(ids).size, ids.length);
});

test('opening clears search results and presents the map center, live layers and pins', () => {
  const { launch, title, summary, events } = fixture();
  launch.onclick();
  assert.deepEqual(events, ['remove-open', 'open']);
  assert.equal(title.textContent, 'Centre de la carte');
  assert.match(summary.textContent, /-37\.800°, 144\.900°.*1 relevé actif.*0 épingles/);
});

test('reopening refreshes the selection as plain text and the pin count', () => {
  const { launch, hub, click, context, title, summary } = fixture();
  launch.onclick();
  click();
  context.selected = { name: '<em>Paris</em>', lat: 48.856, lon: 2.352 };
  context.pins.push({});
  launch.onclick();
  assert.equal(title.textContent, context.selected.name);
  assert.ok(!hub.innerHTML.includes(context.selected.name));
  assert.match(summary.textContent, /48\.856°.*1 épingle$/);
});

test('Alt+J respects key repeat and existing dialogs, and modal keys stay inside', () => {
  const { keydown, events, hub } = fixture();
  const key = { code: 'KeyJ', altKey: true, preventDefault: () => events.push('prevent') };
  keydown({ ...key, repeat: true });
  keydown({ ...key, altKey: false });
  keydown(key);
  keydown(key);
  hub.keydown({ stopPropagation: () => events.push('stop') });
  assert.deepEqual(events, ['prevent', 'remove-open', 'open', 'stop']);
});

test('territory comparison reveals the intersection controls after opening Sources', () => {
  const { launch, click, events, intersection } = fixture();
  launch.onclick();
  click('territories');
  assert.deepEqual(events.slice(-3), ['close', 'sources', 'scroll']);
  assert.equal(intersection.open, true);
});

for (const [id, handler] of Object.entries({
  insights: 'atlasInsights', geofiles: 'atlasGeoFiles', explore: 'atlasExplore',
  imagery: 'atlasImagery', twin: 'atlasTwin', scenarios: 'atlasScenarios',
  compute: 'atlasCompute', operations: 'atlasOperations', workqueue: 'atlasWorkQueue',
  orchestrator: 'atlasOrchestrator', collab: 'atlasCollab', market: 'atlasMarket',
  assistant: null, sales: null,
})) {
  test('the dialog closes before handing control to ' + id, () => {
    const { context, events, launch, click } = fixture();
    if (handler) context.window[handler] = () => events.push(id);
    launch.onclick();
    click(id);
    assert.deepEqual(events, ['remove-open', 'open', 'close', id]);
  });
}
