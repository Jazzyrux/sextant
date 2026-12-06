<script setup>
// The one modal surface of the kit.
//
// It draws the shared overlay primitives (src/ui/styles/overlay-layer.css) and
// hands the behaviour to the single runtime the three legacy dialogs also use
// (src/ui/overlayRuntime.js): focus enters, Tab cycles inside, Escape closes,
// the page behind is inert and does not scroll, focus returns to the trigger.
// A panel therefore declares a dialog instead of re-implementing one.
//
// Slots: default (body), `footer` (actions).
import { nextTick, onBeforeUnmount, ref, useId, watch } from 'vue';
import { t } from '../../i18n/index.js';
import { bind } from '../overlayRuntime.js';

const props = defineProps({
  /** Two-way: the dialog is mounted and bound while true. */
  open: { type: Boolean, default: false },
  /** The heading; also the dialog's accessible name. */
  title: { type: String, required: true },
  /** A small label above the heading. */
  kicker: { type: String, default: '' },
  /** One explanatory line under the heading. */
  subtitle: { type: String, default: '' },
  /** Escape, the scrim and the close button dismiss it. */
  dismissible: { type: Boolean, default: true },
  /** Overrides the shared panel width, e.g. `min(960px, 100%)`. */
  width: { type: String, default: '' },
  /** The element focused on open; defaults to the first focusable. */
  initialFocus: { type: Object, default: null },
});
const emit = defineEmits(['update:open', 'close']);

const root = ref(null);
const titleId = `ui-dialog-title-${useId()}`;
let binding = null;

function detach() {
  binding?.destroy();
  binding = null;
}

function requestClose() {
  if (!props.dismissible) return;
  emit('update:open', false);
  emit('close');
}

async function attach() {
  await nextTick();
  detach();
  binding = bind(root.value, {
    onClose: requestClose,
    initialFocus: props.initialFocus,
  });
}

watch(
  () => props.open,
  (open) => (open ? attach() : detach()),
  { immediate: true },
);

onBeforeUnmount(detach);

defineExpose({ close: requestClose });
</script>

<template>
  <!-- A dialog must not be opened from inside a panel: a panel is an isolated
       stacking context with its own overflow, and the modal plane would only
       be local there. Render this component from the shell (next to the other
       overlays), where it is a direct child of <body>. -->
  <div
    v-if="props.open"
    ref="root"
    class="ui-overlay is-open"
    role="dialog"
    aria-modal="true"
    :aria-labelledby="titleId"
  >
    <div class="ui-overlay__scrim" @click="requestClose"></div>
    <div
      class="ui-overlay__panel"
      :style="props.width ? { '--overlay-width': props.width } : null"
    >
      <header class="ui-overlay__header">
        <div class="ui-overlay__heading">
          <span v-if="props.kicker" class="ui-overlay__kicker">{{
            props.kicker
          }}</span>
          <h2 :id="titleId" class="ui-overlay__title">{{ props.title }}</h2>
          <p v-if="props.subtitle" class="ui-overlay__subtitle">
            {{ props.subtitle }}
          </p>
        </div>
        <button
          v-if="props.dismissible"
          type="button"
          class="ui-overlay__close"
          :aria-label="t('Close')"
          @click="requestClose"
        >
          ✕
        </button>
      </header>
      <div class="ui-overlay__body"><slot /></div>
      <footer v-if="$slots.footer" class="ui-overlay__footer">
        <slot name="footer" />
      </footer>
    </div>
  </div>
</template>
