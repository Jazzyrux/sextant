<script setup>
import { onBeforeUnmount, onMounted, onServerPrefetch, ref, useSSRContext } from 'vue';
// Le corps du panneau est une île React : la coquille garde l'élément
// `.offer-panel` que le rail mesure, et l'île dessine ce qu'il contient.
import { monterOffre } from '../../../front/pages/offre/monter.tsx';

// The plan text and its cards live in the island; this file owns only the
// body element the panel measures and the server-rendered markup.

const ancre = ref(null);
const ssrMarkup = ref('');
let demonter = () => {};

if (useSSRContext()) {
  // Server render: the page's markup tests read the panel body from the HTML.
  onServerPrefetch(async () => {
    const { offreMarkup } = await import('../../../front/pages/offre/ssr.tsx');
    ssrMarkup.value = offreMarkup();
  });
} else {
  onMounted(() => {
    if (ancre.value) demonter = monterOffre(ancre.value);
  });
  onBeforeUnmount(() => {
    demonter();
    demonter = () => {};
  });
}
</script>

<template>
  <!-- Le corps est l'ancre elle-même : le panneau garde un enfant direct
       mesurable, comme la vue Vue d'origine. -->
  <div v-if="ssrMarkup" class="offer-panel bib-contrat" v-html="ssrMarkup"></div>
  <div v-else id="coquille-offre" class="offer-panel bib-contrat" ref="ancre"></div>
</template>
