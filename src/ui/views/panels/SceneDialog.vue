<script setup>
import { storeToRefs } from 'pinia';
import { computed, onBeforeUnmount, onMounted, shallowRef, useTemplateRef } from 'vue';
import { t, tn } from '../../../i18n/index.js';
import UiButton from '../../kit/UiButton.vue';
import { vStatusText } from '../../rail/statusText.js';
import { useSceneSharingStore } from '../../stores/sceneSharing.js';

// One open scene sharing dialog, as src/ui/sceneSharing.js presents it. The
// parent keys this by dialog, so each one opens as a fresh modal.
//
// Composition: the native <dialog> keeps its modal semantics (showModal,
// Escape through @cancel) and takes its frame from `.director-sharing-dialog`
// in scenes.css — semantic tokens instead of the inline palette this file used
// to carry. Buttons are kit buttons; text fields and the native file row are
// the two shapes the kit does not own, so they only take a class. Keep
// `data-director-dialog` and the hooks (`item.hook`): the sharing owner and
// its tests address the dialog through them.
const props = defineProps({ view: { type: Object, required: true } });
const { controls } = storeToRefs(useSceneSharingStore());

const root = useTemplateRef('root');
onMounted(() => root.value?.showModal?.());
onBeforeUnmount(() => {
  if (root.value?.open) root.value.close();
});

const bodyItems = computed(() => props.view.items.filter((item) => item.place === 'body'));
const footerItems = computed(() => props.view.items.filter((item) => item.place === 'footer'));
// Typing reaches the item before any republish, so a field is rewritten only
// when the owner changes its value, focused or not, as the old code did.
const statusText = computed(() => ({ text: props.view.status, seq: props.view.statusSeq }));

// The browser draws a file input's button and "no file" text in its own
// language. The native input is stretched, transparent, over the whole row
// (so click, focus and drops stay native) and translated text is drawn under.
const focusedFile = shallowRef(null);
const chosenText = (item) => {
  const count = item.files.length;
  // One file shows its name, like the browser's own picker did.
  return count === 1
    ? item.files[0].name
    : count
      ? tn(count, '{count} file selected', '{count} files selected')
      : t('No file chosen');
};
const onFiles = (item, event) => controls.value?.setFiles(item.id, event.target.files ?? []);
</script>

<template>
  <dialog ref="root" data-director-dialog class="director-sharing-dialog" :aria-label="view.title" @cancel.prevent="controls?.cancel()">
    <h2 class="director-sharing-dialog__title">{{ view.title }}</h2>
    <div class="director-sharing-dialog__body">
      <template v-for="item in bodyItems" :key="item.id">
        <p v-if="item.kind === 'text'" class="director-sharing-dialog__text">{{ item.value }}</p>
        <UiButton v-else-if="item.kind === 'button'" class="director-sharing-dialog__button" :disabled="item.disabled" v-bind="item.hook ? { [item.hook]: '' } : {}" @click="controls?.click(item.id)">{{ item.label }}</UiButton>
        <label v-else-if="item.type === 'file'" class="director-sharing-dialog__file">{{ item.label }}<input type="file" class="director-sharing-dialog__file-input" :aria-label="item.label" :multiple="item.multiple" :webkitdirectory="item.directory || undefined" @change="onFiles(item, $event)" @focus="focusedFile = item.id" @blur="focusedFile = null" /><span aria-hidden="true" class="director-sharing-dialog__file-row"><span class="director-sharing-dialog__chooser" :class="{ 'is-focused': focusedFile === item.id }">{{ t('Choose files') }}</span><span>{{ chosenText(item) }}</span></span></label>
        <label v-else class="director-sharing-dialog__field">{{ item.label }}<textarea v-if="item.multiline" rows="9" dir="ltr" spellcheck="false" class="director-sharing-dialog__input director-sharing-dialog__input--multiline" :aria-label="item.label" :value="item.value" @input="controls?.setValue(item.id, $event.target.value)"></textarea><input v-else class="director-sharing-dialog__input" :type="item.type" :aria-label="item.label" :value="item.value" @input="controls?.setValue(item.id, $event.target.value)" /></label>
      </template>
    </div>
    <p role="status" class="director-sharing-dialog__status" v-status-text="statusText"></p>
    <div class="director-sharing-dialog__footer">
      <UiButton v-for="item in footerItems" :key="item.id" class="director-sharing-dialog__button" :disabled="item.disabled" :autofocus="item.autofocus || undefined" v-bind="item.hook ? { [item.hook]: '' } : {}" @click="controls?.click(item.id)">{{ item.label }}</UiButton>
    </div>
  </dialog>
</template>
