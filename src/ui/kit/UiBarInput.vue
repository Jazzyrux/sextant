<script setup>
// The field of a command bar: one line, no frame of its own (the bar draws the
// material), a real accessible name and a floor before it may shrink.
//
// `v-model` is the text; the bar's form owns submission. The label is required
// because a bar field has no visible caption: without it the input is an
// unlabelled text box.
import { useId } from 'vue';

const props = defineProps({
  modelValue: { type: String, default: '' },
  /** The control's accessible name, already translated. */
  label: { type: String, required: true },
  placeholder: { type: String, default: '' },
  maxlength: { type: Number, default: 2000 },
});
const emit = defineEmits(['update:modelValue']);
const id = useId();

const onInput = (event) => emit('update:modelValue', event.target.value);
</script>

<template>
  <input
    :id="id"
    class="ui-bar__input"
    type="text"
    :value="props.modelValue"
    :aria-label="props.label"
    :placeholder="props.placeholder"
    :maxlength="props.maxlength"
    autocomplete="off"
    @input="onInput"
  />
</template>
