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
