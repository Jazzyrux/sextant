<script setup>
import { storeToRefs } from 'pinia';
import { t } from '../../i18n/index.js';
import { useRecordingStore } from '../../ui/stores/recording.js';
import { useStatusStore } from '../../ui/stores/status.js';
import { vClassToggle } from '../../ui/rail/classToggle.js';
import SplitFlapText from '../../ui/views/panels/SplitFlapText.vue';
// The status chips, toast and FPS readout show what ShellFeedback,
// CctvControls, createToast() and createFrameRateMonitor() publish.
const { loading, traffic, cctv, toast, fps } = storeToRefs(useStatusStore());
// The safe frame a recording composes in, as RecordingControls publishes it.
const { safeFrame } = storeToRefs(useRecordingStore());
// Every show rewrites the toast's text, so the live region announces a
// repeated message again; hiding leaves it as it fades.
const vToastText = {
  mounted(el, { value }) {
    el.textContent = value?.text ?? '';
  },
  updated(el, { value, oldValue }) {
    if (value?.shown !== oldValue?.shown) el.textContent = value?.text ?? '';
  },
};
</script>

<template>
  <div id="title-bar" class="gev-title-bar">
    <p class="subtitle scene-text-holdout">{{ t('NO PLACE LEFT BEHIND') }}</p>
    <div v-if="fps" class="frame-rate-readout scene-text-holdout" :hidden="!fps.visible" :title="t('Rendered globe frames per second · toggle with `')">{{ fps.text }}</div>
  </div>
  <div id="global-loading-status" role="status" aria-live="polite" aria-atomic="true" :hidden="loading ? loading.hidden : true" :data-state="loading?.state ?? undefined">
    <SplitFlapText id="global-loading-label" :text="loading ? loading.label : t('LOADING LIVE DATA')" :stopped="!!loading?.stopped" />
    <span id="global-loading-detail">{{ loading ? loading.detail : '' }}</span>
  </div>
  <div id="traffic-sync-chip" aria-live="polite" v-class-toggle="{ visible: !!traffic?.visible }">
    <SplitFlapText id="traffic-sync-label" :text="traffic ? traffic.label : t('syncing road network')" :immediate="!!traffic?.immediate" :stopped="!!traffic?.stopped" />
    <span id="traffic-sync-progress">{{ traffic ? traffic.progress : '0%' }}</span>
  </div>
  <div id="cctv-sync-chip" aria-live="polite" v-class-toggle="{ visible: !!cctv?.visible }">
    <SplitFlapText id="cctv-sync-label" :text="cctv ? cctv.label : t('loading frames')" :immediate="!!cctv?.immediate" :stopped="!!cctv?.stopped" />
    <span id="cctv-sync-progress">{{ cctv ? cctv.progress : '0/0' }}</span>
  </div>

  <!-- Toast notification -->
  <div id="toast" v-toast-text="toast" role="status" aria-live="polite" aria-atomic="true" v-class-toggle="{ visible: !!toast?.visible }"></div>

  <!-- Safe frame guides for recording composition -->
  <div id="safe-frame-overlay" v-class-toggle="{ active: !!safeFrame, 'ratio-16-9': safeFrame === '16:9', 'ratio-9-16': safeFrame === '9:16' }">
    <div id="safe-frame-box"></div>
  </div>
</template>
