<script setup>
import {
  onBeforeUnmount,
  onMounted,
  onServerPrefetch,
  ref,
  useSSRContext,
} from 'vue';
import { getActivePinia } from 'pinia';
import { t } from '../../../i18n/index.js';
import RailPanel from '../../rail/RailPanel.vue';
// Le corps du panneau est une île React : la coquille RailPanel reste la même
// (en-tête, repli, cadre), et le corps garde son identifiant d'ancrage.
import { monterCctv } from '../../../front/pages/cctv/monter.tsx';

const ancre = ref(null);
const ssrMarkup = ref('');
let demonter = () => {};

if (useSSRContext()) {
  // Server render: the page's markup tests read the panel body from the HTML.
  onServerPrefetch(async () => {
    const { cctvMarkup } = await import('../../../front/pages/cctv/ssr.tsx');
    ssrMarkup.value = cctvMarkup();
  });
} else {
  onMounted(() => {
    if (ancre.value) demonter = monterCctv(ancre.value, getActivePinia());
  });
  onBeforeUnmount(() => {
    demonter();
    demonter = () => {};
  });
}
</script>

<template>
  <RailPanel id="cctv-panel" start-collapsed :title="t('CCTV')" sideways scroll rail-scroller>
    <div v-if="ssrMarkup" v-html="ssrMarkup"></div>
    <div v-else id="coquille-cctv" ref="ancre" style="display: contents"></div>
  </RailPanel>
</template>
