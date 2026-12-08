import { createApp } from 'vue';

import './index.css';
import App from './App.vue';
import { mountMapScene } from './map.js';

createApp(App).mount('#shell');

// The chrome and the panel paint first; the real scene then fills the map cell.
// It is deliberately not awaited: a slow tile never holds the shell back.
mountMapScene();
