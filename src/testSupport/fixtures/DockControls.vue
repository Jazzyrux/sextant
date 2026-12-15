<script setup>
import { storeToRefs } from 'pinia';
import { msg, t } from '../../i18n/index.js';
import UiButton from '../../ui/kit/UiButton.vue';
import { useDisplayStore } from '../../ui/stores/display.js';
import { usePanelChromeStore } from '../../ui/stores/panelChrome.js';
import { usePointerReticleStore } from '../../ui/stores/pointerReticle.js';
const display = useDisplayStore();
// PanelChrome presents each tray's open and pinned state; the tray toggles
// keep its hover and focus listeners, and the pins call it.
const chrome = usePanelChromeStore();
const { panels } = storeToRefs(chrome);
/** A tray toggle's words, or `fallback` until the tray is presented. */
function trayWords(panelId, name, fallback) {
  const state = panels.value[panelId];
  if (!state) return fallback;
  return t(state.collapsed ? msg('Expand {name}') : msg('Collapse {name}'), {
    name,
  });
}
/** A pin's click: a pin never opens the tray behind it. */
function pin(event, panelId) {
  event.stopPropagation();
  chrome.act('pin', panelId);
}
// Where the user pointed while a voice turn is live (PointerReticle).
const { reticles } = storeToRefs(usePointerReticleStore());
</script>

<template>
        <button class="style-btn" data-style="thermal" @click="display.act('setStyle', 'thermal')" :title="t('Simulate FLIR-style thermal contrast. Turn up Ironbow for color.')">
          <span class="btn-icon">🌡️</span>
          <span class="btn-label">{{ t('FLIR') }}</span>
          <span class="btn-key">4</span>
        </button>
  <div id="location-bar">
        <button id="location-bar-toggle" class="dock-tray-toggle" type="button" data-dock-toggle-target="location-bar" aria-controls="location-bar-popover" :aria-expanded="String(panels['location-bar']?.collapsed === false)" :aria-label="trayWords('location-bar', t('LOCATION'), t('Expand LOCATION'))" :title="trayWords('location-bar', t('LOCATION'), t('Expand LOCATION'))">
          <span class="location-toolbar-label"><span class="dock-label-icon dock-label-icon-location" aria-hidden="true"></span>{{ t('LOCATION') }}</span>
        </button>
        <UiButton variant="icon" class="dock-pin-btn" data-pin-target="location-bar" :label="t('Pin location tray')" :title="t('Keep location tray open')" :pressed="!!panels['location-bar']?.pinned" @click="pin($event, 'location-bar')"><img src="/pin.svg" alt="" /></UiButton>
  </div>
  <Teleport to="body">
    <div v-for="reticle in reticles" :key="reticle.owner.key" class="gev-pointer-reticle" aria-hidden="true" :hidden="!reticle.visible" :data-target="reticle.target" :style="{ left: `${reticle.left}px`, top: `${reticle.top}px` }"></div>
  </Teleport>
</template>
