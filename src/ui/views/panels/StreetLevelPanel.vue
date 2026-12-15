<script setup>
import { storeToRefs } from 'pinia';
import { computed } from 'vue';
import { t } from '../../../i18n/index.js';
import UiButton from '../../kit/UiButton.vue';
import RailPanel from '../../rail/RailPanel.vue';
import { useStreetLevelStore } from '../../stores/streetLevel.js';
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
</script>

<template>
  <RailPanel id="street-level-panel" start-collapsed :data-sl-enabled="view ? String(view.enabled) : undefined" :title="t('STREET LEVEL')" sideways scroll rail-scroller>
    <template #actions><UiButton id="sl-status" :class="`sl-status${status.tone ? ` is-${status.tone}` : ''}`" :pressed="Boolean(status.pressed)" :title="status.title">{{ status.text }}</UiButton></template>
    <a href="/">Ouvrir le globe ATLAS</a>
  </RailPanel>
</template>
