// src/ui/radioPanelActions.test.mjs — the Radio panel's controls call
// RadioControls through the radio store, and a refused station tag puts the
// select back on the tag the directory keeps.
import '../testSupport/registerDom.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp, nextTick } from 'vue';
import { createPinia } from 'pinia';
import { useRadioStore } from './stores/radio.js';
import RadioPanel from './views/panels/RadioPanel.vue';
import { renderRadioState } from './radioPresentation.js';

const $ = (id) => document.getElementById(id);
const setInputValue = (input, value) => {
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
};

const STATIONS = [
  { id: 's1', name: 'KJAZ', state: 'Texas', countryCode: 'US', codec: 'MP3' },
];

function mount(t, { filter = (tag) => tag, present = true } = {}) {
  document.body.replaceChildren();
  const pinia = createPinia();
  const calls = [];
  const store = useRadioStore(pinia);
  store.connect(
    new Proxy(
      {},
      {
        get:
          (_, name) =>
          (...args) => {
            calls.push([name, ...args]);
            return name === 'setRadioFilter' ? filter(...args) : undefined;
          },
      },
    ),
  );
  const host = document.body.appendChild(document.createElement('div'));
  const app = createApp(RadioPanel).use(pinia);
  app.mount(host);
  t.after(() => app.unmount());
  if (present) {
    renderRadioState.call(
      {
        store,
        _radioPanel: $('radio-panel'),
        _radioVolume: $('radio-volume'),
        radio: { getTunerStations: () => STATIONS },
        actions: {
          getLifecycle: () => null,
          preservePanelStateDuringClear: () => true,
          setPanelCollapsed() {},
          scheduleLayout() {},
        },
      },
      {
        enabled: true,
        categories: [
          { id: 'all', label: 'All', count: 3, color: '' },
          { id: 'jazz', label: 'Jazz', count: 1, color: '#ffb547' },
        ],
        filter: 'all',
        filteredCount: 3,
        stationCount: 3,
        volume: 0.8,
        audioState: 'playing',
        selected: {
          name: 'KJAZ',
          state: 'Texas',
          countryCode: 'US',
          codec: 'MP3',
          bitrate: 128,
          tags: ['jazz'],
          homepage: 'https://example.org/',
        },
        selectedIndex: 0,
      },
    );
  }
  return { calls, present: () => nextTick() };
}
const pickTag = (tag) => {
  const select = $('radio-filter');
  select.disabled = false;
  const option = document.createElement('option');
  option.value = tag;
  select.append(option);
  select.value = tag;
  select.dispatchEvent(new Event('change', { bubbles: true }));
  return select.value;
};

test('the panel’s Enable, transport and volume call RadioControls', async (t) => {
  const { calls, present } = mount(t);
  await present();
  for (const id of [
    'radio-enable-btn',
    'radio-prev-btn',
    'radio-play-btn',
    'radio-next-btn',
    'radio-stop-btn',
  ]) {
    $(id).disabled = false;
    $(id).click();
  }
  $('radio-volume').disabled = false;
  setInputValue($('radio-volume'), '35');
  assert.deepEqual(calls, [
    ['toggleRadio', 'panel'],
    ['cycleRadio', -1],
    ['toggleRadioPlayback'],
    ['cycleRadio', 1],
    ['stopRadio'],
    ['setRadioVolume', 35],
  ]);
});

test('an accepted station tag stays picked', async (t) => {
  const { calls, present } = mount(t);
  await present();
  assert.equal(pickTag('jazz'), 'jazz');
  assert.deepEqual(calls, [['setRadioFilter', 'jazz']]);
});

test('a refused station tag puts the select back on the kept tag', async (t) => {
  const { present } = mount(t, { filter: () => 'all' });
  await present();
  assert.equal(pickTag('jazz'), 'all');
});
