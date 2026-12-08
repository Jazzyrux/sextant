<script setup>
import { msg } from '../../i18n/marker.js';
// The factions surface: one row per country, read from the published payload.
//
// Every figure — the country count, the per-faction progress, the number of
// fiches — comes from `/api/businesses/factions`, the answer the deployment
// compiled from the same state files the Node server reads. Progress is the
// share of roles that answered, never a claim of national coverage: the note
// under the list is the payload's own.
import { computed, onMounted, ref } from 'vue';
import { Search } from 'lucide-vue-next';

import { Input } from '@/shell/ui/input';
import { ScrollArea } from '@/shell/ui/scroll-area';

import { error, factions, loadSiteData, loading, off } from '../siteData.js';

defineProps({
  /** Heading of the sheet; the application passes the tab's own label. */
  title: { type: String, default: msg('Factions') },
});

const query = ref('');
const integerFormat = new Intl.NumberFormat('fr-FR', {
  maximumFractionDigits: 0,
});

const fmt = (value) =>
  Number.isFinite(Number(value)) ? integerFormat.format(Number(value)) : '—';

const rows = computed(() =>
  Array.isArray(factions.value?.factions) ? factions.value.factions : [],
);
const countries = computed(
  () => Number(factions.value?.countries) || rows.value.length,
);
const running = computed(() => Boolean(factions.value?.running));
const note = computed(() => factions.value?.note || '');

const filtered = computed(() => {
  const needle = query.value.trim().toLowerCase();
  if (!needle) return rows.value;
  return rows.value.filter((row) =>
    `${row.country} ${row.name}`.toLowerCase().includes(needle),
  );
});

onMounted(() => {
  loadSiteData();
});
</script>

<template>
  <section class="sheet-shell">
    <header class="sheet-head">
      <div class="min-w-0">
        <h2 class="sheet-title truncate">{{ title }}</h2>
        <p class="sheet-meta truncate">
          <template v-if="rows.length">
            {{ countries }} pays ·
            {{ running ? 'cycle en cours' : 'en veille' }}
          </template>
          <template v-else>Une faction par pays</template>
        </p>
      </div>
      <span v-if="rows.length" class="hud-chip shrink-0">
        {{ filtered.length }} / {{ countries }}
      </span>
    </header>

    <div v-if="rows.length" class="flex flex-col px-3 pb-2.5">
      <div
        class="hud-pill flex h-9 min-w-0 items-center gap-2 border border-border/60 bg-card/40 pl-3"
      >
        <Search class="size-4 shrink-0 text-muted-foreground" />
        <Input
          v-model="query"
          class="h-8 min-w-0 flex-1 border-0 bg-transparent px-0 text-row shadow-none focus-visible:ring-0"
          placeholder="Un pays, un code…"
          aria-label="Filtrer les factions"
        />
      </div>
    </div>

    <p v-if="off.factions" class="sheet-meta px-3 pb-3">
      Factions non servies sur cette adresse : {{ off.factions }}
    </p>
    <p v-else-if="error" class="sheet-meta px-3 pb-3">
      Factions non servies : {{ error }}
    </p>
    <p v-else-if="loading && !rows.length" class="sheet-meta px-3 pb-3">
      Chargement des factions…
    </p>

    <ScrollArea class="sheet-scroll">
      <ul v-if="filtered.length" class="sheet-rows">
        <li v-for="row in filtered" :key="row.country" class="sheet-row">
          <span class="sheet-row-icon text-center text-base leading-none">{{
            row.flag
          }}</span>
          <span class="min-w-0">
            <span class="sheet-row-label">{{ row.name }}</span>
            <span class="sheet-row-meta">
              {{ row.country }} · {{ row.register }} · {{ fmt(row.fiches) }}
              fiches
            </span>
          </span>
          <span class="sheet-row-meta shrink-0 tabular-nums"
            >{{ row.progress }} %</span
          >
        </li>
      </ul>
      <p v-else-if="rows.length" class="sheet-meta px-3 py-3">
        Aucune faction ne correspond à « {{ query }} ».
      </p>
    </ScrollArea>

    <footer v-if="note" class="sheet-foot">
      <span class="sheet-meta line-clamp-2" :title="note">{{ note }}</span>
    </footer>
  </section>
</template>
