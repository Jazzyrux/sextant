<script setup>
import { storeToRefs } from 'pinia';
import { computed, ref } from 'vue';
import { t } from '../../../i18n/index.js';
import UiBadge from '../../kit/UiBadge.vue';
import UiButton from '../../kit/UiButton.vue';
import UiChip from '../../kit/UiChip.vue';
import UiEmpty from '../../kit/UiEmpty.vue';
import UiSelect from '../../kit/UiSelect.js';
import RailPanel from '../../rail/RailPanel.vue';
import CctvCalValue from '../../cctv/CctvCalValue.vue';
import {
  cameraSourceMap,
  cctvCameraSources,
  cctvCameraStatusSummary,
  filterCctvOptions,
  readCctvCameras,
} from '../../cctv/cameraFilter.js';
import { useCctvStore } from '../../stores/cctv.js';

// The CCTV panel, rendered from what CctvControls presents and publishes;
// until it renders, the panel shows its initial markup. The controls draw
// the live video into its canvas.
//
// Composition (extend here, do not add selectors): RailPanel owns the panel
// surface and its header; the body below stacks sections in this order —
// stage (frame/video + badge + failure line), meta line, action rows,
// camera toolbar (search, source filter, clear, picker, count), toggles,
// calibration card (pose chips + save/reset), scene summary.
// Kit primitives do the shared work: UiButton for every action, UiBadge for
// the source/CAL readouts, UiChip for the health counters, UiEmpty for the
// loading, empty and error states, UiSelect for the camera picker. This file
// keeps only CCTV-specific structure; cctv.css keeps only what the kit cannot
// know (the video stage, the pose chips, the CAL badge data states).
const { view, frame, live, sourceBadge, summary, picker } = storeToRefs(
  useCctvStore(),
);
// The frame's request state, as data attributes that read "true" or are
// empty; none until the controls first publish.
const flag = (on) => (on ? 'true' : '');
const frameData = computed(() =>
  frame.value
    ? {
        'data-camera-id': frame.value.cameraId,
        'data-current-src': frame.value.currentSrc,
        'data-loading': flag(frame.value.loading),
        'data-error': flag(frame.value.error),
      }
    : {},
);

// Camera search and source filter. The picker keeps every option the controls
// published; these two fields only narrow what the select shows, and the active
// camera is always kept so a filter never blanks the selection.
const cameraQuery = ref('');
const cameraSource = ref('');
const cameraOptions = computed(() => picker.value?.options || []);
const cameraRecords = computed(() => {
  // Re-read with each publish: source labels and statuses live on the layer's
  // camera records, not on the picker's `{value, label}` options.
  if (!picker.value) return [];
  return readCctvCameras(globalThis.window);
});
const cameraSources = computed(() => cameraSourceMap(cameraRecords.value));
const cameraSourceOptions = computed(() =>
  cctvCameraSources(cameraOptions.value, cameraSources.value),
);
const activeCameraValue = computed(() => {
  const selection = picker.value?.selection;
  return selection && 'value' in selection ? String(selection.value) : '';
});
const activeCameraLabel = computed(
  () =>
    cameraOptions.value.find(
      (option) => String(option.value) === activeCameraValue.value,
    )?.label || '',
);
const visibleCameraOptions = computed(() =>
  filterCctvOptions(cameraOptions.value, {
    query: cameraQuery.value,
    source: cameraSource.value,
    sources: cameraSources.value,
    keepValue: activeCameraValue.value,
  }),
);
const cameraHealth = computed(() =>
  cctvCameraStatusSummary(cameraRecords.value),
);

function clearCameraFilters() {
  cameraQuery.value = '';
  cameraSource.value = '';
}

// Apply the controls' selection when they publish a new one, as CctvPicker
// did. The panel re-renders for unrelated reasons (a frame, the summary), so the
// directive remembers the last selection it applied: a pending pick the user
// made with the keyboard stays put until the controls answer with a new one.
const appliedPick = new WeakMap();
const applyPick = (el, binding) => {
  const selection = binding.value;
  if (!selection) return;
  if (appliedPick.get(el) === selection) return;
  appliedPick.set(el, selection);
  if ('value' in selection) {
    if (el.value !== selection.value) el.value = selection.value;
  } else if (el.selectedIndex !== selection.index)
    el.selectedIndex = selection.index;
};
const vPick = { mounted: applyPick, updated: applyPick };
</script>

