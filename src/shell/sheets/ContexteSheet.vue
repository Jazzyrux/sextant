<script setup>
// Context sheet: weather, news, recent imagery and the global context, one row
// each. Every status keeps its own line of the sheet's plan (icon · label,
// source and state · freshness), and the text truncates instead of widening the
// pane. The pane is the card: no nested surfaces, only hairlines.
import { computed, ref } from 'vue';
import {
  CloudSun,
  Globe2,
  Newspaper,
  RefreshCw,
  Satellite,
} from 'lucide-vue-next';

import { ScrollArea } from '@/shell/ui/scroll-area';

defineProps({
  title: { type: String, default: 'Contexte' },
});

const SECTIONS = [
  {
    id: 'weather',
    label: 'Météo',
    source: 'Open-Meteo · 12 villes',
    icon: CloudSun,
    status: '18 °C · vent 12 km/h · couvert',
    state: 'à jour',
    fresh: true,
    detail: 'Prochaine mesure dans 9 min',
  },
  {
    id: 'news',
    label: 'Actualités',
    source: 'Google News · 6 flux',
    icon: Newspaper,
    status: '42 titres · il y a 6 min',
    state: 'à jour',
    fresh: true,
    detail: 'Dernier titre : « Le registre des sociétés ouvre ses données »',
  },
  {
    id: 'imagery',
    label: 'Imagerie récente',
    source: 'Sentinel-2 · 3 scènes',
    icon: Satellite,
    status: '12 % de nuages · il y a 2 h',
    state: 'à jour',
    fresh: true,
    detail: 'Emprise Europe de l’Ouest, résolution 10 m',
  },
  {
    id: 'global',
    label: 'Contexte global',
    source: 'Registres · macro',
    icon: Globe2,
    status: '8 pays suivis · 304 sources',
    state: 'partiel',
    fresh: false,
    detail: 'Deux registres n’ont pas répondu au dernier passage',
  },
];

const refreshed = ref('il y a 3 min');
const freshCount = computed(
  () => SECTIONS.filter((section) => section.fresh).length,
);

function refresh() {
  refreshed.value = 'à l’instant';
}
</script>

<template>
  <section class="sheet-shell">
    <header class="sheet-head">
      <div class="min-w-0">
        <h2 class="sheet-title truncate">{{ title }}</h2>
        <p class="sheet-meta truncate">
          {{ freshCount }} / {{ SECTIONS.length }} sections à jour ·
          {{ refreshed }}
        </p>
      </div>
      <button type="button" class="hud-chip shrink-0" @click="refresh">
        <RefreshCw class="size-3.5" />
        Actualiser
      </button>
    </header>

    <ScrollArea class="sheet-scroll">
      <ul class="sheet-rows">
        <li
          v-for="section in SECTIONS"
          :key="section.id"
          class="sheet-row items-start grid-cols-[1rem_minmax(0,1fr)_auto]"
        >
          <component :is="section.icon" class="sheet-row-icon mt-0.5 size-4" />
          <span class="min-w-0">
            <span class="sheet-row-label">{{ section.label }}</span>
            <span class="sheet-row-meta">
              {{ section.source }} · {{ section.state }}
            </span>
            <span class="sheet-row-meta">{{ section.status }}</span>
            <span class="sheet-row-meta">{{ section.detail }}</span>
          </span>
          <span class="sheet-row-meta shrink-0">
            {{ section.fresh ? 'OK' : '—' }}
          </span>
        </li>
      </ul>
    </ScrollArea>
  </section>
</template>
