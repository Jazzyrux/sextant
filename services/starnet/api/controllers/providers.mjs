/**
 * Montage paresseux — couche 4 : reconnaître un préfixe, charger, passer.
 */

import { PROVIDERS } from '../config.mjs';

export function providerMount(ensureProvider) {
  return async function mountProvider(req, res, next) {
    const pathname = String(req.url || '/').split(/[?#]/, 1)[0];
    const provider = PROVIDERS.find(
      (entry) =>
        pathname === entry.prefix || pathname.startsWith(`${entry.prefix}/`),
    );
    if (!provider) return next();
    await ensureProvider(provider.prefix);
    return next();
  };
}