<template>
<RailPanel id="cctv-panel" start-collapsed :title="t('CCTV')" sideways scroll rail-scroller>
    <div class="cyber-panel-body ui-scroll bib-contrat" data-rail-scroller>
    <div id="cctv-frame-wrap" :class="['cctv-frame-wrap', { loading: frame?.wrapLoading, 'has-frame': frame?.hasFrame }]">
      <span class="cctv-frame-caption" aria-hidden="true">{{ t('ACQUIRING FRAME') }}</span>
      <img id="cctv-frame" alt="CCTV feed frame" :class="{ active: frame?.hasFrame }" :src="frame?.src || undefined" :hidden="live" v-bind="frameData" />
      <canvas id="cctv-video" class="cctv-frame" :hidden="!live"></canvas>
    </div>
    <UiBadge id="cctv-source-badge" role="status" aria-live="polite" :data-frame-state="sourceBadge?.state">{{ sourceBadge?.label ?? t('SOURCE · UNKNOWN') }}</UiBadge>
    <UiEmpty v-if="frame?.error" id="cctv-frame-error" class="cctv-frame-error" role="alert" :title="activeCameraLabel ? `${activeCameraLabel} · ${t('Source unavailable')}` : t('Source unavailable')" />
    <div id="cctv-meta">{{ view?.meta ?? t('Enable CCTV to load camera intersections') }}</div>
    <div class="cctv-controls">
      <UiButton class="scene-btn" :pressed="Boolean(view?.enabled)" pressed-class="active" id="cctv-enable-btn">{{ view?.enabled ? t('CCTV ON') : t('CCTV OFF') }}</UiButton>
      <UiButton id="cctv-nearest-btn" type="button" class="gev-action-button scene-btn" :disabled="view?.navDisabled">{{ t('NEAREST') }}</UiButton>
    </div>
    <div class="cctv-camera-block">
      <div class="cctv-camera-tools">
        <input id="cctv-camera-search" class="gev-field cctv-camera-search" type="search" autocomplete="off" :placeholder="t('Search')" :aria-label="t('CCTV camera')" v-model="cameraQuery" :disabled="!cameraOptions.length" />
        <select v-if="cameraSourceOptions.length > 1" id="cctv-camera-source" class="gev-field cctv-camera-source" :aria-label="t('Source')" v-model="cameraSource">
          <option value="">—</option>
          <option v-for="source in cameraSourceOptions" :key="source" :value="source">{{ source }}</option>
        </select>
        <UiButton v-if="cameraQuery || cameraSource" id="cctv-camera-clear" type="button" class="gev-action-button scene-btn" @click="clearCameraFilters">{{ t('Clear') }}</UiButton>
      </div>
      <div class="cctv-controls">
        <UiButton id="cctv-prev-btn" type="button" class="gev-action-button scene-btn" :disabled="view?.navDisabled">{{ t('PREV') }}</UiButton>
        <UiSelect v-pick="picker?.selection" id="cctv-camera-select" class="gev-field" :aria-label="t('CCTV camera')" aria-describedby="cctv-camera-count" aria-keyshortcuts="ArrowUp ArrowDown Home End Enter" :disabled="!cameraOptions.length || Boolean(picker?.disabled)"
          ><option
            v-for="option in visibleCameraOptions"
            :key="option.value"
            :value="option.value"
            >{{ option.label }}</option
          ><option v-if="picker?.note" value="" disabled data-cctv-outside>{{
            picker.note
          }}</option></UiSelect
        >
        <UiButton id="cctv-next-btn" type="button" class="gev-action-button scene-btn" :disabled="view?.navDisabled">{{ t('NEXT') }}</UiButton>
      </div>
      <div id="cctv-camera-count" class="cctv-camera-count" role="status" aria-live="polite">
        <span class="cctv-camera-count-filtered" :title="t('Cameras')">{{ visibleCameraOptions.length }} / {{ cameraOptions.length }}</span>
        <span v-if="cameraHealth.total" class="cctv-camera-health">
          <UiChip class="cctv-camera-health-ok" mono :title="t('Source')">{{ cameraHealth.ok }}</UiChip>
          <UiChip class="cctv-camera-health-failed" mono :title="t('Source unavailable')">{{ cameraHealth.failed }}</UiChip>
        </span>
      </div>
      <UiEmpty v-if="!picker" class="cctv-camera-empty" :title="t('LOADING')" />
      <UiEmpty v-else-if="!cameraOptions.length" class="cctv-camera-empty" role="status" :title="view?.enabled ? t('No cameras available in catalog.') : t('Enable CCTV to load camera intersections')" />
    </div>
    <div class="cctv-controls">
      <UiButton id="cctv-focus-btn" type="button" class="gev-action-button scene-btn" :disabled="view?.focusDisabled">{{ t('FOCUS') }}</UiButton>
      <UiButton class="scene-btn" :pressed="Boolean(view?.coverage.active)" pressed-class="active" id="cctv-coverage-btn" :disabled="view?.toggleDisabled">{{ view?.coverage.text ?? t('COVERAGE OFF') }}</UiButton>
      <UiButton class="scene-btn" :pressed="Boolean(view?.autoHop.active)" pressed-class="active" id="cctv-auto-hop-btn" :disabled="view?.toggleDisabled">{{ view?.autoHop.text ?? t('AUTO HOP OFF') }}</UiButton>
    </div>
    <div class="cctv-controls">
      <UiButton class="scene-btn" :pressed="Boolean(view?.projection.active)" pressed-class="active" id="cctv-projection-btn" :disabled="view?.toggleDisabled">{{ view?.projection.text ?? t('PROJECTION ON') }}</UiButton>
      <UiBadge id="cctv-quality-chip" class="gev-status-badge--box" :data-cal-badge="view?.quality.calBadge">{{ view?.quality.label ?? t('CAL · {badge}', { badge: '--' }) }}</UiBadge>
    </div>
    <div class="cctv-calibration-block">
      <div class="cctv-calibration-header">
        <div class="cctv-summary-label">{{ t('CALIBRATION') }}</div>
        <UiButton class="scene-btn" :pressed="Boolean(view?.calibration.adjust.active)" pressed-class="active" id="cctv-adjust-btn" :title="t('Drag the camera in the world: rings rotate, arrows move, handles set range/FOV')" :disabled="view?.calibration.disabled">{{ view?.calibration.adjust.text ?? t('ADJUST') }}</UiButton>
      </div>
      <div id="cctv-cal-readout" class="cctv-cal-readout" :aria-label="t('Camera pose — click a value to type')">
        <CctvCalValue field="heading" label="HDG" :title="t('Heading (compass °) — click to type')" />
        <CctvCalValue field="pitch" label="PITCH" :title="t('Pitch (° up/down) — click to type')" />
        <CctvCalValue field="fov" label="FOV" :title="t('Horizontal FOV (°) — click to type')" />
        <CctvCalValue field="range" label="RANGE" :title="t('Range / monitor-plane distance (m) — click to type')" />
        <CctvCalValue field="height" label="HGT" :title="t('Mount height above ground (m) — click to type')" />
        <CctvCalValue field="north" label="ΔN" :title="t('North offset from catalog position (m) — click to type')" />
        <CctvCalValue field="east" label="ΔE" :title="t('East offset from catalog position (m) — click to type')" />
      </div>
      <div class="cctv-controls cctv-calibration-actions">
        <UiButton id="cctv-calib-save-btn" type="button" class="gev-action-button scene-btn" :disabled="view?.calibration.disabled">{{ t('SAVE CAL') }}</UiButton>
        <UiButton id="cctv-calib-reset-btn" type="button" class="gev-action-button scene-btn" :disabled="view?.calibration.disabled">{{ t('RESET CAL') }}</UiButton>
      </div>
    </div>
    <div class="cctv-summary-label">{{ t('SCENE SUMMARY') }}</div>
    <div id="cctv-summary">{{ summary ?? t('Enable CCTV to start camera-linked intelligence summaries.') }}</div>
    </div>
</RailPanel>
</template>

<style scoped>
/* Le corps est un bloc du flux : il occupe la largeur du panneau et rien ne
 * sort de son cadre. Les rangées d'actions se replient au lieu de déborder
 * dans une colonne de 300px. */
.cyber-panel-body {
  inline-size: 100%;
  max-inline-size: 100%;
  min-inline-size: 0;
  box-sizing: border-box;
  overflow-x: clip;
}
.cctv-controls,
.cctv-camera-tools {
  flex-wrap: wrap;
  min-inline-size: 0;
}
.cctv-camera-tools > *,
.cctv-controls > * {
  min-inline-size: 0;
  max-inline-size: 100%;
}
.cctv-frame-wrap {
  max-inline-size: 100%;
}
.cctv-cal-readout {
  grid-template-columns: repeat(auto-fit, minmax(64px, 1fr));
}
</style>
