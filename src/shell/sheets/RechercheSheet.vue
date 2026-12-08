<script setup>
import { msg } from '../../i18n/marker.js';
// Search sheet: one field, one filter row, one statement.
//
// The sheet used to list invented results — a company with a headcount, a town
// with coordinates, a layer with an object count — none of which came from a
// query. A result list is a claim that something was searched, so this sheet
// makes none: the field and the filters stay on the pane's own plan, and the
// body states where the search actually runs.
import { ref } from 'vue';
import { Search, X } from 'lucide-vue-next';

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
  title: { type: String, default: msg('Recherche') },
});

const FILTERS = [
  { value: 'tout', label: msg('Tout') },
  { value: 'entreprise', label: msg('Entreprises') },
  { value: 'lieu', label: msg('Lieux') },
  { value: 'couche', label: msg('Couches') },
];

const query = ref('');
const filter = ref('tout');
</script>

<template>
  <section class="sheet-shell">
    <header class="sheet-head">
      <div class="min-w-0">
        <h2 class="sheet-title truncate">{{ title }}</h2>
        <p class="sheet-meta truncate">Entreprises, lieux et couches.</p>
      </div>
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
      <Empty class="h-full border-0">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Search />
          </EmptyMedia>
          <EmptyTitle>Recherche servie par le serveur</EmptyTitle>
          <EmptyDescription>
            Cette édition publie la carte, ses couches et son contexte. Les
            entreprises, les lieux et les couches se cherchent sur le serveur
            Sextant, qui tient l’index ; la feuille ne fabrique aucun résultat.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    </ScrollArea>
  </section>
</template>
