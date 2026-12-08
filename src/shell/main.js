import { createApp } from 'vue';

import './index.css';
import App from './App.vue';
import { mountMapScene } from './map.js';
import { loadSiteData } from './siteData.js';

createApp(App).mount('#shell');

// The published content (plans, factions) loads beside the scene: a slow answer
// never holds the shell or the map back, and each sheet renders its own state.
loadSiteData();

// The chrome and the panel paint first; the real scene then fills the map cell.
// It is deliberately not awaited: a slow tile never holds the shell back.
mountMapScene();
