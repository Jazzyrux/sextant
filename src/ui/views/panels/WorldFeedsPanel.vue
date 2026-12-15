<script setup>
import { computed } from 'vue';
import { storeToRefs } from 'pinia';
import RailPanel from '../../rail/RailPanel.vue';
import { t } from '../../../i18n/index.js';
import { useWorldFeedsStore } from '../../stores/worldFeeds.js';
const { hint } = storeToRefs(useWorldFeedsStore());
const infobulle = computed(
  () => hint.value || t('catalogue des couches et des flux'),
);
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
    <a href="/#Sources">Consulter les sources ATLAS</a>
  </RailPanel>
</template>
