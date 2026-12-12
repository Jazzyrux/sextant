<script setup>
/**
 * Le panneau SOURCES du globe : il mène à la liste unique.
 *
 * SOURCES LIVE et le catalogue des flux montraient la même chose dans deux
 * panneaux. La liste fusionnée vit sur `/sources/` — une table, une logique —
 * et ce panneau garde la place et le chemin dans le globe.
 */
import { msg, t } from '../../../i18n/index.js';
import RailPanel from '../../rail/RailPanel.vue';
import { LIVE_LAYER_COUNT, LIVE_SOURCE_COUNT } from '../../../live/registry.mjs';
</script>

<template>
  <RailPanel
    id="live-sources-panel"
    class="active"
    :title="t('Sources')"
    :hint="`${LIVE_SOURCE_COUNT} sources live · ${LIVE_LAYER_COUNT} couches live · catalogue`"
    scroll
  >
    <p class="pi-muted">
      {{ msg('Une seule liste : les couches et les flux du catalogue, avec la source, la fraîcheur et l’état live en colonne.') }}
    </p>
    <p class="pi-muted">
      <a href="/sources/" target="_blank" rel="noopener">{{ msg('Ouvrir Sources →') }}</a>
    </p>
  </RailPanel>
</template>
