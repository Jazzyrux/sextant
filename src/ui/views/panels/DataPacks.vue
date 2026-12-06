<script setup>
import { storeToRefs } from 'pinia';
import { t } from '../../../i18n/index.js';
import { useDataPacksStore } from '../../stores/dataPacks.js';

// The loaded data packs' attribution cards, one panel per set of data-pack
// presentations (src/scenes/dataPacks/presentation.js), inside the viewer's
// container.
//
// Composition: the stack and each card are styled by `.director-packs` and
// `.director-pack-card` in scenes.css (tokens only); a card's media player is
// a kit-sized 240px box through `.director-pack-media`. The `data-director-*`
// hooks stay: the presentation owner and its tests find the cards by them.
const { panels } = storeToRefs(useDataPacksStore());

// A removed player stops and lets go of its media, which a detached
// element would otherwise keep playing. This runs as Vue renders the
// removal, in the same task as the dispose that removed it.
const vPackMedia = {
  beforeUnmount(el) {
    el.pause();
    el.removeAttribute('src');
    el.load();
  },
};
</script>

<template>
  <Teleport v-for="panel in panels" :key="panel.key" :to="panel.container">
    <div data-director-packs="" class="director-packs"><section v-for="card in panel.cards" :key="card.key" :data-director-pack="card.id" class="director-pack-card"><div class="director-pack-card__title">{{ card.title }}</div><a v-if="card.url" :href="card.url" target="_blank" rel="noopener noreferrer" class="director-pack-card__link">{{ t('Source') }}</a><video v-if="card.media?.kind === 'video'" v-pack-media controls preload="none" class="director-pack-media" :src="card.media.src"></video><audio v-else-if="card.media?.kind === 'audio'" v-pack-media controls preload="none" class="director-pack-media" :src="card.media.src"></audio></section></div>
  </Teleport>
</template>
