<script setup>
/**
 * Le catalogue worldmonitor repris, dans le panneau de couches d'ATLAS.
 *
 * Une entrée = une couche ou un flux, avec sa source, son fournisseur, son
 * attribution, sa licence et son état d'accès. Choisir une couche lisible
 * active la couche `world-feeds` et dessine ses points sur le globe ; le
 * panneau lit alors son compteur et l'heure de dernière lecture dans la couche.
 * Une entrée qui demande une clé, ou dont la source embarque son jeu de
 * données, reste listée avec sa raison : rien n'est simulé.
 */
import { computed, onMounted, onUnmounted, ref } from 'vue';
import RailPanel from '../../rail/RailPanel.vue';
import { t } from '../../../i18n/index.js';
import { isRefused } from '../../../worldFeeds/registry.mjs';
import { gestionnaire } from '../../bibliotheque/etat/contexte.js';

const LAYER_ID = 'world-feeds';

const catalogue = ref(null);
const error = ref(null);
const tab = ref('layers');
const query = ref('');
const selected = ref(null);
const readout = ref(null);
const reading = ref(false);

const rows = computed(() => {
  if (!catalogue.value) return [];
  const source = tab.value === 'layers' ? catalogue.value.layers : catalogue.value.feeds;
  const needle = query.value.trim().toLowerCase();
  const filtered = needle
    ? source.filter((entry) =>
        [entry.label, entry.provider, entry.category]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(needle)),
      )
    : source;
  // The entries this page can actually read come first; a key-gated source or
  // one without a public feed stays in the list, under the readable ones.
  const rank = { live: 0, key: 1, unavailable: 2 };
  return filtered
    .slice()
    .sort(
      (left, right) =>
        (rank[left.access] ?? 3) - (rank[right.access] ?? 3) ||
        String(left.label).localeCompare(String(right.label)),
    );
});

const summary = computed(() => catalogue.value?.summary || null);

function formatTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function probeLabel(entry) {
  if (!entry.probe) return '';
  return entry.probe.http ? `HTTP ${entry.probe.http}` : t('injoignable');
}

async function readEntry(entry) {
  reading.value = true;
  try {
    const response = await fetch(`/api/world/read?id=${encodeURIComponent(entry.id)}`, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      ...(lifetime ? { signal: lifetime.signal } : {}),
    });
    readout.value = await response.json();
  } catch (readError) {
    readout.value = { ok: false, reason: readError?.message || 'lecture impossible' };
  } finally {
    reading.value = false;
  }
}

function choose(entry) {
  selected.value = entry;
  readout.value = null;
  if (entry.kind === 'layer' && entry.access === 'live') {
    const manager = gestionnaire();
    manager?.setLayerParams?.(LAYER_ID, { entry: entry.id }, { origin: 'user' });
    void manager?.setEnabled?.(LAYER_ID, true, { origin: 'user' });
  }
  // The route reads the source once and caches it: the panel and the layer
  // show the same count and the same read time, and no timer polls anything.
  if (entry.access === 'live') void readEntry(entry);
}

let lifetime = null;

