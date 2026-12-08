<script setup>
import { reactiveOmit } from '@vueuse/core';
import { cn } from 'cn';
import { MenubarLabel } from 'reka-ui';

const props = defineProps({
  asChild: { type: Boolean, required: false },
  as: { type: [String, Object, Function], required: false },
  class: {
    type: [Boolean, null, String, Object, Array],
    required: false,
    skipCheck: true,
  },
  inset: { type: Boolean, required: false },
});
const delegatedProps = reactiveOmit(props, 'class', 'inset');
</script>

<template>
  <MenubarLabel
    :data-inset="inset ? '' : undefined"
    v-bind="delegatedProps"
    :class="
      cn('px-2 py-1.5 text-sm font-medium data-[inset]:pl-8', props.class)
    "
  >
    <slot />
  </MenubarLabel>
</template>
