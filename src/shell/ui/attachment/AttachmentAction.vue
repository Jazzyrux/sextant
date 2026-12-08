<script setup>
import Button from '../button/Button.vue';

const props = defineProps({
  class: {
    type: [Boolean, null, String, Object, Array],
    required: false,
    skipCheck: true,
  },
  variant: { type: null, required: false, default: 'ghost' },
  size: { type: null, required: false, default: 'icon-xs' },
  asChild: { type: Boolean, required: false },
  as: { type: [String, Object, Function], required: false },
});
</script>

<template>
  <Button data-slot="attachment-action" :variant="variant" :size="size">
    <slot />
  </Button>
</template>
