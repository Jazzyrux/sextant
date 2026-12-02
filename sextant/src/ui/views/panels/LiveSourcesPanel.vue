<script setup>
/**
 * Catalogue browser for every live source.
 *
 * The list is windowed: only the rows in view exist in the DOM, so opening the
 * panel at thirteen thousand entries stays instant. Search runs over the whole
 * registry in memory (not over the rendered slice), the detail card shows the
 * live measurements of an openSenseMap box and the catalogue metadata of every
 * other feed, and one action turns every live layer on (or off) at once.
 */
import { computed, ref } from 'vue';
import RailPanel from '../../rail/RailPanel.vue';
import {
  LIVE_LAYER_COUNT,
  LIVE_SOURCE_COUNT,
  searchLiveSources,
} from '../../../live/registry.mjs';
import { LIVE_LAYER_IDS } from '../../../layers/liveSources/index.js';
import { fetchOsem } from '../../../live/adapters.mjs';

// The explorer must count every generated sensor, not a round cap.
const QUERY_LIMIT = LIVE_SOURCE_COUNT;
const ROW_HEIGHT = 34;
const VISIBLE_ROWS = 24;
const OVERSCAN = 6;

const query = ref('');
const scrollTop = ref(0);
const results = computed(() =>
  searchLiveSources(query.value, { limit: QUERY_LIMIT }),
);
const start = computed(() =>
  Math.max(0, Math.floor(scrollTop.value / ROW_HEIGHT) - OVERSCAN),
);
const rows = computed(() => {
  const from = start.value;
  const to = Math.min(results.value.length, from + VISIBLE_ROWS + OVERSCAN * 2);
  return results.value.slice(from, to).map((entry, index) => ({
    entry,
    top: (from + index) * ROW_HEIGHT,
  }));
});

const selected = ref(null);
const state = ref('idle');
const preview = ref(null);
const failure = ref('');

function onScroll(event) {
  scrollTop.value = event.currentTarget.scrollTop;
}

async function select(entry) {
  selected.value = entry;
  failure.value = '';
  preview.value = null;
  if (entry.protocol !== 'osem') {
    state.value = 'identity';
    return;
  }
  state.value = 'loading';
  try {
    const snapshot = await fetchOsem(entry.url, { fetchImpl: globalThis.fetch });
    const feature = snapshot.features?.[0];
    preview.value = feature
      ? { lat: feature.lat, lon: feature.lon, props: feature.props }
      : null;
    state.value = preview.value ? 'ready' : 'empty';
  } catch (error) {
    failure.value = String(error?.message || error);
    state.value = 'error';
  }
}

/* ------------------------------------------------------- all live layers */

const showAll = ref(false);
const activeLayers = ref(0);
const pending = ref(0);
// An overview with every live layer on polls 42 feeds at once. The first load
// still fills every layer, but the periodic refresh is slowed while the view is
// on; hiding restores each layer's catalogue cadence before the next enable.
const OVERVIEW_REFRESH_MS = 300_000;
const savedCadence = new Map();

const manager = () => globalThis.window?.__godsEyeView?.dataManager ?? null;

function liveLayerIds() {
  const dataManager = manager();
  if (!dataManager?.layers) return [];
  // Stand-alone live ids are not prefixed (`pegelonline`, `tfl-road`), so the
  // catalogue's own list is the only complete answer.
  return LIVE_LAYER_IDS.filter((id) => dataManager.layers.has(id));
}

function countActive() {
  const dataManager = manager();
  if (!dataManager?.layers) return 0;
  return liveLayerIds().filter((id) => dataManager.layers.get(id)?.enabled)
    .length;
}

/**
 * Turn every live layer on (or off) in one action.
 *
 * The world groups poll hundreds of members, so the click never waits for one
 * slow layer: a small pool walks the catalogue, the counter follows what has
 * settled, and a second click supersedes the pending transitions (the manager
 * already serializes an absolute request per layer).
 */
function toggleAll() {
  const dataManager = manager();
  if (!dataManager) return;
  const next = !showAll.value;
  const ids = liveLayerIds();
  showAll.value = next;
  pending.value = ids.length;
  activeLayers.value = countActive();
  let cursor = 0;
  const tick = setInterval(() => {
    activeLayers.value = countActive();
  }, 600);
  const worker = async () => {
    while (cursor < ids.length) {
      const id = ids[cursor];
      cursor += 1;
      const module = dataManager.layers.get(id)?.module;
      try {
        if (next && module) {
          if (!savedCadence.has(id)) savedCadence.set(id, module.refreshInterval);
          module.refreshInterval = OVERVIEW_REFRESH_MS;
        }
        await dataManager.setEnabled(id, next, { origin: 'user' });
      } catch {
        // One unreachable feed must not stop the rest of the sweep.
      } finally {
        if (!next && module && savedCadence.has(id)) {
          module.refreshInterval = savedCadence.get(id);
          savedCadence.delete(id);
        }
        pending.value = Math.max(0, pending.value - 1);
      }
    }
  };
  Promise.all(Array.from({ length: 4 }, worker)).finally(() => {
    clearInterval(tick);
    pending.value = 0;
    activeLayers.value = countActive();
  });
}

