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
    data-slot="attachment-title"
    :class="
      cn(
        'font-medium block max-w-full min-w-0 truncate group-data-[state=processing]/attachment:shimmer group-data-[state=uploading]/attachment:shimmer',
        props.class,
      )
    "
  >
    <slot />
  </span>
</template>
