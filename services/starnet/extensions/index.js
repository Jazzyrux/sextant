import franchiseNetwork from './franchise-network.js';

/**
 * The plugin manifest: every extension this deployment loads, statically
 * imported so the module graph, the boundary checker and the bundler all see
 * them. To add one, create `server/extensions/<name>.js` exporting
 * `{ id, setup(registry, context) }` and add it below.
 */
export const EXTENSION_PLUGINS = Object.freeze([franchiseNetwork]);
