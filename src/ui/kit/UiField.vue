<script setup>
// The one labelled form control wrapper of the kit.
//
// The wrapper owns the label, the hint and the error line, and hands the
// control the ids it must reference: a panel no longer repeats
// `aria-describedby` wiring by hand (and no longer forgets it).
//
// The default slot is scoped:
//   <UiField label="Token" v-slot="{ id, describedBy, invalid, required }">
//     <input :id="id" :aria-describedby="describedBy" :aria-invalid="invalid" :required="required" />
//   </UiField>
import { computed, useId } from 'vue';

const props = defineProps({
  /** The visible label; also the control's accessible name. */
  label: { type: String, required: true },
  /** A permanent help line under the control. */
  hint: { type: String, default: '' },
  /** An error line; its presence marks the field invalid. */
  error: { type: String, default: '' },
  required: { type: Boolean, default: false },
  /** A stable id, when the caller needs to address the control. */
  id: { type: String, default: '' },
});

const generated = useId();
const controlId = computed(() => props.id || `ui-field-${generated}`);
const hintId = computed(() => `${controlId.value}-hint`);
const errorId = computed(() => `${controlId.value}-error`);
const invalid = computed(() => Boolean(props.error));
const describedBy = computed(() => {
  const ids = [];
  if (props.hint) ids.push(hintId.value);
  if (props.error) ids.push(errorId.value);
  return ids.length ? ids.join(' ') : undefined;
});
</script>

<template>
  <div class="ui-field" :class="{ 'ui-field--invalid': invalid }">
    <label class="ui-field__label" :for="controlId">
      {{ props.label
      }}<span
        v-if="props.required"
        class="ui-field__required"
        aria-hidden="true"
        >*</span
      >
    </label>
    <slot
      :id="controlId"
      :described-by="describedBy"
      :invalid="invalid"
      :required="props.required"
    />
    <p v-if="props.hint" :id="hintId" class="ui-field__hint">
      {{ props.hint }}
    </p>
    <p v-if="props.error" :id="errorId" class="ui-field__error" role="alert">
      {{ props.error }}
    </p>
  </div>
</template>

<style scoped>
.ui-field {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  min-width: 0;
}

.ui-field__label {
  color: var(--text-muted);
  font: var(--type-weight-semibold) var(--type-size-caption) / 1.3
    var(--type-family-data);
  letter-spacing: var(--type-tracking-label);
  text-transform: uppercase;
}

.ui-field__required {
  margin-inline-start: 2px;
  color: var(--state-danger);
}

.ui-field__hint,
.ui-field__error {
  font: var(--type-weight-regular) var(--type-size-caption) / 1.35
    var(--type-family-body);
  overflow-wrap: anywhere;
}

.ui-field__hint {
  color: var(--text-muted);
}

.ui-field__error {
  color: var(--state-danger);
}

@media (forced-colors: active) {
  .ui-field__error {
    color: LinkText;
  }
}
</style>
