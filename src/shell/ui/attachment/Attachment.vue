<script setup>
import { cn } from 'cn';
import { attachmentVariants } from '.';

const props = defineProps({
  size: { type: null, required: false, default: 'default' },
  orientation: { type: null, required: false, default: 'horizontal' },
  state: { type: String, required: false, default: 'done' },
  class: {
    type: [Boolean, null, String, Object, Array],
    required: false,
    skipCheck: true,
  },
});
</script>

<template>
  <div
    data-slot="attachment"
    :data-state="state"
    :data-size="size"
    :data-orientation="orientation"
    :class="cn(attachmentVariants({ size, orientation }), props.class)"
  >
    <slot />
  </div>
</template>
