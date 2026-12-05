<script setup>
// The one action strip of the kit.
//
// Panels each laid out their search field, filters and buttons with their own
// flex rules, so a narrow rail wrapped the wrong row or overflowed. A toolbar
// wraps as a unit: the leading controls shrink, the actions keep their size,
// and the whole strip becomes a sticky header when asked.
//
// Slots: default (search, filters, segments), `actions` (buttons on the end).
const props = defineProps({
  /** The strip's accessible name, e.g. "Camera filters". */
  label: { type: String, required: true },
  /** Keep the strip on screen while the body scrolls. */
  sticky: { type: Boolean, default: false },
});
</script>

<template>
  <div
    class="ui-toolbar"
    :class="{ 'ui-toolbar--sticky': props.sticky }"
    role="toolbar"
    :aria-label="props.label"
  >
    <div class="ui-toolbar__start"><slot /></div>
    <div v-if="$slots.actions" class="ui-toolbar__actions">
      <slot name="actions" />
    </div>
  </div>
</template>

<style scoped>
.ui-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
  min-width: 0;
  padding: var(--space-1) 0;
}

.ui-toolbar--sticky {
  position: sticky;
  top: 0;
  z-index: 1;
  background: var(--surface-glass);
  backdrop-filter: blur(20px) saturate(180%);
  -webkit-backdrop-filter: blur(20px) saturate(180%);
}

.ui-toolbar__start {
  display: flex;
  flex: 1 1 12rem;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
  min-width: 0;
}

.ui-toolbar__actions {
  display: flex;
  flex: 0 0 auto;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-1);
}

@media (pointer: coarse) {
  .ui-toolbar__actions > :deep(*) {
    min-height: var(--target-touch);
  }
}

@media (prefers-reduced-transparency: reduce) {
  .ui-toolbar--sticky {
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
    background: var(--surface-solid);
  }
}
</style>
