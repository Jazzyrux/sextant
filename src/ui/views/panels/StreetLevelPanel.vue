<script setup>
import {
  onBeforeUnmount,
  onMounted,
  onServerPrefetch,
  ref,
  useSSRContext,
} from 'vue';
import { storeToRefs } from 'pinia';
import { getActivePinia } from 'pinia';
import { computed } from 'vue';
import { t } from '../../../i18n/index.js';
import UiButton from '../../kit/UiButton.vue';
import RailPanel from '../../rail/RailPanel.vue';
import { useStreetLevelStore } from '../../stores/streetLevel.js';
// Le corps du panneau est une île React : la coquille RailPanel reste la même
// (en-tête, pastille d'état, repli, cadre) et le corps garde ses identifiants.
import { monterStreetLevel } from '../../../front/pages/street-level/monter.tsx';

const store = useStreetLevelStore();
const { view } = storeToRefs(store);

const status = computed(
  () =>
    view.value?.status ?? {
      text: t('OFF'),
      tone: '',
      pressed: false,
      title: t('Turn Street Level on or off'),
    },
);

const ancre = ref(null);
const ssrMarkup = ref('');
let demonter = () => {};

if (useSSRContext()) {
  // Server render: the page's markup tests read the panel body from the HTML.
  onServerPrefetch(async () => {
    const { streetLevelMarkup } = await import(
      '../../../front/pages/street-level/ssr.tsx'
    );
    ssrMarkup.value = streetLevelMarkup();
  });
} else {
  onMounted(() => {
    if (ancre.value) demonter = monterStreetLevel(ancre.value, getActivePinia());
  });
  onBeforeUnmount(() => {
    demonter();
    demonter = () => {};
  });
}
</script>

<template>
  <RailPanel id="street-level-panel" start-collapsed :data-sl-enabled="view ? String(view.enabled) : undefined" :title="t('STREET LEVEL')" sideways scroll rail-scroller>
    <template #actions><UiButton id="sl-status" :class="`sl-status${status.tone ? ` is-${status.tone}` : ''}`" :pressed="Boolean(status.pressed)" :title="status.title">{{ status.text }}</UiButton></template>
    <div v-if="ssrMarkup" v-html="ssrMarkup"></div>
    <div v-else id="coquille-street-level" ref="ancre" style="display: contents"></div>
  </RailPanel>
</template>
