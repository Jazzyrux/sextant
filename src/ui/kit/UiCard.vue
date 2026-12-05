<script setup>
// The one card surface of the kit.
//
// A card is a titled surface, never a container with its own colours: the
// panel that uses it passes a kicker, a title, a meta line and its own body,
// and the card owns the frame. Every value comes from the semantic tokens in
// src/ui/styles/tokens.css, so both themes (and the dark Cyber one) follow
// without a per-card override.
//
// Slots: default (body), `actions` (top-right controls), `footer` (a row of
// actions under a hairline).
const props = defineProps({
  /** Small label above the title, uppercase by the sheet. */
  kicker: { type: String, default: '' },
  /** The card's name; omitted when the body carries its own heading. */
  title: { type: String, default: '' },
  /** One line of context (a count, a state, a source). */
  meta: { type: String, default: '' },
  /** The whole card is clickable: it gets a pointer, hover and a 44px floor. */
  interactive: { type: Boolean, default: false },
  /** Tighter padding for a card inside a rail. */
  dense: { type: Boolean, default: false },
  /** The root element, for a card that is a list item or a form section. */
  tag: { type: String, default: 'div' },
});
</script>

<template>
  <component
    :is="props.tag"
    class="ui-card"
    :class="{
      'ui-card--interactive': props.interactive,
      'ui-card--dense': props.dense,
    }"
  >
    <header
      v-if="props.kicker || props.title || props.meta || $slots.actions"
      class="ui-card__head"
    >
      <div class="ui-card__heading">
        <span v-if="props.kicker" class="ui-card__kicker">{{
          props.kicker
        }}</span>
        <span v-if="props.title" class="ui-card__title">{{ props.title }}</span>
        <span v-if="props.meta" class="ui-card__meta">{{ props.meta }}</span>
      </div>
      <div v-if="$slots.actions" class="ui-card__actions">
        <slot name="actions" />
      </div>
    </header>
    <div class="ui-card__body"><slot /></div>
    <footer v-if="$slots.footer" class="ui-card__foot">
      <slot name="footer" />
    </footer>
  </component>
</template>

<style scoped>
.ui-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  min-width: 0;
  padding: var(--space-3);
  border: 1px solid var(--hairline);
  border-radius: var(--radius-card);
  background: var(--surface-glass);
  box-shadow: var(--elevation-card);
  color: var(--text-body);
  font: var(--type-weight-regular) var(--type-size-footnote) /
    var(--type-leading-body) var(--type-family-body);
}

.ui-card--dense {
  gap: var(--space-1);
  padding: var(--space-2);
}

.ui-card--interactive {
  cursor: pointer;
  transition:
    background var(--motion-fast) var(--motion-curve),
    border-color var(--motion-fast) var(--motion-curve);
}

.ui-card--interactive:hover {
  border-color: var(--hairline-strong);
  background: var(--surface-fill-hover);
}

@media (pointer: coarse) {
  .ui-card--interactive {
    min-height: var(--target-touch);
  }
}

.ui-card__head {
  display: flex;
  align-items: flex-start;
  gap: var(--space-2);
  min-width: 0;
}

.ui-card__heading {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.ui-card__kicker {
  color: var(--text-muted);
  font: var(--type-weight-semibold) var(--type-size-caption) / 1.3
    var(--type-family-data);
  letter-spacing: var(--type-tracking-label);
  text-transform: uppercase;
}

.ui-card__title {
  color: var(--text-body);
  font: var(--type-weight-semibold) var(--type-size-footnote) / 1.35
    var(--type-family-body);
  overflow-wrap: anywhere;
}

.ui-card__meta {
  color: var(--text-muted);
  font: var(--type-weight-regular) var(--type-size-caption) / 1.3
    var(--type-family-data);
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}

.ui-card__actions {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: var(--space-1);
}

.ui-card__body {
  min-width: 0;
}

.ui-card__foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--space-2);
  padding-top: var(--space-2);
  border-top: 1px solid var(--hairline);
}

@media (prefers-reduced-motion: reduce) {
  .ui-card--interactive {
    transition: none;
  }
}

@media (forced-colors: active) {
  .ui-card {
    border-color: CanvasText;
    background: Canvas;
    box-shadow: none;
  }
}
</style>