onMounted(async () => {
  lifetime = new AbortController();
  try {
    const response = await fetch('/api/world/catalogue', {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal: lifetime.signal,
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    catalogue.value = await response.json();
  } catch (loadError) {
    if (loadError?.name !== 'AbortError')
      error.value = loadError?.message || 'catalogue indisponible';
  }
});

onUnmounted(() => {
  lifetime?.abort();
  lifetime = null;
});
</script>

<template>
  <RailPanel
    id="world-feeds-panel"
    start-collapsed
    class="active"
    :title="t('MONDE EN DIRECT')"
    :hint="summary ? `${summary.layers} ${t('couches')} · ${summary.feeds} ${t('flux')}` : t('catalogue des couches et des flux')"
    scroll
  >
    <div class="wf-panel">
      <p v-if="error" class="ui-empty">{{ error }}</p>
      <p v-else-if="!catalogue" class="ui-empty">{{ t('Chargement du catalogue…') }}</p>

      <template v-else>
        <div class="wf-counts">
          <span>{{ summary.layers }} {{ t('couches') }}</span>
          <span>{{ summary.feeds }} {{ t('flux') }}</span>
          <span>{{ summary.liveLayers }} {{ t('lisibles sans clé') }}</span>
          <span>{{ summary.keyLayers }} {{ t('avec clé') }}</span>
          <span>{{ summary.unavailableLayers }} {{ t('sans source') }}</span>
          <span v-if="summary.refusedFeeds">{{ summary.refusedFeeds }} {{ t('flux en refus') }}</span>
        </div>

        <div class="wf-tabs">
          <button type="button" :aria-pressed="tab === 'layers'" @click="tab = 'layers'">
            {{ t('Couches') }}
          </button>
          <button type="button" :aria-pressed="tab === 'feeds'" @click="tab = 'feeds'">
            {{ t('Flux') }}
          </button>
        </div>

        <label class="wf-search">
          <span>{{ t('Filtrer') }}</span>
          <input v-model="query" type="search" :placeholder="t('nom, fournisseur, catégorie')" />
        </label>

        <section v-if="selected" class="wf-detail">
          <h3>{{ selected.label }}</h3>
          <p><span>{{ t('Source') }}</span> {{ selected.sourceUrl || '—' }}</p>
          <p><span>{{ t('Fournisseur') }}</span> {{ selected.provider || '—' }}</p>
          <p><span>{{ t('Licence') }}</span> {{ selected.license || '—' }}</p>
          <p><span>{{ t('Attribution') }}</span> {{ selected.attribution || '—' }}</p>

          <template v-if="selected.access !== 'live'">
            <p class="wf-unavailable">
              {{ selected.access === 'key' ? t('Clé requise') : t('Source indisponible') }} :
              {{ selected.reason }}
            </p>
            <p v-if="selected.probe?.http" class="wf-meta">
              {{ t('Relevé') }} · {{ t('HTTP') }} {{ selected.probe.http }}
            </p>
          </template>

          <template v-else>
            <!-- A measured refusal is shown with its code and its date, before
                 the live read: a feed that refused is not a feed at zero. -->
            <p v-if="selected.probe" class="wf-unavailable">
              {{ t('Relevé du') }} {{ summary.measuredAt }} : {{ probeLabel(selected) }}
            </p>
            <p v-if="reading">{{ t('Lecture en cours…') }}</p>
            <p><span>{{ t('Dernière lecture') }}</span> {{ formatTime(readout?.readAt) }}</p>
            <p v-if="readout?.ok === false" class="wf-unavailable">
              {{ t('Indisponible') }} : {{ readout.reason }}
            </p>
            <!-- No readout yet is not a count of zero: the line waits for one. -->
            <p v-else-if="readout">
              <span>{{ t('Chiffre réel') }}</span>
              {{ readout.count }} {{ selected.unit || (selected.kind === 'feed' ? 'articles' : 'points') }}
            </p>
            <p v-if="selected.sample" class="wf-meta">{{ selected.sample }}</p>
          </template>
        </section>

        <ul class="wf-list">
          <li v-for="entry in rows" :key="entry.id">
            <button
              type="button"
              class="wf-row"
              :class="{ selected: selected?.id === entry.id }"
              @click="choose(entry)"
            >
              <span class="wf-label">{{ entry.label }}</span>
              <span class="wf-meta">{{ entry.category }} · {{ entry.provider }}</span>
              <span class="wf-badge" :data-access="isRefused(entry) ? 'refused' : entry.access">
                {{ entry.access === 'key' ? t('clé requise') : isRefused(entry) ? `${t('relevé')} ${probeLabel(entry)}` : entry.access === 'live' ? t('sans clé') : t('source indisponible') }}
              </span>
            </button>
          </li>
        </ul>
      </template>
    </div>
  </RailPanel>
</template>

<style scoped>
/* Le panneau ne pose que la disposition de sa propre région. */
.wf-panel {
  display: grid;
  gap: 8px;
  min-width: 0;
}
.wf-counts {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 10px;
  font-size: 11px;
  opacity: 0.8;
}
.wf-tabs {
  display: flex;
  gap: 6px;
}
.wf-tabs button {
  flex: 1 1 0;
  min-height: 32px;
}
.wf-tabs button[aria-pressed='true'] {
  font-weight: 600;
}
.wf-search {
  display: grid;
  gap: 2px;
  font-size: 11px;
}
.wf-search input {
  min-height: 32px;
  width: 100%;
}
.wf-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 4px;
  max-height: 210px;
  overflow: auto;
}
.wf-row {
  display: grid;
  gap: 2px;
  width: 100%;
  text-align: left;
  padding: 6px 8px;
  min-height: 44px;
}
.wf-row.selected {
  outline: 1px solid currentColor;
}
.wf-label {
  font-size: 12px;
}
.wf-meta {
  font-size: 11px;
  opacity: 0.75;
}
.wf-badge {
  font-size: 10px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  opacity: 0.8;
}
.wf-badge[data-access='live'] {
  opacity: 1;
}
.wf-badge[data-access='refused'] {
  opacity: 1;
  text-decoration: underline dotted;
}
.wf-detail {
  display: grid;
  gap: 3px;
  border-top: 1px solid currentColor;
  padding-top: 6px;
  font-size: 11px;
  overflow-wrap: anywhere;
}
.wf-detail h3 {
  margin: 0;
  font-size: 12px;
}
.wf-detail p {
  margin: 0;
}
.wf-detail span {
  opacity: 0.7;
  margin-right: 4px;
}
.wf-unavailable {
  opacity: 1;
}
</style>
