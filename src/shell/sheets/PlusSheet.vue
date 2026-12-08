<script setup>
import { msg } from '../../i18n/marker.js';
// Settings sheet: three groups of rows in one pane.
//
// A group is a caption with its own line of explanation, then rows on the
// sheet's two-column plan (label · control). No group draws a card: the pane is
// the card, and the hairlines are the only separation the sheet needs.
//
// A row names the setting, never an effect: the sheet cannot see the microphone,
// a sound or a layer alert, so it does not say it does. The switches start off
// for the same reason, and the reset button is gone — there was nothing behind
// it to reset.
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
  title: { type: String, default: msg('Plus') },
});

const LANGUES = [
  { value: 'fr', label: msg('Français') },
  { value: 'en', label: msg('English') },
  { value: 'es', label: msg('Español') },
  { value: 'ar', label: 'العربية' },
];

const UNITES = [
  { value: 'metrique', label: msg('Métrique (km, m)') },
  { value: 'imperial', label: msg('Impérial (mi, ft)') },
  { value: 'nautique', label: msg('Nautique (NM)') },
];

const DENSITES = [
  { value: 'confort', label: msg('Confortable') },
  { value: 'compact', label: msg('Compacte') },
];

const langue = ref('fr');
const unites = ref('metrique');
const theme = ref('sombre');
const densite = ref('confort');
const voix = ref(false);
const retours = ref(false);
const alertes = ref(false);
</script>

<template>
  <section class="sheet-shell">
    <header class="sheet-head">
      <h2 class="sheet-title truncate">{{ title }}</h2>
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
            <span class="sheet-row-label">Langue</span>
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
            <span class="sheet-row-label">Unités</span>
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
            <span class="sheet-row-label">Thème</span>
            <Tabs v-model="theme">
              <TabsList class="h-8">
                <TabsTrigger value="clair">Clair</TabsTrigger>
                <TabsTrigger value="sombre">Sombre</TabsTrigger>
                <TabsTrigger value="auto">Auto</TabsTrigger>
              </TabsList>
            </Tabs>
          </div>
          <div class="sheet-row grid-cols-[minmax(0,1fr)_auto]">
            <span class="sheet-row-label">Densité</span>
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
            <span class="sheet-row-label">Commande vocale</span>
            <Switch v-model="voix" aria-label="Commande vocale" />
          </div>
          <div class="sheet-row grid-cols-[minmax(0,1fr)_auto]">
            <span class="sheet-row-label">Retours sonores</span>
            <Switch v-model="retours" aria-label="Retours sonores" />
          </div>
          <div class="sheet-row grid-cols-[minmax(0,1fr)_auto]">
            <span class="sheet-row-label">Alertes de couche</span>
            <Switch v-model="alertes" aria-label="Alertes de couche" />
          </div>
        </div>
      </div>
    </ScrollArea>
  </section>
</template>
