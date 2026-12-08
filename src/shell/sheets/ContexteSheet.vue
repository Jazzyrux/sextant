<script setup>
import { msg } from '../../i18n/marker.js';
// Context sheet: weather, news, recent imagery and the global context, one row
// each. Every row keeps the sheet's own plan (icon · label, source and what the
// source provides), and the text truncates instead of widening the pane. The
// pane is the card: no nested surfaces, only hairlines.
//
// The rows name sources, not measurements. A temperature, a headline count, a
// cloud percentage or an "up to date" line would be a value this sheet would
// have to invent: nothing here is fetched, so nothing here reads as data.
import { CloudSun, Globe2, Newspaper, Satellite } from 'lucide-vue-next';

import { ScrollArea } from '@/shell/ui/scroll-area';

defineProps({
  title: { type: String, default: msg('Contexte') },
});

const SECTIONS = [
  {
    id: 'weather',
    label: 'Météo',
    source: 'Open-Meteo',
    icon: CloudSun,
    role: 'Températures, vent et couverture nuageuse.',
  },
  {
    id: 'news',
    label: msg('Actualités'),
    source: 'Google News',
    icon: Newspaper,
    role: 'Titres des flux suivis.',
  },
  {
    id: 'imagery',
    label: msg('Imagerie récente'),
    source: 'Sentinel-2',
    icon: Satellite,
    role: 'Scènes récentes de l’emprise.',
  },
  {
    id: 'global',
    label: msg('Contexte global'),
    source: 'Registres nationaux · macro',
    icon: Globe2,
    role: 'Pays suivis et indicateurs macro.',
  },
];
</script>

<template>
  <section class="sheet-shell">
    <header class="sheet-head">
      <div class="min-w-0">
        <h2 class="sheet-title truncate">{{ title }}</h2>
        <p class="sheet-meta truncate">Sources de contexte.</p>
      </div>
    </header>

    <ScrollArea class="sheet-scroll">
      <ul class="sheet-rows">
        <li
          v-for="section in SECTIONS"
          :key="section.id"
          class="sheet-row items-start grid-cols-[1rem_minmax(0,1fr)]"
        >
          <component :is="section.icon" class="sheet-row-icon mt-0.5 size-4" />
          <span class="min-w-0">
            <span class="sheet-row-label">{{ section.label }}</span>
            <span class="sheet-row-meta">{{ section.source }}</span>
            <span class="sheet-row-meta">{{ section.role }}</span>
          </span>
        </li>
      </ul>
    </ScrollArea>
  </section>
</template>
