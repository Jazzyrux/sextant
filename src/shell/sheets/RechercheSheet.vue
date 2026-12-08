<script setup>
// Search sheet: one field, one filter row, one list, one scroller.
//
// The pane is the card, so the field is a HUD pill and the results are hairline
// rows on the same three-column plan as every other list (icon · text · kind).
// The only scrolling region is the results ScrollArea.
import { computed, ref } from 'vue';
import { Building2, Layers, MapPin, Search, X } from 'lucide-vue-next';

import { Button } from '@/shell/ui/button';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/shell/ui/empty';
import { Input } from '@/shell/ui/input';
import { ScrollArea } from '@/shell/ui/scroll-area';
import { ToggleGroup, ToggleGroupItem } from '@/shell/ui/toggle-group';

defineProps({
  /** Heading of the sheet; the application passes the tab's own label. */
  title: { type: String, default: 'Recherche' },
});

const FILTERS = [
  { value: 'tout', label: 'Tout' },
  { value: 'entreprise', label: 'Entreprises' },
  { value: 'lieu', label: 'Lieux' },
  { value: 'couche', label: 'Couches' },
];

const KINDS = {
  entreprise: { icon: Building2, badge: 'Registre' },
  lieu: { icon: MapPin, badge: 'Lieu' },
  couche: { icon: Layers, badge: 'Couche' },
};

// Demo rows: the sheet is a layout contract, not a data source.
const RESULTS = [
  {
    id: 'airbus',
    kind: 'entreprise',
    label: 'Airbus SE',
    detail: 'Toulouse, France · 147 893 salariés',
  },
  {
    id: 'safran',
    kind: 'entreprise',
    label: 'Safran SA',
    detail: 'Paris, France · 92 000 salariés',
  },
  {
    id: 'bordeaux',
    kind: 'lieu',
    label: 'Bordeaux',
    detail: 'Gironde, France · 44,84 N 0,58 O',
  },
  {
    id: 'satellites',
    kind: 'couche',
    label: 'Satellites',
    detail: 'CelesTrak · 11 284 objets suivis',
  },
  {
    id: 'trafic',
    kind: 'couche',
    label: 'Trafic routier',
    detail: 'OpenStreetMap · TomTom · flux temps réel',
  },
];

const query = ref('');
const filter = ref('tout');

const results = computed(() => {
  const needle = query.value.trim().toLowerCase();
  return RESULTS.filter((row) => {
    if (filter.value !== 'tout' && row.kind !== filter.value) return false;
    if (!needle) return true;
    return `${row.label} ${row.detail}`.toLowerCase().includes(needle);
  });
});

const iconFor = (kind) => KINDS[kind]?.icon ?? Search;
const badgeFor = (kind) => KINDS[kind]?.badge ?? 'Résultat';
</script>

<template>
  <section class="sheet-shell">
    <header class="sheet-head">
      <h2 class="sheet-title truncate">{{ title }}</h2>
      <span class="sheet-meta shrink-0">{{ results.length }} résultat(s)</span>
    </header>

    <div class="flex flex-col gap-2 px-3 pb-2.5">
      <div
        class="hud-pill flex h-10 min-w-0 items-center gap-2 border border-border/60 bg-card/40 pr-1 pl-3"
      >
        <Search class="size-4 shrink-0 text-muted-foreground" />
        <Input
          v-model="query"
          class="h-8 min-w-0 flex-1 border-0 bg-transparent px-0 text-row shadow-none focus-visible:ring-0"
          placeholder="Un marché, un secteur, une cible…"
          aria-label="Rechercher"
        />
        <Button
          v-if="query"
          variant="ghost"
          size="icon-sm"
          class="shrink-0 rounded-full"
          aria-label="Effacer la recherche"
          @click="query = ''"
        >
          <X />
        </Button>
        <Button
          size="icon"
          class="size-8 shrink-0 rounded-full"
          aria-label="Lancer la recherche"
        >
          <Search class="size-4" />
        </Button>
      </div>
      <ToggleGroup
        v-model="filter"
        type="single"
        variant="outline"
        size="sm"
        class="w-full flex-wrap justify-start"
      >
        <ToggleGroupItem
          v-for="item in FILTERS"
          :key="item.value"
          :value="item.value"
        >
          {{ item.label }}
        </ToggleGroupItem>
      </ToggleGroup>
    </div>

    <ScrollArea class="sheet-scroll">
      <ul v-if="results.length" class="sheet-rows">
        <li v-for="row in results" :key="row.id" class="sheet-row">
          <component :is="iconFor(row.kind)" class="sheet-row-icon size-4" />
          <span class="min-w-0">
            <span class="sheet-row-label">{{ row.label }}</span>
            <span class="sheet-row-meta">{{ row.detail }}</span>
          </span>
          <span class="sheet-row-meta shrink-0">{{ badgeFor(row.kind) }}</span>
        </li>
      </ul>
      <Empty v-else class="h-full border-0">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Search />
          </EmptyMedia>
          <EmptyTitle>Aucun résultat</EmptyTitle>
          <EmptyDescription>
            Aucun élément ne correspond à « {{ query }} ». Essayez un autre
            filtre ou un autre mot.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    </ScrollArea>
  </section>
</template>
