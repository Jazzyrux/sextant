<script setup>
import {
  onBeforeUnmount,
  onMounted,
  onServerPrefetch,
  ref,
  useSSRContext,
} from 'vue';
import { getActivePinia } from 'pinia';
// Le rail droit est une île React : cette vue ne garde que le point
// d'ancrage. Le globe, ses toiles et les autres vues ne changent pas de
// parent, et chaque contrôle continue d'appeler le magasin qui le possédait.
import { monterRailContexte } from '../../front/pages/context/monter.tsx';

const ancre = ref(null);
const ssrMarkup = ref('');
let demonter = () => {};

// One marker for both renderers: a server render has an SSR context even when
// a test has a DOM registered.
if (useSSRContext()) {
  // Server render: the page's markup tests read the rail from the HTML, so it
  // is rendered to a string here. The module is imported on this path only.
  onServerPrefetch(async () => {
    const { railContexteMarkup } = await import('../../front/pages/context/ssr.tsx');
    ssrMarkup.value = railContexteMarkup();
  });
} else {
  // The island is mounted once the anchor is in the page: the context
  // controls are read by name right after the views mount, so the render is
  // synchronous. The anchor draws no box.
  onMounted(() => {
    if (ancre.value) demonter = monterRailContexte(ancre.value, getActivePinia());
  });
  onBeforeUnmount(() => {
    demonter();
    demonter = () => {};
  });
}
</script>

<template>
  <div v-if="ssrMarkup" v-html="ssrMarkup"></div>
  <div v-else id="coquille-contexte" ref="ancre" style="display: contents"></div>
</template>
