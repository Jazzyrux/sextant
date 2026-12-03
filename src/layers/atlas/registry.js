/**
 * Registre navigateur de l'atlas.
 *
 * Une entrée = un indicateur mondial, pas un pays. Les jeux localisés sont des
 * sources internes de l'indicateur ; le serveur les agrège et conserve sur
 * chaque point son pays, sa licence, son niveau et son jeu d'origine.
 */

import { ATLAS_GLOBAL_LAYERS } from './indicators.js';

export const ATLAS_LAYERS = Object.freeze(
  ATLAS_GLOBAL_LAYERS.map((layer) =>
    Object.freeze({
      ...layer,
      source:
        layer.members.length === 1
          ? 'Indicateur mondial · 1 source'
          : `Indicateur mondial · ${layer.members.length} sources consolidées`,
    }),
  ),
);

export const ATLAS_BY_ID = new Map(
  ATLAS_LAYERS.map((layer) => [layer.id, layer]),
);

export function atlasConfig(id) {
  return ATLAS_BY_ID.get(String(id || '')) || null;
}

export function atlasMetadata() {
  return ATLAS_LAYERS.map((layer) =>
    Object.freeze({ id: layer.id, disposition: 'local-only' }),
  );
}
