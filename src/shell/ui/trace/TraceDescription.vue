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
    data-slot="trace-description"
    :class="cn('shrink-0 text-muted-foreground/70 tabular-nums', props.class)"
  >
    <slot />
  </span>
</template>
