const CACHE_MS = 4000;
let cache = null;

/**
 * Le snapshot de la ville, garde quelques secondes.
 *
 * La page interroge souvent ; les fichiers ne changent pas si vite.
 *
 * Decoupe de `services/starnet/core/city.js` ; les exports gardent leur nom.
 */

import { buildCity } from './build.js';

export function citySnapshot(options = {}) {
  const root = options.root || process.cwd();
  if (cache && Date.now() - cache.at < CACHE_MS && cache.root === root) return cache.value;
  const value = buildCity(options);
  cache = { at: Date.now(), root, value };
  return value;
}

export function clearCityCache() {
  cache = null;
}
