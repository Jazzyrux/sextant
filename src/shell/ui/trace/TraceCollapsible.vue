<script setup>
import { reactiveOmit } from '@vueuse/core';
import { cn } from 'cn';
import { useForwardPropsEmits } from 'reka-ui';
import { Collapsible } from '@/shell/ui/collapsible';

const props = defineProps({
  defaultOpen: { type: Boolean, required: false },
  open: { type: Boolean, required: false },
  disabled: { type: Boolean, required: false },
  unmountOnHide: { type: Boolean, required: false },
  asChild: { type: Boolean, required: false },
  as: { type: [String, Object, Function], required: false },
  class: {
    type: [Boolean, null, String, Object, Array],
    required: false,
    skipCheck: true,
  },
});
const emits = defineEmits(['update:open']);

const delegatedProps = reactiveOmit(props, 'class');
const forwarded = useForwardPropsEmits(delegatedProps, emits);
</script>

<template>
  <Collapsible
    v-slot="slotProps"
    data-slot="trace-collapsible"
    v-bind="forwarded"
    :class="cn('flex w-full min-w-0 flex-col', props.class)"
  >
    <slot v-bind="slotProps" />
  </Collapsible>
</template>
