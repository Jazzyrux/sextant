<script setup>
import { storeToRefs } from 'pinia';
import { useWindInspectionStore } from '../../stores/windInspection.js';

// The inspected wind point, inside the container the wind layer renders in,
// where the marker owner (src/layers/wind/inspectionMarker.js) places it.
const { marker } = storeToRefs(useWindInspectionStore());

// The marker is pure geometry over the globe, so it declares no colour of its
// own: the ring, its halo and the accent all come from the theme tokens.
const markerStyle =
  'position:absolute;width:18px;height:18px;border:2px solid var(--text-on-accent);border-radius:50%;box-shadow:0 0 0 2px var(--surface-solid),0 0 0 5px color-mix(in oklab, var(--accent-ink) 35%, transparent);transform:translate(-50%,-50%);pointer-events:none;z-index:150;';
</script>

<template>
  <Teleport v-if="marker" :to="marker.container">
    <div class="gev-wind-inspection-marker" aria-hidden="true" :hidden="!marker.visible" :style="[markerStyle, { left: `${marker.left}px`, top: `${marker.top}px` }]"></div>
  </Teleport>
</template>
