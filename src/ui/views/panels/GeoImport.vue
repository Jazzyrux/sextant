<script setup>
import {
  onBeforeUnmount,
  onMounted,
  onServerPrefetch,
  ref,
  useSSRContext,
} from 'vue';
import { getActivePinia } from 'pinia';
// Le corps de DISPLAY ▸ Import est une île React : la coquille ne porte plus
// qu'une ancre, pour que le groupe garde sa place dans le panneau UTILITIES.
import { monterImportGeo } from '../../../front/pages/geo-import/monter.tsx';

const ancre = ref(null);
const ssrMarkup = ref('');
let demonter = () => {};

if (useSSRContext()) {
  // Server render: the page's markup tests read this group from the HTML.
  onServerPrefetch(async () => {
    const { importGeoMarkup } = await import(
      '../../../front/pages/geo-import/ssr.tsx'
    );
    ssrMarkup.value = importGeoMarkup();
  });
} else {
  onMounted(() => {
    if (ancre.value) demonter = monterImportGeo(ancre.value, getActivePinia());
  });
  onBeforeUnmount(() => {
    demonter();
    demonter = () => {};
  });
}
</script>

<template>
  <div v-if="ssrMarkup" v-html="ssrMarkup"></div>
  <div v-else id="coquille-geo-import" ref="ancre" style="display: contents"></div>
</template>
