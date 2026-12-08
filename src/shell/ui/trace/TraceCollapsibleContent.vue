<script setup>
import { reactiveOmit } from '@vueuse/core';
import { cn } from 'cn';
import { CollapsibleContent } from '@/shell/ui/collapsible';

const props = defineProps({
  forceMount: { type: Boolean, required: false },
  asChild: { type: Boolean, required: false },
  as: { type: [String, Object, Function], required: false },
  class: {
    type: [Boolean, null, String, Object, Array],
    required: false,
    skipCheck: true,
  },
});

const delegatedProps = reactiveOmit(props, 'class');
</script>

<template>
  <CollapsibleContent
    data-slot="trace-collapsible-content"
    v-bind="delegatedProps"
    class="duration-200 min-w-0 overflow-hidden data-[state=closed]:animate-collapsible-up data-[state=open]:animate-collapsible-down"
  >
    <div
      data-slot="trace-collapsible-content-inner"
      :class="
        cn(
          'mt-2 mb-1 ml-[calc(--spacing(2)-1px)] border-l pr-1 pl-4 leading-relaxed min-w-0 wrap-break-word text-muted-foreground',
          props.class,
        )
      "
    >
      <slot />
    </div>
  </CollapsibleContent>
</template>
