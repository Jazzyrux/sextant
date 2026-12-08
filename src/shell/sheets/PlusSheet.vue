<script setup>
// Settings sheet: three groups of rows in one pane.
//
// A group is a caption with its own line of explanation, then rows on the
// sheet's two-column plan (label · control). No group draws a card: the pane is
// the card, and the hairlines are the only separation the sheet needs.
import { ref } from 'vue';
import { Languages, Palette, Volume2 } from 'lucide-vue-next';

import { ScrollArea } from '@/shell/ui/scroll-area';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shell/ui/select';
import { Switch } from '@/shell/ui/switch';
import { Tabs, TabsList, TabsTrigger } from '@/shell/ui/tabs';

defineProps({
  /** Heading of the sheet; the application passes the tab's own label. */
  title: { type: String, default: 'Plus' },
});

const LANGUES = [
  { value: 'fr', label: 'Français' },
  { value: 'en', label: 'English' },
  { value: 'es', label: 'Español' },
  { value: 'ar', label: 'العربية' },
];

const UNITES = [
  { value: 'metrique', label: 'Métrique (km, m)' },
  { value: 'imperial', label: 'Impérial (mi, ft)' },
  { value: 'nautique', label: 'Nautique (NM)' },
];

const DENSITES = [
  { value: 'confort', label: 'Confortable' },
  { value: 'compact', label: 'Compacte' },
];

const langue = ref('fr');
const unites = ref('metrique');
const theme = ref('sombre');
const densite = ref('confort');
const voix = ref(true);
const retours = ref(false);
const alertes = ref(true);
</script>

<template>
  <section class="sheet-shell">
    <header class="sheet-head">
      <h2 class="sheet-title truncate">{{ title }}</h2>
      <button type="button" class="hud-chip shrink-0">Réinitialiser</button>
    </header>

    <ScrollArea class="sheet-scroll">
      <div class="pb-1">
        <div class="flex items-center gap-2 px-3 pt-3 pb-1.5">
          <Languages class="size-4 shrink-0 text-muted-foreground" />
          <div class="min-w-0">
            <h3 class="sheet-title truncate">Langue et région</h3>
            <p class="sheet-meta truncate">Interface et formats de lecture.</p>
          </div>
        </div>
        <div class="sheet-rows">
          <div class="sheet-row grid-cols-[minmax(0,1fr)_auto]">
            <span class="min-w-0">
              <span class="sheet-row-label">Langue</span>
              <span class="sheet-row-meta"
                >Les clés non traduites s'affichent telles quelles.</span
              >
            </span>
            <Select v-model="langue">
              <SelectTrigger class="h-8 w-36 text-xs" aria-label="Langue">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem
                  v-for="option in LANGUES"
                  :key="option.value"
                  :value="option.value"
                >
                  {{ option.label }}
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div class="sheet-row grid-cols-[minmax(0,1fr)_auto]">
            <span class="min-w-0">
              <span class="sheet-row-label">Unités</span>
              <span class="sheet-row-meta"
                >Altitudes, distances et vitesses.</span
              >
            </span>
            <Select v-model="unites">
              <SelectTrigger class="h-8 w-36 text-xs" aria-label="Unités">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem
                  v-for="option in UNITES"
                  :key="option.value"
                  :value="option.value"
                >
                  {{ option.label }}
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <div class="flex items-center gap-2 px-3 pt-3 pb-1.5">
          <Palette class="size-4 shrink-0 text-muted-foreground" />
          <div class="min-w-0">
            <h3 class="sheet-title truncate">Apparence</h3>
            <p class="sheet-meta truncate">Thème et densité des panneaux.</p>
          </div>
        </div>
        <div class="sheet-rows">
          <div class="sheet-row grid-cols-[minmax(0,1fr)_auto]">
            <span class="min-w-0">
              <span class="sheet-row-label">Thème</span>
              <span class="sheet-row-meta">Suit le système par défaut.</span>
            </span>
            <Tabs v-model="theme">
              <TabsList class="h-8">
                <TabsTrigger value="clair">Clair</TabsTrigger>
                <TabsTrigger value="sombre">Sombre</TabsTrigger>
                <TabsTrigger value="auto">Auto</TabsTrigger>
              </TabsList>
            </Tabs>
          </div>
          <div class="sheet-row grid-cols-[minmax(0,1fr)_auto]">
            <span class="min-w-0">
              <span class="sheet-row-label">Densité</span>
              <span class="sheet-row-meta"
                >Espacement des listes et des cartes.</span
              >
            </span>
            <Select v-model="densite">
              <SelectTrigger class="h-8 w-36 text-xs" aria-label="Densité">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem
                  v-for="option in DENSITES"
                  :key="option.value"
                  :value="option.value"
                >
                  {{ option.label }}
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <div class="flex items-center gap-2 px-3 pt-3 pb-1.5">
          <Volume2 class="size-4 shrink-0 text-muted-foreground" />
          <div class="min-w-0">
            <h3 class="sheet-title truncate">Voix et sons</h3>
            <p class="sheet-meta truncate">Micro, retours et alertes.</p>
          </div>
        </div>
        <div class="sheet-rows">
          <div class="sheet-row grid-cols-[minmax(0,1fr)_auto]">
            <span class="min-w-0">
              <span class="sheet-row-label">Commande vocale</span>
              <span class="sheet-row-meta"
                >Le micro du dock écoute quand vous parlez.</span
              >
            </span>
            <Switch v-model="voix" aria-label="Commande vocale" />
          </div>
          <div class="sheet-row grid-cols-[minmax(0,1fr)_auto]">
            <span class="min-w-0">
              <span class="sheet-row-label">Retours sonores</span>
              <span class="sheet-row-meta"
                >Un son court à chaque action confirmée.</span
              >
            </span>
            <Switch v-model="retours" aria-label="Retours sonores" />
          </div>
          <div class="sheet-row grid-cols-[minmax(0,1fr)_auto]">
            <span class="min-w-0">
              <span class="sheet-row-label">Alertes de couche</span>
              <span class="sheet-row-meta"
                >Signale une source tombée ou une clé absente.</span
              >
            </span>
            <Switch v-model="alertes" aria-label="Alertes de couche" />
          </div>
        </div>
      </div>
    </ScrollArea>
  </section>
</template>
