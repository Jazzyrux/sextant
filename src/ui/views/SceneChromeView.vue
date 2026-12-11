<script setup>
import {
  onBeforeUnmount,
  onMounted,
  onServerPrefetch,
  ref,
  useSSRContext,
} from 'vue';
import { getActivePinia, storeToRefs } from 'pinia';
import { t } from '../../i18n/index.js';
import { useWorldOverlayActionsStore } from '../stores/worldOverlayActions.js';
import UiButton from '../kit/UiButton.vue';
// Les neuf surfaces de scène vivent dans leur propre composant : la coquille
// peut changer sans déplacer le conteneur du globe ni les téléportations.
import SceneSurfaces from './SceneSurfaces.vue';
// La coquille est une île React : elle lit les mêmes magasins que les vues
// Vue, et ce fichier ne garde que ce qui appartient au globe.
import { monterCoquille } from '../../front/pages/coquille/monter.tsx';

// The focusable mirror of the overlay cards the world overlay painted.
const { actions: targets, controls: overlayControls } = storeToRefs(
  useWorldOverlayActionsStore(),
);
// Each button activates the target of the list it was rendered for.
const onOverlayAction = (owner, key) => () =>
  overlayControls.value?.activate(owner, key);
// Every accepted focus rewrites the status, so the live region announces a
// repeated focus again.
const vOverlayStatus = {
  mounted(el, { value }) {
    el.textContent = value?.status ?? '';
  },
  updated(el, { value, oldValue }) {
    if (value?.announced !== oldValue?.announced || !value)
      el.textContent = value?.status ?? '';
  },
};

// The chrome's anchor. It draws no box, so the island's fixed surfaces sit
// exactly where the Vue markup put them.
//
// The island is mounted here, in setup, into a detached container that the
// template then adopts. Mounting it in `onMounted` would run inside Vue's
// post-render flush: the island's own post-render callbacks (the split-flap
// label writes its text node in one) would wait for the next tick, and the
// owners that wire themselves right after the mount would find an empty
// label. Mounted from setup, the island's flush is its own and the chrome is
// complete before the view finishes mounting.
const ancre = ref(null);
const ssrMarkup = ref('');
let demonter = () => {};
// One marker for both renderers: a server render has an SSR context even when
// a test has a DOM registered.
if (useSSRContext()) {
  // Server render: the page's markup tests read the chrome from the HTML, so
  // it is rendered to a string here. The module is imported on this path
  // only; the browser never loads it.
  onServerPrefetch(async () => {
    const { coquilleMarkup } = await import(
      '../../front/pages/coquille/ssr.tsx'
    );
    ssrMarkup.value = coquilleMarkup(getActivePinia() ?? undefined);
  });
} else {
  const conteneur = document.createElement('div');
  conteneur.id = 'coquille-react';
  conteneur.style.display = 'contents';
  // The island reads the same stores this view's app uses: the page's Pinia
  // in the browser, the test's own instance under a test.
  demonter = monterCoquille(conteneur, getActivePinia() ?? undefined);
  onMounted(() => {
    ancre.value?.replaceWith(conteneur);
  });
  onBeforeUnmount(() => {
    demonter();
    conteneur.remove();
  });
}
</script>

<template>
  <div id="cesiumContainer"></div>
  <div id="world-overlay-root" aria-hidden="true">
    <canvas id="world-overlay-canvas"></canvas>
  </div>
  <div id="world-overlay-actions" class="world-overlay-accessibility" role="region" :aria-label="t('Visible map targets')">
    <div id="world-overlay-action-list"><UiButton v-for="item in targets?.items ?? []" :key="item.key" :aria-label="item.label" :pressed="Boolean(item.selected)" :data-overlay-action-key="item.key" :onClick="onOverlayAction(targets.owner, item.key)">{{ item.label }}</UiButton></div>
    <div id="world-overlay-status" v-overlay-status="targets" role="status" aria-live="polite" aria-atomic="true"></div>
  </div>

  <!-- La coquille : barre de titre, style, actions du globe, statut, puces,
       toast, cadre d'enregistrement, orbite. Montée par React. -->
  <div v-if="ssrMarkup" v-html="ssrMarkup"></div>
  <div v-else ref="ancre" style="display: contents"></div>

  <SceneSurfaces />
</template>
