<script setup>
import {
  computed,
  onBeforeUnmount,
  onMounted,
  onServerPrefetch,
  ref,
  useSSRContext,
} from 'vue';
import { storeToRefs } from 'pinia';
import { getActivePinia } from 'pinia';
import RailPanel from '../../rail/RailPanel.vue';
import { t } from '../../../i18n/index.js';
import { useWorldFeedsStore } from '../../stores/worldFeeds.js';
// Le corps du panneau est une île React : la coquille RailPanel reste la même
// (en-tête, indice, repli, cadre) et le corps garde sa région `.wf-panel`.
import { monterWorldFeeds } from '../../../front/pages/world-feeds/monter.tsx';

// Le corps charge le catalogue et publie ses deux comptes pour l'indice de
// l'en-tête, qui reste ici.
const { hint } = storeToRefs(useWorldFeedsStore());
const infobulle = computed(
  () => hint.value || t('catalogue des couches et des flux'),
);

const ancre = ref(null);
const ssrMarkup = ref('');
let demonter = () => {};

if (useSSRContext()) {
  // Server render: the page's markup tests read the panel body from the HTML.
  onServerPrefetch(async () => {
    const { worldFeedsMarkup } = await import(
      '../../../front/pages/world-feeds/ssr.tsx'
    );
    ssrMarkup.value = worldFeedsMarkup();
  });
} else {
  onMounted(() => {
    if (ancre.value) demonter = monterWorldFeeds(ancre.value, getActivePinia());
  });
  onBeforeUnmount(() => {
    demonter();
    demonter = () => {};
  });
}
</script>

<template>
  <RailPanel
    id="world-feeds-panel"
    start-collapsed
    class="active"
    :title="t('MONDE EN DIRECT')"
    :hint="infobulle"
    scroll
  >
    <!-- Le corps est l'ancre elle-même : le panneau garde un enfant direct
         mesurable, comme la vue Vue d'origine. -->
    <div v-if="ssrMarkup" class="wf-panel" v-html="ssrMarkup"></div>
    <div v-else id="coquille-world-feeds" class="wf-panel" ref="ancre"></div>
  </RailPanel>
</template>
