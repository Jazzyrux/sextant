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
    data-slot="attachment-description"
    :class="
      cn(
        'mt-0.5 text-xs block min-w-0 truncate text-muted-foreground group-data-[state=error]/attachment:text-destructive/80',
        'max-w-full',
        props.class,
      )
    "
  >
    <slot />
  </span>
</template>
