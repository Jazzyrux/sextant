/**
 * Chargement paresseux des agents — couche 3 : un préfixe, un chargeur, une
 * seule installation. Aucune route, aucun transport.
 */

import { PROVIDERS } from './config.mjs';

export function createProviderLoader(stack, root) {
  const providerPromises = new Map();

  function ensureProvider(prefix) {
    if (!providerPromises.has(prefix)) {
      const provider = PROVIDERS.find((entry) => entry.prefix === prefix);
      if (!provider)
        return Promise.reject(new Error(`Unknown provider: ${prefix}`));
      providerPromises.set(
        prefix,
        Promise.resolve()
          .then(provider.load)
          .then((plugin) => {
            const install =
              plugin.configureServer || plugin.configurePreviewServer;
            if (typeof install !== 'function')
              throw new Error(
                `Agent provider ${plugin.name} mounts no server hook`,
              );
            install({ middlewares: stack, config: { root } });
          })
          .catch((error) => {
            providerPromises.delete(prefix);
            throw error;
          }),
      );
    }
    return providerPromises.get(prefix);
  }

  function ensureProviders() {
    return Promise.all(
      PROVIDERS.map((provider) => ensureProvider(provider.prefix)),
    );
  }

  return { ensureProvider, ensureProviders };
}