const familyOf = (entry) => entry.family || '';
const layerOf = (entry) => entry.group || entry.id;
</script>

<template>
  <RailPanel
    id="live-sources-panel"
    start-collapsed
    class="active"
    title="SOURCES LIVE"
    :hint="`${LIVE_SOURCE_COUNT} sources · ${LIVE_LAYER_COUNT} couches live`"
    scroll
  >
    <div class="live-sources">
      <label class="live-sources-search">
        <input
          v-model="query"
          type="search"
          placeholder="Nom, identifiant, famille ou URL…"
          aria-label="Rechercher une source live"
          data-testid="live-sources-search"
        />
      </label>
      <p class="live-sources-count" data-testid="live-sources-count">
        {{ results.length }} / {{ LIVE_SOURCE_COUNT }}
      </p>
      <button
        type="button"
        class="live-sources-all"
        data-testid="live-sources-show-all"
        @click="toggleAll"
      >
        {{
          showAll ? 'Tout masquer sur le globe' : 'Tout afficher sur le globe'
        }}
        <span v-if="activeLayers">{{ activeLayers }} actives</span>
        <span v-if="pending">{{ pending }} en attente</span>
      </button>
      <div
        class="live-sources-window"
        data-testid="live-sources-list"
        @scroll="onScroll"
      >
        <div
          class="live-sources-space"
          :style="{ height: `${results.length * ROW_HEIGHT}px` }"
        >
          <button
            v-for="row in rows"
            :key="row.entry.id"
            type="button"
            class="live-sources-row"
            :class="{ selected: selected?.id === row.entry.id }"
            :style="{ top: `${row.top}px` }"
            :data-source-id="row.entry.id"
            @click="select(row.entry)"
          >
            <span class="live-sources-name">{{ row.entry.name }}</span>
            <span class="live-sources-id">{{ row.entry.id }}</span>
          </button>
        </div>
      </div>
      <div
        v-if="selected"
        class="live-sources-preview"
        data-testid="live-sources-preview"
      >
        <strong>{{ selected.name }}</strong>
        <p>
          {{ layerOf(selected) }} · {{ familyOf(selected) }} ·
          {{ selected.protocol }}
        </p>
        <p>
          {{ selected.region }} · {{ selected.cadence || 'cadence inconnue' }}
        </p>
        <p v-if="selected.license">{{ selected.license }}</p>
        <p v-if="state === 'loading'">Lecture de la source…</p>
        <ul v-else-if="state === 'ready'">
          <li v-for="(value, name) in preview.props" :key="name">
            {{ name }}: {{ value }}
          </li>
        </ul>
        <p v-else-if="state === 'empty'">Cette source ne publie aucune mesure.</p>
        <p v-else-if="state === 'error'" class="live-sources-error">
          {{ failure }}
        </p>
      </div>
    </div>
  </RailPanel>
</template>

<style scoped>
.live-sources {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
}
.live-sources-search input {
  width: 100%;
}
.live-sources-count {
  margin: 0;
  font-size: 0.72rem;
  opacity: 0.7;
}
.live-sources-all {
  display: flex;
  justify-content: space-between;
  gap: 0.4rem;
  padding: 0.25rem 0.4rem;
  border: 1px solid currentColor;
  background: transparent;
  color: inherit;
  font-size: 0.72rem;
  cursor: pointer;
}
.live-sources-all:disabled {
  opacity: 0.6;
  cursor: progress;
}
.live-sources-window {
  position: relative;
  height: 320px;
  overflow-y: auto;
}
.live-sources-space {
  position: relative;
}
.live-sources-row {
  position: absolute;
  left: 0;
  right: 0;
  height: 34px;
  display: flex;
  justify-content: space-between;
  gap: 0.5rem;
  padding: 0 0.35rem;
  border: 0;
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
}
.live-sources-row.selected {
  outline: 1px solid currentColor;
}
.live-sources-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.live-sources-id {
  flex: 0 0 auto;
  font-size: 0.66rem;
  opacity: 0.6;
}
.live-sources-preview {
  font-size: 0.72rem;
  max-height: 180px;
  overflow-y: auto;
}
.live-sources-preview p {
  margin: 0.15rem 0;
}
.live-sources-preview ul {
  margin: 0.2rem 0 0;
  padding-left: 1rem;
}
.live-sources-error {
  color: #f88;
}
</style>
