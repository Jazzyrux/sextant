<script setup>
import { storeToRefs } from 'pinia';
import { computed } from 'vue';
import { t } from '../../../i18n/index.js';
import UiButton from '../../kit/UiButton.vue';
import { useSceneInteractionsStore } from '../../stores/sceneInteractions.js';

// The active shot's Scene actions panel, inside the viewer's container, as
// the scene interactions owner (src/scenes/interactions.js) presents it.
//
// Composition: the surface's frame, position and type come from
// `.director-interactions` in scenes.css (semantic tokens, no inline palette);
// every action is a kit button, which owns the pressed/disabled semantics and
// the 44px touch target. Keep `data-director-*` hooks untouched: the
// interactions owner and its tests address the panel through them.
const { panel, controls } = storeToRefs(useSceneInteractionsStore());

// Each button keeps the panel it was rendered for, so one left over from an
// earlier panel cannot run the current actions. The owner is captured in the
// item object at render time: a stale, detached button still carries the old
// owner and is ignored by the store.
const items = computed(() =>
  (panel.value?.items ?? []).map((item) => ({
    id: item.id,
    label: item.label,
    owner: panel.value.owner,
  })),
);
const onAction = (item) => controls.value?.dispatch(item.id, item.owner);
</script>

<template>
  <Teleport v-if="panel" :to="panel.container">
    <section
      :key="panel.id"
      data-director-interactions=""
      class="director-interactions"
      :aria-label="t('Scene actions')"
    >
      <strong>{{ t('Scene actions') }}</strong>
      <p role="status">{{ panel.status }}</p>
      <UiButton
        v-for="item in items"
        :key="item.id"
        class="director-interactions__action"
        :data-director-action="item.id"
        :disabled="panel.busy"
        :pressed="panel.selected === item.id"
        pressed-class="is-selected"
        @click="onAction(item)"
      >{{ item.label }}</UiButton>
      <div data-director-action-card="" class="director-action-card"><template v-if="panel.card"><p>{{ panel.card.text }}</p><a v-if="panel.card.url" :href="panel.card.url" target="_blank" rel="noopener noreferrer" class="director-action-card__link">{{ t('Source') }}</a></template></div>
    </section>
  </Teleport>
</template>
