<script setup>
import {
  onBeforeUnmount,
  onMounted,
  onServerPrefetch,
  ref,
  useSSRContext,
} from 'vue';
// La barre de chat est une île React : cette vue ne garde que le point
// d'ancrage. Le globe, ses toiles et les autres vues ne changent pas de
// parent, et la barre continue d'appeler les mêmes routes du serveur.
import { monterBarreChat } from '../../front/pages/chat/monter.tsx';

const ancre = ref(null);
const ssrMarkup = ref('');
let demonter = () => {};

// One marker for both renderers: a server render has an SSR context even when
// a test has a DOM registered.
if (useSSRContext()) {
  // Server render: the page's markup tests read the bar from the HTML, so it
  // is rendered to a string here. The module is imported on this path only.
  onServerPrefetch(async () => {
    const { barreChatMarkup } = await import(
      '../../front/pages/chat/ssr.tsx'
    );
    ssrMarkup.value = barreChatMarkup();
  });
} else {
  // The island is mounted once the anchor is in the page: React only attaches
  // its listeners and effects for a connected container. The anchor draws no
  // box, so the bar's fixed surface sits where it did.
  onMounted(() => {
    if (ancre.value) demonter = monterBarreChat(ancre.value);
  });
  onBeforeUnmount(() => {
    demonter();
    demonter = () => {};
  });
}
</script>

<template>
  <div v-if="ssrMarkup" v-html="ssrMarkup"></div>
  <div v-else id="coquille-chat" ref="ancre" style="display: contents"></div>
</template>
