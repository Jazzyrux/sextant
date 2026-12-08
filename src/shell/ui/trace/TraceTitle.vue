<script setup>
import { cn } from 'cn';

const props = defineProps({
  class: {
    type: [Boolean, null, String, Object, Array],
    required: false,
    skipCheck: true,
  },
});
</script>

<template>
  <span
    data-slot="trace-title"
    :class="cn('min-w-0 truncate motion-reduce:shimmer-none', props.class)"
  >
    <slot />
  </span>
</template>
