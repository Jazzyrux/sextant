import { createPinia } from 'pinia';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import ContextMode from './fixtures/ContextMode.vue';
import CockpitUtilityControls from '../ui/views/panels/CockpitUtilityControls.vue';

// Render both consumers of the same radio store without the removed page shell.
export async function renderRadioPanels() {
  const app = createSSRApp({
    render: () => [h('aside', [h(ContextMode)]), h(CockpitUtilityControls)],
  }).use(createPinia());
  return (await renderToString(app))
    .replace(/<!--\[-->|<!--\]-->|<!---->/g, '')
    .replace(/ ([\w:.-]+)=""/g, ' $1')
    .replaceAll('&#39;', "'");
}
