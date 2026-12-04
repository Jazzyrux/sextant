<script setup>
import { storeToRefs } from 'pinia';
import { t } from '../../../i18n/index.js';
import {
  MOBILE_SHEET_HANDLE_ID,
  tabCountBadge,
} from '../../mobileShell.js';
import { useDisplayStore } from '../../stores/display.js';

// The phone shell's tab bar, sheet grabber and sheet backdrop. They join the
// end of the page when the shell first publishes, after the scene's credits,
// and leave it when the shell is destroyed; desktop CSS hides them meanwhile.
const { phoneShell: phone } = storeToRefs(useDisplayStore());
</script>

<template>
  <Teleport v-if="phone" to="body">
    <div id="mobile-sheet-backdrop" :hidden="!phone.sheet"></div>
    <nav id="mobile-tab-bar" :aria-label="t('Panels')" :aria-hidden="String(!phone.enabled)">
      <button
        v-for="tab in phone.tabs"
        :key="tab.sheet"
        type="button"
        class="mobile-tab"
        :data-mobile-sheet="tab.sheet"
        :aria-expanded="String(phone.sheet === tab.sheet)"
        :aria-current="phone.sheet === tab.sheet ? 'page' : undefined"
      >
        <span class="material-symbols-outlined mobile-tab-icon" aria-hidden="true">{{ tab.icon }}</span>
        <span class="mobile-tab-label">{{ t(tab.label) }}</span>
        <span v-if="tabCountBadge(tab)" class="mobile-tab-count" aria-hidden="true">{{ tabCountBadge(tab) }}</span>
      </button>
    </nav>
    <div v-if="phone.sheet" :id="MOBILE_SHEET_HANDLE_ID" class="mobile-sheet-handle" aria-hidden="true"></div>
  </Teleport>
</template>
