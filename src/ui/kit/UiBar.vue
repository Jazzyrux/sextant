<script setup>
// The one command bar of the kit: a field row, and under it its commands.
//
// A bar used to be a single wrapping flex line, so a long field and three
// command chips competed for the same row: the field collapsed to 4px, its
// placeholder was cut mid-word and the chips hung past the right edge of a
// phone. The anatomy is fixed here instead of in every caller:
//   row 1  `.ui-bar__row`      mark, field, submit, window controls
//   row 2  `.ui-bar__actions`  the commands, behind a hairline
// Neither row overflows: the row wraps, the field has a floor and may shrink,
// the commands keep their size.
//
// Slots: default (row 1), `actions` (row 2). The sub-bar is drawn only when
// `actions` is filled, so a bar without commands is one line tall.
const props = defineProps({
  /** The bar's accessible name, already translated. */
  label: { type: String, required: true },
});
</script>

<template>
  <div class="ui-bar" role="group" :aria-label="props.label">
    <div class="ui-bar__row"><slot /></div>
    <div v-if="$slots.actions" class="ui-bar__actions">
      <slot name="actions" />
    </div>
  </div>
</template>
