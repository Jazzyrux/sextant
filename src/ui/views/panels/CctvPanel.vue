<script setup>
import { t } from '../../../i18n/index.js';
import RailPanel from '../../rail/RailPanel.vue';
</script>

<template>
  <RailPanel id="cctv-panel" start-collapsed :title="t('CCTV')" sideways scroll rail-scroller>
    <a href="/#Sources">Consulter les sources ATLAS</a>
  </RailPanel>
</template>
