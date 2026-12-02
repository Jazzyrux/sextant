<script setup>
/**
 * Catalogue browser for the ten thousand citizen sensors.
 *
 * The list is windowed: only the rows in view exist in the DOM, so opening the
 * panel at ten thousand entries stays instant. Search runs over the whole
 * catalogue in memory (not over the rendered slice) and the detail card fetches
 * the selected box, which is the preview the player shows.
 */
import { computed, ref } from 'vue';
import RailPanel from '../../rail/RailPanel.vue';
import {
  CITIZEN_SENSOR_COUNT,
  searchCitizenSensors,
} from '../../../live/registry.mjs';
import { fetchOsem } from '../../../live/adapters.mjs';

// The explorer must count every generated sensor, not a round cap.
const QUERY_LIMIT = CITIZEN_SENSOR_COUNT;
const ROW_HEIGHT = 34;
const VISIBLE_ROWS = 24;
const OVERSCAN = 6;

const query = ref('');
const scrollTop = ref(0);
const results = computed(() =>
  searchCitizenSensors(query.value, { limit: QUERY_LIMIT }),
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
  state.value = 'loading';
  preview.value = null;
  failure.value = '';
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
</script>

<template>
  <RailPanel
    id="live-sources-panel"
    start-collapsed
    class="active"
    title="SOURCES LIVE"
    :hint="`${CITIZEN_SENSOR_COUNT} capteurs citoyens · catalogue unique`"
    scroll
  >
    <div class="live-sources">
      <label class="live-sources-search">
        <input
          v-model="query"
          type="search"
          placeholder="Nom, identifiant ou URL…"
          aria-label="Rechercher une source live"
          data-testid="live-sources-search"
        />
      </label>
      <p class="live-sources-count" data-testid="live-sources-count">
        {{ results.length }} / {{ CITIZEN_SENSOR_COUNT }}
      </p>
      <div class="live-sources-window" data-testid="live-sources-list" @scroll="onScroll">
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
      <div v-if="selected" class="live-sources-preview" data-testid="live-sources-preview">
        <strong>{{ selected.name }}</strong>
        <p>{{ selected.lat }}, {{ selected.lon }} · {{ selected.protocol }}</p>
        <p v-if="state === 'loading'">Lecture de la source…</p>
        <ul v-else-if="state === 'ready'">
          <li v-for="(value, name) in preview.props" :key="name">
            {{ name }}: {{ value }}
          </li>
        </ul>
        <p v-else-if="state === 'empty'">Cette source ne publie aucune mesure.</p>
        <p v-else class="live-sources-error">{{ failure }}</p>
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
.live-sources-preview ul {
  margin: 0.2rem 0 0;
  padding-left: 1rem;
}
.live-sources-error {
  color: #f88;
}
</style>
