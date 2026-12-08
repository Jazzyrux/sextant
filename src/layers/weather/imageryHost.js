import { msg } from '../../i18n/index.js';

/**
 * The photoreal 3D-tiles primitive the scene is actually showing, if any.
 *
 * Le fond publié est en 3D Tiles (`globe.show = false`) : l'imagerie drapée
 * doit aller sur la collection du tuiles, qui vit dans les primitives de la
 * scène. On la retrouve au lieu de supposer qu'elle est absente.
 */
export function findDrapedTileset(viewer) {
  const primitives = viewer?.scene?.primitives;
  const length = Number(primitives?.length) || 0;
  for (let index = 0; index < length; index += 1) {
    const candidate = primitives.get?.(index);
    if (candidate?.imageryLayers && !candidate.isDestroyed?.())
      return candidate;
  }
  return null;
}

/** Resolve the visible surface that can own weather imagery without scene mutation. */
export function resolveImageryHost({ viewer, tileset } = {}) {
  // Un appelant sans scène (bancs de test, hôte déjà explicite) garde l'ancien
  // repli : on ne peut pas juger d'un hôte qu'on ne voit pas.
  if (!viewer?.scene)
    return { collection: viewer?.imageryLayers, kind: 'globe' };
  if (viewer.scene.globe?.show === true && viewer?.imageryLayers)
    return { collection: viewer.imageryLayers, kind: 'globe' };
  const draped = tileset?.imageryLayers ? tileset : findDrapedTileset(viewer);
  if (draped?.imageryLayers && !draped.isDestroyed?.())
    return { collection: draped.imageryLayers, kind: 'tileset' };
  return { collection: null, kind: 'none' };
}

export const NO_IMAGERY_HOST = msg(
  'Hidden by this map source · choose a globe map',
);

/** Report imagery suspension without changing or detaching the resolved host. */
export function imageryHostStatus(host) {
  return host.kind === 'none' ? NO_IMAGERY_HOST : null;
}
