<script setup>
import { msg } from '../../i18n/marker.js';
// Cameras sheet: one row per camera source on the sheet's own plan
// (icon · label · source). The floating pane is the card, so nothing here draws
// a box of its own: hairlines separate the rows and the only scroller is the
// ScrollArea. Every class comes from the HUD kit in `src/shell/index.css`, so
// this sheet cannot drift from the others.
//
// No figure here is a measurement. A count, a freshness or an "online" dot
// would be a claim this sheet cannot make: it lists the camera networks the
// product can draw from, so the rows carry the source names only, and the
// switch that would gate a network is left out rather than shown as if it
// already gated one.
import { Camera, Map as MapIcon, MapPin, Video } from 'lucide-vue-next';

import { ScrollArea } from '@/shell/ui/scroll-area';

defineProps({
  title: { type: String, default: msg('Caméras') },
});

const CAMERAS = [
  { id: 'cctv', label: msg('CCTV'), source: 'Réseau public', icon: Camera },
  {
    id: 'street-level',
    label: msg('Street Level'),
    source: 'Mapillary · KartaView',
    icon: MapPin,
  },
  {
    id: 'panoramas',
    label: msg('Panoramas routiers'),
    source: 'Panoramax',
    icon: MapIcon,
  },
  {
    id: 'dashcam',
    label: msg('Vidéos embarquées'),
    source: 'Contributeurs',
    icon: Video,
  },
];
</script>

<template>
  <section class="sheet-shell">
    <header class="sheet-head">
      <div class="min-w-0">
        <h2 class="sheet-title truncate">{{ title }}</h2>
        <p class="sheet-meta truncate">Sources de caméras.</p>
      </div>
    </header>

    <ScrollArea class="sheet-scroll">
      <ul class="sheet-rows">
        <li v-for="camera in CAMERAS" :key="camera.id" class="sheet-row">
          <component :is="camera.icon" class="sheet-row-icon size-4" />
          <span class="min-w-0">
            <span class="sheet-row-label">{{ camera.label }}</span>
            <span class="sheet-row-meta">{{ camera.source }}</span>
          </span>
        </li>
      </ul>
    </ScrollArea>
  </section>
</template>
