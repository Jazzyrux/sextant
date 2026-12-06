<script setup>
// A pressable command of a bar's sub-bar: an optional glyph, a status dot and
// a label. A chip that cannot be pressed is UiChip; this one always answers.
//
// `pressed` carries the accessible pressed state for a command that toggles a
// surface (`null` when the command does not toggle anything); `live` paints the
// dot for a command whose thing is running, and never replaces the label.
// The default slot replaces the visible label (a caller may shorten it or hide
// it on a phone) while `label` stays the accessible name.
const props = defineProps({
  label: { type: String, required: true },
  /** A material-symbols glyph shown before the label. */
  icon: { type: String, default: '' },
  /** The pressed state of a toggle command, or null for a plain command. */
  pressed: { type: [Boolean, null], default: null },
  /** Draws the live dot: this command's thing is running. */
  live: { type: Boolean, default: false },
  /** The hover title, when it says more than the label. */
  hint: { type: String, default: '' },
});
defineEmits(['click']);
</script>

<template>
  <button
    class="ui-bar__action ui-focus"
    type="button"
    :class="{ 'ui-bar__action--live': props.live }"
    :aria-pressed="props.pressed === null ? undefined : String(props.pressed)"
    :title="props.hint || undefined"
    @click="$emit('click', $event)"
  >
    <span v-if="props.live" class="ui-bar__dot" aria-hidden="true"></span>
    <span v-if="props.icon" class="ui-bar__action-icon" aria-hidden="true">{{
      props.icon
    }}</span>
    <span class="ui-bar__action-label"
      ><slot>{{ props.label }}</slot></span
    >
  </button>
</template>
