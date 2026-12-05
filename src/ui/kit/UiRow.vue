<script setup>
// The one list row of the kit.
//
// A row is a leading glyph, a label with an optional meta line, and a trailing
// value or control. It replaces the hand-written `<div class="…-row"><span>` a
// dozen panels each rebuilt with slightly different heights and gaps.
//
// Slots: `leading` (an icon or a status dot), default (the label's text, when
// it is richer than a string), `trailing` (a control; `value` is the plain
// text shorthand).
const props = defineProps({
  /** The row's text; the default slot wins when both are given. */
  label: { type: String, default: '' },
  /** A second line: the source, the freshness, the unit. */
  meta: { type: String, default: '' },
  /** The trailing readout, in the data face. */
  value: { type: [String, Number], default: '' },
  /** Marks the current row in a list (also sets `aria-current`). */
  selected: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
  /** The row itself is the control: role, tab stop and hover. */
  interactive: { type: Boolean, default: false },
  /** The root element: `li` inside a list, `div` elsewhere. */
  tag: { type: String, default: 'div' },
});
</script>

<template>
  <component
    :is="props.tag"
    class="ui-row"
    :class="{
      'ui-row--interactive': props.interactive,
      'ui-row--selected': props.selected,
      'ui-row--disabled': props.disabled,
    }"
    :aria-current="props.selected ? 'true' : undefined"
    :aria-disabled="props.disabled ? 'true' : undefined"
    :role="props.interactive ? 'button' : undefined"
    :tabindex="props.interactive && !props.disabled ? 0 : undefined"
  >
    <span v-if="$slots.leading" class="ui-row__leading">
      <slot name="leading" />
    </span>
    <span class="ui-row__text">
      <span class="ui-row__label"
        ><slot>{{ props.label }}</slot></span
      >
      <span v-if="props.meta" class="ui-row__meta">{{ props.meta }}</span>
    </span>
    <span v-if="props.value !== ''" class="ui-row__value">{{
      props.value
    }}</span>
    <span v-if="$slots.trailing" class="ui-row__trailing">
      <slot name="trailing" />
    </span>
  </component>
</template>

<style scoped>
.ui-row {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-width: 0;
  min-height: var(--target-fine);
  padding: var(--space-1) var(--space-2);
  border-radius: var(--radius-row);
  color: var(--text-body);
  font: var(--type-weight-regular) var(--type-size-footnote) /
    var(--type-leading-body) var(--type-family-body);
  transition: background var(--motion-fast) var(--motion-curve);
}

.ui-row + .ui-row {
  box-shadow: inset 0 1px 0 var(--hairline);
}

.ui-row--interactive {
  cursor: pointer;
}

.ui-row--interactive:hover {
  background: var(--surface-fill);
}

.ui-row--selected {
  background: var(--accent-fill);
}

.ui-row--disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

@media (pointer: coarse) {
  .ui-row {
    min-height: var(--target-touch);
  }
}

.ui-row__leading,
.ui-row__trailing {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  gap: var(--space-1);
  color: var(--text-muted);
}

.ui-row__text {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.ui-row__label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ui-row__meta {
  color: var(--text-muted);
  font: var(--type-weight-regular) var(--type-size-caption) / 1.3
    var(--type-family-data);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ui-row__value {
  flex: 0 0 auto;
  color: var(--text-body);
  font: var(--type-weight-medium) var(--type-size-caption) / 1.3
    var(--type-family-data);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

@media (prefers-reduced-motion: reduce) {
  .ui-row {
    transition: none;
  }
}

@media (forced-colors: active) {
  .ui-row--selected {
    outline: 1px solid Highlight;
  }
}
</style>
