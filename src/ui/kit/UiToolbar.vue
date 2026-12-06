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
