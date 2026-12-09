/* Couche 3 — résolution d'un fournisseur et de sa cible. Aucune entrée/sortie. */

import { SEXTANT_URL, STARNET_URL } from '../config.mjs';
import { providerForPrefix, providerPath } from '../providers.mjs';

export function providerSource(id) {
  return providerForPrefix(id);
}

function providerBase(source) {
  return source.transport === 'starnet' ? STARNET_URL : SEXTANT_URL;
}

export function providerTarget(source, rest = '', search = '') {
  return new URL(
    `${providerBase(source)}${providerPath(source, rest)}${search}`,
  );
}
