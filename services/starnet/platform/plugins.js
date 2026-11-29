/**
 * Drop-in plugins.
 *
 * A plugin is a local ES module whose default export is
 * `{ id, requires?, setup(registry, context) }`. Plugins are listed in
 * `server/extensions/index.js` and imported statically: this repository forbids
 * computed module imports in runtime code, and a manifest keeps every dependency
 * visible to the boundary and direction checks. Adding one is a file plus a line.
 *
 * A plugin that throws is reported and skipped, so one broken extension cannot
 * take the platform down.
 */

/**
 * @param {{registry: object, context: object, plugins?: object[],
 *   logger?: (level: string, message: string) => void}} options
 */
export async function loadPlugins({
  registry,
  context = {},
  plugins = [],
  logger = () => {},
}) {
  const loaded = [];
  const errors = [];
  for (const plugin of plugins) {
    const id = String(plugin?.id || 'unnamed-plugin');
    try {
      if (typeof plugin?.setup !== 'function')
        throw new TypeError(
          'le module doit exporter { setup(registry, context) }',
        );
      if (registry.has(id))
        throw new Error(`extension déjà enregistrée: ${id}`);
      await plugin.setup(registry, context);
      loaded.push({ id });
      logger('info', `plugin chargé: ${id}`);
    } catch (error) {
      errors.push({ id, error: String(error?.message || error).slice(0, 300) });
      logger('error', `plugin refusé ${id}: ${error.message}`);
    }
  }
  return { loaded, errors };
}
