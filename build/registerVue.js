import { registerHooks } from 'node:module';
import { load as loadVue } from './vueLoader.js';
import { load as loadReact, resolve as resolveReact } from './reactLoader.js';

// Lets Node import single-file components and the React front's TypeScript
// modules: `node --import=<this file>`. Hosts reach it as
// `<core package>/build/register-vue`. The hooks run on the loading thread:
// off-thread hooks (module.register) would add a round trip to every module a
// test imports, not only the components.
registerHooks({
  resolve: resolveReact,
  // Stylesheets and components stay with the Vue loader (it answers a
  // stylesheet with an empty module); the React loader takes the rest and
  // passes anything that is not TypeScript on to Node.
  load: (url, context, nextLoad) =>
    url.endsWith('.vue') || url.endsWith('.css') || url.endsWith('.scss')
      ? loadVue(url, context, nextLoad)
      : loadReact(url, context, nextLoad),
});
