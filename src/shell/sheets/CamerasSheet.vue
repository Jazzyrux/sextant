<script setup>
// Cameras sheet: one row per camera source on the sheet's own plan
// (icon · label and source · state · switch). The floating pane is the card, so
// nothing here draws a box of its own: hairlines separate the rows and the only
// scroller is the ScrollArea. Every class comes from the HUD kit in
// `src/shell/index.css`, so this sheet cannot drift from the others.
import { computed, ref } from 'vue';
import {
  Camera,
  Map as MapIcon,
  MapPin,
  RefreshCw,
  Video,
  Wifi,
  WifiOff,
} from 'lucide-vue-next';

import { ScrollArea } from '@/shell/ui/scroll-area';
import { Switch } from '@/shell/ui/switch';

defineProps({
  title: { type: String, default: 'Caméras' },
});

const CAMERAS = [
  {
    id: 'cctv',
    label: 'CCTV',
    source: 'Réseau public',
    icon: Camera,
    online: true,
    count: 1_240,
    on: true,
  },
  {
    id: 'street-level',
    label: 'Street Level',
    source: 'Mapillary · KartaView',
    icon: MapPin,
    online: true,
    count: 386,
    on: true,
  },
  {
    id: 'panoramas',
    label: 'Panoramas routiers',
    source: 'Panoramax',
    icon: MapIcon,
    online: false,
    count: 0,
    on: false,
  },
  {
    id: 'dashcam',
    label: 'Vidéos embarquées',
    source: 'Contributeurs',
    icon: Video,
    online: true,
    count: 54,
    on: false,
  },
];

const enabled = ref(new Map(CAMERAS.map((camera) => [camera.id, camera.on])));
const refreshed = ref('il y a 12 s');

const onlineCount = computed(
  () => CAMERAS.filter((camera) => camera.online).length,
);
const enabledCount = computed(
  () => CAMERAS.filter((camera) => enabled.value.get(camera.id)).length,
);
const totalFrames = computed(() =>
  CAMERAS.filter((camera) => enabled.value.get(camera.id)).reduce(
    (sum, camera) => sum + camera.count,
    0,
  ),
);

function setEnabled(id, value) {
  const next = new Map(enabled.value);
  next.set(id, value);
  enabled.value = next;
}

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
          {{ onlineCount }} source(s) en ligne · {{ enabledCount }} active(s) ·
          {{ totalFrames.toLocaleString('fr-FR') }} vues · {{ refreshed }}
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
          v-for="camera in CAMERAS"
          :key="camera.id"
          class="sheet-row grid-cols-[1rem_minmax(0,1fr)_auto_auto]"
        >
          <component :is="camera.icon" class="sheet-row-icon size-4" />
          <span class="min-w-0">
            <span class="sheet-row-label">{{ camera.label }}</span>
            <span class="sheet-row-meta">
              {{ camera.source }} ·
              {{ camera.count.toLocaleString('fr-FR') }} vue(s)
            </span>
          </span>
          <span
            class="inline-flex items-center gap-1 text-meta whitespace-nowrap"
            :class="
              camera.online
                ? 'text-muted-foreground'
                : 'text-muted-foreground/60'
            "
          >
            <component :is="camera.online ? Wifi : WifiOff" class="size-3" />
            {{ camera.online ? 'en ligne' : 'hors ligne' }}
          </span>
          <Switch
            :model-value="enabled.get(camera.id)"
            :aria-label="camera.label"
            @update:model-value="(value) => setEnabled(camera.id, value)"
          />
        </li>
      </ul>
    </ScrollArea>
  </section>
</template>
